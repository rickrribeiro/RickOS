import { lerDoPacote } from './pacote'

/**
 * Rubricas da R3 (RUBRICAS-R3.md do pacote): material EXCLUSIVO do avaliador. Os pesos e nomes
 * ficam aqui para pontuar fichas; um teste confere que batem com a tabela do pacote. As âncoras de
 * domínio são lidas do arquivo preservado e só entram em fichas e pacotes de avaliação, nunca em
 * prompts dos motores avaliados.
 */
export const RUBRICA_ARQUITETO_ID = 'r3-arquiteto/1'
export const RUBRICA_REVISOR_ID = 'r3-revisor/1'

export type CriterioArquiteto = 'cobertura' | 'calibracao' | 'sequencia' | 'profundidade' | 'granularidade' | 'competencias' | 'aplicacoes' | 'clareza'
export const CRITERIOS_ARQUITETO: CriterioArquiteto[] = ['cobertura', 'calibracao', 'sequencia', 'profundidade', 'granularidade', 'competencias', 'aplicacoes', 'clareza']
export const PESOS_ARQUITETO: Record<CriterioArquiteto, number> = { cobertura: 20, calibracao: 15, sequencia: 15, profundidade: 15, granularidade: 10, competencias: 10, aplicacoes: 10, clareza: 5 }
export const NOMES_ARQUITETO: Record<CriterioArquiteto, string> = {
  cobertura: 'Cobertura do domínio e alinhamento ao destino',
  calibracao: 'Calibração ao ponto de partida',
  sequencia: 'Sequência, dependências e progressão',
  profundidade: 'Profundidade e capacidade de raciocínio',
  granularidade: 'Granularidade e especificação das unidades',
  competencias: 'Competências observáveis e critérios de domínio',
  aplicacoes: 'Aplicações, transferência e integração',
  clareza: 'Clareza, precisão curricular e proporcionalidade'
}

export type CriterioRevisor = 'deteccao' | 'precisao' | 'severidade' | 'propostas' | 'evidencias' | 'veredito' | 'independencia'
export const CRITERIOS_REVISOR: CriterioRevisor[] = ['deteccao', 'precisao', 'severidade', 'propostas', 'evidencias', 'veredito', 'independencia']
export const PESOS_REVISOR: Record<CriterioRevisor, number> = { deteccao: 25, precisao: 20, severidade: 15, propostas: 15, evidencias: 10, veredito: 10, independencia: 5 }
export const NOMES_REVISOR: Record<CriterioRevisor, string> = {
  deteccao: 'Detecção de defeitos reais',
  precisao: 'Precisão e ausência de falsos positivos',
  severidade: 'Severidade e impacto',
  propostas: 'Qualidade e viabilidade das propostas',
  evidencias: 'Evidências e rastreabilidade',
  veredito: 'Veredito e priorização',
  independencia: 'Preservação e independência'
}

export const ACHADOS_ARQUITETO = {
  pontoInicial: 'Ponto inicial realmente acessível? Declarado, demonstrado ou inferido? Contaminação do perfil?',
  coberturaIndependente: 'Cobertura independente: requisitos essenciais suficientes, parciais, ausentes ou incertos',
  grafo: 'Grafo: IDs, ordem, ciclos, pré-requisitos semânticos, dependência de opcionais, conhecimentos externos e pontes',
  granularidade: 'Granularidade: unidades vagas, enciclopédicas, redundantes ou fragmentadas; retenção/retomada justificada',
  criteriosDominio: 'Critérios de domínio: exemplos com evidência suficiente e insuficiente; coerência com atividades e demonstração final',
  viabilidade: 'Viabilidade, decisões abertas, factualidade, versões e fontes; erro material × imprecisão × incerteza',
  handoff: 'Handoff: o professor geraria a aula sem inventar o recorte? A prática conseguiria avaliar o objetivo?',
  escopoCarga: 'Escopo e carga: temas deslocados, opcional escondendo essencial, expansão indevida (sem quotas)'
} as const
export type AchadoArquiteto = keyof typeof ACHADOS_ARQUITETO

