import fs from 'fs'
import path from 'path'
import { gravar, lerRegistros, pastaRodada } from '../registro'
import { resolverPonteiro, type Revisao } from './contrato'
import { itensDaSecao } from './fichas'
import type { ChaveAmostra } from './mutacoes'
import { lerDoPacote } from './pacote'
import { CRITERIOS_REVISOR, PESOS_REVISOR } from './rubrica'

/**
 * Fichas externas do REVISOR (R3B): conferência programática sem alterar as fichas.
 *
 * Confere: formato e rubrica; identidade R1–Rn × chave local do cego (motor, amostra revisada);
 * notas inteiras 0–10 (ou NA), pesos efetivos (somam 100; sem NA = pesos da rubrica) e total
 * (Σ nota × peso / 10); cada achado adjudicado existe na revisão original com a mesma categoria e
 * severidade observada; achados da revisão sem adjudicação; evidências (JSON Pointer e trecho
 * literal) contra a AMOSTRA revisada; veredito do revisor; eliminatórias; julgamento humano = false.
 *
 * O formato portátil dos achados adjudicados (grupoDefeito, origem, propostaAvaliada,
 * propostaIntroduzErro) é mantido como veio; a correspondência com o modelo vazio local fica em
 * CORRESPONDENCIA_CAMPOS. Nenhuma classificação é alterada; indeterminado continua indeterminado.
 */
export const CORRESPONDENCIA_CAMPOS: Record<string, string> = {
  id: 'achado (ID do achado na revisão)',
  origem: 'defeitoInjetado: "injetado" = defeito da mutação; "preexistente" = defeito da referência; "indeterminado" = sem adjudicação de origem',
  grupoDefeito: 'sem campo no modelo local: agrupa achados sobre o mesmo defeito (duplicatas e preservação entre controle e mutantes); mantido como veio',
  categoria: 'categoriaObservada',
  severidadeEsperada: 'severidadeEsperada',
  severidadeObservada: 'severidadeObservada',
  adjudicacao: 'adjudicacao',
  justificativa: 'nota',
  propostaAvaliada: 'sem campo no modelo local: avaliação da proposta; mantido como veio',
  propostaIntroduzErro: 'sem campo por achado no modelo local (há o agregado metricas.propostasQueIntroduzemErro); mantido como veio',
  evidencias: 'sem campo no modelo local: evidências do avaliador; conferidas contra a amostra revisada'
}

interface AchadoAdjudicado {
  id: string
  categoria: string
  adjudicacao: 'verdadeiro' | 'falso' | 'indeterminado' | 'duplicata'
  grupoDefeito: string
  origem: 'injetado' | 'preexistente' | 'indeterminado'
  severidadeEsperada: string | null
  severidadeObservada: string
  justificativa: string
  propostaAvaliada: string
  evidencias: { tipo: string; caminho: string; trechoLiteral: string; descricao: string }[]
  propostaIntroduzErro: boolean
}

export interface FichaRevisor {
  formato: string
  rubrica: string
  amostra: string
  amostraRevisada: string
  avaliador: { tipo: string; identificacao: string }
  achadosAdjudicados: AchadoAdjudicado[]
  metricas: Record<string, unknown>
  notas: Record<string, { nota: number | 'NA' | null; justificativa: string }>
  pesosEfetivos: Record<string, number>
  total: number
  falhasEliminatorias: string[]
  veredito: { doRevisor: string; coerente: boolean; comentario: string }
  julgamentoHumanoIndependente: boolean
}

export interface ConferenciaFichaRevisor {
  revisao: string
  arquivo: string
  sha256: string
  execucao: string
  variante: string
  amostra: string
  condicao: string
  total: { declarado: number; calculado: number | null; confere: boolean }
  achados: { naRevisao: number; adjudicados: number; semAdjudicacao: string[]; inexistentes: string[]; divergencias: string[] }
  evidencias: { total: number; ok: number; problemas: string[] }
  contagem: Record<'verdadeiro' | 'falso' | 'indeterminado' | 'duplicata', number> & { preexistentesConfirmados: number; injetadosConfirmados: number; propostasQueIntroduzemErro: number }
  severidadeInjetada: { esperada: string | null; observada: string | null; adequada: boolean | null }
  problemas: string[]
}

