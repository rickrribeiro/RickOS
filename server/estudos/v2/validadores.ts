import type { AreaPontoDePartida } from '../../../shared/calibracaoInicial'
import { contratoExterno } from '../../../shared/prompts/estudos/v2/base'
import { resolverPonteiro, validarCurriculo, validarEstrutura, validarRevisao, type Curriculo, type Revisao, type SchemaJson } from './contrato'
import { identidadeDerivada, type EntradaMapa, type MapeamentoProposto, type ResultadoIdentidade } from './identidade'

/**
 * Validação determinística das saídas v2, FORA do JSON Schema (o schema só garante a forma).
 * Erro = a saída não é materializada (a execução fica `invalid`, nada muda). Aviso = materializa e
 * mostra. Nada aqui julga qualidade pedagógica.
 */
export interface ResultadoValidacao {
  ok: boolean
  erros: string[]
  avisos: string[]
}

const fim = (erros: string[], avisos: string[]): ResultadoValidacao => ({ ok: !erros.length, erros, avisos })
const schema = (id: Parameters<typeof contratoExterno>[0]): SchemaJson => contratoExterno(id) as SchemaJson

// ── Arquiteto ────────────────────────────────────────────────────────────────

export function validarSaidaArquiteto(saida: unknown): ResultadoValidacao & { curriculo: Curriculo | null } {
  const e = validarEstrutura(saida, schema('curriculum-architect.v1'))
  if (e.length) return { ...fim(e.slice(0, 20), []), curriculo: null }
  const s = validarCurriculo(saida as Curriculo)
  return { ...fim(s.problemas.filter((p) => p.nivel === 'erro').map((p) => `${p.caminho || '(raiz)'}: ${p.mensagem}`), s.problemas.filter((p) => p.nivel === 'aviso').map((p) => `${p.caminho || '(raiz)'}: ${p.mensagem}`)), curriculo: saida as Curriculo }
}

// ── Revisor ──────────────────────────────────────────────────────────────────

export function validarSaidaRevisor(saida: unknown, revisado: Curriculo): ResultadoValidacao & { revisao: Revisao | null } {
  const e = validarEstrutura(saida, schema('curriculum-reviewer.v1'))
  if (e.length) return { ...fim(e.slice(0, 20), []), revisao: null }
  const v = validarRevisao(saida as Revisao, revisado)
  // Evidência mal localizada não invalida a revisão inteira: fica como aviso no achado (o estudante vê).
  const erros = v.problemas.filter((p) => p.nivel === 'erro' && !p.regra.startsWith('evidencia-')).map((p) => `${p.caminho || '(raiz)'}: ${p.mensagem}`)
  const avisos = v.problemas.filter((p) => p.nivel === 'aviso' || p.regra.startsWith('evidencia-')).map((p) => `${p.caminho || '(raiz)'}: ${p.mensagem}`)
  return { ...fim(erros, avisos), revisao: saida as Revisao }
}

// ── Correção (curriculum-revision.v1) ────────────────────────────────────────

export interface SaidaCorrecao {
  status: 'proposta' | 'impedido'
  versaoBaseId: string
  curriculo: Curriculo | null
  mudancas: { achadosAceitosIds: string[]; caminhos: string[]; descricao: string; justificativa: string; comoVerificar: string }[]
  mapeamento: MapeamentoProposto[]
  pendencias: { achadoId: string | null; motivo: string; decisaoNecessaria: string }[]
}

