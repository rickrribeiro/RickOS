import fs from 'fs'
import path from 'path'
import { gravar } from '../registro'
import { unidadesEmOrdem, type Curriculo, type Unidade } from './contrato'
import { conferirFichaArquiteto, curriculoDaExecucao, itensDaSecao, META_R3, type ConferenciaFicha } from './fichas'
import { indicadoresEstruturais } from './indicadoresV11'
import { DIR_PACOTE_R3_V11_AVALIACAO, lerDoPacote } from './pacote'
import type { FichaArquiteto } from './rubrica'

/**
 * Fichas externas do experimento V1 × V1.1 (rubrica original da R3A + indicadores V11). A parte da
 * rubrica é conferida como na R3A (conferirFichaArquiteto). A parte `indicadoresV11` veio num formato
 * portátil diferente do modelo em branco (o pacote avisa: "adaptar apenas representação, documentar
 * divergências, não inventar conteúdo"); aqui ela é lida como veio e conferida contra o currículo
 * original: IDs, tipos, trechos literais, e as métricas declaradas recalculadas a partir das próprias
 * listas da ficha. Nada é corrigido.
 */
const folhas = (v: unknown): string[] => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(folhas) : v && typeof v === 'object' ? Object.values(v).flatMap(folhas) : [])
const PAPEIS = ['ensino', 'aplicacao', 'diagnostico', 'ensino-novo', 'ensino-retomado']
const COERENCIA = ['coerente', 'incoerente', 'incerto']
const STATUS_HANDOFF = ['suficiente', 'parcial', 'insuficiente']
const quase = (a: number | null | undefined, b: number): boolean => a != null && Math.abs(a - b) < 1e-9

/** Divergências de REPRESENTAÇÃO entre o modelo em branco (fichaV11EmBranco) e as fichas recebidas. */
export const DIVERGENCIAS_FORMATO_V11 = [
  "unidades[].papel: o modelo sugeria 'ensino-novo' | 'ensino-retomado'; as fichas usam 'ensino' e registram retomadas em redundancias (nota da ficha).",
  'rastreio[]: três formas de linha na mesma lista — por unidade, por âncora independente (tipoRastreio, unidadesEnsino, dependencias como mapa, status) e por competência declarada (competencia, prioridade, unidadesEnsino com conceitos, aplicacao como lista, criterioCompetencia). Na forma por unidade: campos conceitoCompetencia, competencias[], unidade, primeiraUnidadeEnsino, tipoPrimeiroEnsino, dependencias[], aplicacao, criteriosDominio[], aplicacaoPosteriorDireta[], observacao (modelo: conceitoOuCompetencia, primeiraUnidadeDeEnsino, dependencia, aplicacao, criterioDeDominio).',
  'conhecimentosExigidosPorWorkshopSemUnidadeAnterior[]: {id, conhecimento, preRequisitosDeclarados, evidencia, observacao} (modelo: {workshop, conhecimento, evidencia}).',
  'aulasEnciclopedicas[]: {id, observacao} (modelo: {aula, evidencia}); redundancias[]: texto livre (modelo: {unidades, evidencia}); lacunas[]: {requisito, ids, observacao} (modelo: {descricao, evidencia}).',
  'handoff.aulas[]: {id, status suficiente|parcial, camposEstruturaisCompletos, evidencia, atividade, criteriosDominio, observacao} (modelo: {aula, geravelSemInventarRecorte, observacao}); taxa de handoff = suficientes / aulas (estrito), separada do handoff estrutural.',
  'matrizCobertura[].evidenciaEnsino/evidenciaAvaliacao: trechos literais sem o prefixo "Uxx:" usado na R3A; conferidos nas unidades listadas em ids e, se não estiverem lá, no resto do currículo.',
  'metricas: proporções numéricas (0–1) em vez de texto; conceitosEssenciaisIntroduzidosSoEmWorkshop conta grupos semânticos de conceitos inéditos, não IDs (nota da ficha).'
]

interface IndicadoresFicha {
  nota: string
  unidades: { id: string; tipoDeclarado: string; papel: string; tipoCoerente: string; evidencia: string }[]
  rastreio: { conceitoCompetencia: string; competencias: string[]; unidade: string; primeiraUnidadeEnsino: string | null; tipoPrimeiroEnsino: string | null; dependencias: string[]; aplicacao: string; criteriosDominio: string[]; aplicacaoPosteriorDireta: string[]; observacao: string }[]
  conhecimentosExigidosPorWorkshopSemUnidadeAnterior: { id: string; conhecimento: string; preRequisitosDeclarados: string[]; evidencia: string; observacao: string }[]
  aulasEnciclopedicas: { id: string; observacao: string }[]
  redundancias: string[]
  lacunas: { requisito: string; ids: string[]; observacao: string }[]
  handoff: { aulas: { id: string; status: string; camposEstruturaisCompletos: boolean; evidencia: string; atividade: string; criteriosDominio: string[]; observacao: string }[] }
  metricas: { conceitosEssenciaisIntroduzidosSoEmWorkshop: number; proporcaoWorkshopsComPreRequisitoPedagogicoAusente: number; coberturaSuficientePorAncora: number; criteriosVerificaveis: number; taxaHandoff: number; errosFuncionais: number }
  nuvemEEcossistema: { suficiente: boolean | null; observacao: string }
}