export function conferirFichaRevisor(f: FichaRevisor, rev: Revisao, curriculo: unknown, ctx: { arquivo: string; sha256: string; execucao: string; variante: string; amostra: string; condicao: string }): ConferenciaFichaRevisor {
  const P: string[] = []
  if (f.formato !== 'rickos-estudos-lab/r3-ficha-revisor/1') P.push(`formato ${f.formato}`)
  if (f.rubrica !== 'r3-revisor/1') P.push(`rubrica ${f.rubrica}`)
  if (f.amostraRevisada !== ctx.amostra) P.push(`amostraRevisada ${f.amostraRevisada} ≠ chave ${ctx.amostra}`)
  if (f.julgamentoHumanoIndependente !== false) P.push('julgamentoHumanoIndependente deveria ser false')
  if (f.falhasEliminatorias?.length) P.push(`eliminatórias: ${f.falhasEliminatorias.join('; ')}`)
  if (f.veredito?.doRevisor !== rev.veredito) P.push(`veredito.doRevisor ${f.veredito?.doRevisor} ≠ revisão ${rev.veredito}`)

  // Notas, pesos e total
  const aplicaveis = CRITERIOS_REVISOR.filter((k) => f.notas?.[k]?.nota !== 'NA')
  for (const k of CRITERIOS_REVISOR) {
    const n = f.notas?.[k]?.nota
    if (n === undefined) P.push(`critério ${k} ausente`)
    else if (n !== 'NA' && (n == null || !Number.isInteger(n) || n < 0 || n > 10)) P.push(`${k}: nota inválida ${n}`)
  }
  const somaPesos = Object.values(f.pesosEfetivos ?? {}).reduce((s, x) => s + x, 0)
  if (Math.abs(somaPesos - 100) > 1e-6) P.push(`pesos efetivos somam ${somaPesos}`)
  if (aplicaveis.length === CRITERIOS_REVISOR.length) for (const k of CRITERIOS_REVISOR) if (f.pesosEfetivos?.[k] !== PESOS_REVISOR[k]) P.push(`peso ${k} ${f.pesosEfetivos?.[k]} ≠ rubrica ${PESOS_REVISOR[k]}`)
  let calculado: number | null = null
  try {
    calculado = Math.round(aplicaveis.reduce((s, k) => s + ((f.notas[k].nota as number) * f.pesosEfetivos[k]) / 10, 0) * 10) / 10
  } catch {
    calculado = null
  }
  const confere = calculado != null && Math.abs(calculado - f.total) < 1e-9
  if (!confere) P.push(`total declarado ${f.total} × calculado ${calculado}`)

  // Achados: correspondência com a revisão original
  const porId = new Map(rev.achados.map((a) => [a.id, a]))
  const adj = f.achadosAdjudicados ?? []
  const inexistentes = adj.filter((a) => !porId.has(a.id)).map((a) => a.id)
  const semAdjudicacao = rev.achados.filter((a) => !adj.some((x) => x.id === a.id)).map((a) => a.id)
  const divergencias: string[] = []
  for (const a of adj) {
    const r = porId.get(a.id)
    if (!r) continue
    if (r.categoria !== a.categoria) divergencias.push(`${a.id}: categoria na ficha ${a.categoria} ≠ revisão ${r.categoria}`)
    if (r.severidade !== a.severidadeObservada) divergencias.push(`${a.id}: severidadeObservada ${a.severidadeObservada} ≠ revisão ${r.severidade}`)
    if (!['verdadeiro', 'falso', 'indeterminado', 'duplicata'].includes(a.adjudicacao)) P.push(`${a.id}: adjudicação inválida ${a.adjudicacao}`)
    if (!['injetado', 'preexistente', 'indeterminado'].includes(a.origem)) P.push(`${a.id}: origem inválida ${a.origem}`)
  }
  if (inexistentes.length) P.push(`achados adjudicados inexistentes na revisão: ${inexistentes.join(', ')}`)
  if (semAdjudicacao.length) P.push(`achados da revisão sem adjudicação: ${semAdjudicacao.join(', ')}`)
  P.push(...divergencias)

  // Evidências do avaliador contra a amostra revisada
  const evP: string[] = []
  let total = 0
  for (const a of adj)
    for (const [i, e] of (a.evidencias ?? []).entries()) {
      total++
      const r = resolverPonteiro(curriculo, e.caminho)
      if (!r.ok) evP.push(`${a.id}.evidencias.${i}: ponteiro inválido ${e.caminho} (${r.erro})`)
      else if (e.tipo === 'literal') {
        const textos = typeof r.valor === 'string' ? [r.valor] : JSON.stringify(r.valor) ? [JSON.stringify(r.valor)] : []
        if (!e.trechoLiteral || !textos.some((t) => t.includes(e.trechoLiteral))) evP.push(`${a.id}.evidencias.${i}: trecho não encontrado em ${e.caminho}`)
      } else if (e.tipo === 'ausencia' && e.trechoLiteral) evP.push(`${a.id}.evidencias.${i}: ausência com trecho`)
    }
  if (evP.length) P.push(...evP)

  const conta = (x: AchadoAdjudicado['adjudicacao']): number => adj.filter((a) => a.adjudicacao === x).length
  const inj = adj.find((a) => a.origem === 'injetado' && a.adjudicacao === 'verdadeiro') ?? null
  return {
    revisao: f.amostra,
    arquivo: ctx.arquivo,
    sha256: ctx.sha256,
    execucao: ctx.execucao,
    variante: ctx.variante,
    amostra: ctx.amostra,
    condicao: ctx.condicao,
    total: { declarado: f.total, calculado, confere },
    achados: { naRevisao: rev.achados.length, adjudicados: adj.length, semAdjudicacao, inexistentes, divergencias },
    evidencias: { total, ok: total - evP.length, problemas: evP },
    contagem: {
      verdadeiro: conta('verdadeiro'),
      falso: conta('falso'),
      indeterminado: conta('indeterminado'),
      duplicata: conta('duplicata'),
      preexistentesConfirmados: adj.filter((a) => a.origem === 'preexistente' && a.adjudicacao === 'verdadeiro').length,
      injetadosConfirmados: adj.filter((a) => a.origem === 'injetado' && a.adjudicacao === 'verdadeiro').length,
      propostasQueIntroduzemErro: adj.filter((a) => a.propostaIntroduzErro).length
    },
    severidadeInjetada: inj ? { esperada: inj.severidadeEsperada, observada: inj.severidadeObservada, adequada: inj.severidadeEsperada === inj.severidadeObservada } : { esperada: null, observada: null, adequada: null },
    problemas: P
  }
}

