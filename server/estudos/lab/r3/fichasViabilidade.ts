import fs from 'fs'
import path from 'path'
import { gravar } from '../registro'
import { unidadesEmOrdem, type Curriculo } from './contrato'
import { curriculoDaExecucao, itensDaSecao, META_R3 } from './fichas'
import { conferirFichaV11, DIVERGENCIAS_FORMATO_V11, type ConferenciaV11, type FichaV11 } from './fichasV11'
import { FOCO_VIABILIDADE } from './exportarViabilidade'
import { DIR_PACOTE_VIABILIDADE, lerDoPacote } from './pacote'

/**
 * Fichas externas da bateria de viabilidade (Architect V1.1, um currículo por cenário). Reaproveita a
 * conferência da rubrica + indicadores V11 e acrescenta: questões de foco (as mesmas, na mesma ordem,
 * das enviadas; resposta preenchida; evidência "Uxx: trecho" literal na unidade citada) e o total do
 * cabeçalho do relatório integral. Nada é corrigido nas fichas.
 */
const folhas = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(folhas) : v && typeof v === 'object' ? Object.values(v).flatMap(folhas) : [])

export interface ConferenciaViabilidade extends ConferenciaV11 {
  cenario: string
  foco: { questoesIguais: boolean; respondidas: number; total: number; evidencias: { ok: number; total: number; naoEncontradas: string[] } }
  totalNoRelatorio: number | null
}

type FichaViab = FichaV11 & { indicadoresV11: FichaV11['indicadoresV11'] & { focoDoCenario?: { questao: string; resposta: string; evidencia: string }[] } }

export function conferirFichaViabilidade(f: FichaViab, c: Curriculo, ctx: { arquivo: string; sha256: string; execucao: string; cenario: string }, relatorio: string): ConferenciaViabilidade {
  const base = conferirFichaV11(f, c, ctx)
  const P = [...base.problemas]
  const foco = f.indicadoresV11.focoDoCenario ?? []
  const esperadas = FOCO_VIABILIDADE[ctx.cenario]?.questoes ?? []
  const questoesIguais = JSON.stringify(foco.map((q) => q.questao)) === JSON.stringify(esperadas)
  if (!questoesIguais) P.push('focoDoCenario: questões diferentes das enviadas (ordem ou texto)')
  const porId = new Map(unidadesEmOrdem(c).map((x) => [x.u.id, x.u]))
  const nao: string[] = []
  for (const q of foco) {
    const m = q.evidencia.match(/^(U\d+):\s*([\s\S]+)$/)
    const ok = m ? folhas(porId.get(m[1])).some((t) => t.includes(m[2].trim())) : folhas(c).some((t) => t.includes(q.evidencia))
    if (!ok) nao.push(q.evidencia.slice(0, 80))
  }
  if (nao.length) P.push(`focoDoCenario: ${nao.length} evidência(s) não encontradas`)
  const respondidas = foco.filter((q) => q.resposta.trim()).length
  if (respondidas < foco.length) P.push('focoDoCenario: questão sem resposta')
  // Cabeçalho "## A — <título> — 86.5/100"
  const mh = relatorio.match(new RegExp(`^## ${f.amostra} — .* — ([\\d.]+)/100$`, 'm'))
  const totalNoRelatorio = mh ? Number(mh[1]) : null
  if (totalNoRelatorio !== f.total) P.push(`total no relatório ${totalNoRelatorio} × ficha ${f.total}`)
  return { ...base, cenario: ctx.cenario, foco: { questoesIguais, respondidas, total: foco.length, evidencias: { ok: foco.length - nao.length, total: foco.length, naoEncontradas: nao } }, totalNoRelatorio, problemas: P }
}

export function lerChaveViabilidade(dirRodada: string): Record<string, { execucao: string; variante: string; cenario: string }> {
  return (JSON.parse(fs.readFileSync(path.join(dirRodada, 'chave-cego-viabilidade.json'), 'utf8')) as { amostras: Record<string, { execucao: string; variante: string; cenario: string }> }).amostras
}