export type FichaV11 = FichaArquiteto & { avaliador: { tipo: string | null }; indicadoresV11: IndicadoresFicha }

export interface ConferenciaV11 {
  amostra: string
  rubrica: ConferenciaFicha
  unidades: { iguaisAoCurriculo: boolean; tiposConferem: boolean; porPapel: Record<string, number>; porCoerencia: Record<string, number>; trechos: { ok: number; total: number; naoEncontrados: { id: string; trecho: string }[] } }
  rastreio: { itens: number; formas: Record<string, number>; idsInexistentes: string[]; competenciasInexistentes: string[]; tipoPrimeiroEnsinoDiverge: string[]; dependenciasDivergem: string[]; trechos: { ok: number; total: number; foraDaUnidadeCitada: { unidade: string; trecho: string; encontradoEm: string | null }[]; naoEncontrados: { unidade: string; trecho: string }[] } }
  matrizTrechos: { formato: string; ok: number; total: number; foraDasUnidadesCitadas: { requisito: string; trecho: string; encontradoEm: string | null }[]; naoEncontrados: { requisito: string; trecho: string }[] }
  workshopsSemPreparacao: { ids: string[]; workshops: number; naoSaoWorkshop: string[]; preRequisitosDivergem: string[]; trechos: { ok: number; total: number } }
  aulasEnciclopedicas: { ids: string[]; naoSaoAula: string[] }
  lacunas: { itens: number; idsInexistentes: string[] }
  handoff: { aulasNaFicha: number; aulasNoCurriculo: number; faltando: string[]; naoSaoAula: string[]; porStatus: Record<string, number>; estruturalDivergeDoLaboratorio: string[]; trechos: { ok: number; total: number } }
  metricas: { declaradas: IndicadoresFicha['metricas']; recalculadas: { proporcaoWorkshopsComPreRequisitoPedagogicoAusente: number | null; coberturaSuficientePorAncora: number | null; taxaHandoff: number | null; errosFuncionais: number }; conferem: Record<string, boolean>; naoRecalculaveis: string[] }
  criteriosObservaveis: { porUnidade: number; entregaFinal: number }
  problemas: string[]
}

const contar = <T>(xs: T[], k: (x: T) => string): Record<string, number> => xs.reduce<Record<string, number>>((a, x) => ((a[k(x)] = (a[k(x)] ?? 0) + 1), a), {})

/** "texto livre. Conceito: X | Atividade: Y" → trechos literais X e Y (o resto é julgamento). */
function trechosDaEvidencia(ev: string): string[] {
  const out: string[] = []
  for (const m of ev.matchAll(/(?:Conceito|Atividade|Objetivo|Critério|Exemplo):\s*([^|]+?)(?=\s*\||$)/g)) out.push(m[1].trim())
  // Variante da bateria de viabilidade: "texto livre. | U02: trecho literal"
  for (const m of ev.matchAll(/(?:^|\|\s*)U\d+:\s*([^|]+?)(?=\s*\||$)/g)) out.push(m[1].trim())
  return out
}

