import type { Manifesto } from './compor'
import { contratoDaFase, shaCanonico, shaContrato } from './mapa'
import type { ExpansaoFase, MapaPlanner } from './tipos'

/**
 * Impacto de uma mudança no plano (mapa novo, fase regenerada, edição), DETERMINÍSTICO e sem IA.
 * O hash do contrato não é a única informação: a regeneração de uma fase pode mudar as suas ENTREGAS
 * e, com elas, os pré-requisitos resolvidos das fases que consomem esses conhecimentos.
 *
 * Situação de cada fase:
 * - `regenerar`: sem expansão vigente, ou o contrato derivado do mapa mudou → precisa de nova chamada;
 * - `compativel`: contrato igual e todos os requisitos de outras fases continuam resolvidos do mesmo jeito;
 * - `revalidar`: contrato igual, mas a resolução de algum requisito mudou (a fase fornecedora mudou suas
 *   entregas) e continua satisfeita → NÃO precisa de nova chamada; a composição refeita revalida;
 * - `aguarda-fornecedor`: contrato igual, mas uma fase fornecedora precisa ser regenerada → esta fase NÃO é
 *   regenerada; é revalidada depois que o fornecedor tiver nova expansão;
 * - `dependencia-quebrada`: um requisito deixou de ter entrega (ou o fornecedor precisa ser regenerado)
 *   → decidir entre corrigir o fornecedor ou regenerar esta fase; nada é regenerado sozinho.
 * A composição precisa ser refeita quando o mapa ou qualquer expansão difere da última composição.
 * Partes substituídas continuam arquivadas (`descartada`/`invalidada`), nunca apagadas.
 */
export type SituacaoFase = 'regenerar' | 'compativel' | 'revalidar' | 'aguarda-fornecedor' | 'dependencia-quebrada'

export interface ImpactoPlano {
  fases: { faseId: string; situacao: SituacaoFase; motivos: string[] }[]
  composicao: 'inexistente' | 'vigente' | 'refazer'
  motivosComposicao: string[]
}

export function analisarImpacto(m: MapaPlanner, vigentes: Record<string, { expansao: ExpansaoFase; contratoSha: string } | undefined>, ultimaComposicao: Manifesto | null): ImpactoPlano {
  const posFase = new Map(m.fases.map((f, i) => [f.id, i]))
  const faseDeK = new Map(m.inventario.map((k) => [k.id, k.fase]))
  const precisaRegenerar = new Set<string>()
  for (const f of m.fases) {
    const v = vigentes[f.id]
    if (!v || v.contratoSha !== shaContrato(contratoDaFase(m, f.id))) precisaRegenerar.add(f.id)
  }
  // resolução anterior, por (fase consumidora, K) → unidades locais do fornecedor
  const anterior = new Map<string, string>()
  if (ultimaComposicao) {
    const local = new Map<string, string>()
    for (const f of ultimaComposicao.fases) for (const [l, g] of Object.entries(f.ids)) local.set(g, `${f.faseId}/${l}`)
    for (const r of ultimaComposicao.requisitosResolvidos) {
      const consumidor = ultimaComposicao.unidades[r.unidade]?.fase
      if (consumidor) anterior.set(`${consumidor}|${r.conhecimento}`, JSON.stringify(r.unidades.map((u) => local.get(u) ?? u)))
    }
  }

  const fases: ImpactoPlano['fases'] = m.fases.map((f) => {
    if (precisaRegenerar.has(f.id)) return { faseId: f.id, situacao: 'regenerar' as const, motivos: [vigentes[f.id] ? 'o contrato da fase mudou' : 'sem expansão vigente'] }
    const motivos: string[] = []
    let quebrada = false
    let aguarda = false
    let mudou = false
    const requisitos = new Set(vigentes[f.id]!.expansao.unidades.flatMap((u) => u.requisitosDeOutrasFases))
    for (const k of requisitos) {
      const origem = faseDeK.get(k)
      if (!origem || (posFase.get(origem) ?? Infinity) >= (posFase.get(f.id) ?? -1)) {
        quebrada = true
        motivos.push(`${k} não pertence a uma fase anterior`)
        continue
      }
      if (precisaRegenerar.has(origem)) {
        aguarda = true
        motivos.push(`${k} vem de ${origem}, que precisa ser regenerada`)
        continue
      }
      const entrega = vigentes[origem]!.expansao.entregas.find((e) => e.conhecimento === k)
      if (!entrega || !entrega.unidades.length) {
        quebrada = true
        motivos.push(`${origem} deixou de entregar ${k}`)
        continue
      }
      const agora = JSON.stringify(entrega.unidades.map((u) => `${origem}/${u}`))
      const antes = anterior.get(`${f.id}|${k}`)
      if (antes !== undefined && antes !== agora) {
        mudou = true
        motivos.push(`${k}: entrega de ${origem} mudou (${antes} → ${agora})`)
      }
    }
    return { faseId: f.id, situacao: quebrada ? 'dependencia-quebrada' : aguarda ? 'aguarda-fornecedor' : mudou ? 'revalidar' : 'compativel', motivos }
  })

  if (!ultimaComposicao) return { fases, composicao: 'inexistente', motivosComposicao: [] }
  const motivosComposicao: string[] = []
  if (ultimaComposicao.mapaSha !== shaCanonico(m)) motivosComposicao.push('o mapa mudou')
  const shaDe = new Map(ultimaComposicao.fases.map((f) => [f.faseId, f.expansaoSha]))
  for (const f of m.fases) {
    const v = vigentes[f.id]
    if (!v) motivosComposicao.push(`${f.id} sem expansão vigente`)
    else if (shaDe.get(f.id) !== shaCanonico(v.expansao)) motivosComposicao.push(`${f.id} mudou desde a última composição`)
  }
  return { fases, composicao: motivosComposicao.length ? 'refazer' : 'vigente', motivosComposicao }
}
