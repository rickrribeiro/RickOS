import type { CalibracaoDoPerfil, EsclarecimentoBriefing, EvidenciaCalibracao, NivelEspecifico } from '../../../shared/calibracaoInicial'
import type { DadosV2 } from '../../../shared/prompts/estudos/v2/base'
import { unidadesEmOrdem, type Curriculo, type Unidade } from './contrato'
import type { EntradaMapa } from './identidade'
import type { Projecao } from './estado'
import { restricoesParaIA, type PreferenciasEstudo } from '../../../shared/granularidade'

/**
 * Recortadores de contexto do v2: cada chamada recebe SÓ o necessário à sua responsabilidade.
 * Nenhum recebe Memória Pessoal, notas integrais de outras unidades, conversas antigas nem dados
 * de outros tópicos. As variáveis têm a forma dos fixtures da R3 (o laboratório validou os
 * prompts com essa forma).
 */
export interface PerfilV2 {
  idiomaExplicacao: string
  tipoEstudo: 'engenharia' | 'idioma' | 'outro'
  idiomaAlvo: string | null
  pedidoOriginal: string
  objetivoFormacao: string
  perfil: {
    declarado: { conhecimentoEspecifico: string; conhecimentosAdjacentes: string[]; /** escolha estruturada opcional; ausente/null = não informado */ nivelEspecifico?: NivelEspecifico | null; /** respostas a incertezas de planejamento (declarações) */ esclarecimentos?: EsclarecimentoBriefing[] }
    /** strings = legado; objetos = observações da calibração inicial (nunca domínio) */
    evidencias: (string | EvidenciaCalibracao)[]
    hipoteses: string[]
    /** informação ou modalidade não verificada (não é incapacidade) */
    ausencias?: string[]
    /** estado factual da calibração inicial (metadado do sistema) */
    calibracao?: CalibracaoDoPerfil | null
  }
  /** preferencias: granularidade etc. (opcional; ausente = comportamento e hash anteriores) */
  restricoes: { declaradas: string[]; decisoesReservadas: string[]; preferencias?: PreferenciasEstudo | null }
  fontes: string[]
}

/** Estado no formato do fixture (curriculum-architect/reviewer/revision). */
export function estadoResumido(c: Curriculo | null, mapa: EntradaMapa[], proj: Projecao | null): { competenciasDemonstradas: string[]; unidadesConcluidas: string[]; duvidasRegistradas: string[]; errosRegistrados: string[] } {
  if (!c || !proj) return { competenciasDemonstradas: [], unidadesConcluidas: [], duvidasRegistradas: [], errosRegistrados: [] }
  const porUid = new Map(mapa.map((e) => [e.uid, e.localId]))
  const comp = new Map(c.competencias.map((k) => [k.id, k]))
  return {
    competenciasDemonstradas: Object.entries(proj.competencias)
      .filter(([, v]) => v.demonstrada)
      .map(([uid]) => {
        const id = porUid.get(uid)
        return id ? `${id} — ${comp.get(id)?.descricao ?? ''} (critério de domínio atendido sem apoio; avaliação registrada)` : uid
      }),
    // conclusão manual é histórico de estudo, não domínio: vai marcada como tal
    unidadesConcluidas: proj.progresso.concluidasManualmente.map((uid) => `${porUid.get(uid) ?? uid} (marcada como concluída pelo estudante; não comprova domínio)`),
    duvidasRegistradas: [],
    errosRegistrados: Object.values(proj.criterios)
      .filter((x) => x.situacao === 'nao-atende' || x.situacao === 'requer-retomada')
      .map((x) => `${porUid.get(x.uid) ?? x.uid}: ${x.situacao}`)
  }
}

export function dadosBaseCurriculo(p: PerfilV2, estado: ReturnType<typeof estadoResumido>): DadosV2 {
  return {
    idioma_explicacao: p.idiomaExplicacao,
    tipo_estudo: p.tipoEstudo,
    idioma_alvo: p.idiomaAlvo,
    pedido_original: p.pedidoOriginal,
    perfil_estudante: p.perfil,
    objetivo_formacao: p.objetivoFormacao,
    restricoes_e_preferencias: restricoesParaIA(p.restricoes),
    estado_aprendizagem: estado,
    fontes_disponiveis: p.fontes
  }
}

export const dadosArquiteto = dadosBaseCurriculo

/** O revisor recebe os BYTES exatos da versão revisada. */
export function dadosRevisor(p: PerfilV2, estado: ReturnType<typeof estadoResumido>, conteudoVersao: string): DadosV2 {
  return { ...dadosBaseCurriculo(p, estado), curriculo_proposto: conteudoVersao }
}