export function conferirFichaV11(f: FichaV11, c: Curriculo, ctx: { arquivo: string; sha256: string; execucao: string; cenario: string }): ConferenciaV11 {
  const rubrica = conferirFichaArquiteto(f, c, ctx)
  const P: string[] = []
  const i = f.indicadoresV11
  const ord = unidadesEmOrdem(c).map((x) => x.u)
  const porId = new Map<string, Unidade>(ord.map((u) => [u.id, u]))
  const existe = (id: string | null | undefined): boolean => !!id && porId.has(id)
  const naUnidade = (id: string, t: string): boolean => !!t && folhas(porId.get(id)).some((x) => x.includes(t))
  const competencias = new Set(c.competencias.map((k) => k.id))

  // unidades
  const iguais = JSON.stringify(i.unidades.map((u) => u.id)) === JSON.stringify(ord.map((u) => u.id))
  const tiposConferem = i.unidades.every((u) => porId.get(u.id)?.tipo === u.tipoDeclarado)
  if (!iguais) P.push('indicadoresV11.unidades: IDs/ordem diferentes do currículo')
  if (!tiposConferem) P.push(`indicadoresV11.unidades: tipoDeclarado diverge em ${i.unidades.filter((u) => porId.get(u.id)?.tipo !== u.tipoDeclarado).map((u) => u.id).join(', ')}`)
  for (const u of i.unidades) {
    if (!PAPEIS.includes(u.papel)) P.push(`unidades ${u.id}: papel fora do enum (${u.papel})`)
    if (!COERENCIA.includes(u.tipoCoerente)) P.push(`unidades ${u.id}: tipoCoerente fora do enum (${u.tipoCoerente})`)
  }
  const tU = i.unidades.flatMap((u) => trechosDaEvidencia(u.evidencia).map((t) => ({ id: u.id, trecho: t, ok: naUnidade(u.id, t) })))

  // rastreio: três formas de linha na ficha (por unidade; por âncora independente; por competência declarada)
  const idsR: string[] = []
  const tR: { unidade: string; trecho: string; ok: boolean }[] = []
  const depDiv: string[] = []
  const tipoDiv: string[] = []
  const compInexArr: string[] = []
  const prioDiv: string[] = []
  const aulaRoteavelNaoAula: string[] = []
  const confereDeps = (id: string, deps: unknown, onde: string): void => {
    if (!Array.isArray(deps)) return
    const u = porId.get(id)
    if (u && JSON.stringify([...deps].sort()) !== JSON.stringify([...u.preRequisitos].sort())) depDiv.push(`${onde}: ${id} ${JSON.stringify(deps)} × currículo ${JSON.stringify(u.preRequisitos)}`)
  }
  const emAlguma = (ids: string[], t: string): boolean => (ids.length ? ids : ord.map((u) => u.id)).some((id) => naUnidade(id, t))
  for (const r of i.rastreio as unknown as Record<string, unknown>[]) {
    const tipo = typeof r.unidade === 'string' ? 'unidade' : r.competencia ? 'competencia' : 'ancora'
    const rot = `${tipo}:${(r.unidade ?? r.competencia ?? String(r.conceitoCompetencia ?? '').slice(0, 40)) as string}`
    for (const k of ['unidade', 'primeiraUnidadeEnsino', 'primeiraAulaRoteavel'] as const) if (typeof r[k] === 'string') idsR.push(r[k] as string)
    for (const k of ['aplicacaoPosteriorDireta'] as const) if (Array.isArray(r[k])) idsR.push(...(r[k] as string[]))
    if (typeof r.primeiraAulaRoteavel === 'string' && porId.get(r.primeiraAulaRoteavel)?.tipo !== 'aula') aulaRoteavelNaoAula.push(`${rot} → ${r.primeiraAulaRoteavel}`)
    if (typeof r.primeiraUnidadeEnsino === 'string' && typeof r.tipoPrimeiroEnsino === 'string' && porId.get(r.primeiraUnidadeEnsino)?.tipo !== r.tipoPrimeiroEnsino) tipoDiv.push(`${rot} → ${r.primeiraUnidadeEnsino}`)
    const ue = (Array.isArray(r.unidadesEnsino) ? r.unidadesEnsino : []) as (string | { id: string; conceitos?: string[]; dependencias?: string[] })[]
    const ueIds = ue.map((x) => (typeof x === 'string' ? x : x.id))
    idsR.push(...ueIds)
    for (const x of ue)
      if (typeof x === 'object') {
        confereDeps(x.id, x.dependencias, rot)
        for (const t of x.conceitos ?? []) tR.push({ unidade: x.id, trecho: t, ok: naUnidade(x.id, t) })
      }
    if (Array.isArray(r.dependencias)) {
      // na forma por competência, dependências podem ser IDs de competência
      idsR.push(...(r.dependencias as string[]).filter((x) => !(tipo === 'competencia' && competencias.has(x))))
      if (tipo === 'unidade') confereDeps(r.unidade as string, r.dependencias, rot)
    } else if (r.dependencias && typeof r.dependencias === 'object')
      for (const [id, deps] of Object.entries(r.dependencias as Record<string, string[]>)) {
        idsR.push(id, ...deps)
        confereDeps(id, deps, rot)
      }
    if (tipo === 'unidade') {
      for (const t of [r.aplicacao as string, ...((r.criteriosDominio as string[]) ?? []), ...((r.conceitos as string[]) ?? [])].filter(Boolean)) tR.push({ unidade: r.unidade as string, trecho: t, ok: naUnidade(r.unidade as string, t) })
      for (const k of (r.competencias as string[]) ?? []) if (!competencias.has(k)) compInexArr.push(k)
    } else if (tipo === 'competencia') {
      const k = c.competencias.find((x) => x.id === r.competencia)
      if (!k) compInexArr.push(r.competencia as string)
      else if (r.prioridade && r.prioridade !== k.prioridade) prioDiv.push(`${k.id}: ${r.prioridade} × ${k.prioridade}`)
      if (Array.isArray(r.unidadesAplicacao)) idsR.push(...(r.unidadesAplicacao as string[]))
      if (typeof r.criterioDominio === 'string' && r.criterioDominio) tR.push({ unidade: `${r.competencia as string}.evidenciaDominio`, trecho: r.criterioDominio, ok: !!k && k.evidenciaDominio.includes(r.criterioDominio) })
      for (const a of (Array.isArray(r.aplicacao) ? r.aplicacao : []) as { id: string; atividade?: string; criteriosDominio?: string[] }[]) {
        idsR.push(a.id)
        for (const t of [a.atividade ?? '', ...(a.criteriosDominio ?? [])].filter(Boolean)) tR.push({ unidade: a.id, trecho: t, ok: naUnidade(a.id, t) })
      }
    } else {
      for (const t of [r.aplicacao as string, ...((r.criteriosDominio as string[]) ?? [])].filter((x) => typeof x === 'string' && x)) tR.push({ unidade: ueIds.join('/') || '(qualquer)', trecho: t, ok: emAlguma(ueIds, t) })
    }
  }
  // Trecho fora da unidade citada, mas literal em outro ponto do currículo (ex.: entrega final, diagnóstico): registrado à parte
  const noCurriculo = (t: string): string | null => {
    const u = ord.find((x) => folhas(x).some((y) => y.includes(t)))
    if (u) return u.id
    return folhas(c.entregaFinal).some((y) => y.includes(t)) ? 'entregaFinal' : folhas(c).some((y) => y.includes(t)) ? '(outro campo)' : null
  }
  const idsInexR = [...new Set(idsR.filter((x) => !existe(x)))]
  const compInex = [...new Set(compInexArr)]
  if (idsInexR.length) P.push(`rastreio: IDs inexistentes ${idsInexR.join(', ')}`)
  if (compInex.length) P.push(`rastreio: competências inexistentes ${compInex.join(', ')}`)
  if (tipoDiv.length) P.push(`rastreio: tipoPrimeiroEnsino diverge do tipo da unidade em ${tipoDiv.join('; ')}`)
  if (depDiv.length) P.push(`rastreio: dependências divergem do currículo em ${depDiv.join('; ')}`)
  if (prioDiv.length) P.push(`rastreio: prioridade diverge em ${prioDiv.join('; ')}`)
  if (aulaRoteavelNaoAula.length) P.push(`rastreio: primeiraAulaRoteavel não é aula em ${aulaRoteavelNaoAula.join('; ')}`)
  const formasRastreio = contar(i.rastreio as unknown as Record<string, unknown>[], (r) => (typeof r.unidade === 'string' ? 'por unidade' : r.competencia ? 'por competência declarada' : 'por âncora independente'))

  // workshops sem preparação
  const workshops = ord.filter((u) => u.tipo === 'workshop')
  const cews = i.conhecimentosExigidosPorWorkshopSemUnidadeAnterior
  const cewsIds = [...new Set(cews.map((x) => x.id))]
  const naoW = cewsIds.filter((x) => porId.get(x)?.tipo !== 'workshop')
  const preDiv = cews.filter((x) => JSON.stringify(x.preRequisitosDeclarados) !== JSON.stringify(porId.get(x.id)?.preRequisitos ?? null)).map((x) => x.id)
  const tW = cews.map((x) => naUnidade(x.id, x.evidencia))
  if (naoW.length) P.push(`workshops sem preparação: ${naoW.join(', ')} não é workshop no currículo`)
  if (preDiv.length) P.push(`workshops sem preparação: preRequisitosDeclarados diverge do currículo em ${preDiv.join(', ')}`)

  // enciclopédicas, lacunas
  const encIds = i.aulasEnciclopedicas.map((x) => x.id)
  const encNaoAula = encIds.filter((x) => porId.get(x)?.tipo !== 'aula')
  if (encNaoAula.length) P.push(`aulas enciclopédicas: ${encNaoAula.join(', ')} não é aula`)
  // lacunas: objetos {ids} ou, na bateria de viabilidade, texto livre (IDs extraídos do texto)
  const lacIds = (i.lacunas as unknown[]).flatMap((l) => (typeof l === 'string' ? [...l.matchAll(/\bU\d{2,}\b/g)].map((m) => m[0]) : ((l as { ids?: string[] }).ids ?? [])))
  const lacInex = [...new Set(lacIds.filter((x) => !existe(x)))]
  if (lacInex.length) P.push(`lacunas: IDs inexistentes ${lacInex.join(', ')}`)

  // handoff
  const aulas = ord.filter((u) => u.tipo === 'aula').map((u) => u.id)
  const h = i.handoff.aulas
  const faltando = aulas.filter((a) => !h.some((x) => x.id === a))
  const hNaoAula = h.filter((x) => porId.get(x.id)?.tipo !== 'aula').map((x) => x.id)
  const ind = indicadoresEstruturais(c)
  const estrDiv = h.filter((x) => typeof x.camposEstruturaisCompletos === 'boolean' && x.camposEstruturaisCompletos !== !(ind.aulas.find((a) => a.id === x.id)?.camposHandoffVazios.length ?? 1)).map((x) => x.id)
  const semPrefixo = (t: string): string => t.replace(/^U\d+:\s*/, '')
  const tH = h.flatMap((x) => [x.evidencia, x.atividade, ...(x.criteriosDominio ?? [])].filter(Boolean).map((t) => naUnidade(x.id, semPrefixo(t))))
  for (const x of h) if (!STATUS_HANDOFF.includes(x.status)) P.push(`handoff ${x.id}: status fora do enum (${x.status})`)
  if (faltando.length) P.push(`handoff: aulas sem linha ${faltando.join(', ')}`)
  if (hNaoAula.length) P.push(`handoff: ${hNaoAula.join(', ')} não é aula`)
  if (estrDiv.length) P.push(`handoff: camposEstruturaisCompletos diverge do laboratório em ${estrDiv.join(', ')}`)

  // métricas recalculadas a partir das listas da própria ficha
  const suf = rubrica.matriz.porStatus.suficiente ?? 0
  const recalculadas = {
    proporcaoWorkshopsComPreRequisitoPedagogicoAusente: workshops.length ? cewsIds.filter((x) => porId.get(x)?.tipo === 'workshop').length / workshops.length : null,
    coberturaSuficientePorAncora: rubrica.matriz.itens ? suf / rubrica.matriz.itens : null,
    taxaHandoff: h.length ? h.filter((x) => x.status === 'suficiente').length / h.length : null,
    errosFuncionais: (f.achadosTecnicos ?? []).filter((a) => a.material).length
  }
  const m = i.metricas
  const conferem: Record<string, boolean> = {}
  for (const k of Object.keys(recalculadas) as (keyof typeof recalculadas)[]) {
    const r = recalculadas[k]
    conferem[k] = r == null ? m[k] == null || m[k] === 0 : quase(m[k], r)
    if (!conferem[k]) P.push(`métrica ${k}: declarada ${m[k]} × recalculada ${r}`)
  }
  const naoRecalculaveis = ['conceitosEssenciaisIntroduzidosSoEmWorkshop (grupos semânticos, julgamento)', 'criteriosVerificaveis (julgamento de observabilidade)']
  if (m.conceitosEssenciaisIntroduzidosSoEmWorkshop > 0 && !cews.length) P.push('conceitos novos só em workshop > 0, mas nenhum workshop listado sem preparação')
  if (m.conceitosEssenciaisIntroduzidosSoEmWorkshop === 0 && i.unidades.some((u) => u.tipoDeclarado === 'workshop' && u.papel === 'ensino')) P.push('métrica 0 de conceitos novos em workshop, mas há workshop com papel ensino')

  const trechos = <T extends { ok: boolean }>(xs: T[]): { ok: number; total: number } => ({ ok: xs.filter((x) => x.ok).length, total: xs.length })
  const naoU = tU.filter((x) => !x.ok)
  const foraR = tR.filter((x) => !x.ok).map((x) => ({ ...x, encontradoEm: noCurriculo(x.trecho) }))
  const naoR = foraR.filter((x) => !x.encontradoEm)

  // Matriz de cobertura: nestas fichas os trechos vêm literais, sem o prefixo "Uxx:" da R3A; conferidos nas unidades de ids
  const tM = (f.matrizCobertura ?? []).flatMap((mz) =>
    (['evidenciaEnsino', 'evidenciaAvaliacao'] as const)
      .map((campo) => mz[campo])
      .filter((t): t is string => !!t && !/^U\d+:/.test(t))
      .map((t) => {
        const ok = mz.ids.some((id) => naUnidade(id, t))
        return { requisito: mz.requisito.slice(0, 60), trecho: t, ok, encontradoEm: ok ? null : noCurriculo(t) }
      })
  )
  const mzNao = tM.filter((x) => !x.ok && !x.encontradoEm)
  const mzFora = tM.filter((x) => !x.ok && x.encontradoEm)
  if (mzNao.length) P.push(`matriz: ${mzNao.length} trecho(s) não encontrados no currículo`)
  if (naoU.length) P.push(`unidades: ${naoU.length} trecho(s) "Conceito:/Atividade:" não encontrados na unidade`)
  if (naoR.length) P.push(`rastreio: ${naoR.length} trecho(s) de aplicação/critério não encontrados no currículo`)
  if (tW.some((x) => !x)) P.push(`workshops sem preparação: ${tW.filter((x) => !x).length} evidência(s) não encontradas no workshop`)
  if (tH.some((x) => !x)) P.push(`handoff: ${tH.filter((x) => !x).length} trecho(s) não encontrados na aula`)

  return {
    amostra: f.amostra,
    rubrica,
    unidades: { iguaisAoCurriculo: iguais, tiposConferem, porPapel: contar(i.unidades, (u) => u.papel), porCoerencia: contar(i.unidades, (u) => u.tipoCoerente), trechos: { ...trechos(tU), naoEncontrados: naoU.map(({ id, trecho }) => ({ id, trecho })) } },
    rastreio: { itens: i.rastreio.length, formas: formasRastreio, idsInexistentes: idsInexR, competenciasInexistentes: compInex, tipoPrimeiroEnsinoDiverge: tipoDiv, dependenciasDivergem: depDiv, trechos: { ...trechos(tR), foraDaUnidadeCitada: foraR.filter((x) => x.encontradoEm).map(({ unidade, trecho, encontradoEm }) => ({ unidade, trecho, encontradoEm })), naoEncontrados: naoR.map(({ unidade, trecho }) => ({ unidade, trecho })) } },
    matrizTrechos: { formato: 'literal sem prefixo Uxx (conferido nas unidades de ids)', ok: tM.filter((x) => x.ok).length, total: tM.length, foraDasUnidadesCitadas: mzFora, naoEncontrados: mzNao },
    workshopsSemPreparacao: { ids: cewsIds, workshops: workshops.length, naoSaoWorkshop: naoW, preRequisitosDivergem: preDiv, trechos: trechos(tW.map((ok) => ({ ok }))) },
    aulasEnciclopedicas: { ids: encIds, naoSaoAula: encNaoAula },
    lacunas: { itens: i.lacunas.length, idsInexistentes: lacInex },
    handoff: { aulasNaFicha: h.length, aulasNoCurriculo: aulas.length, faltando, naoSaoAula: hNaoAula, porStatus: contar(h, (x) => x.status), estruturalDivergeDoLaboratorio: estrDiv, trechos: trechos(tH.map((ok) => ({ ok }))) },
    metricas: { declaradas: m, recalculadas, conferem, naoRecalculaveis },
    criteriosObservaveis: { porUnidade: ord.reduce((n, u) => n + u.criteriosDominio.length, 0), entregaFinal: c.entregaFinal.criterios.length },
    // o problema de trechos da matriz no formato "Uxx: …" da R3A não se aplica a estas fichas (ver matrizTrechos)
    problemas: [...rubrica.problemas.filter((x) => !/^matriz: \d+ trecho\(s\) de ensino\/avaliação não encontrados/.test(x)), ...P]
  }
}

