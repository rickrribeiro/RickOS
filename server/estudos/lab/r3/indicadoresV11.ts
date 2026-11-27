import { unidadesEmOrdem, type Curriculo } from './contrato'
import { fichaArquitetoEmBranco, type FichaArquiteto } from './rubrica'

/**
 * Indicadores do experimento V1 × V1.1 (EXECUCAO-PROXIMA-ETAPA.md do pacote da R3B).
 *
 * O laboratório só calcula APROXIMAÇÕES ESTRUTURAIS por IDs (tipo da primeira unidade que
 * referencia cada competência, pré-requisitos de workshops, campos de handoff das aulas). Elas não
 * substituem o julgamento: "conhecimento essencial novo introduzido em workshop", "pré-requisito
 * pedagógico ausente", "aula enciclopédica" e "tipo coerente" exigem leitura e ficam na ficha do
 * avaliador. A contagem de aulas é só descritiva; aumento de aulas não é melhora.
 */
const CAMPOS_HANDOFF = ['titulo', 'perguntaCentral', 'objetivos', 'conceitos', 'relacoes', 'limitesEscopo', 'exemplo', 'atividade', 'perguntaDiagnostica', 'criteriosDominio'] as const

export interface IndicadoresEstruturais {
  nota: string
  contagens: { unidades: number; aulas: number; workshops: number; diagnosticos: number; opcionais: number; competencias: number; competenciasEssenciais: number }
  competencias: { id: string; prioridade: string; primeiraUnidade: string | null; tipoDaPrimeira: string | null; primeiraAula: string | null; referenciadaPorAulaAntesDeWorkshop: boolean | null }[]
  /** Competências essenciais cuja PRIMEIRA unidade referente é um workshop (aproximação estrutural). */
  essenciaisPrimeiroEmWorkshop: string[]
  workshops: { id: string; preRequisitos: string[]; preRequisitosAula: string[]; competenciasSemAulaAnterior: string[] }[]
  /** Workshops com alguma competência que nenhuma aula ANTERIOR referencia (aproximação). */
  workshopsComCompetenciaSemAulaAnterior: string[]
  aulas: { id: string; conceitos: number; objetivos: number; criterios: number; camposHandoffVazios: string[] }[]
  handoff: { aulas: number; mapeaveis: number }
}

export function indicadoresEstruturais(c: Curriculo): IndicadoresEstruturais {
  const ord = unidadesEmOrdem(c).map((x) => x.u)
  const essenciais = new Set(c.competencias.filter((k) => k.prioridade === 'essencial').map((k) => k.id))
  const competencias = c.competencias.map((k) => {
    const i = ord.findIndex((u) => u.competencias.includes(k.id))
    const ia = ord.findIndex((u) => u.tipo === 'aula' && u.competencias.includes(k.id))
    const iw = ord.findIndex((u) => u.tipo === 'workshop' && u.competencias.includes(k.id))
    return {
      id: k.id,
      prioridade: k.prioridade,
      primeiraUnidade: i >= 0 ? ord[i].id : null,
      tipoDaPrimeira: i >= 0 ? ord[i].tipo : null,
      primeiraAula: ia >= 0 ? ord[ia].id : null,
      referenciadaPorAulaAntesDeWorkshop: iw < 0 ? null : ia >= 0 && ia < iw
    }
  })
  const workshops = ord
    .map((u, i) => ({ u, i }))
    .filter(({ u }) => u.tipo === 'workshop')
    .map(({ u, i }) => {
      const anteriores = ord.slice(0, i).filter((x) => x.tipo === 'aula')
      return {
        id: u.id,
        preRequisitos: u.preRequisitos,
        preRequisitosAula: u.preRequisitos.filter((p) => ord.find((x) => x.id === p)?.tipo === 'aula'),
        competenciasSemAulaAnterior: u.competencias.filter((k) => !anteriores.some((a) => a.competencias.includes(k)))
      }
    })
  const aulas = ord
    .filter((u) => u.tipo === 'aula')
    .map((u) => ({
      id: u.id,
      conceitos: u.conceitos.length,
      objetivos: u.objetivos.length,
      criterios: u.criteriosDominio.length,
      camposHandoffVazios: CAMPOS_HANDOFF.filter((k) => {
        const v = u[k] as unknown
        return Array.isArray(v) ? !v.length : typeof v !== 'string' || !v.trim()
      })
    }))
  return {
    nota: 'Aproximações estruturais por IDs, calculadas pelo laboratório. Não são julgamento: "conhecimento novo em workshop", "pré-requisito pedagógico ausente", "aula enciclopédica" e "tipo coerente" exigem leitura. Contagens são descritivas; mais aulas não é melhora.',
    contagens: {
      unidades: ord.length,
      aulas: ord.filter((u) => u.tipo === 'aula').length,
      workshops: ord.filter((u) => u.tipo === 'workshop').length,
      diagnosticos: ord.filter((u) => u.tipo === 'diagnostico').length,
      opcionais: ord.filter((u) => u.prioridade === 'opcional').length,
      competencias: c.competencias.length,
      competenciasEssenciais: essenciais.size
    },
    competencias,
    essenciaisPrimeiroEmWorkshop: competencias.filter((k) => essenciais.has(k.id) && k.tipoDaPrimeira === 'workshop').map((k) => k.id),
    workshops,
    workshopsComCompetenciaSemAulaAnterior: workshops.filter((w) => w.competenciasSemAulaAnterior.length).map((w) => w.id),
    aulas,
    handoff: { aulas: aulas.length, mapeaveis: aulas.filter((a) => !a.camposHandoffVazios.length).length }
  }
}