export interface AchadoAceito {
  id: string
  categoria: string
  severidade: string
  impacto: string
  proposta: string
  unidadesAfetadas: string[]
  comoVerificar: string
  instrucaoDoEstudante: string | null
}

export function dadosCorrecao(p: PerfilV2, estado: ReturnType<typeof estadoResumido>, versaoBaseUid: string, conteudoBase: string, aceitos: AchadoAceito[]): DadosV2 {
  return { ...dadosBaseCurriculo(p, estado), versao_base_id: versaoBaseUid, curriculo_base: conteudoBase, achados_aceitos: aceitos }
}

const lista = (xs: string[]): string => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- [ausente: nenhum item fornecido]')

/**
 * Contexto curricular da unidade (posição, dependências, limites). Mesma estrutura do mapeamento
 * validado no laboratório; a primeira linha diz a verdade de produção: versão aprovada pelo
 * estudante (no laboratório era "proposta experimental não aprovada").
 */
/**
 * Unidades de retomada pertinentes a uma unidade (ex.: diagnóstico): as AULAS posteriores que
 * ensinam competências desta unidade, na ordem recomendada. Mapa mínimo, sem inventar rota.
 */
export function unidadesDeRetomada(c: Curriculo, unidadeId: string): Unidade[] {
  const ordem = unidadesEmOrdem(c).map((x) => x.u)
  const i = ordem.findIndex((u) => u.id === unidadeId)
  if (i < 0) return []
  const comps = new Set(ordem[i].competencias)
  return ordem.slice(i + 1).filter((u) => u.tipo === 'aula' && u.competencias.some((k) => comps.has(k)))
}

/**
 * Continuidade (granularidade aprovada): pré-requisitos DIRETOS de forma compacta, separando o que o
 * currículo PREVÊ, o que foi ESTUDADO (aberto/concluído pelo estudante), o que foi DEMONSTRADO (critérios,
 * no estado de aprendizagem) e o que será APROFUNDADO depois. Especificação não é prova de ensino nem de
 * domínio. Referências inválidas aparecem marcadas, nunca inventadas.
 */
export function continuidadeDosPreRequisitos(c: Curriculo, unidadeId: string, mapa: EntradaMapa[], proj: Projecao | null): string {
  const ordem = unidadesEmOrdem(c)
  const i = ordem.findIndex((x) => x.u.id === unidadeId)
  if (i < 0) throw new Error(`Unidade inexistente: ${unidadeId}`)
  const u = ordem[i].u
  const pos = new Map(ordem.map((x, k) => [x.u.id, k]))
  const uidDe = new Map(mapa.filter((e) => e.tipo === 'unidade').map((e) => [e.localId, e.uid]))
  const abertas = new Set(proj?.progresso.unidadesAbertas ?? [])
  const concluidas = new Set(proj?.progresso.concluidasManualmente ?? [])
  const blocos = (u.preRequisitos ?? []).map((id) => {
    const k = pos.get(id)
    if (k == null) return `- ${id}: [referência inválida: unidade inexistente neste currículo]`
    if (k >= i) return `- ${id}: [referência inválida: não é anterior a ${u.id}]`
    const p = ordem[k].u
    const uid = uidDe.get(id)
    const estudo = uid && concluidas.has(uid) ? 'marcada como concluída pelo estudante (não comprova domínio)' : uid && abertas.has(uid) ? 'aberta pelo estudante (leitura não comprova domínio)' : 'sem registro de estudo'
    return [
      `- ${p.id} (${p.tipo}) — ${p.titulo}`,
      `  Previsto no currículo (especificação, não prova de ensino): pergunta central "${p.perguntaCentral}"; conceitos: ${p.conceitos.join('; ')}.`,
      `  Limites de escopo previstos: ${p.limitesEscopo}`,
      `  Estudo registrado: ${estudo}. Evidência de domínio: ver os critérios ${p.id}/c* no estado de aprendizagem.`
    ].join('\n')
  })
  const comps = new Set(u.competencias)
  // contexto seletivo: as 6 primeiras; o restante é declarado (nunca omitido em silêncio)
  const posteriores = ordem.slice(i + 1).filter((x) => x.u.tipo !== 'diagnostico' && x.u.competencias.some((k) => comps.has(k)))
  const depois = posteriores.slice(0, 6).map((x) => `- ${x.u.id} (${x.u.tipo}) — ${x.u.titulo}`)
  if (posteriores.length > 6) depois.push(`- … e mais ${posteriores.length - 6} unidades posteriores nas mesmas competências, omitidas aqui para manter o contexto seletivo (${posteriores.slice(6).map((x) => x.u.id).join(', ')})`)
  return [
    `Pré-requisitos diretos (retome só o necessário, sem reensinar):\n${blocos.join('\n') || 'nenhum'}`,
    `Aprofundamentos previstos depois, nas mesmas competências (não antecipe; apenas sinalize quando útil):\n${depois.join('\n') || 'nenhum previsto'}`
  ].join('\n\n')
}

