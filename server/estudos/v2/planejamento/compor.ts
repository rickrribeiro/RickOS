import { validarCurriculo, type Curriculo, type Unidade } from '../contrato'
import { contratoDaFase, ehUltimaFase, shaCanonico, shaContrato } from './mapa'
import { validarExpansao } from './expansao'
import { projetarUnidade, type DerivacaoConceitos } from './projecao'
import { resolverUnidade, type ContextoReferencias, type Referencia } from './referencias'
import type { EmendaFase, ExpansaoFase, MapaPlanner, Problema, UnidadePlanejada } from './tipos'

/**
 * Composição DETERMINÍSTICA (sem IA): mapa aprovado + uma expansão válida por fase → currículo no contrato
 * atual (`curriculum-architect.v1`) + manifesto com tudo o que o currículo não comporta (vínculos de
 * conhecimento, práticas, contratos de entrega, propostas de revisão, proveniência). Mesmas entradas →
 * mesma saída, byte a byte.
 *
 * Dependências entre fases: uma unidade declara o CONHECIMENTO de que precisa (K), nunca uma unidade de
 * outra fase. A composição resolve o K pelo CONTRATO DE ENTREGA da fase responsável (`entregas`): todas as
 * unidades que essa fase declarou como necessárias para satisfazê-lo; nunca a primeira ou a última por
 * conveniência. É dependência curricular (ordem de estudo), não evidência de domínio.
 */
export interface Composicao {
  ok: boolean
  curriculo: Curriculo | null
  manifesto: Manifesto
  problemas: Problema[]
}

export interface Manifesto {
  formato: 'rickos-planejamento/composicao/1'
  mapaSha: string
  fases: { faseId: string; contratoSha: string; expansaoSha: string; ids: Record<string, string> }[]
  /** identidade estável de cada unidade = (fase, idLocal); o ID global muda quando a ordem muda (por exemplo, por emenda) */
  unidades: Record<string, { fase: string; idLocal: string; conhecimentos: UnidadePlanejada['conhecimentos']; requisitosDeOutrasFases: string[]; marcos: string[]; pratica: UnidadePlanejada['pratica']; emenda?: string }>
  /** realização prevista dos marcos práticos do mapa (não é evidência de execução) */
  marcos: Record<string, { fase: string; unidades: string[] }>
  conhecimentos: Record<string, { fase: string; prioridade: string; tratamento: string; ensino: string[]; aplicacao: string[]; apresentacao: string[]; retomada: string[]; entrega: { unidades: string[]; garante: string } | null }>
  requisitosResolvidos: { unidade: string; conhecimento: string; unidades: string[] }[]
  naoCobertos: { fase: string; conhecimento: string; justificativa: string | null }[]
  propostasDeRevisaoDoMapa: (ExpansaoFase['propostasDeRevisaoDoMapa'][number] & { fase: string })[]
  pendencias: { fase: string; texto: string }[]
  /** campos do currículo derivados deterministicamente na projeção (proveniência; ver projecao.ts), por unidade */
  derivacoes: Record<string, DerivacaoConceitos & { fase: string; idLocal: string }>
  /** emendas versionadas presentes nas expansões (emenda.ts): inserções, vínculos e achados que as motivaram */
  emendas: { id: string; fase: string; base: EmendaFase['base']; achados: string[]; motivo: string; insercoes: { idLocal: string; unidade: string; depoisDe: string; antesDe: string[] }[]; vinculos: { unidade: string; idLocal: string; requer: string; requerLocal: string; motivo: string }[]; lacunas: string[] }[]
  /** lacunas declaradas pelas emendas (tratadas por retomada, sem mudar o contrato da fase) */
  lacunasConhecidas: { fase: string; emenda: string; texto: string }[]
  /** referências narrativas resolvidas (ou não) no texto de cada unidade: original → resolvido (referencias.ts) */
  referencias: Record<string, Referencia[]>
  nota: string
}

/**
 * Versão das regras de composição. Entra na chave do cache da composição salva: mudou a regra (por exemplo, a
 * projeção no contrato curricular), as mesmas expansões são compostas de novo em vez de reaproveitar o resultado antigo.
 * 2: projeção de workshop sem conceitos (projecao.ts).
 * 3: referências narrativas resolvidas (referencias.ts) e emendas de fase (emenda.ts) no manifesto.
 */
