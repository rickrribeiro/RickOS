/**
 * Central de Decisões (Fase 6B): modelo neutro de fornecedor. Regras puras, sem banco nem rede, compartilhadas pelo
 * servidor, pela CLI e pela interface (docs/decisoes/README.md).
 *
 * Conceitos distintos (não há UMA máquina de estados):
 *   sessão        conversa de um agente (Claude Code, Codex), observada; tem estado OBSERVADO, nunca inferido do silêncio
 *   turno         um pedido → resposta dentro da sessão; fim de turno não é fim de sessão
 *   execução      sessão iniciada pelo rickOS (gerenciada) ou cuja interação ele controla (Prompt Runner)
 *   tarefa        rótulo livre informado pelo agente ou pela delegação (correlação, não entidade)
 *   subagente     contado por sessão (início/fim), sem estado próprio
 *   worktree      caminho de trabalho da sessão; só no servidor, nunca exposto a cliente remoto
 *   resultado     saída preservada de uma tarefa (refs/rickos/resultados/…) com validação e integração
 *   decisão       pergunta registrada por um agente e respondida por uma PESSOA
 *
 * Evento de agente não é autorização humana nem prova de execução correta; ausência de telemetria não é evidência
 * de falha nem de sucesso.
 */

import { MOTORES, FONTES, type Fonte, type MetaDoEvento, type Motor } from '../telemetriaDeAgentes'

export { FONTES, MOTORES, ORIGENS_DE_SESSAO, TIPOS_DE_EVENTO, type Fonte, type MetaDoEvento, type Motor, type OrigemDaSessao, type TipoDeEvento } from '../telemetriaDeAgentes'

export const VERSAO_DO_ENVELOPE = 1

/** Estados observacionais. `aguardando-decisao` e `validando` são derivados na leitura (decisões, resultados). */
export const ESTADOS_DE_SESSAO = ['ativa', 'executando', 'aguardando-interacao', 'aguardando-decisao', 'validando', 'ociosa', 'concluida', 'falhou', 'interrompida', 'desconhecido'] as const
export type EstadoDaSessao = (typeof ESTADOS_DE_SESSAO)[number]

// ── Envelope ───────────────────────────────────────────────────────────────────────────────────────────────────

export const LIMITES_DO_ENVELOPE = { bytes: 4096, id: 128, sessao: 128, tipo: 64, tarefa: 200, workspace: 1024, chavesMeta: 12, chaveMeta: 40, valorMeta: 200, futuroMs: 5 * 60_000 } as const

export interface EnvelopeDeEvento {
  v: typeof VERSAO_DO_ENVELOPE
  /** Identidade da instância do rickOS (por pasta de dados); evento de outra instância é recusado. */
  instancia: string
  fonte: Fonte
  motor: Motor
  /** Id da sessão no fornecedor (ou da execução gerenciada). */
  sessao: string
  turno: string | null
  tarefa: string | null
  /** Id do evento, único na sessão: a chave de deduplicação. */
  id: string
  /** Tipo neutro; um desconhecido é guardado como está e não muda estado. */
  tipo: string
  /** Quando aconteceu (ISO). Ordena o estado: evento mais antigo que o último aplicado não o sobrescreve. */
  em: string
  /** Projeto autorizado (id), quando a fonte já sabe; senão o servidor resolve pelo workspace. */
  projeto: number | null
  /** Pasta de trabalho (cwd); só no servidor, nunca exposta a cliente remoto. */
  workspace: string | null
  meta: MetaDoEvento
}

const ID_SEGURO = /^[A-Za-z0-9._:@-]+$/
const ehTexto = (x: unknown, max: number): x is string => typeof x === 'string' && x.length > 0 && x.length <= max

export type ResultadoDoEnvelope = { ok: true; envelope: EnvelopeDeEvento; camposIgnorados: string[] } | { ok: false; erro: string }

