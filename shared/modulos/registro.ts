/**
 * Registro de módulos (Fase 3, entrega 3.5; docs/arquitetura/modulos.md). Puro: servidor e front usam o mesmo
 * algoritmo sobre os seus manifestos estáticos. Sem plugins dinâmicos: a lista vem de um arquivo de composição
 * (`server/modulos.ts`, `src/modulos/index.ts`), uma linha por módulo, em ordem alfabética.
 */

export interface ManifestoBase {
  /** Id do módulo no mapa de arquitetura (`scripts/arquitetura/mapa.ts`), ex.: `entretenimento`. */
  id: string
  /** Outros módulos cujo manifesto precisa estar registrado (e vir antes na ordem de registro). */
  dependeDe?: readonly string[]
}

/** Identidades que não podem se repetir entre módulos, por espécie (canais, páginas, jobs, migrações…). */
export type Identidades = Record<string, readonly string[]>

export class ErroDeRegistro extends Error {
  constructor(readonly problemas: string[]) {
    super(`[rickOS] registro de módulos inválido:\n  - ${problemas.join('\n  - ')}`)
  }
}

/**
 * Valida e ordena: ids válidos e únicos; dependências existentes e sem ciclo; nenhuma identidade repetida entre
 * módulos (nem dentro de um). Ordem determinística: topológica, com desempate alfabético (independe da ordem da
 * lista). Qualquer problema: lança `ErroDeRegistro` com TODOS os problemas (falha explícita no boot e nos testes).
 */
export function montarRegistro<M extends ManifestoBase>(manifestos: readonly M[], identidades: (m: M) => Identidades = () => ({})): M[] {
  const problemas: string[] = []
  const porId = new Map<string, M>()
  for (const m of manifestos) {
    if (!/^[a-z][a-zA-Z0-9]*$/.test(m.id)) problemas.push(`id de módulo inválido: "${m.id}"`)
    if (porId.has(m.id)) problemas.push(`módulo registrado duas vezes: ${m.id}`)
    porId.set(m.id, m)
  }
  for (const m of manifestos)
    for (const d of m.dependeDe ?? []) {
      if (d === m.id) problemas.push(`${m.id} depende de si mesmo`)
      else if (!porId.has(d)) problemas.push(`${m.id} depende de ${d}, que não está registrado`)
    }

  const donos = new Map<string, string>()
  for (const m of manifestos)
    for (const [especie, valores] of Object.entries(identidades(m)))
      for (const valor of valores) {
        const chave = `${especie} ${valor}`
        const outro = donos.get(chave)
        if (outro) problemas.push(`${especie} "${valor}" declarado por ${outro} e por ${m.id}`)
        else donos.set(chave, m.id)
      }

  // ordem topológica (Kahn), desempate alfabético
  const pendentes = new Map([...porId.keys()].map((id) => [id, new Set((porId.get(id)!.dependeDe ?? []).filter((d) => porId.has(d) && d !== id))]))
  const ordem: M[] = []
  while (pendentes.size) {
    const prontos = [...pendentes].filter(([, deps]) => deps.size === 0).map(([id]) => id).sort()
    if (!prontos.length) {
      problemas.push(`ciclo de dependências entre módulos: ${[...pendentes.keys()].sort().join(', ')}`)
      break
    }
    for (const id of prontos) {
      ordem.push(porId.get(id)!)
      pendentes.delete(id)
      for (const deps of pendentes.values()) deps.delete(id)
    }
  }
  if (problemas.length) throw new ErroDeRegistro(problemas)
  return ordem
}

/**
 * Encaixa itens de navegação declarados por módulos nos grupos da sidebar: no grupo `grupo`, depois de `depoisDe`, antes de `antesDe`
 * ou no fim, na ordem do registro. Grupo ou âncora inexistente: erro explícito (o item não some calado).
 */
export function encaixarNavegacao<I extends { id: string }, G extends { key: string; items: I[] }>(
  grupos: readonly G[],
  itens: readonly { grupo: string; depoisDe?: string; antesDe?: string; item: I }[]
): G[] {
  const out = grupos.map((g) => ({ ...g, items: [...g.items] }))
  const problemas: string[] = []
  for (const n of itens) {
    const g = out.find((x) => x.key === n.grupo)
    if (!g) {
      problemas.push(`navegação: grupo "${n.grupo}" não existe (página ${n.item.id})`)
      continue
    }
    if (out.some((x) => x.items.some((i) => i.id === n.item.id))) problemas.push(`navegação: página "${n.item.id}" já está na sidebar`)
    if (n.depoisDe !== undefined && n.antesDe !== undefined) {
      problemas.push(`navegação: página "${n.item.id}" com depoisDe e antesDe (use um só)`)
      continue
    }
    const ancora = n.antesDe ?? n.depoisDe
    const i = ancora === undefined ? g.items.length : g.items.findIndex((x) => x.id === ancora)
    if (i < 0) problemas.push(`navegação: página "${ancora}" não está no grupo "${n.grupo}"`)
    else g.items.splice(n.depoisDe !== undefined ? i + 1 : i, 0, n.item)
  }
  if (problemas.length) throw new ErroDeRegistro(problemas)
  return out
}
