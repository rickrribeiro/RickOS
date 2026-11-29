import { validarCurriculo, type Curriculo, type Unidade } from '../contrato'
import { contratoDaFase, ehUltimaFase, shaCanonico, shaContrato } from './mapa'
import { validarExpansao } from './expansao'
import { projetarUnidade, type DerivacaoConceitos } from './projecao'
import type { ExpansaoFase, MapaPlanner, Problema, UnidadePlanejada } from './tipos'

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
  unidades: Record<string, { fase: string; idLocal: string; conhecimentos: UnidadePlanejada['conhecimentos']; requisitosDeOutrasFases: string[]; marcos: string[]; pratica: UnidadePlanejada['pratica'] }>
  /** realização prevista dos marcos práticos do mapa (não é evidência de execução) */
  marcos: Record<string, { fase: string; unidades: string[] }>
  conhecimentos: Record<string, { fase: string; prioridade: string; tratamento: string; ensino: string[]; aplicacao: string[]; apresentacao: string[]; retomada: string[]; entrega: { unidades: string[]; garante: string } | null }>
  requisitosResolvidos: { unidade: string; conhecimento: string; unidades: string[] }[]
  naoCobertos: { fase: string; conhecimento: string; justificativa: string | null }[]
  propostasDeRevisaoDoMapa: (ExpansaoFase['propostasDeRevisaoDoMapa'][number] & { fase: string })[]
  pendencias: { fase: string; texto: string }[]
  /** campos do currículo derivados deterministicamente na projeção (proveniência; ver projecao.ts), por unidade */
  derivacoes: Record<string, DerivacaoConceitos & { fase: string; idLocal: string }>
  nota: string
}

/**
 * Versão das regras de composição. Entra na chave do cache da composição salva: mudou a regra (por exemplo, a
 * projeção no contrato curricular), as mesmas expansões são compostas de novo em vez de reaproveitar o resultado antigo.
 * 2: projeção de workshop sem conceitos (projecao.ts).
 */
export const VERSAO_COMPOSICAO = 2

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
        manifesto.unidades[id] = { fase: f.id, idLocal: u.id, conhecimentos, requisitosDeOutrasFases, marcos: marcos ?? [], pratica }
        const { unidade: base, derivacao } = projetarUnidade(u, m.inventario)
        if (derivacao) manifesto.derivacoes[id] = { ...derivacao, fase: f.id, idLocal: u.id }
        for (const mk of marcos ?? []) manifesto.marcos[mk] = { fase: f.id, unidades: [...(manifesto.marcos[mk]?.unidades ?? []), id] }
        const pre = [...u.preRequisitos.map((r) => g(f.id, r)), ...externos]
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