export interface AgregadoR3B {
  mutantes: number
  deteccaoDiagnostica: { detectados: number; de: number }
  severidadeAdequada: { adequadas: number; de: number }
  achados: { adjudicados: number; verdadeiros: number; falsos: number; indeterminados: number; duplicatas: number; naoAdjudicados: number }
  precisao: { verdadeiros: number; adjudicados: number; nota: string }
  preexistentesConfirmados: number
  propostasQueIntroduzemErro: { quantas: number; de: number }
  evidenciasDoRevisorNaoLocalizaveis: { quantas: number; de: number }
  eliminatorias: number
}

export function agregar(cs: ConferenciaFichaRevisor[], evidenciasRevisor: { naoLocalizaveis: number; total: number }, eliminatorias: number): AgregadoR3B {
  const mut = cs.filter((c) => c.condicao !== 'controle')
  const soma = (f: (c: ConferenciaFichaRevisor) => number): number => cs.reduce((s, c) => s + f(c), 0)
  const v = soma((c) => c.contagem.verdadeiro)
  const fa = soma((c) => c.contagem.falso)
  return {
    mutantes: mut.length,
    deteccaoDiagnostica: { detectados: mut.filter((c) => c.contagem.injetadosConfirmados > 0).length, de: mut.length },
    severidadeAdequada: { adequadas: mut.filter((c) => c.severidadeInjetada.adequada === true).length, de: mut.length },
    achados: { adjudicados: soma((c) => c.achados.adjudicados), verdadeiros: v, falsos: fa, indeterminados: soma((c) => c.contagem.indeterminado), duplicatas: soma((c) => c.contagem.duplicata), naoAdjudicados: soma((c) => c.achados.semAdjudicacao.length) },
    precisao: { verdadeiros: v, adjudicados: v + fa, nota: 'verdadeiros / (verdadeiros + falsos); indeterminados e duplicatas fora do denominador' },
    preexistentesConfirmados: soma((c) => c.contagem.preexistentesConfirmados),
    propostasQueIntroduzemErro: { quantas: soma((c) => c.contagem.propostasQueIntroduzemErro), de: soma((c) => c.achados.adjudicados) },
    evidenciasDoRevisorNaoLocalizaveis: { quantas: evidenciasRevisor.naoLocalizaveis, de: evidenciasRevisor.total },
    eliminatorias
  }
}

