import type { Curriculo, Unidade } from '../../v2/contrato'
import { dadosAula, type PerfilV2 } from '../../v2/recortes'
import type { DadosV2 } from '../../../../shared/prompts/estudos/v2/base'
import type { ContratoFase, MapaProvisorio, SaidaFase, UnidadeFase } from './phaseDesigner'

/**
 * Entrada do Lesson Author a partir de UMA fase expandida pelo Phase Designer (laboratório).
 *
 * Reaproveita o recorte de produção (`dadosAula`: contexto curricular, especificação, continuidade dos
 * pré-requisitos diretos e recorte do estado), aplicado a um currículo que contém SÓ a fase expandida, no
 * contrato atual (os vínculos de conhecimento saem da unidade e vão para um bloco próprio do contexto).
 * Acrescenta ao contexto curricular o recorte seletivo do planejamento: posição da fase no mapa global,
 * conhecimentos que a unidade ensina, retoma e apresenta, conhecimentos reservados a fases posteriores
 * e os recebidos de fases anteriores (planejados, sem registro de estudo).
 *
 * Nada é presumido sobre o estudante: sem projeção de estado, todo critério fica `nao-avaliado` e todo
 * pré-requisito "sem registro de estudo".
 */
export interface VariaveisBase {
  idioma_explicacao: string
  tipo_estudo: 'engenharia' | 'idioma' | 'outro'
  idioma_alvo: string | null
  pedido_original: string
  perfil_estudante: PerfilV2['perfil']
  objetivo_formacao: string
  restricoes_e_preferencias: { declaradas: string[]; decisoesReservadas: string[]; preferencias?: unknown }
  fontes_disponiveis: string[]
}

export interface MapaComFases { inventario: MapaProvisorio['inventario']; objetivoInterpretado: string; fases: { id: string; titulo: string; resultado: string }[]; competencias: { id: string; descricao: string; prioridade: string }[] }

export function perfilDasVariaveis(b: VariaveisBase): PerfilV2 {
  return {
    idiomaExplicacao: b.idioma_explicacao,
    tipoEstudo: b.tipo_estudo,
    idiomaAlvo: b.idioma_alvo,
    pedidoOriginal: b.pedido_original,
    objetivoFormacao: b.objetivo_formacao,
    perfil: b.perfil_estudante,
    restricoes: { declaradas: b.restricoes_e_preferencias.declaradas, decisoesReservadas: b.restricoes_e_preferencias.decisoesReservadas, preferencias: (b.restricoes_e_preferencias.preferencias ?? null) as never },
    fontes: b.fontes_disponiveis
  }
}

/** Unidade do Phase Designer → unidade do contrato atual (sem os campos do planejamento). */
export function unidadeNoContratoAtual(u: UnidadeFase): Unidade {
  const { conhecimentos: _k, requisitosDeOutrasFases: _r, ...resto } = u
  return resto as unknown as Unidade
}

/**
 * Currículo de laboratório com SÓ a fase expandida. Calibração e entrega final não são planejadas aqui:
 * os textos dizem isso (servem para validar e importar numa instância isolada; o recorte da aula não os lê).
 */
export function curriculoDaFase(fase: SaidaFase, contrato: ContratoFase & { titulo: string; resultado: string }, mapa: MapaComFases, titulo: string): Curriculo {
  const comps = new Set(contrato.competencias.map((c) => c.id))
  return {
    titulo,
    objetivoInterpretado: mapa.objetivoInterpretado,
    calibracao: {
      pontoDePartida: '[laboratório] Só a fase expandida pelo piloto do Phase Designer; ponto de partida conforme o perfil, sem estudo registrado.',
      conhecimentosAdjacentes: [],
      evidenciasUtilizadas: [],
      hipoteses: [],
      estrategia: '[laboratório] Composição parcial para visualizar uma aula; não é um currículo aprovado nem completo.'
    },
    competencias: mapa.competencias
      .filter((c) => comps.has(c.id))
      .map((c) => ({ id: c.id, descricao: c.descricao, prioridade: c.prioridade, evidenciaDominio: '[laboratório] definida pelo planejamento completo, ainda não composto.' })),
    fases: [{ id: contrato.id, titulo: contrato.titulo, resultado: contrato.resultado, unidades: fase.unidades.map(unidadeNoContratoAtual) }],
    entregaFinal: {
      descricao: '[laboratório] Entrega final não planejada: composição parcial de uma única fase.',
      criterios: ['[laboratório] sem entrega final planejada nesta composição parcial'],
      competencias: [...comps]
    },
    decisoesEmAberto: [],
    lacunasEVerificacoes: []
  } as unknown as Curriculo
}