export function validarSaidaCorrecao(saida: unknown, ctx: { versaoBaseId: string; base: { curriculo: Curriculo; mapa: EntradaMapa[] }; aceitos: string[] }): ResultadoValidacao & { identidade: ResultadoIdentidade | null } {
  const e = validarEstrutura(saida, schema('curriculum-revision.v1'))
  if (e.length) return { ...fim(e.slice(0, 20), []), identidade: null }
  const s = saida as SaidaCorrecao
  const erros: string[] = []
  const avisos: string[] = []
  if (s.versaoBaseId !== ctx.versaoBaseId) erros.push(`versaoBaseId ${s.versaoBaseId} ≠ base enviada ${ctx.versaoBaseId}`)
  if (s.status === 'impedido') {
    if (s.curriculo !== null) erros.push('status impedido com currículo não nulo')
    if (!s.pendencias.length) erros.push('status impedido sem pendências que expliquem a decisão necessária')
    return { ...fim(erros, avisos), identidade: null }
  }
  if (!s.curriculo) return { ...fim([...erros, 'status proposta sem currículo'], avisos), identidade: null }
  const c = validarSaidaArquiteto(s.curriculo)
  erros.push(...c.erros.map((x) => `curriculo: ${x}`))
  avisos.push(...c.avisos.map((x) => `curriculo: ${x}`))
  const aceitos = new Set(ctx.aceitos)
  const rastreados = new Set<string>()
  s.mudancas.forEach((m, i) => {
    for (const a of m.achadosAceitosIds) {
      if (!aceitos.has(a)) erros.push(`mudancas/${i}: achado ${a} não foi aceito pelo estudante`)
      rastreados.add(a)
    }
    if (!m.achadosAceitosIds.length) avisos.push(`mudancas/${i}: mudança sem achado aceito vinculado (transitiva?)`)
    for (const k of ['descricao', 'justificativa', 'comoVerificar'] as const) if (!m[k].trim()) erros.push(`mudancas/${i}: ${k} vazio`)
    for (const p of m.caminhos) if (!resolverPonteiro(ctx.base.curriculo, p).ok && !resolverPonteiro(s.curriculo, p).ok) avisos.push(`mudancas/${i}: caminho ${p} não existe na base nem na proposta`)
  })
  for (const p of s.pendencias) if (p.achadoId) {
    if (!aceitos.has(p.achadoId)) avisos.push(`pendência cita ${p.achadoId}, que não foi aceito`)
    rastreados.add(p.achadoId)
  }
  for (const a of aceitos) if (!rastreados.has(a)) avisos.push(`achado aceito ${a} sem mudança nem pendência correspondente`)
  if (!s.mudancas.length && !s.pendencias.length) erros.push('proposta sem nenhuma mudança nem pendência')
  const identidade = erros.length ? null : identidadeDerivada(ctx.base, s.curriculo, s.mapeamento)
  if (identidade) {
    erros.push(...identidade.erros.map((x) => `mapeamento: ${x}`))
    avisos.push(...identidade.avisos.map((x) => `mapeamento: ${x}`))
  }
  return { ...fim(erros, avisos), identidade }
}

// ── Execução de unidade (unit-execution.v1: diagnóstico e workshop) ──────────

export interface TarefaExecucao {
  id: string
  modalidade: 'texto' | 'audio' | 'fala' | 'execucao' | 'observacao' | 'mista'
  enunciadoMarkdown: string
  recursos: string[]
  criterios: { referencia: string; indicadores: string[]; evidenciaMinima: string; limites: string }[]
  apoiosAposTentativa: string[]
  guiaAvaliadorMarkdown: string
  requisitosExternos: string[]
}

export interface SaidaExecucao {
  tipo: 'diagnostico' | 'workshop'
  unidadeId: string
  apresentacaoMarkdown: string
  tarefas: TarefaExecucao[]
  entregaMarkdown: string
  orientacoesAposTentativaMarkdown: string
  pendencias: string[]
}