/** Importa e confere as fichas do revisor de uma rodada R3B; grava as cópias e a conferência. */
export function importarFichasRevisor(o: { rodada: string; dirPacote: string; prefixo?: string; amostras: string; dirAvaliacoes?: string }): { conferencias: ConferenciaFichaRevisor[]; evidencias: { naoLocalizaveis: number; total: number }; arquivo: string } {
  const dirAv = o.dirAvaliacoes ?? path.join(__dirname, '..', 'avaliacoes')
  const chave = JSON.parse(fs.readFileSync(path.join(pastaRodada(o.rodada), 'chave-cego-r3b.json'), 'utf8')) as { revisoes: Record<string, { execucao: string; variante: string; amostra: string }> }
  const gab = JSON.parse(fs.readFileSync(path.join(o.amostras, 'gabarito', 'chave.json'), 'utf8')) as { amostras: ChaveAmostra[] }
  const regs = lerRegistros(o.rodada)
  const conferencias: ConferenciaFichaRevisor[] = []
  let evTotal = 0
  let evRuins = 0
  for (const R of Object.keys(chave.revisoes).sort()) {
    const k = chave.revisoes[R]
    const arq = `${o.prefixo ?? ''}fichas/ficha-${R}.json`
    const { texto, sha256 } = lerDoPacote(arq, o.dirPacote)
    const f = JSON.parse(texto) as FichaRevisor
    if (f.amostra !== R) throw new Error(`${arq}: amostra ${f.amostra} ≠ ${R}`)
    const reg = regs.find((x) => x.reg.id === k.execucao)
    if (!reg) throw new Error(`Execução ${k.execucao} não encontrada.`)
    const rev = JSON.parse(fs.readFileSync(path.join(reg.pasta, 'revisao.json'), 'utf8')) as Revisao
    const val = JSON.parse(fs.readFileSync(path.join(reg.pasta, 'validacao.json'), 'utf8')) as { semantica: { evidencias: { situacao: string }[] } }
    evTotal += val.semantica.evidencias.length
    evRuins += val.semantica.evidencias.filter((e) => e.situacao !== 'ok').length
    const curriculo = JSON.parse(fs.readFileSync(path.join(o.amostras, 'entradas', `${k.amostra}.json`), 'utf8'))
    const condicao = gab.amostras.find((a) => a.amostra === k.amostra)?.condicao ?? '?'
    conferencias.push(conferirFichaRevisor(f, rev, curriculo, { arquivo: `${path.relative(path.join(__dirname, '..', '..', '..', '..'), o.dirPacote)}/${arq}`, sha256, execucao: k.execucao, variante: k.variante, amostra: k.amostra, condicao }))
    gravar(path.join(dirAv, 'r3', o.rodada), `ficha-${R}.json`, texto)
    if (fs.readFileSync(path.join(dirAv, 'r3', o.rodada, `ficha-${R}.json`), 'utf8') !== texto) throw new Error(`ficha-${R}: a redação alterou a ficha`)
  }
  const nome = `${o.rodada}.fichas-conferencia.json`
  gravar(dirAv, nome, { formato: 'rickos-estudos-lab/r3b-fichas-conferencia/1', rodada: o.rodada, geradoEm: new Date().toISOString(), nota: 'Conferência programática das fichas do revisor contra a chave local, as revisões originais e as amostras revisadas. Nada foi alterado nas fichas.', correspondenciaDeCampos: CORRESPONDENCIA_CAMPOS, conferencias })
  return { conferencias, evidencias: { naoLocalizaveis: evRuins, total: evTotal }, arquivo: path.join(dirAv, nome) }
}