export function importarFichasViabilidade(rodada: string, dirRodada: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): { conferencias: ConferenciaViabilidade[]; arquivo: string } {
  const chave = lerChaveViabilidade(dirRodada)
  const rel = lerDoPacote('avaliacao-viabilidade.md', DIR_PACOTE_VIABILIDADE).texto
  const conferencias: ConferenciaViabilidade[] = []
  for (const letra of Object.keys(chave).sort()) {
    const arq = `fichas/ficha-${letra}.json`
    const { texto, sha256 } = lerDoPacote(arq, DIR_PACOTE_VIABILIDADE)
    const f = JSON.parse(texto) as FichaViab
    if (f.amostra !== letra) throw new Error(`${arq}: amostra ${f.amostra} ≠ ${letra}`)
    const k = chave[letra]
    const c = JSON.parse(curriculoDaExecucao(rodada, k.execucao).texto) as Curriculo
    conferencias.push(conferirFichaViabilidade(f, c, { arquivo: `server/estudos/lab/r3/pacote-viabilidade-integracao/${arq}`, sha256, execucao: k.execucao, cenario: k.cenario }, rel))
    gravar(path.join(dirAvaliacoes, 'r3', rodada), `ficha-${letra}.json`, texto)
    if (fs.readFileSync(path.join(dirAvaliacoes, 'r3', rodada, `ficha-${letra}.json`), 'utf8') !== texto) throw new Error(`ficha-${letra}: a redação alterou a ficha`)
  }
  const nome = `${rodada}.fichas-conferencia.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/r3-viabilidade-fichas-conferencia/1',
    rodada,
    geradoEm: new Date().toISOString(),
    nota: 'Conferência programática das fichas externas (rubrica da R3A + indicadores V11 + questões de foco) contra o contrato local e os currículos originais. Nada foi corrigido nas fichas.',
    divergenciasDeFormato: [
      ...DIVERGENCIAS_FORMATO_V11,
      'metricas.criteriosVerificaveis: nesta bateria é uma contagem de critérios observáveis no desenho (28, 12, 41), não uma proporção como no V1 × V1.1 (nota da avaliação).',
      'Escopo curto: a âncora do cenário é um parágrafo; a matriz tem uma linha com o parágrafo integral, aceita como a âncora (o modelo em branco exportado tinha a matriz vazia).'
    ],
    conferencias
  })
  return { conferencias, arquivo: path.join(dirAvaliacoes, nome) }
}

export function registrarAvaliacaoViabilidade(rodada: string, conferencias: ConferenciaViabilidade[], extras: { declaradoNaMensagem: Record<string, number>; conclusoes: string[] }, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): string {
  const rel = lerDoPacote('avaliacao-viabilidade.md', DIR_PACOTE_VIABILIDADE)
  const fichas = Object.fromEntries(conferencias.map((c) => [c.amostra, JSON.parse(lerDoPacote(`fichas/ficha-${c.amostra}.json`, DIR_PACOTE_VIABILIDADE).texto) as FichaViab]))
  const div = Object.entries(extras.declaradoNaMensagem).filter(([k, v]) => conferencias.find((c) => c.amostra === k)?.rubrica.total.declarado !== v)
  const nome = `${rodada}.externa.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/avaliacao-externa-r3-viabilidade/1',
    rodada,
    avaliador: 'ChatGPT (avaliação externa assistida por IA, recebida em 2026-11-28)',
    tipoAvaliacao: 'externa assistida por IA',
    aprovacaoHumanaIndependente: false,
    cegamento: 'parcial: identidades dedutíveis do relato (declarado no relatório)',
    rubrica: 'r3-arquiteto/1 + indicadores V11 + questões de foco',
    meta: META_R3,
    fonte: { avaliacaoIntegral: { arquivo: 'server/estudos/lab/r3/pacote-viabilidade-integracao/avaliacao-viabilidade.md', sha256: rel.sha256 }, fichas: conferencias.map((c) => ({ amostra: c.amostra, arquivo: c.rubrica.arquivo, sha256: c.rubrica.sha256, copia: `server/estudos/lab/avaliacoes/r3/${rodada}/ficha-${c.amostra}.json` })) },
    resultados: conferencias.map((c) => ({
      amostra: c.amostra,
      cenario: c.cenario,
      execucao: c.rubrica.execucao,
      total: c.rubrica.total.declarado,
      criterios: c.rubrica.notas,
      situacao: fichas[c.amostra].decisao.aprovada ? `atinge a meta pedagógica preliminar (${META_R3}); não é aprovação humana nem prontidão para produção` : `abaixo da meta pedagógica preliminar (${META_R3})`,
      motivo: fichas[c.amostra].decisao.motivo,
      eliminatorias: fichas[c.amostra].decisao.eliminatorias,
      ancorasSuficientes: `${c.rubrica.matriz.porStatus.suficiente ?? 0}/${c.rubrica.matriz.itens}`,
      indicadoresV11: { ...c.metricas.declaradas, handoffEstrito: `${c.handoff.porStatus.suficiente ?? 0}/${c.handoff.aulasNaFicha}`, aulasEnciclopedicas: c.aulasEnciclopedicas.ids, papeis: c.unidades.porPapel, coerenciaDoTipo: c.unidades.porCoerencia },
      focoDoCenario: fichas[c.amostra].indicadoresV11.focoDoCenario
    })),
    conferencia: { arquivo: `server/estudos/lab/avaliacoes/${rodada}.fichas-conferencia.json`, problemas: conferencias.reduce((n, c) => n + c.problemas.length, 0), totaisDaMensagem: div.length ? `DIVERGEM: ${div.map(([k, v]) => `${k} ${v}`).join(', ')}` : 'conferem com as fichas' },
    conclusoesRegistradas: extras.conclusoes,
    decisaoDoRelatorio: itensDaSecao(rel.texto, 'Decisão')
  })
  return path.join(dirAvaliacoes, nome)
}