export function indicadoresEmMarkdown(i: IndicadoresEstruturais): string {
  const L: string[] = []
  L.push(`_${i.nota}_`, '')
  L.push(`- Unidades ${i.contagens.unidades} (aula ${i.contagens.aulas} · workshop ${i.contagens.workshops} · diagnóstico ${i.contagens.diagnosticos}; opcionais ${i.contagens.opcionais}); competências ${i.contagens.competencias} (essenciais ${i.contagens.competenciasEssenciais}).`)
  L.push(`- Competências essenciais cuja primeira unidade referente é workshop: ${i.essenciaisPrimeiroEmWorkshop.join(', ') || 'nenhuma'}.`)
  L.push(`- Workshops com competência que nenhuma aula anterior referencia: ${i.workshopsComCompetenciaSemAulaAnterior.length}/${i.workshops.length}${i.workshopsComCompetenciaSemAulaAnterior.length ? ` (${i.workshopsComCompetenciaSemAulaAnterior.join(', ')})` : ''}.`)
  L.push(`- Aulas com todos os campos da especificacao_aula preenchidos (handoff estrutural): ${i.handoff.mapeaveis}/${i.handoff.aulas}.`, '')
  L.push('| Competência | Prioridade | Primeira unidade (tipo) | Primeira aula | Aula antes do 1º workshop |', '|---|---|---|---|---|')
  for (const k of i.competencias) L.push(`| ${k.id} | ${k.prioridade} | ${k.primeiraUnidade ?? '—'} (${k.tipoDaPrimeira ?? '—'}) | ${k.primeiraAula ?? '—'} | ${k.referenciadaPorAulaAntesDeWorkshop == null ? '—' : k.referenciadaPorAulaAntesDeWorkshop ? 'sim' : 'não'} |`)
  L.push('', '| Workshop | Pré-requisitos | Pré-requisitos que são aula | Competências sem aula anterior |', '|---|---|---|---|')
  for (const w of i.workshops) L.push(`| ${w.id} | ${w.preRequisitos.join(', ') || '—'} | ${w.preRequisitosAula.join(', ') || '—'} | ${w.competenciasSemAulaAnterior.join(', ') || '—'} |`)
  return L.join('\n')
}

/** Ficha do experimento: rubrica original da R3A + indicadores diagnósticos a preencher pelo avaliador. */
export function fichaV11EmBranco(amostra: string, c: Curriculo, cenario = 'terraform', foco: { questao: string; resposta: string; evidencia: string }[] | null = null): FichaArquiteto & { indicadoresV11: object } {
  return {
    ...fichaArquitetoEmBranco(amostra, cenario),
    indicadoresV11: {
      nota: 'Preencha por leitura. Não trate unidade com laboratório como workshop automaticamente. Contagem de aulas é descritiva.',
      unidades: unidadesEmOrdem(c).map(({ u }) => ({ id: u.id, tipoDeclarado: u.tipo, papel: null as 'ensino-novo' | 'ensino-retomado' | 'aplicacao' | 'diagnostico' | null, tipoCoerente: null as 'coerente' | 'incoerente' | 'incerto' | null, evidencia: '' })),
      rastreio: [] as { conceitoOuCompetencia: string; primeiraUnidadeDeEnsino: string | null; dependencia: string; aplicacao: string | null; criterioDeDominio: string }[],
      conhecimentosExigidosPorWorkshopSemUnidadeAnterior: [] as { workshop: string; conhecimento: string; evidencia: string }[],
      aulasEnciclopedicas: [] as { aula: string; evidencia: string }[],
      redundancias: [] as { unidades: string[]; evidencia: string }[],
      lacunas: [] as { descricao: string; evidencia: string }[],
      handoff: { aulas: [] as { aula: string; geravelSemInventarRecorte: boolean | null; observacao: string }[] },
      metricas: {
        conceitosEssenciaisIntroduzidosSoEmWorkshop: null as number | null,
        proporcaoWorkshopsComPreRequisitoPedagogicoAusente: null as string | null,
        coberturaSuficientePorAncora: null as string | null,
        criteriosVerificaveis: null as string | null,
        taxaHandoff: null as string | null,
        errosFuncionais: null as number | null
      },
      ...(cenario === 'terraform' ? { nuvemEEcossistema: { suficiente: null as boolean | null, observacao: 'avaliar separadamente; não declarar melhora se continuar insuficiente' } } : {}),
      ...(foco ? { focoDoCenario: foco } : {})
    }
  }
}