export function validarSaidaExecucao(saida: unknown, ctx: { tipo: 'diagnostico' | 'workshop'; unidadeId: string; referencias: string[] }): ResultadoValidacao {
  const e = validarEstrutura(saida, schema('unit-execution.v1'))
  if (e.length) return fim(e.slice(0, 20), [])
  const s = saida as SaidaExecucao
  const erros: string[] = []
  const avisos: string[] = []
  if (s.tipo !== ctx.tipo) erros.push(`tipo ${s.tipo} ≠ ${ctx.tipo}`)
  if (s.unidadeId !== ctx.unidadeId) erros.push(`unidadeId ${s.unidadeId} ≠ ${ctx.unidadeId}`)
  if (!s.tarefas.length) erros.push('nenhuma tarefa')
  const refs = new Set(ctx.referencias)
  const ids = new Set<string>()
  s.tarefas.forEach((t, i) => {
    if (!t.id.trim()) erros.push(`tarefas/${i}: id vazio`)
    else if (ids.has(t.id)) erros.push(`tarefas/${i}: id repetido ${t.id}`)
    ids.add(t.id)
    if (!t.enunciadoMarkdown.trim()) erros.push(`tarefas/${i}: enunciado vazio`)
    if (!t.guiaAvaliadorMarkdown.trim()) erros.push(`tarefas/${i}: guia do avaliador vazio`)
    if (!t.criterios.length) erros.push(`tarefas/${i}: sem critério referenciado`)
    for (const c of t.criterios) if (!refs.has(c.referencia)) erros.push(`tarefas/${i}: critério ${c.referencia} não foi fornecido pelo sistema (não inventar critério)`)
    if ((t.modalidade === 'audio' || t.modalidade === 'fala') && !t.requisitosExternos.length) avisos.push(`tarefas/${i}: modalidade ${t.modalidade} sem requisito externo declarado (sem mídia, fica não verificável)`)
    // Gabarito vazando na parte visível: o guia inteiro dentro do enunciado
    const g = t.guiaAvaliadorMarkdown.trim()
    if (g.length > 40 && t.enunciadoMarkdown.includes(g.slice(0, 40))) erros.push(`tarefas/${i}: o enunciado contém o guia do avaliador`)
  })
  return fim(erros, avisos)
}

/** Parte VISÍVEL antes da tentativa (nunca guia, apoios ou orientações). */
export function parteVisivel(s: SaidaExecucao): { tipo: string; unidadeId: string; apresentacaoMarkdown: string; entregaMarkdown: string; pendencias: string[]; tarefas: { id: string; modalidade: string; enunciadoMarkdown: string; recursos: string[]; requisitosExternos: string[]; criterios: string[] }[] } {
  return {
    tipo: s.tipo,
    unidadeId: s.unidadeId,
    apresentacaoMarkdown: s.apresentacaoMarkdown,
    entregaMarkdown: s.entregaMarkdown,
    pendencias: s.pendencias,
    tarefas: s.tarefas.map((t) => ({ id: t.id, modalidade: t.modalidade, enunciadoMarkdown: t.enunciadoMarkdown, recursos: t.recursos, requisitosExternos: t.requisitosExternos, criterios: t.criterios.map((c) => c.referencia) }))
  }
}

// ── Learning Assessor (F5; validador pronto) ─────────────────────────────────

export interface SaidaAvaliacao {
  tentativaId: string
  resultados: { criterioRef: string; resultado: 'atende' | 'parcial' | 'nao-atende' | 'nao-verificavel'; evidencias: { artefatoId: string; trechoLiteral: string; descricao: string }[]; justificativa: string; feedbackMarkdown: string; limites: string[] }[]
  feedbackMarkdown: string
  sugestoes: { tipo: 'retomada' | 'nova-tentativa' | 'exercicio'; criterios: string[]; descricao: string }[]
  incertezas: string[]
}