const CAMPOS = new Set(['v', 'instancia', 'fonte', 'motor', 'sessao', 'turno', 'tarefa', 'id', 'tipo', 'em', 'projeto', 'workspace', 'meta'])

/**
 * Valida um envelope vindo de fora (hook, CLI). Tolera campos desconhecidos (ignorados e listados) e tipos
 * desconhecidos (aceitos); recusa versão, instância, tamanho e formato inválidos. `agora` fixa o relógio (testes).
 */
export function validarEnvelope(x: unknown, o: { instancia: string; agora?: number }): ResultadoDoEnvelope {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, erro: 'envelope: objeto esperado' }
  const bruto = x as Record<string, unknown>
  let tamanho = 0
  try {
    tamanho = new TextEncoder().encode(JSON.stringify(bruto)).length
  } catch {
    return { ok: false, erro: 'envelope: não serializável' }
  }
  const L = LIMITES_DO_ENVELOPE
  if (tamanho > L.bytes) return { ok: false, erro: `envelope: maior que ${L.bytes} bytes` }
  if (bruto.v !== VERSAO_DO_ENVELOPE) return { ok: false, erro: `envelope: versão não suportada (${String(bruto.v)})` }
  if (bruto.instancia !== o.instancia) return { ok: false, erro: 'envelope: de outra instância' }
  if (!(FONTES as readonly unknown[]).includes(bruto.fonte)) return { ok: false, erro: 'envelope: fonte inválida' }
  if (!(MOTORES as readonly unknown[]).includes(bruto.motor)) return { ok: false, erro: 'envelope: motor inválido' }
  if (!ehTexto(bruto.sessao, L.sessao) || !ID_SEGURO.test(bruto.sessao)) return { ok: false, erro: 'envelope: sessão inválida' }
  if (!ehTexto(bruto.id, L.id) || !ID_SEGURO.test(bruto.id)) return { ok: false, erro: 'envelope: id inválido' }
  if (!ehTexto(bruto.tipo, L.tipo) || !/^[a-z][a-z0-9.-]*$/.test(bruto.tipo)) return { ok: false, erro: 'envelope: tipo inválido' }
  const turno = bruto.turno ?? null
  if (turno !== null && (!ehTexto(turno, L.id) || !ID_SEGURO.test(turno))) return { ok: false, erro: 'envelope: turno inválido' }
  const tarefa = bruto.tarefa ?? null
  if (tarefa !== null && !ehTexto(tarefa, L.tarefa)) return { ok: false, erro: 'envelope: tarefa inválida' }
  const workspace = bruto.workspace ?? null
  if (workspace !== null && (!ehTexto(workspace, L.workspace) || /[\0\n\r]/.test(workspace))) return { ok: false, erro: 'envelope: workspace inválido' }
  const projeto = bruto.projeto ?? null
  if (projeto !== null && !(Number.isSafeInteger(projeto) && (projeto as number) > 0)) return { ok: false, erro: 'envelope: projeto inválido' }
  const t = typeof bruto.em === 'string' ? Date.parse(bruto.em) : NaN
  if (!Number.isFinite(t)) return { ok: false, erro: 'envelope: data inválida' }
  const agora = o.agora ?? Date.now()
  // relógio adiantado não "vence" todos os eventos seguintes: limita ao instante de recebimento
  const em = new Date(Math.min(t, agora + L.futuroMs)).toISOString()
  const meta: MetaDoEvento = {}
  const brutoMeta = bruto.meta ?? {}
  if (typeof brutoMeta !== 'object' || brutoMeta === null || Array.isArray(brutoMeta)) return { ok: false, erro: 'envelope: meta inválido' }
  const entradas = Object.entries(brutoMeta as Record<string, unknown>)
  if (entradas.length > L.chavesMeta) return { ok: false, erro: `envelope: meta com mais de ${L.chavesMeta} chaves` }
  for (const [k, val] of entradas) {
    if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(k) || k.length > L.chaveMeta) return { ok: false, erro: 'envelope: chave de meta inválida' }
    if (val === null || typeof val === 'boolean' || (typeof val === 'number' && Number.isFinite(val))) meta[k] = val as number | boolean | null
    else if (typeof val === 'string' && val.length <= L.valorMeta) meta[k] = val
    else return { ok: false, erro: `envelope: meta.${k} não é escalar curto` }
  }
  return {
    ok: true,
    envelope: { v: VERSAO_DO_ENVELOPE, instancia: o.instancia, fonte: bruto.fonte as Fonte, motor: bruto.motor as Motor, sessao: bruto.sessao, turno, tarefa, id: bruto.id, tipo: bruto.tipo, em, projeto: projeto as number | null, workspace, meta },
    camposIgnorados: Object.keys(bruto).filter((k) => !CAMPOS.has(k))
  }
}