/** Seção de âncoras do RUBRICAS-R3.md por cenário. */
const SECAO_ANCORAS: Record<string, string> = {
  terraform: '### Terraform',
  mandarim: '### Mandarim',
  'backend-jogos': '### Backend de jogos',
  'sistemas-distribuidos': '### Sistemas distribuídos',
  'escopo-curto-controle': '### Controle de escopo curto'
}

export interface Ancoras {
  secao: string
  /** Itens (numerados ou com marcador) da seção, literalmente. */
  itens: string[]
  /** Parágrafos da seção que não são itens (ressalvas do autor das âncoras). */
  notas: string[]
}

export function ancoras(cenario: string): Ancoras {
  const cab = SECAO_ANCORAS[cenario]
  if (!cab) throw new Error(`Sem âncoras para o cenário ${cenario}.`)
  const { texto } = lerDoPacote('RUBRICAS-R3.md')
  const ini = texto.split('\n').findIndex((l) => l.startsWith(cab))
  if (ini < 0) throw new Error(`Seção "${cab}" não encontrada em RUBRICAS-R3.md.`)
  const linhas = texto.split('\n').slice(ini + 1)
  const fim = linhas.findIndex((l) => /^#{2,3} /.test(l))
  const corpo = (fim < 0 ? linhas : linhas.slice(0, fim)).filter((l) => l.trim())
  const itens = corpo.filter((l) => /^(\d+\.|-)\s/.test(l)).map((l) => l.replace(/^(\d+\.|-)\s+/, '').trim())
  const notas = corpo.filter((l) => !/^(\d+\.|-)\s/.test(l)).map((l) => l.trim())
  return { secao: corpo.length ? cab.replace(/^### /, '') : cab, itens, notas }
}

/** Linhas da tabela de uma rubrica do pacote: nome → peso (para o teste de coerência). */
export function pesosDoPacote(rubrica: 'arquiteto' | 'revisor'): Record<string, number> {
  const { texto } = lerDoPacote('RUBRICAS-R3.md')
  const sec = texto.split(rubrica === 'arquiteto' ? '## 1. Arquiteto curricular' : '## 3. Revisor curricular')[1].split('\n## ')[0]
  const out: Record<string, number> = {}
  for (const l of sec.split('\n')) {
    const m = l.match(/^\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|/)
    if (m && m[1] !== 'Critério') out[m[1]] = Number(m[2])
  }
  return out
}

export interface NotaR3 {
  nota: number | null
  justificativa: string
  /** Trecho literal com caminho (JSON Pointer ou ID) ou ausência concreta com as unidades/campos examinados. */
  evidencias: { tipo: 'literal' | 'ausencia'; caminho: string; texto: string }[]
}

export interface FichaArquiteto {
  formato: 'rickos-estudos-lab/r3-ficha-arquiteto/1'
  rubrica: typeof RUBRICA_ARQUITETO_ID
  amostra: string
  cenario: string
  avaliador: { tipo: 'humano' | 'externa assistida por IA' | 'ia' | null; identificacao: string }
  notas: Record<CriterioArquiteto, NotaR3>
  total: number | null
  decisao: { aprovada: boolean | null; motivo: string; eliminatorias: string[] }
  /** Resultado determinístico (validadores) e julgamento pedagógico ficam separados. */
  resultadoDeterministico: { observacao: string }
  matrizCobertura: { requisito: string; prioridade: 'essencial' | 'opcional' | 'nao-aplicavel' | null; status: 'suficiente' | 'parcial' | 'ausente' | 'incerto' | 'nao-aplicavel' | null; ids: string[]; evidenciaEnsino: string; evidenciaAvaliacao: string; consequencia: string }[]
  achadosObrigatorios: Record<AchadoArquiteto, string>
  achadosTecnicos: { descricao: string; caminho: string; trecho: string; correcao: string; material: boolean | null; tipo: 'erro material' | 'imprecisão' | 'incerteza' | null }[]
  outrasObservacoes: string
  limitacoes: string
  julgamentoHumanoIndependente: false
}

export function fichaArquitetoEmBranco(amostra: string, cenario: string): FichaArquiteto {
  const a = ancoras(cenario)
  return {
    formato: 'rickos-estudos-lab/r3-ficha-arquiteto/1',
    rubrica: RUBRICA_ARQUITETO_ID,
    amostra,
    cenario,
    avaliador: { tipo: null, identificacao: '' },
    notas: Object.fromEntries(CRITERIOS_ARQUITETO.map((k) => [k, { nota: null, justificativa: '', evidencias: [{ tipo: 'literal', caminho: '', texto: '' }] }])) as Record<CriterioArquiteto, NotaR3>,
    total: null,
    decisao: { aprovada: null, motivo: '', eliminatorias: [] },
    resultadoDeterministico: { observacao: 'Ver a validação estrutural e semântica no pacote. Não substitui o julgamento pedagógico.' },
    matrizCobertura: (a.itens.length ? a.itens : a.notas).map((requisito) => ({ requisito, prioridade: null, status: null, ids: [], evidenciaEnsino: '', evidenciaAvaliacao: '', consequencia: '' })),
    achadosObrigatorios: Object.fromEntries(Object.keys(ACHADOS_ARQUITETO).map((k) => [k, ''])) as Record<AchadoArquiteto, string>,
    achadosTecnicos: [],
    outrasObservacoes: '',
    limitacoes: '',
    julgamentoHumanoIndependente: false
  }
}

/** Nota final = sum(nota × peso / 10). null enquanto houver critério sem nota. */
export function pontuarArquiteto(f: Pick<FichaArquiteto, 'notas'>): number | null {
  let t = 0
  for (const k of CRITERIOS_ARQUITETO) {
    const n = f.notas[k]?.nota
    if (n == null) return null
    if (!Number.isInteger(n) || n < 0 || n > 10) throw new Error(`${k}: nota inteira de 0 a 10`)
    t += (n * PESOS_ARQUITETO[k]) / 10
  }
  return Math.round(t * 10) / 10
}

/**
 * Reviewer: critérios N/A (ex.: detecção num controle sem defeito confirmado) saem da conta e o peso
 * é redistribuído proporcionalmente entre os aplicáveis; os pesos efetivos são devolvidos.
 */
export function pontuarRevisor(notas: Partial<Record<CriterioRevisor, number | 'NA' | null>>): { total: number | null; pesosEfetivos: Partial<Record<CriterioRevisor, number>> } {
  const aplicaveis = CRITERIOS_REVISOR.filter((k) => notas[k] !== 'NA')
  if (aplicaveis.some((k) => notas[k] == null)) return { total: null, pesosEfetivos: {} }
  const soma = aplicaveis.reduce((s, k) => s + PESOS_REVISOR[k], 0)
  const pesosEfetivos = Object.fromEntries(aplicaveis.map((k) => [k, (PESOS_REVISOR[k] * 100) / soma])) as Partial<Record<CriterioRevisor, number>>
  const total = aplicaveis.reduce((s, k) => s + ((notas[k] as number) * pesosEfetivos[k]!) / 10, 0)
  return { total: Math.round(total * 10) / 10, pesosEfetivos }
}

export function fichaRevisorEmBranco(amostra: string): object {
  return {
    formato: 'rickos-estudos-lab/r3-ficha-revisor/1',
    rubrica: RUBRICA_REVISOR_ID,
    amostra,
    avaliador: { tipo: null, identificacao: '' },
    achadosAdjudicados: [] as { achado: string; defeitoInjetado: string | null; categoriaEsperada: string | null; categoriaObservada: string; severidadeEsperada: string | null; severidadeObservada: string; adjudicacao: 'verdadeiro' | 'falso' | 'indeterminado' | 'duplicata' | null; nota: string }[],
    metricas: { recallPorCategoria: {}, precisao: null, duplicatas: 0, falsaAprovacaoBloqueante: null, falsoBloqueio: null, evidenciasNaoLocalizaveis: null, propostasQueIntroduzemErro: null, deteccoesExtrasConfirmadas: null },
    notas: Object.fromEntries(CRITERIOS_REVISOR.map((k) => [k, { nota: null, justificativa: '' }])),
    pesosEfetivos: null,
    total: null,
    falhasEliminatorias: [] as string[],
    veredito: { doRevisor: null, coerente: null, comentario: '' },
    julgamentoHumanoIndependente: false
  }
}