export function validarSaidaAvaliacao(saida: unknown, ctx: { tentativaId: string; referencias: string[]; artefatos: Record<string, string> }): ResultadoValidacao {
  const e = validarEstrutura(saida, schema('learning-assessor.v1'))
  if (e.length) return fim(e.slice(0, 20), [])
  const s = saida as SaidaAvaliacao
  const erros: string[] = []
  const avisos: string[] = []
  if (s.tentativaId !== ctx.tentativaId) erros.push(`tentativaId ${s.tentativaId} ≠ ${ctx.tentativaId}`)
  const pedidas = new Set(ctx.referencias)
  const vistas = new Map<string, number>()
  s.resultados.forEach((r, i) => {
    vistas.set(r.criterioRef, (vistas.get(r.criterioRef) ?? 0) + 1)
    if (!pedidas.has(r.criterioRef)) erros.push(`resultados/${i}: critério extra ${r.criterioRef}`)
    for (const ev of r.evidencias) {
      const art = ctx.artefatos[ev.artefatoId]
      if (art === undefined) erros.push(`resultados/${i}: artefato inexistente ${ev.artefatoId}`)
      else if (!ev.trechoLiteral || !art.includes(ev.trechoLiteral)) erros.push(`resultados/${i}: trecho não encontrado no artefato ${ev.artefatoId}`)
    }
    if ((r.resultado === 'atende' || r.resultado === 'parcial') && !r.evidencias.length) avisos.push(`resultados/${i}: ${r.resultado} sem evidência citada`)
  })
  for (const r of pedidas) if (!vistas.has(r)) erros.push(`sem resultado para o critério ${r}`)
  for (const [r, n] of vistas) if (n > 1) erros.push(`critério ${r} com ${n} resultados (exatamente um por referência)`)
  for (const sg of s.sugestoes) for (const c of sg.criterios) if (!pedidas.has(c)) avisos.push(`sugestão cita critério não avaliado ${c}`)
  return fim(erros, avisos)
}

// ── Aula ({conteudoMarkdown}) ────────────────────────────────────────────────

export function validarSaidaAula(saida: unknown): ResultadoValidacao & { markdown: string | null } {
  const e = validarEstrutura(saida, schema('json-markdown'))
  if (e.length) return { ...fim(e, []), markdown: null }
  const md = (saida as { conteudoMarkdown: string }).conteudoMarkdown
  const erros: string[] = []
  if (md.trim().length < 200) erros.push('aula vazia ou curta demais para ser uma aula (menos de 200 caracteres)')
  const avisos = /^#\s/m.test(md) ? [] : ['a aula não começa com um título Markdown']
  return { ...fim(erros, avisos), markdown: md }
}

// ── F8: Technical Reviewer ───────────────────────────────────────────────────

export interface EvidenciaRT {
  origem: 'artefato' | 'aula-referencia' | 'fonte'
  referenciaId: string
  tipo: 'literal' | 'ausencia'
  ancora: string
  trecho: string
  descricao: string
}

export interface SaidaRevisaoTecnica {
  versaoId: string
  tipoArtefato: 'aula' | 'pratica'
  veredito: 'aprovavel' | 'revisar' | 'bloqueado'
  justificativa: string
  achados: { id: string; categoria: string; severidade: 'bloqueante' | 'importante' | 'menor'; evidencias: EvidenciaRT[]; impacto: string; correcaoProposta: string; comoVerificar: string; dependeDeVersao: boolean }[]
  pontosFortes: { descricao: string; evidencia: EvidenciaRT }[]
  incertezas: string[]
}

/**
 * Revisão técnica: versão e tipo exatos; IDs únicos; evidência literal é substring EXATA do
 * material indicado (artefato ou aula de referência); ausência tem trecho vazio e âncora; fonte só
 * se houver fontes; veredito coerente com a severidade. Nunca "revisada" para outro artefato.
 */