// ── Estado observado de uma sessão ─────────────────────────────────────────────────────────────────────────────

export interface EstadoObservado {
  estado: EstadoDaSessao
  /** `em` do último evento que mudou o estado (ordem): mais antigo que isto não sobrescreve. */
  estadoEm: string | null
  subagentesAtivos: number
}

export const ESTADO_INICIAL: EstadoObservado = { estado: 'desconhecido', estadoEm: null, subagentesAtivos: 0 }

const TERMINAIS_DE_TURNO: ReadonlySet<EstadoDaSessao> = new Set(['falhou', 'interrompida'])
/** Turno aberto: a sessão que termina aqui foi cortada no meio (Ctrl+C no `-p`/`exec`, processo morto). */
const TURNO_ABERTO: ReadonlySet<EstadoDaSessao> = new Set(['executando', 'aguardando-interacao'])

/**
 * Aplica um evento (já deduplicado) ao estado. Puro e determinístico:
 *   - evento atrasado (mais antigo que o último aplicado) não muda o estado (contagens de subagente, sim);
 *   - fim de turno deixa a sessão OCIOSA, não concluída;
 *   - fim de sessão depois de falha/interrupção preserva a falha/interrupção (interromper não vira sucesso);
 *   - fim de sessão com turno aberto vira interrupção: Claude Code (`-p`) e Codex (`exec`) cortados por sinal
 *     mandam só `SessionEnd`, sem `Stop` (payload real, 2026-12-16);
 *   - tipo desconhecido não muda nada.
 */
export function aplicarEvento(atual: EstadoObservado, ev: Pick<EnvelopeDeEvento, 'tipo' | 'em'>): { estado: EstadoObservado; mudou: boolean; atrasado: boolean } {
  const subagentes =
    ev.tipo === 'subagente.inicio' ? atual.subagentesAtivos + 1 : ev.tipo === 'subagente.fim' ? Math.max(0, atual.subagentesAtivos - 1) : atual.subagentesAtivos
  const atrasado = atual.estadoEm !== null && ev.em < atual.estadoEm
  const alvo = proximoEstado(atual.estado, ev.tipo)
  if (atrasado || alvo === null) {
    const estado = { ...atual, subagentesAtivos: subagentes }
    return { estado, mudou: subagentes !== atual.subagentesAtivos, atrasado }
  }
  const estado: EstadoObservado = { estado: alvo, estadoEm: ev.em, subagentesAtivos: alvo === 'concluida' ? 0 : subagentes }
  return { estado, mudou: alvo !== atual.estado || subagentes !== atual.subagentesAtivos || ev.em !== atual.estadoEm, atrasado: false }
}

function proximoEstado(atual: EstadoDaSessao, tipo: string): EstadoDaSessao | null {
  switch (tipo) {
    case 'sessao.inicio':
      return 'ativa'
    case 'turno.inicio':
    case 'subagente.inicio':
      return 'executando'
    case 'interacao.pedida':
      return 'aguardando-interacao'
    case 'turno.fim':
      return 'ociosa'
    case 'turno.falhou':
      return 'falhou'
    case 'turno.interrompido':
      return 'interrompida'
    case 'sessao.fim':
      return TERMINAIS_DE_TURNO.has(atual) ? atual : TURNO_ABERTO.has(atual) ? 'interrompida' : 'concluida'
    default:
      return null
  }
}