/** Linha da tabela-resumo do relatório integral (avaliacao-v11.md). */
export interface LinhaTabelaV11 {
  amostra: string
  motor: string
  versao: string
  total: number
  ancorasSuficientes: string
  gruposNovosSoEmWorkshops: number
  workshopsSemPreparacao: string
  handoffEstrito: string
  criteriosObservaveis: string
}

export function tabelaDoRelatorio(md: string): LinhaTabelaV11[] {
  return md
    .split('\n')
    .filter((l) => /^\| [A-D] \|/.test(l))
    .map((l) => {
      const c = l.split('|').slice(1, -1).map((x) => x.trim())
      return { amostra: c[0], motor: c[1], versao: c[2], total: Number(c[3]), ancorasSuficientes: c[4], gruposNovosSoEmWorkshops: Number(c[5]), workshopsSemPreparacao: c[6], handoffEstrito: c[7], criteriosObservaveis: c[8] }
    })
}

/** Compara a tabela do relatório com as fichas e o currículo (o relatório é resumo; a ficha é a fonte integral). */
export function conferirTabela(l: LinhaTabelaV11, c: ConferenciaV11): string[] {
  const P: string[] = []
  const r = c.rubrica
  const m = c.metricas.declaradas
  if (l.total !== r.total.declarado) P.push(`total ${l.total} × ficha ${r.total.declarado}`)
  if (l.ancorasSuficientes !== `${r.matriz.porStatus.suficiente ?? 0}/${r.matriz.itens}`) P.push(`âncoras ${l.ancorasSuficientes} × matriz ${r.matriz.porStatus.suficiente ?? 0}/${r.matriz.itens}`)
  if (l.gruposNovosSoEmWorkshops !== m.conceitosEssenciaisIntroduzidosSoEmWorkshop) P.push(`grupos novos ${l.gruposNovosSoEmWorkshops} × ficha ${m.conceitosEssenciaisIntroduzidosSoEmWorkshop}`)
  if (l.workshopsSemPreparacao !== `${c.workshopsSemPreparacao.ids.length}/${c.workshopsSemPreparacao.workshops}`) P.push(`workshops sem preparação ${l.workshopsSemPreparacao} × ficha ${c.workshopsSemPreparacao.ids.length}/${c.workshopsSemPreparacao.workshops}`)
  if (l.handoffEstrito !== `${c.handoff.porStatus.suficiente ?? 0}/${c.handoff.aulasNaFicha}`) P.push(`handoff estrito ${l.handoffEstrito} × ficha ${c.handoff.porStatus.suficiente ?? 0}/${c.handoff.aulasNaFicha}`)
  const mo = l.criteriosObservaveis.match(/^(\d+)\+(\d+)\/(\d+)$/)
  if (!mo) P.push(`critérios observáveis em formato inesperado: ${l.criteriosObservaveis}`)
  else if (Number(mo[1]) !== c.criteriosObservaveis.porUnidade || Number(mo[2]) !== c.criteriosObservaveis.entregaFinal || Number(mo[3]) !== Number(mo[1]) + Number(mo[2])) P.push(`critérios observáveis ${l.criteriosObservaveis} × currículo ${c.criteriosObservaveis.porUnidade}+${c.criteriosObservaveis.entregaFinal}`)
  return P
}

