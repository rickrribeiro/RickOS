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