export const VERSAO_COMPOSICAO = 3

const largura = (n: number): number => Math.max(3, String(n).length)

export function comporCurriculo(m: MapaPlanner, expansoes: Record<string, ExpansaoFase>): Composicao {
  const P: Problema[] = []
  const add = (nivel: Problema['nivel'], regra: string, onde: string, mensagem: string): void => void P.push({ nivel, regra, onde, mensagem })
  const manifesto: Manifesto = {
    formato: 'rickos-planejamento/composicao/1',
    mapaSha: shaCanonico(m),
    fases: [],
    unidades: {},
    marcos: {},
    conhecimentos: {},
    requisitosResolvidos: [],
    naoCobertos: [],
    propostasDeRevisaoDoMapa: [],
    pendencias: [],
    derivacoes: {},
    emendas: [],
    lacunasConhecidas: [],
    referencias: {},
    nota: 'Vínculos e cobertura são previsão curricular; dependência entre unidades é ordem de estudo, não evidência de domínio. Prioridade "recomendado" do inventário é projetada como "opcional" no currículo; a original fica em conhecimentos[].prioridade.'
  }

  for (const f of m.fases) if (!expansoes[f.id]) add('erro', 'fase-sem-expansao', `/fases/${f.id}`, `fase ${f.id} ainda não expandida`)
  for (const id of Object.keys(expansoes)) if (!m.fases.some((f) => f.id === id)) add('erro', 'expansao-sem-fase', `/fases/${id}`, `expansão de fase inexistente no mapa: ${id}`)
  if (P.length) return { ok: false, curriculo: null, manifesto, problemas: P }

  // validação por fase (as mesmas regras da etapa de expansão: a composição nunca confia no estado salvo)
  for (const f of m.fases) {
    const v = validarExpansao(expansoes[f.id], contratoDaFase(m, f.id), m.inventario, m.fases.flatMap((x) => x.marcosPraticos.map((mp) => ({ id: mp.id, fase: x.id }))), ehUltimaFase(m, f.id))
    for (const p of v.problemas) P.push({ ...p, onde: `/fases/${f.id}${p.onde}` })
  }
  if (P.some((p) => p.nivel === 'erro')) return { ok: false, curriculo: null, manifesto, problemas: P }

  const total = m.fases.reduce((n, f) => n + expansoes[f.id].unidades.length, 0)
  const w = largura(total)
  let n = 0
  const global = new Map<string, Map<string, string>>()
  for (const f of m.fases) {
    const ids = new Map<string, string>()
    for (const u of expansoes[f.id].unidades) ids.set(u.id, `U${String(++n).padStart(w, '0')}`)
    global.set(f.id, ids)
    manifesto.fases.push({ faseId: f.id, contratoSha: shaContrato(contratoDaFase(m, f.id)), expansaoSha: shaCanonico(expansoes[f.id]), ids: Object.fromEntries(ids) })
  }
  const g = (fase: string, local: string): string => global.get(fase)!.get(local)!
  const faseDeK = new Map(m.inventario.map((k) => [k.id, k.fase]))
  const posFase = new Map(m.fases.map((f, i) => [f.id, i]))

  for (const k of m.inventario) {
    const e = expansoes[k.fase]
    const daFase = (papel: keyof UnidadePlanejada['conhecimentos']): string[] => e.unidades.filter((u) => u.conhecimentos[papel].includes(k.id)).map((u) => g(k.fase, u.id))
    const entrega = e.entregas.find((x) => x.conhecimento === k.id)
    manifesto.conhecimentos[k.id] = {
      fase: k.fase,
      prioridade: k.prioridade,
      tratamento: k.tratamento,
      ensino: daFase('ensina'),
      aplicacao: [],
      apresentacao: [],
      retomada: [],
      entrega: entrega ? { unidades: entrega.unidades.map((id) => g(k.fase, id)), garante: entrega.garante } : null
    }
  }
  // aplicação, apresentação e retomada podem ocorrer em qualquer fase
  for (const f of m.fases)
    for (const u of expansoes[f.id].unidades)
      for (const [papel, campo] of [['aplica', 'aplicacao'], ['apresenta', 'apresentacao'], ['retoma', 'retomada']] as const)
        for (const k of u.conhecimentos[papel]) manifesto.conhecimentos[k]?.[campo].push(g(f.id, u.id))

  // contexto das referências narrativas: IDs locais só da fase de origem, inventário aprovado e marcos do mapa
  const marcosDoMapa = new Map(m.fases.flatMap((f) => f.marcosPraticos.map((mp) => [mp.id, { fase: f.id, descricao: mp.descricao }] as const)))
  const conhecimentosRef = new Map(m.inventario.map((k) => [k.id, { nome: k.nome, ensino: manifesto.conhecimentos[k.id]?.ensino ?? [] }]))
  const ctxRef = (fase: string): ContextoReferencias => ({ fase, ids: global.get(fase)!, idsDe: (x) => global.get(x), conhecimentos: conhecimentosRef, marcos: marcosDoMapa })
  // emendas: unidade inserida → emenda; vínculos formais declarados → unidade global exigida
  const inseridaPor = new Map<string, string>()
  const vinculosDe = new Map<string, string[]>()
  for (const f of m.fases)
    for (const em of expansoes[f.id].emendas ?? []) {
      for (const ins of em.insercoes) inseridaPor.set(`${f.id}/${ins.unidade.id}`, em.id)
      const reg: Manifesto['emendas'][number] = { id: em.id, fase: f.id, base: em.base, achados: em.achados, motivo: em.motivo, insercoes: em.insercoes.map((x) => ({ idLocal: x.unidade.id, unidade: global.get(f.id)!.get(x.unidade.id) ?? '', depoisDe: x.depoisDe, antesDe: x.antesDe })), vinculos: [], lacunas: em.lacunas }
      for (const v of em.vinculos) {
        const alvo = global.get(v.requer.fase)?.get(v.requer.unidade)
        const origem = global.get(f.id)!.get(v.unidade)
        const req = expansoes[v.requer.fase]?.unidades.find((x) => x.id === v.requer.unidade)
        const dono = expansoes[f.id].unidades.find((x) => x.id === v.unidade)
        if (!alvo || !origem || !req || !dono) add('erro', 'vinculo-inexistente', `/fases/${f.id}/${v.unidade}`, `emenda ${em.id}: vínculo ${f.id}/${v.unidade} → ${v.requer.fase}/${v.requer.unidade} aponta para unidade inexistente`)
        else if ((posFase.get(v.requer.fase) ?? Infinity) >= (posFase.get(f.id) ?? -1)) add('erro', 'vinculo-nao-anterior', `/fases/${f.id}/${v.unidade}`, `emenda ${em.id}: ${v.requer.fase} não é anterior a ${f.id}`)
        else if (dono.prioridade === 'essencial' && req.prioridade === 'opcional') add('erro', 'vinculo-essencial-opcional', `/fases/${f.id}/${v.unidade}`, `emenda ${em.id}: unidade essencial ${origem} não pode depender da opcional ${alvo}`)
        else {
          vinculosDe.set(`${f.id}/${v.unidade}`, [...(vinculosDe.get(`${f.id}/${v.unidade}`) ?? []), alvo])
          reg.vinculos.push({ unidade: origem, idLocal: v.unidade, requer: alvo, requerLocal: `${v.requer.fase}/${v.requer.unidade}`, motivo: v.motivo })
        }
      }
      for (const t of em.lacunas) manifesto.lacunasConhecidas.push({ fase: f.id, emenda: em.id, texto: t })
      manifesto.emendas.push(reg)
    }

  const fases: Curriculo['fases'] = m.fases.map((f) => {
    const e = expansoes[f.id]
    for (const x of e.naoCobertos) manifesto.naoCobertos.push({ fase: f.id, conhecimento: x.conhecimento, justificativa: x.justificativa })
    for (const x of e.propostasDeRevisaoDoMapa) manifesto.propostasDeRevisaoDoMapa.push({ ...x, fase: f.id })
    for (const t of e.pendencias) manifesto.pendencias.push({ fase: f.id, texto: t })
    return {
      id: f.id,
      titulo: f.titulo,
      resultado: f.resultado,
      unidades: e.unidades.map((u) => {
        const id = g(f.id, u.id)
        const externos: string[] = []
        for (const k of u.requisitosDeOutrasFases) {
          const origem = faseDeK.get(k)
          const entrega = origem ? manifesto.conhecimentos[k]?.entrega : null
          if (m.inventario.find((x) => x.id === k)?.tratamento === 'apresentar') add('erro', 'requisito-apenas-apresentado', `/fases/${f.id}/${u.id}`, `${id} (${f.id}/${u.id}) requer ${k}, que o mapa prevê só apresentar: apresentação não satisfaz um requisito`)
          else if (!origem || (posFase.get(origem) ?? Infinity) >= (posFase.get(f.id) ?? -1)) add('erro', 'requisito-nao-anterior', `/fases/${f.id}/${u.id}`, `${id} (${f.id}/${u.id}) requer ${k}, que não pertence a fase anterior`)
          else if (!entrega) add('erro', 'requisito-sem-entrega', `/fases/${f.id}/${u.id}`, `${id} (${f.id}/${u.id}) requer ${k}, sem contrato de entrega na fase ${origem}`)
          else {
            externos.push(...entrega.unidades)
            manifesto.requisitosResolvidos.push({ unidade: id, conhecimento: k, unidades: entrega.unidades })
          }
        }
        const { conhecimentos, requisitosDeOutrasFases, marcos, pratica } = u
        const emenda = inseridaPor.get(`${f.id}/${u.id}`)
        manifesto.unidades[id] = { fase: f.id, idLocal: u.id, conhecimentos, requisitosDeOutrasFases, marcos: marcos ?? [], pratica, ...(emenda ? { emenda } : {}) }
        const { unidade: projetada, derivacao } = projetarUnidade(u, m.inventario)
        if (derivacao) manifesto.derivacoes[id] = { ...derivacao, fase: f.id, idLocal: u.id }
        // referências narrativas: sempre a partir do texto ORIGINAL da expansão; campo derivado não é tocado
        const { unidade: base, referencias } = resolverUnidade(u, projetada, ctxRef(f.id), derivacao ? [derivacao.campo] : [])
        if (referencias.length) manifesto.referencias[id] = referencias
        for (const r of referencias.filter((x) => x.tipo === 'ambigua' || x.tipo === 'inexistente')) add('aviso', `referencia-${r.tipo}`, `/fases/${f.id}/${u.id}/${r.campo}`, `${id}: referência "${r.original}" ${r.tipo === 'ambigua' ? 'ambígua' : 'inexistente'} mantida como está`)
        for (const mk of marcos ?? []) manifesto.marcos[mk] = { fase: f.id, unidades: [...(manifesto.marcos[mk]?.unidades ?? []), id] }
        const pre = [...u.preRequisitos.map((r) => g(f.id, r)), ...externos, ...(vinculosDe.get(`${f.id}/${u.id}`) ?? [])]
        return { ...base, id, preRequisitos: pre.filter((x, i) => pre.indexOf(x) === i) }
      })
    }
  })

  const curriculo = {
    titulo: m.titulo,
    objetivoInterpretado: m.objetivoInterpretado,
    calibracao: m.calibracao,
    competencias: m.competencias,
    fases,
    entregaFinal: m.entregaFinal,
    decisoesEmAberto: m.decisoesEmAberto,
    lacunasEVerificacoes: m.lacunasEVerificacoes
  } as Curriculo

  const vc = validarCurriculo(curriculo)
  for (const p of vc.problemas) P.push({ nivel: p.nivel, regra: p.regra, onde: p.caminho, mensagem: p.mensagem })
  const titulos = new Map<string, string[]>()
  for (const f of fases) for (const u of f.unidades) titulos.set(u.titulo.trim().toLowerCase(), [...(titulos.get(u.titulo.trim().toLowerCase()) ?? []), u.id])
  for (const ids of titulos.values()) if (ids.length > 1) add('aviso', 'titulo-duplicado', '/fases', `títulos iguais: ${ids.join(', ')}`)
  if (manifesto.propostasDeRevisaoDoMapa.length) add('aviso', 'propostas-de-revisao-pendentes', '/manifesto', `${manifesto.propostasDeRevisaoDoMapa.length} proposta(s) de revisão do mapa aguardando decisão humana`)
  const ok = !P.some((p) => p.nivel === 'erro')
  return { ok, curriculo: ok ? curriculo : null, manifesto, problemas: P }
}