export function contextoCurricular(c: Curriculo, unidadeId: string, versao: { numero: number; aprovadaEm: string | null }, opts: { retomada?: boolean; continuidade?: { mapa: EntradaMapa[]; proj: Projecao | null } } = {}): string {
  const ordem = unidadesEmOrdem(c)
  const i = ordem.findIndex((x) => x.u.id === unidadeId)
  if (i < 0) throw new Error(`Unidade inexistente: ${unidadeId}`)
  const { u, fase } = ordem[i]
  const f = c.fases.find((x) => x.id === fase)!
  const porId = new Map(ordem.map((x) => [x.u.id, x.u]))
  const comp = new Map(c.competencias.map((k) => [k.id, k]))
  const anteriores = ordem.slice(0, i).map((x) => `- ${x.u.id} (${x.u.tipo}, ${x.u.prioridade}) — ${x.u.titulo}`)
  const prox = ordem[i + 1]
  return [
    `Currículo: ${c.titulo} (versão ${versao.numero}${versao.aprovadaEm ? `, aprovada pelo estudante em ${versao.aprovadaEm.slice(0, 10)}` : ', ainda não aprovada'}).`,
    `Objetivo interpretado: ${c.objetivoInterpretado}`,
    `Posição: fase ${f.id} — ${f.titulo}; unidade ${u.id}, ${i + 1}ª de ${ordem.length} na ordem recomendada. Tipo: ${u.tipo}; prioridade: ${u.prioridade}.`,
    `Resultado esperado da fase: ${f.resultado}`,
    `Competências desta unidade:\n${(u.competencias ?? []).map((k) => `- ${k} (${comp.get(k)?.prioridade ?? '?'}) — ${comp.get(k)?.descricao ?? '[competência inexistente no mapa]'}`).join('\n') || '_(nenhuma)_'}`,
    `Pré-requisitos (unidades anteriores necessárias):\n${(u.preRequisitos ?? []).map((r) => `- ${r} — ${porId.get(r)?.titulo ?? '[unidade inexistente]'} (${porId.get(r)?.tipo ?? '?'})`).join('\n') || 'nenhum'}`,
    `Pré-requisitos externos:\n${lista(u.preRequisitosExternos)}`,
    `Unidades anteriores na ordem recomendada (estudo e domínio conforme o estado de aprendizagem, não presumidos; workshop e diagnóstico não são aulas dominadas):\n${anteriores.join('\n') || 'nenhuma (esta é a primeira)'}`,
    `Próxima unidade: ${prox ? `${prox.u.id} (${prox.u.tipo}) — ${prox.u.titulo}` : 'nenhuma (esta é a última)'}`,
    ...(opts.retomada
      ? [`Unidades de retomada pertinentes (aulas posteriores que ensinam as competências desta unidade; use-as para encaminhar dificuldades, sem inventar outras):\n${unidadesDeRetomada(c, unidadeId).map((r) => `- ${r.id} — ${r.titulo} (competências ${r.competencias.join(', ')})`).join('\n') || 'nenhuma aula posterior ensina estas competências'}`]
      : []),
    ...(opts.continuidade ? [continuidadeDosPreRequisitos(c, unidadeId, opts.continuidade.mapa, opts.continuidade.proj)] : [])
  ].join('\n\n')
}

/** especificacao_aula do Lesson Author (mesmos campos e ordem do mapeamento do laboratório). */
export function especificacaoAula(u: Unidade): string {
  return [
    `Título: ${u.titulo}`,
    `Pergunta central: ${u.perguntaCentral}`,
    `Objetivos de aprendizagem:\n${lista(u.objetivos)}`,
    `Conceitos:\n${lista(u.conceitos)}`,
    `Relações entre os conceitos: ${u.relacoes}`,
    `Limites do escopo: ${u.limitesEscopo}`,
    `Exemplo previsto no currículo: ${u.exemplo}`,
    `Atividade prevista no currículo: ${u.atividade}`,
    `Pergunta diagnóstica: ${u.perguntaDiagnostica}`,
    `Critérios de domínio:\n${lista(u.criteriosDominio)}`
  ].join('\n')
}

export interface CriterioRecorte {
  referencia: string
  localId: string
  texto: string
  situacao: string
  autonomia: string | null
  proveniencia: string | null
}