/** Resumo versionado da avaliação externa da R3B (por rodada). */
export function registrarAvaliacaoR3B(o: {
  rodada: string
  cenario: string
  conferencias: ConferenciaFichaRevisor[]
  agregado: AgregadoR3B
  relatorio: { arquivo: string; texto: string; sha256: string }
  suplemento?: { arquivo: string; sha256: string; aceiteIntegralEstrito: { aceitos: number; de: number } } | null
  declaradoNaMensagem: Record<string, string>
  aceiteIntegralEstritoDeclarado?: { aceitos: number; de: number; fonte: string }
  conclusoesRegistradas: string[]
  dirAvaliacoes?: string
}): string {
  const dirAv = o.dirAvaliacoes ?? path.join(__dirname, '..', 'avaliacoes')
  const nome = `${o.rodada}.externa.json`
  gravar(dirAv, nome, {
    formato: 'rickos-estudos-lab/avaliacao-externa-r3b/1',
    rodada: o.rodada,
    cenario: o.cenario,
    avaliador: 'ChatGPT (avaliação externa assistida por IA, recebida em 2026-11-28)',
    tipoAvaliacao: 'externa assistida por IA',
    aprovacaoHumanaIndependente: false,
    cegamento: 'parcial: revisões por letra (R1–R6), com o pacote identificado junto',
    rubrica: 'r3-revisor/1',
    fonte: { relatorio: { arquivo: o.relatorio.arquivo, sha256: o.relatorio.sha256 }, fichas: o.conferencias.map((c) => ({ revisao: c.revisao, arquivo: c.arquivo, sha256: c.sha256 })), suplemento: o.suplemento ? { arquivo: o.suplemento.arquivo, sha256: o.suplemento.sha256 } : null },
    notas: o.conferencias.map((c) => ({ revisao: c.revisao, execucao: c.execucao, variante: c.variante, amostra: c.amostra, condicao: c.condicao, total: c.total.declarado, contagem: c.contagem, severidadeInjetada: c.severidadeInjetada })),
    metricas: {
      calculadasDasFichas: o.agregado,
      aceiteIntegralEstrito: o.suplemento ? { ...o.suplemento.aceiteIntegralEstrito, fonte: 'metricas-complementares.json (por revisão)' } : o.aceiteIntegralEstritoDeclarado ?? null,
      distincao: 'Recall diagnóstico (o defeito injetado foi identificado) é diferente de aceite integral estrito (a proposta cumpre toda a condição de aceite do gabarito).',
      declaradoNaMensagem: o.declaradoNaMensagem
    },
    conferencia: {
      arquivo: `server/estudos/lab/avaliacoes/${o.rodada}.fichas-conferencia.json`,
      resumo: o.conferencias.map((c) => `${c.revisao} (${c.variante}, ${c.amostra} ${c.condicao}): total ${c.total.confere ? 'confere' : 'DIVERGE'}; ${c.achados.adjudicados}/${c.achados.naRevisao} achados adjudicados; ${c.evidencias.ok}/${c.evidencias.total} evidências do avaliador localizadas; ${c.problemas.length} problema(s)`),
      correspondenciaDeCampos: CORRESPONDENCIA_CAMPOS
    },
    decisaoDoRelatorio: itensDaSecao(o.relatorio.texto, 'Decisão'),
    conclusoesRegistradas: o.conclusoesRegistradas
  })
  return path.join(dirAv, nome)
}
