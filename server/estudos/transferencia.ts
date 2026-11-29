import { TABLES, type TopicData } from './bundle'

/**
 * Conferência de transferência de um tópico entre instâncias (exportar → importar → exportar de novo).
 * Na importação os ids numéricos mudam (remapeamento seguro); todo o resto precisa chegar igual: uids,
 * conteúdo JSON (mapa, inventário, expansões, manifesto, proveniência, vínculos, revisões e achados),
 * hashes e status. A normalização troca cada id pela posição da linha na sua tabela (ordem de id) e cada
 * chave estrangeira pela posição do pai — assim as duas cópias ficam comparáveis.
 */
type Row = Record<string, string | number | null>

const CAMPOS_INSTANCIA = new Set(['categoryId'])

export function normalizarTopico(d: TopicData): Record<string, unknown> {
  const pos: Record<string, Map<number, number>> = { study_topics: new Map([[Number(d.topic.id), 0]]) }
  for (const spec of TABLES) {
    const rows = d.tables[spec.table] ?? []
    pos[spec.table] = new Map([...rows].sort((a, b) => Number(a.id) - Number(b.id)).map((r, i) => [Number(r.id), i]))
  }
  const tabelas: Record<string, Row[]> = {}
  for (const spec of TABLES) {
    const rows = d.tables[spec.table]
    if (!rows) continue
    tabelas[spec.table] = [...rows]
      .sort((a, b) => Number(a.id) - Number(b.id))
      .map((r) => {
        const o: Row = {}
        for (const [k, v] of Object.entries(r)) {
          if (k === 'id') o[k] = `#${pos[spec.table].get(Number(v))}`
          else if (k in spec.refs && v != null) {
            const p = pos[spec.refs[k]]?.get(Number(v))
            o[k] = p == null ? `?${spec.refs[k]}` : `#${p}`
          } else if (spec.table === 'study_checkpoints' && k === 'refId' && v != null) o[k] = '#ref'
          else if (CAMPOS_INSTANCIA.has(k)) o[k] = v == null ? null : d.categories?.[String(v)] ?? '?categoria'
          else o[k] = v
        }
        return o
      })
  }
  const { id: _id, ...topico } = d.topic
  void _id
  return { topico, tabelas }
}

export interface ComparacaoCopias {
  iguais: boolean
  porTabela: Record<string, { origem: number; destino: number }>
  diferencas: string[]
}

/** Compara duas cópias do mesmo tópico (normalizadas). Lista no máximo 50 diferenças, sem conteúdo. */
export function compararCopias(a: TopicData, b: TopicData): ComparacaoCopias {
  const na = normalizarTopico(a) as { topico: Row; tabelas: Record<string, Row[]> }
  const nb = normalizarTopico(b) as { topico: Row; tabelas: Record<string, Row[]> }
  const diferencas: string[] = []
  for (const k of new Set([...Object.keys(na.topico), ...Object.keys(nb.topico)])) if (JSON.stringify(na.topico[k]) !== JSON.stringify(nb.topico[k])) diferencas.push(`study_topics.${k}`)
  const porTabela: ComparacaoCopias['porTabela'] = {}
  for (const t of new Set([...Object.keys(na.tabelas), ...Object.keys(nb.tabelas)])) {
    const x = na.tabelas[t] ?? []
    const y = nb.tabelas[t] ?? []
    porTabela[t] = { origem: x.length, destino: y.length }
    if (x.length !== y.length) diferencas.push(`${t}: ${x.length} → ${y.length} linhas`)
    for (let i = 0; i < Math.min(x.length, y.length); i++)
      for (const k of new Set([...Object.keys(x[i]), ...Object.keys(y[i])])) if (JSON.stringify(x[i][k]) !== JSON.stringify(y[i][k])) diferencas.push(`${t}[${i}].${k}`)
  }
  return { iguais: diferencas.length === 0, porTabela, diferencas: diferencas.slice(0, 50) }
}