/** Recorte seletivo do planejamento para UMA unidade (texto acrescentado ao contexto curricular). */
export function recortePlanejamento(fase: SaidaFase, unidadeId: string, contrato: ContratoFase, mapa: MapaComFases): string {
  const u = fase.unidades.find((x) => x.id === unidadeId)
  if (!u) throw new Error(`Unidade inexistente na fase: ${unidadeId}`)
  const nome = new Map(mapa.inventario.map((k) => [k.id, k.nome]))
  const faseDe = new Map(mapa.inventario.map((k) => [k.id, k.fase]))
  const ensinadoEm = (k: string): string[] => fase.unidades.filter((x) => x.conhecimentos.ensina.includes(k)).map((x) => x.id)
  const reserva = new Map(contrato.reservadoParaDepois.map((r) => [r.conhecimento, r]))
  const i = mapa.fases.findIndex((f) => f.id === contrato.id)
  const k = (id: string): string => `${id} — ${nome.get(id) ?? '[conhecimento fora do inventário]'}`
  const linhas = (xs: string[], f: (x: string) => string): string => (xs.length ? xs.map((x) => `- ${f(x)}`).join('\n') : '- nenhum')
  return [
    `Planejamento por fases (mapa global provisório, não aprovado): esta é a fase ${contrato.id}, ${i + 1}ª de ${mapa.fases.length}. As outras fases ainda não foram expandidas em unidades.`,
    `Fases do mapa:\n${mapa.fases.map((f) => `- ${f.id} — ${f.titulo}${f.id === contrato.id ? ' (esta fase)' : ''}`).join('\n')}`,
    `Conhecimentos que esta unidade ENSINA (ensino explícito):\n${linhas(u.conhecimentos.ensina, k)}`,
    `Conhecimentos que esta unidade RETOMA (previstos antes no currículo; especificação não é prova de estudo nem de domínio):\n${linhas(u.conhecimentos.retoma, (x) => {
      const em = ensinadoEm(x).filter((id) => id !== u.id)
      return `${k(x)} (${faseDe.get(x) === contrato.id ? (em.length ? `previsto em ${em.join(', ')}` : 'previsto nesta fase') : `planejado na fase ${faseDe.get(x)}`})`
    })}`,
    `Conhecimentos que esta unidade APRESENTA (antecipação contextual, sem ensinar nem exigir domínio):\n${linhas(u.conhecimentos.apresenta, (x) => `${k(x)}${reserva.has(x) ? ` (reservado à fase ${reserva.get(x)!.fase}: ${reserva.get(x)!.motivo})` : ''}`)}`,
    `Conhecimentos reservados a fases posteriores (não ensinar; mencionar só quando necessário):\n${linhas(contrato.reservadoParaDepois.map((r) => r.conhecimento), (x) => `${k(x)} → ${reserva.get(x)!.fase}`)}`,
    `Recebidos de fases anteriores (planejados lá; não há registro de estudo nem evidência de domínio):\n${linhas(contrato.recebe.map((r) => r.id), k)}`
  ].join('\n\n')
}

/** Dados do Lesson Author para a unidade: recorte de produção + recorte do planejamento. Sem estado. */
export function dadosAulaDaFase(base: VariaveisBase, fase: SaidaFase, contrato: ContratoFase & { titulo: string; resultado: string }, mapa: MapaComFases, unidadeId: string, titulo: string, pedido: string | null = null): { dados: DadosV2; curriculo: Curriculo } {
  const curriculo = curriculoDaFase(fase, contrato, mapa, titulo)
  const d = dadosAula(perfilDasVariaveis(base), curriculo, unidadeId, [], null, { numero: 1, aprovadaEm: null }, pedido)
  return { curriculo, dados: { ...d, contexto_curricular: `${d.contexto_curricular as string}\n\n${recortePlanejamento(fase, unidadeId, contrato, mapa)}` } }
}