/** Estado exibido: o observado, com as derivações de decisão bloqueante pendente e de validação em curso. */
export function estadoExibido(observado: EstadoDaSessao, o: { decisaoBloqueantePendente: boolean; validando: boolean }): EstadoDaSessao {
  if (observado === 'concluida' || observado === 'falhou' || observado === 'interrompida') return observado
  if (o.decisaoBloqueantePendente) return 'aguardando-decisao'
  if (o.validando) return 'validando'
  return observado
}

// ── Decisões ───────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Tipos de decisão. Uma decisão arquitetural registrada NÃO autoriza comando privilegiado; um pedido de aprovação
 * operacional é só o registro do pedido: a aprovação nativa de ferramenta do fornecedor continua sendo outra coisa.
 */
export const TIPOS_DE_DECISAO = ['arquitetural', 'negocio', 'revisao-de-resultado', 'aprovacao-operacional', 'notificacao'] as const
export type TipoDeDecisao = (typeof TIPOS_DE_DECISAO)[number]

export const ESTADOS_DE_DECISAO = ['pendente', 'respondida', 'cancelada', 'encerrada'] as const
export type EstadoDaDecisao = (typeof ESTADOS_DE_DECISAO)[number]

/** Limites por campo (validados no contrato e na CLI). Tudo é exibido como TEXTO PURO, nunca Markdown/HTML. */
export const LIMITES_DA_DECISAO = { pergunta: 500, contexto: 4000, alternativas: 8, rotulo: 120, consequenciaDaAlternativa: 500, recomendacao: 500, consequencias: 2000, artefato: 300, tarefa: 200, resposta: 2000 } as const

export interface Alternativa {
  rotulo: string
  consequencia: string | null
}

export interface PedidoDeDecisao {
  tipo: TipoDeDecisao
  pergunta: string
  contexto: string | null
  alternativas: Alternativa[]
  recomendacao: string | null
  consequencias: string | null
  bloqueante: boolean
  /** Sessão de origem (motor + id), sempre visível na interface. */
  motor: Motor
  sessao: string
  tarefa: string | null
  projeto: number | null
  /** Referência de artefato (ex.: refs/rickos/resultados/<nome>), não o conteúdo. */
  artefato: string | null
}

export interface RespostaHumana {
  /** Índice da alternativa escolhida, ou null (resposta livre). */
  alternativa: number | null
  texto: string | null
}