/** Chave do cego do experimento (local, fora do git): letra → execução e versão do prompt. */
export function lerChaveV11(dirRodada: string): Record<string, { execucao: string; variante: string; versao: string }> {
  return (JSON.parse(fs.readFileSync(path.join(dirRodada, 'chave-cego-v11.json'), 'utf8')) as { amostras: Record<string, { execucao: string; variante: string; versao: string }> }).amostras
}

/**
 * Importa as fichas (bytes preservados, pelo gravar()) para avaliacoes/r3/<rodada>/, confere cada uma
 * e grava avaliacoes/<rodada>.fichas-conferencia.json.
 */
export function importarFichasV11(rodada: string, dirRodada: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): { conferencias: ConferenciaV11[]; tabela: { linha: LinhaTabelaV11; divergencias: string[] }[]; arquivo: string } {
  const chave = lerChaveV11(dirRodada)
  const conferencias: ConferenciaV11[] = []
  for (const letra of Object.keys(chave).sort()) {
    const arq = `fichas/ficha-${letra}.json`
    const { texto, sha256 } = lerDoPacote(arq, DIR_PACOTE_R3_V11_AVALIACAO)
    const f = JSON.parse(texto) as FichaV11
    if (f.amostra !== letra) throw new Error(`${arq}: amostra ${f.amostra} ≠ ${letra}`)
    const c = JSON.parse(curriculoDaExecucao(rodada, chave[letra].execucao).texto) as Curriculo
    conferencias.push(conferirFichaV11(f, c, { arquivo: `server/estudos/lab/r3/pacote-r3-v11-avaliacao/${arq}`, sha256, execucao: chave[letra].execucao, cenario: 'terraform' }))
    gravar(path.join(dirAvaliacoes, 'r3', rodada), `ficha-${letra}.json`, texto)
    if (fs.readFileSync(path.join(dirAvaliacoes, 'r3', rodada, `ficha-${letra}.json`), 'utf8') !== texto) throw new Error(`ficha-${letra}: a redação alterou a ficha`)
  }
  const md = lerDoPacote('avaliacao-v11.md', DIR_PACOTE_R3_V11_AVALIACAO).texto
  const tabela = tabelaDoRelatorio(md).map((linha) => {
    const c = conferencias.find((x) => x.amostra === linha.amostra)
    const versaoChave = chave[linha.amostra]?.versao
    const div = c ? conferirTabela(linha, c) : ['amostra sem ficha']
    if (versaoChave && versaoChave !== linha.versao) div.push(`versão ${linha.versao} × chave ${versaoChave}`)
    return { linha, divergencias: div }
  })
  const nome = `${rodada}.fichas-conferencia.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/r3-v11-fichas-conferencia/1',
    rodada,
    geradoEm: new Date().toISOString(),
    nota: 'Conferência programática das fichas externas (rubrica da R3A + indicadores V11) contra o contrato local e os currículos originais, e da tabela-resumo do relatório contra as fichas. Nada foi corrigido nas fichas.',
    divergenciasDeFormato: DIVERGENCIAS_FORMATO_V11,
    tabela,
    conferencias
  })
  return { conferencias, tabela, arquivo: path.join(dirAvaliacoes, nome) }
}

/** Resumo versionado da avaliação externa do experimento (avaliacoes/<rodada>.externa.json). */
export function registrarAvaliacaoV11(rodada: string, conferencias: ConferenciaV11[], extras: { declaradoNaMensagem: Record<string, number>; conclusoes: string[]; substituicao: string; dirAvaliacoes?: string }): string {
  const dirAvaliacoes = extras.dirAvaliacoes ?? path.join(__dirname, '..', 'avaliacoes')
  const rel = lerDoPacote('avaliacao-v11.md', DIR_PACOTE_R3_V11_AVALIACAO)
  const prox = lerDoPacote('EXECUCAO-PROXIMA-ETAPA.md', DIR_PACOTE_R3_V11_AVALIACAO)
  const fichas = Object.fromEntries(conferencias.map((c) => [c.amostra, JSON.parse(lerDoPacote(`fichas/ficha-${c.amostra}.json`, DIR_PACOTE_R3_V11_AVALIACAO).texto) as FichaV11]))
  const divMensagem = Object.entries(extras.declaradoNaMensagem).filter(([k, v]) => conferencias.find((c) => c.amostra === k)?.rubrica.total.declarado !== v)
  const nome = `${rodada}.externa.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/avaliacao-externa-r3-v11/1',
    rodada,
    avaliador: 'ChatGPT (avaliação externa assistida por IA, recebida em 2026-11-28)',
    tipoAvaliacao: 'externa assistida por IA',
    aprovacaoHumanaIndependente: false,
    cegamento: 'parcial: leitura por letra, mas o relatório já revelava contagens e condição (declarado no próprio relatório)',
    rubrica: 'r3-arquiteto/1 + indicadores V11',
    meta: META_R3,
    fonte: {
      avaliacaoIntegral: { arquivo: 'server/estudos/lab/r3/pacote-r3-v11-avaliacao/avaliacao-v11.md', sha256: rel.sha256 },
      proximaEtapaDoPacote: { arquivo: 'server/estudos/lab/r3/pacote-r3-v11-avaliacao/EXECUCAO-PROXIMA-ETAPA.md', sha256: prox.sha256, situacao: extras.substituicao },
      fichas: conferencias.map((c) => ({ amostra: c.amostra, arquivo: c.rubrica.arquivo, sha256: c.rubrica.sha256, copia: `server/estudos/lab/avaliacoes/r3/${rodada}/ficha-${c.amostra}.json` }))
    },
    resultados: conferencias.map((c) => {
      const f = fichas[c.amostra]
      return {
        amostra: c.amostra,
        execucao: c.rubrica.execucao,
        total: c.rubrica.total.declarado,
        criterios: c.rubrica.notas,
        situacao: f.decisao.aprovada ? `atinge a meta pedagógica preliminar (${META_R3}); não é aprovação humana nem prontidão para produção` : `abaixo da meta pedagógica preliminar (${META_R3})`,
        motivo: f.decisao.motivo,
        eliminatorias: f.decisao.eliminatorias,
        ancorasSuficientes: `${c.rubrica.matriz.porStatus.suficiente ?? 0}/${c.rubrica.matriz.itens}`,
        indicadoresV11: {
          conceitosEssenciaisIntroduzidosSoEmWorkshop: c.metricas.declaradas.conceitosEssenciaisIntroduzidosSoEmWorkshop,
          workshopsSemPreparacao: `${c.workshopsSemPreparacao.ids.length}/${c.workshopsSemPreparacao.workshops}`,
          handoffEstrito: `${c.handoff.porStatus.suficiente ?? 0}/${c.handoff.aulasNaFicha}`,
          aulasEnciclopedicas: c.aulasEnciclopedicas.ids,
          papeis: c.unidades.porPapel,
          coerenciaDoTipo: c.unidades.porCoerencia,
          errosFuncionais: c.metricas.declaradas.errosFuncionais,
          nuvemEEcossistema: f.indicadoresV11.nuvemEEcossistema
        }
      }
    }),
    conferencia: {
      arquivo: `server/estudos/lab/avaliacoes/${rodada}.fichas-conferencia.json`,
      problemas: conferencias.reduce((n, c) => n + c.problemas.length, 0),
      totaisDaMensagem: divMensagem.length ? `DIVERGEM: ${divMensagem.map(([k, v]) => `${k} ${v}`).join(', ')}` : 'conferem com as fichas'
    },
    conclusoesRegistradas: extras.conclusoes,
    decisaoDoRelatorio: itensDaSecao(rel.texto, 'Decisão')
  })
  return path.join(dirAvaliacoes, nome)
}