export function validarSaidaRevisaoTecnica(saida: unknown, ctx: { versaoId: string; tipo: 'aula' | 'pratica'; artefato: string; aulaReferencia: { uid: string; markdown: string } | null; itens: string[]; temFontes: boolean }): ResultadoValidacao {
  const e = validarEstrutura(saida, schema('technical-reviewer.v1'))
  if (e.length) return fim(e.slice(0, 20), [])
  const s = saida as SaidaRevisaoTecnica
  const erros: string[] = []
  const avisos: string[] = []
  if (s.versaoId !== ctx.versaoId) erros.push(`versaoId ${s.versaoId} ≠ versão revisada ${ctx.versaoId}`)
  if (s.tipoArtefato !== ctx.tipo) erros.push(`tipoArtefato ${s.tipoArtefato} ≠ ${ctx.tipo}`)
  const conferir = (ev: EvidenciaRT, onde: string, alvo: string[]): void => {
    const material = ev.origem === 'artefato' ? ctx.artefato : ev.origem === 'aula-referencia' ? ctx.aulaReferencia?.markdown ?? null : null
    if (ev.origem === 'fonte' && !ctx.temFontes) alvo.push(`${onde}: evidência de fonte sem fontes fornecidas`)
    if (ev.origem === 'aula-referencia' && !ctx.aulaReferencia) alvo.push(`${onde}: aula de referência citada, mas não fornecida (revisão de aula)`)
    const refsValidas = ev.origem === 'artefato' ? [ctx.versaoId, ...ctx.itens] : ev.origem === 'aula-referencia' && ctx.aulaReferencia ? [ctx.aulaReferencia.uid] : []
    if (ev.origem !== 'fonte' && !refsValidas.includes(ev.referenciaId)) alvo.push(`${onde}: referenciaId ${ev.referenciaId} não identifica o material (${refsValidas.slice(0, 3).join(', ')}…)`)
    if (ev.tipo === 'literal') {
      if (!ev.trecho) alvo.push(`${onde}: evidência literal sem trecho`)
      else if (material != null && !material.includes(ev.trecho)) alvo.push(`${onde}: trecho não encontrado literalmente no material indicado`)
    } else {
      if (ev.trecho) alvo.push(`${onde}: ausência deve ter trecho vazio`)
      if (!ev.ancora.trim()) alvo.push(`${onde}: ausência sem seção/campo examinado (âncora)`)
    }
  }
  const ids = new Set<string>()
  s.achados.forEach((a, i) => {
    if (ids.has(a.id)) erros.push(`achados/${i}: id repetido ${a.id}`)
    ids.add(a.id)
    if (!a.evidencias.length) erros.push(`achados/${i}: sem evidência`)
    a.evidencias.forEach((ev, j) => conferir(ev, `achados/${i}/evidencias/${j}`, erros))
    for (const k of ['impacto', 'correcaoProposta', 'comoVerificar'] as const) if (!a[k].trim()) erros.push(`achados/${i}: ${k} vazio`)
  })
  s.pontosFortes.forEach((p, i) => conferir(p.evidencia, `pontosFortes/${i}`, avisos))
  const sev = (x: string): number => s.achados.filter((a) => a.severidade === x).length
  if (s.veredito === 'bloqueado' && !sev('bloqueante')) erros.push('veredito bloqueado sem achado bloqueante')
  if (s.veredito !== 'bloqueado' && sev('bloqueante')) erros.push(`veredito ${s.veredito} com achado bloqueante`)
  if (s.veredito === 'aprovavel' && sev('importante')) erros.push('veredito aprovavel com achado importante')
  if (s.veredito === 'revisar' && !sev('importante') && !s.incertezas.length) avisos.push('revisar sem achado importante nem incerteza')
  if (!s.justificativa.trim()) erros.push('justificativa vazia')
  return fim(erros, avisos)
}

// ── F8: Interactive Tutor ────────────────────────────────────────────────────

export interface SaidaTutor {
  resposta_markdown: string
  diagnostico: { dificuldade: string; competencia: string | null; criterio: string | null; evidencia: { origem: 'pergunta' | 'historico'; referenciaId: string | null; trecho: string }; proveniencia: 'hipotese' }[]
  sugestoes: { tipo: 'cartao' | 'exercicio' | 'retomada' | 'nota' | 'correcao-tecnica'; conteudo: string; criterio: string | null }[]
  foraDoEscopo: boolean
  requerRevelacao: boolean
}