/** Valida e normaliza um pedido vindo de um agente (conteúdo NÃO confiável: limites, só texto). */
export function validarPedido(x: unknown): { ok: true; pedido: PedidoDeDecisao } | { ok: false; erro: string } {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, erro: 'pedido: objeto esperado' }
  const p = x as Record<string, unknown>
  const L = LIMITES_DA_DECISAO
  const opcional = (k: string, max: number): string | null | Error => {
    const val = p[k]
    if (val === undefined || val === null || val === '') return null
    if (typeof val !== 'string') return new Error(`${k}: texto esperado`)
    const t = semControles(val).trim()
    if (t.length > max) return new Error(`${k}: no máximo ${max} caracteres`)
    return t || null
  }
  if (!(TIPOS_DE_DECISAO as readonly unknown[]).includes(p.tipo)) return { ok: false, erro: `tipo: um de ${TIPOS_DE_DECISAO.join(', ')}` }
  if (!(MOTORES as readonly unknown[]).includes(p.motor)) return { ok: false, erro: 'motor: claude ou codex' }
  if (typeof p.sessao !== 'string' || !p.sessao || p.sessao.length > LIMITES_DO_ENVELOPE.sessao || !ID_SEGURO.test(p.sessao)) return { ok: false, erro: 'sessao: id inválido' }
  const pergunta = opcional('pergunta', L.pergunta)
  if (pergunta instanceof Error) return { ok: false, erro: pergunta.message }
  if (!pergunta) return { ok: false, erro: 'pergunta: obrigatória' }
  const campos: Record<string, string | null> = {}
  for (const [k, max] of [['contexto', L.contexto], ['recomendacao', L.recomendacao], ['consequencias', L.consequencias], ['artefato', L.artefato], ['tarefa', L.tarefa]] as const) {
    const val = opcional(k, max)
    if (val instanceof Error) return { ok: false, erro: val.message }
    campos[k] = val
  }
  const brutas = p.alternativas ?? []
  if (!Array.isArray(brutas) || brutas.length > L.alternativas) return { ok: false, erro: `alternativas: lista de no máximo ${L.alternativas}` }
  const alternativas: Alternativa[] = []
  for (const a of brutas) {
    const o = typeof a === 'string' ? { rotulo: a } : (a as Record<string, unknown>)
    if (!o || typeof o.rotulo !== 'string' || !semControles(o.rotulo).trim() || o.rotulo.length > L.rotulo) return { ok: false, erro: `alternativa: rótulo de 1 a ${L.rotulo} caracteres` }
    if (o.consequencia != null && (typeof o.consequencia !== 'string' || o.consequencia.length > L.consequenciaDaAlternativa)) return { ok: false, erro: 'alternativa: consequência longa demais' }
    alternativas.push({ rotulo: semControles(o.rotulo).trim(), consequencia: typeof o.consequencia === 'string' && o.consequencia.trim() ? semControles(o.consequencia).trim() : null })
  }
  const projeto = p.projeto ?? null
  if (projeto !== null && !(Number.isSafeInteger(projeto) && (projeto as number) > 0)) return { ok: false, erro: 'projeto: id inválido' }
  const bloqueante = p.tipo === 'notificacao' ? false : p.bloqueante !== false
  return {
    ok: true,
    pedido: { tipo: p.tipo as TipoDeDecisao, pergunta, contexto: campos.contexto, alternativas, recomendacao: campos.recomendacao, consequencias: campos.consequencias, bloqueante, motor: p.motor as Motor, sessao: p.sessao, tarefa: campos.tarefa, projeto: projeto as number | null, artefato: campos.artefato }
  }
}

export function validarResposta(x: unknown, alternativas: number): { ok: true; resposta: RespostaHumana } | { ok: false; erro: string } {
  if (!x || typeof x !== 'object') return { ok: false, erro: 'resposta: objeto esperado' }
  const r = x as Record<string, unknown>
  const alt = r.alternativa ?? null
  if (alt !== null && !(Number.isSafeInteger(alt) && (alt as number) >= 0 && (alt as number) < alternativas)) return { ok: false, erro: 'resposta: alternativa inexistente' }
  const texto = r.texto == null ? null : typeof r.texto === 'string' ? semControles(r.texto).trim() || null : undefined
  if (texto === undefined) return { ok: false, erro: 'resposta: texto esperado' }
  if (texto && texto.length > LIMITES_DA_DECISAO.resposta) return { ok: false, erro: `resposta: no máximo ${LIMITES_DA_DECISAO.resposta} caracteres` }
  if (alt === null && !texto) return { ok: false, erro: 'resposta: escolha uma alternativa ou escreva a resposta' }
  return { ok: true, resposta: { alternativa: alt as number | null, texto } }
}

/** Remove caracteres de controle (exceto quebra de linha e tab) e sequências de escape de terminal. */
export function semControles(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f‪-‮⁦-⁩]/g, '')
}

// ── Resultados ─────────────────────────────────────────────────────────────────────────────────────────────────

export const ESTADOS_DE_VALIDACAO = ['validando', 'aprovada', 'falhou'] as const
export type EstadoDaValidacao = (typeof ESTADOS_DE_VALIDACAO)[number]