/** Recorte do estado por critério: os da unidade e os das dependências diretas. */
export function recorteEstado(c: Curriculo, unidadeId: string, mapa: EntradaMapa[], proj: Projecao | null): { criterios: CriterioRecorte[]; observacao: string } {
  const u = unidadesEmOrdem(c).find((x) => x.u.id === unidadeId)?.u
  if (!u) throw new Error(`Unidade inexistente: ${unidadeId}`)
  const donos = new Set([u.id, ...u.preRequisitos])
  const criterios: CriterioRecorte[] = []
  for (const x of unidadesEmOrdem(c)) {
    if (!donos.has(x.u.id)) continue
    x.u.criteriosDominio.forEach((t, i) => {
      const e = mapa.find((m) => m.tipo === 'criterio' && m.localId === `${x.u.id}/c${i + 1}`)
      const s = e && proj ? proj.criterios[e.uid] : undefined
      criterios.push({ referencia: e?.uid ?? `${x.u.id}/c${i + 1}`, localId: `${x.u.id}/c${i + 1}`, texto: t, situacao: s?.situacao ?? 'nao-avaliado', autonomia: s?.autonomia ?? null, proveniencia: s?.proveniencia ?? null })
    })
  }
  return { criterios, observacao: 'Situação por critério de domínio. nao-avaliado não significa falha; leitura e conclusão manual não demonstram domínio; evidência avaliada por IA não é aprovação humana.' }
}

export function dadosAula(p: PerfilV2, c: Curriculo, unidadeId: string, mapa: EntradaMapa[], proj: Projecao | null, versao: { numero: number; aprovadaEm: string | null }, pedido: string | null): DadosV2 {
  const u = unidadesEmOrdem(c).find((x) => x.u.id === unidadeId)?.u
  if (!u) throw new Error(`Unidade inexistente: ${unidadeId}`)
  if (u.tipo !== 'aula') throw new Error(`${u.id} é ${u.tipo}: o Lesson Author só gera unidades do tipo aula.`)
  return {
    idioma_explicacao: p.idiomaExplicacao,
    tipo_estudo: p.tipoEstudo,
    idioma_alvo: p.idiomaAlvo,
    perfil_estudante: p.perfil,
    objetivo_formacao: p.objetivoFormacao,
    contexto_curricular: contextoCurricular(c, unidadeId, versao, { continuidade: { mapa, proj } }),
    especificacao_aula: especificacaoAula(u),
    estado_aprendizagem: recorteEstado(c, unidadeId, mapa, proj),
    pedido_estudante: pedido?.trim() ? pedido.trim() : null,
    fontes_disponiveis: p.fontes
  }
}

/** Unidade para o Diagnostic/Workshop Designer: a especificação íntegra + referências estáveis dos critérios. */
export function unidadeComReferencias(c: Curriculo, unidadeId: string, mapa: EntradaMapa[]): { unidade: Record<string, unknown>; referencias: string[] } {
  const u = unidadesEmOrdem(c).find((x) => x.u.id === unidadeId)?.u
  if (!u) throw new Error(`Unidade inexistente: ${unidadeId}`)
  const criterios = u.criteriosDominio.map((t, i) => {
    const e = mapa.find((m) => m.tipo === 'criterio' && m.localId === `${u.id}/c${i + 1}`)
    if (!e) throw new Error(`Critério ${u.id}/c${i + 1} sem identidade estável`)
    return { referencia: e.uid, texto: t }
  })
  const { criteriosDominio: _c, ...resto } = u
  return { unidade: { ...resto, criteriosDominio: criterios }, referencias: criterios.map((x) => x.referencia) }
}

export function dadosExecucaoUnidade(p: PerfilV2, c: Curriculo, unidadeId: string, mapa: EntradaMapa[], proj: Projecao | null, versao: { numero: number; aprovadaEm: string | null }, artefatosAnteriores: { unidade: string; tipo: string; resumo: string }[], pedido: string | null): { dados: DadosV2; referencias: string[] } {
  const { unidade, referencias } = unidadeComReferencias(c, unidadeId, mapa)
  return {
    referencias,
    dados: {
      idioma_explicacao: p.idiomaExplicacao,
      tipo_estudo: p.tipoEstudo,
      idioma_alvo: p.idiomaAlvo,
      unidade,
      contexto_curricular: contextoCurricular(c, unidadeId, versao, { retomada: unidade.tipo === 'diagnostico', ...(unidade.tipo === 'workshop' ? { continuidade: { mapa, proj } } : {}) }),
      perfil_estudante: p.perfil,
      estado_aprendizagem: recorteEstado(c, unidadeId, mapa, proj),
      artefatos_anteriores: artefatosAnteriores,
      fontes_disponiveis: p.fontes,
      pedido_estudante: pedido?.trim() ? pedido.trim() : null
    }
  }
}