/**
 * Tutor: a resposta é o principal e nunca se perde por um detalhe auxiliar. Hipóteses sem trecho
 * real (da pergunta ou de uma mensagem identificada do histórico) são DESCARTADAS; referências a
 * competência/critério inexistentes viram nulo — tudo registrado nos avisos (nada silencioso).
 */
export function sanearSaidaTutor(saida: unknown, ctx: { pergunta: string; historico: { id: string; texto: string }[]; competencias: string[]; criterios: string[] }): ResultadoValidacao & { saida: SaidaTutor | null } {
  const e = validarEstrutura(saida, schema('interactive-tutor.v1'))
  if (e.length) return { ...fim(e.slice(0, 20), []), saida: null }
  const s = saida as SaidaTutor
  const avisos: string[] = []
  if (!s.resposta_markdown.trim()) return { ...fim(['resposta vazia'], []), saida: null }
  const diagnostico = s.diagnostico.flatMap((d, i) => {
    const fonte = d.evidencia.origem === 'pergunta' ? ctx.pergunta : ctx.historico.find((h) => h.id === d.evidencia.referenciaId)?.texto
    if (!fonte || !d.evidencia.trecho || !fonte.includes(d.evidencia.trecho)) {
      avisos.push(`diagnostico/${i}: hipótese sem trecho real da ${d.evidencia.origem}; descartada`)
      return []
    }
    const competencia = d.competencia && ctx.competencias.includes(d.competencia) ? d.competencia : null
    const criterio = d.criterio && ctx.criterios.includes(d.criterio) ? d.criterio : null
    if (d.competencia && !competencia) avisos.push(`diagnostico/${i}: competência ${d.competencia} não existe nesta unidade; nulo`)
    if (d.criterio && !criterio) avisos.push(`diagnostico/${i}: critério ${d.criterio} não existe nesta unidade; nulo`)
    return [{ ...d, competencia, criterio }]
  })
  const sugestoes = s.sugestoes.map((g, i) => {
    if (g.criterio && !ctx.criterios.includes(g.criterio)) {
      avisos.push(`sugestoes/${i}: critério ${g.criterio} não existe nesta unidade; nulo`)
      return { ...g, criterio: null }
    }
    return g
  })
  return { ...fim([], avisos), saida: { ...s, diagnostico, sugestoes } }
}

// ── Initial Calibration V1 (calibração inicial, antes do currículo) ───────────────────────────


export interface SondaCalibracao {
  id: string
  incertezaId: string
  formato: 'pergunta' | 'tarefa-curta'
  enunciadoMarkdown: string
  tempoEstimadoMin: number
  /** Guia PRIVADO: nunca sai para o cliente. */
  oQueDiscrimina: string
  /** Guia PRIVADO: nunca sai para o cliente. */
  indicadoresInterpretacao: string[]
}

export interface SaidaCalibracao {
  operacao: 'planejar' | 'interpretar'
  status: 'suficiente' | 'sondar' | 'interpretado'
  pontoDePartida: { resumo: string; porArea: AreaPontoDePartida[] }
  incertezas: { id: string; descricao: string; impactoNoCurriculo: string }[]
  sondas: SondaCalibracao[]
  evidencias: { area: string; observacao: string; sondaId: string; trechoLiteral: string; natureza: 'declaracao' | 'amostra-textual'; forca: 'fraca' | 'moderada'; limites: string; impactoNoCurriculo: string }[]
  hipotesesDeTrabalho: string[]
  ausencias: string[]
}

export interface RespostaSonda {
  sondaId: string
  status: 'respondida' | 'pulada' | 'indisponivel'
  resposta: string | null
}