/** Os estados do `npm run integrar` (scripts/snapshot/integracao.ts). Nada é aplicado pela Central. */
export const ESTADOS_DE_INTEGRACAO = ['integravel', 'aplicado', 'falhou-validacao', 'conflito', 'fora-do-escopo', 'recusado', 'alvo-mudou'] as const
export type EstadoDaIntegracao = (typeof ESTADOS_DE_INTEGRACAO)[number]

// ── Resultados (Fase 6B.9) ─────────────────────────────────────────────────────────────────────────────────────

const COMMIT = /^[0-9a-f]{7,64}$/
const REF_DE_RESULTADO = /^refs\/rickos\/resultados\/[A-Za-z0-9._\/-]{1,180}$/

/** Relato de um resultado: o commit é a identidade; validação e integração são do commit, nunca da sessão. */
export interface RelatoDeResultado {
  motor: Motor
  sessao: string
  tarefa: string | null
  resultado: string
  refResultado: string | null
  validacao: EstadoDaValidacao | null
  integracao: EstadoDaIntegracao | null
  alvo: string | null
  integrado: string | null
  em: string
}

export function validarRelatoDeResultado(x: unknown, o: { instancia: string; agora?: number }): { ok: true; relato: RelatoDeResultado } | { ok: false; erro: string } {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return { ok: false, erro: 'resultado: objeto esperado' }
  const b = x as Record<string, unknown>
  if (JSON.stringify(b).length > LIMITES_DO_ENVELOPE.bytes) return { ok: false, erro: 'resultado: grande demais' }
  if (b.v !== VERSAO_DO_ENVELOPE) return { ok: false, erro: 'resultado: versão não suportada' }
  if (b.instancia !== o.instancia) return { ok: false, erro: 'resultado: de outra instância' }
  if (!(MOTORES as readonly unknown[]).includes(b.motor)) return { ok: false, erro: 'resultado: motor inválido' }
  if (!ehTexto(b.sessao, LIMITES_DO_ENVELOPE.sessao) || !ID_SEGURO.test(b.sessao)) return { ok: false, erro: 'resultado: sessão inválida' }
  if (typeof b.resultado !== 'string' || !COMMIT.test(b.resultado)) return { ok: false, erro: 'resultado: commit inválido' }
  const opc = <T>(v: unknown, ok: (v: unknown) => boolean): T | null | undefined => (v === undefined || v === null ? null : ok(v) ? (v as T) : undefined)
  const tarefa = opc<string>(b.tarefa, (v) => ehTexto(v, LIMITES_DO_ENVELOPE.tarefa))
  const refResultado = opc<string>(b.refResultado, (v) => typeof v === 'string' && REF_DE_RESULTADO.test(v) && !v.includes('..'))
  const validacao = opc<EstadoDaValidacao>(b.validacao, (v) => (ESTADOS_DE_VALIDACAO as readonly unknown[]).includes(v))
  const integracao = opc<EstadoDaIntegracao>(b.integracao, (v) => (ESTADOS_DE_INTEGRACAO as readonly unknown[]).includes(v))
  const alvo = opc<string>(b.alvo, (v) => typeof v === 'string' && COMMIT.test(v))
  const integrado = opc<string>(b.integrado, (v) => typeof v === 'string' && COMMIT.test(v))
  for (const [k, v] of Object.entries({ tarefa, refResultado, validacao, integracao, alvo, integrado })) if (v === undefined) return { ok: false, erro: `resultado: ${k} inválido` }
  const t = typeof b.em === 'string' ? Date.parse(b.em) : NaN
  if (!Number.isFinite(t)) return { ok: false, erro: 'resultado: data inválida' }
  const em = new Date(Math.min(t, (o.agora ?? Date.now()) + LIMITES_DO_ENVELOPE.futuroMs)).toISOString()
  return { ok: true, relato: { motor: b.motor as Motor, sessao: b.sessao, tarefa: tarefa!, resultado: b.resultado, refResultado: refResultado!, validacao: validacao!, integracao: integracao!, alvo: alvo!, integrado: integrado!, em } }
}