const SITUACOES = ['declarado', 'experiencia', 'hipotese', 'ausente', 'amostra-textual', 'evidencia-anterior']
/** Desempenho oral/auditivo: resposta em texto não o demonstra (sem áudio nesta versão). */
const ORAL = /\b(fala|falar|oral|pron[uú]ncia|escuta|escutar|audi[cç][aã]o|ouvir|ouvido|compreens[aã]o oral|produ[cç][aã]o oral|tons?|listening|speaking|pronunciation)\b/i
/** IDs curriculares que ainda não existem antes do currículo. */
const ID_CURRICULAR = /\bU\d{2}\b|\bcr-[0-9a-f]{6,}\b|\bun-[0-9a-f]{6,}\b/
const naoVazio = (s: unknown): boolean => typeof s === 'string' && s.trim().length > 0
const normEsp = (s: string): string => s.replace(/\s+/g, ' ').trim()

/**
 * Validação semântica do Initial Calibration V1 (INTEGRACAO-E-GATES.md §C2). Erros invalidam a
 * execução (nada muda); saneamentos seguros (força rebaixada, evidência oral descartada) viram avisos.
 */
export function validarSaidaCalibracao(
  bruta: unknown,
  ctx: { operacao: 'planejar' | 'interpretar'; tipoEstudo: string; plano?: SaidaCalibracao | null; respostas?: RespostaSonda[] }
): { saida: SaidaCalibracao | null; erros: string[]; avisos: string[] } {
  const erros: string[] = []
  const avisos: string[] = []
  const s = bruta as SaidaCalibracao
  if (!s || typeof s !== 'object') return { saida: null, erros: ['saída não é um objeto'], avisos }
  for (const k of ['pontoDePartida', 'incertezas', 'sondas', 'evidencias', 'hipotesesDeTrabalho', 'ausencias'] as const) if (s[k] === undefined) erros.push(`campo ausente: ${k}`)
  if (erros.length) return { saida: null, erros, avisos }
  if (s.operacao !== ctx.operacao) erros.push(`operacao ${s.operacao} ≠ ${ctx.operacao}`)
  if (ctx.operacao === 'planejar' && !['suficiente', 'sondar'].includes(s.status)) erros.push(`planejar: status ${s.status} inválido`)
  if (ctx.operacao === 'interpretar' && s.status !== 'interpretado') erros.push(`interpretar: status ${s.status} inválido`)
  if (!naoVazio(s.pontoDePartida?.resumo)) erros.push('pontoDePartida.resumo vazio')
  for (const [i, a] of (s.pontoDePartida?.porArea ?? []).entries()) {
    if (!naoVazio(a.area) || !naoVazio(a.base) || !naoVazio(a.consequenciaPedagogica)) erros.push(`porArea[${i}]: campo vazio`)
    if (!SITUACOES.includes(a.situacao)) erros.push(`porArea[${i}]: situação ${a.situacao} inválida`)
  }
  const idsInc = s.incertezas.map((x) => x.id)
  if (new Set(idsInc).size !== idsInc.length) erros.push('incertezas com IDs repetidos')
  for (const x of s.incertezas) if (!naoVazio(x.id) || !naoVazio(x.descricao) || !naoVazio(x.impactoNoCurriculo)) erros.push(`incerteza ${x.id || '?'}: campo vazio`)
  if (ID_CURRICULAR.test(JSON.stringify(s))) erros.push('referência curricular (unidade/critério) antes de existir currículo')

  if (ctx.operacao === 'planejar') {
    if (s.evidencias.length) erros.push('planejar: evidencias deve ser [] (não houve resposta nova)')
    if (s.status === 'suficiente' && s.sondas.length) erros.push('suficiente com sondas')
    if (s.status === 'sondar' && (s.sondas.length < 1 || s.sondas.length > 5)) erros.push(`sondar com ${s.sondas.length} sondas (1–5)`)
    const idsS = s.sondas.map((x) => x.id)
    if (new Set(idsS).size !== idsS.length) erros.push('sondas com IDs repetidos')
    let total = 0
    for (const x of s.sondas) {
      if (!naoVazio(x.id) || !naoVazio(x.enunciadoMarkdown) || !naoVazio(x.oQueDiscrimina)) erros.push(`sonda ${x.id || '?'}: campo vazio`)
      if (!idsInc.includes(x.incertezaId)) erros.push(`sonda ${x.id}: incertezaId ${x.incertezaId} inexistente`)
      if (!Number.isInteger(x.tempoEstimadoMin) || x.tempoEstimadoMin < 1) erros.push(`sonda ${x.id}: tempo deve ser inteiro positivo`)
      if (!Array.isArray(x.indicadoresInterpretacao) || !x.indicadoresInterpretacao.some(naoVazio)) erros.push(`sonda ${x.id}: indicadores vazios`)
      total += Number.isFinite(x.tempoEstimadoMin) ? x.tempoEstimadoMin : 0
    }
    if (total > 10) erros.push(`tempo estimado total ${total} min (máx. 10)`)
    if (s.sondas.length > 3) avisos.push(`${s.sondas.length} sondas (preferência: 1–3)`)
    if (total > 5) avisos.push(`tempo estimado ${total} min (preferência: 2–5)`)
    return { saida: erros.length ? null : s, erros, avisos }
  }

  // interpretar
  if (s.sondas.length) erros.push('interpretar: sondas deve ser []')
  const plano = ctx.plano
  if (!plano) return { saida: null, erros: [...erros, 'interpretar sem plano da sessão'], avisos }
  const idsIncPlano = plano.incertezas.map((x) => x.id)
  for (const id of idsInc) if (!idsIncPlano.includes(id)) erros.push(`incerteza residual ${id} não existe no plano`)
  const resp = new Map((ctx.respostas ?? []).map((r) => [r.sondaId, r]))
  const evid: SaidaCalibracao['evidencias'] = []
  for (const e of s.evidencias) {
    if (!plano.sondas.some((x) => x.id === e.sondaId)) {
      erros.push(`evidência de sonda inexistente: ${e.sondaId}`)
      continue
    }
    const r = resp.get(e.sondaId)
    if (!r || r.status !== 'respondida' || !naoVazio(r.resposta)) {
      erros.push(`evidência para sonda ${e.sondaId} sem resposta (pulada/indisponível/vazia)`)
      continue
    }
    if (!naoVazio(e.trechoLiteral) || !(r.resposta!.includes(e.trechoLiteral) || normEsp(r.resposta!).includes(normEsp(e.trechoLiteral)))) {
      erros.push(`sonda ${e.sondaId}: trechoLiteral ausente da resposta exata`)
      continue
    }
    if (!naoVazio(e.area) || !naoVazio(e.observacao) || !naoVazio(e.limites)) erros.push(`sonda ${e.sondaId}: evidência com campo vazio`)
    const x = { ...e }
    if (x.natureza === 'amostra-textual' && ctx.tipoEstudo === 'idioma' && ORAL.test(`${x.area} ${x.observacao}`)) {
      avisos.push(`sonda ${e.sondaId}: amostra oral/auditiva descartada (resposta em texto, sem áudio)`)
      continue
    }
    if (x.natureza === 'declaracao' && x.forca !== 'fraca') {
      x.forca = 'fraca'
      avisos.push(`sonda ${e.sondaId}: declaração rebaixada para força fraca`)
    }
    evid.push(x)
  }
  return { saida: erros.length ? null : { ...s, evidencias: evid }, erros, avisos }
}

/** Visão do plano para o CLIENTE: sem o guia privado (`oQueDiscrimina`, `indicadoresInterpretacao`). */
export function planoPublico(p: SaidaCalibracao): Omit<SaidaCalibracao, 'sondas'> & { sondas: Omit<SondaCalibracao, 'oQueDiscrimina' | 'indicadoresInterpretacao'>[] } {
  return { ...p, sondas: p.sondas.map(({ oQueDiscrimina: _o, indicadoresInterpretacao: _i, ...pub }) => pub) }
}
