/**
 * Links V2 — filtros → SQL (LK-106). Sempre parametrizado; termo normalizado como o `searchText`;
 * `%`, `_` e `\` escapados; ordem sempre com `id` como desempate (ADR-L06).
 */
import { escaparLike, normalizarTexto } from '../../shared/links/url'
import { ehFinalidade, type FiltrosLinks, type OrdemLinks } from '../../shared/links/tipos'

export type Param = string | number | null

export interface Consulta {
  where: string
  params: Param[]
}

const MAX_TERMOS = 8

export const ORDEM_SQL: Record<OrdemLinks, string> = {
  recentes: 'l.createdAt DESC, l.id DESC',
  atualizados: 'l.updatedAt DESC, l.id DESC',
  titulo: 'l.title COLLATE NOCASE ASC, l.id ASC',
  ultimo_acesso: 'l.lastOpenedAt IS NULL, l.lastOpenedAt DESC, l.id DESC',
  mais_abertos: 'l.openCount DESC, l.lastOpenedAt IS NULL, l.lastOpenedAt DESC, l.id DESC',
  manual: 'l.pinned DESC, l.sortOrder IS NULL, l.sortOrder ASC, l.id ASC'
}

export function termosDaBusca(termo: string | undefined): string[] {
  return normalizarTexto(termo).split(' ').filter(Boolean).slice(0, MAX_TERMOS)
}

/**
 * Monta o WHERE. `projetosPorTermo` resolve, em JS, quais projetos casam com cada termo (nomes de projeto não
 * têm chave normalizada no banco; são poucos).
 */
export function montarWhere(f: FiltrosLinks, projetosPorTermo: (termo: string) => number[] = () => []): Consulta {
  const w: string[] = []
  const p: Param[] = []
  const lista = (n: number): string => Array(n).fill('?').join(', ')

  const arq = f.arquivados ?? 'nao'
  if (arq === 'nao') w.push('l.archivedAt IS NULL')
  else if (arq === 'sim') w.push('l.archivedAt IS NOT NULL')

  const fins = (f.finalidades ?? []).filter(ehFinalidade)
  if (fins.length) {
    w.push(`l.purpose IN (${lista(fins.length)})`)
    p.push(...fins)
  }
  if (f.categoriaId === 'nenhuma') w.push('l.categoryId IS NULL')
  else if (typeof f.categoriaId === 'number') {
    w.push('l.categoryId = ?')
    p.push(f.categoriaId)
  }
  const tagIds = [...new Set((f.tagIds ?? []).filter((n) => Number.isInteger(n)))]
  if (tagIds.length) {
    if ((f.tagsModo ?? 'qualquer') === 'todas') {
      w.push(`l.id IN (SELECT linkId FROM link_tag_map WHERE tagId IN (${lista(tagIds.length)}) GROUP BY linkId HAVING count(DISTINCT tagId) = ?)`)
      p.push(...tagIds, tagIds.length)
    } else {
      w.push(`l.id IN (SELECT linkId FROM link_tag_map WHERE tagId IN (${lista(tagIds.length)}))`)
      p.push(...tagIds)
    }
  }
  if (f.semTags) w.push('NOT EXISTS (SELECT 1 FROM link_tag_map m WHERE m.linkId = l.id)')
  if (typeof f.projetoId === 'number') {
    w.push('l.id IN (SELECT linkId FROM link_projects WHERE projectId = ?)')
    p.push(f.projetoId)
  }
  if (typeof f.estudoId === 'number') {
    w.push('l.id IN (SELECT linkId FROM link_study WHERE topicId = ?)')
    p.push(f.estudoId)
  }
  if (typeof f.colecaoId === 'number') {
    w.push('l.id IN (SELECT linkId FROM link_collection_items WHERE collectionId = ?)')
    p.push(f.colecaoId)
  }
  if (f.dominio) {
    w.push('l.domain = ?')
    p.push(f.dominio.trim().toLowerCase().replace(/^www\./, ''))
  }
  const intervalo = (col: string, de?: string, ate?: string): void => {
    if (de) {
      w.push(`l.${col} >= ?`)
      p.push(de)
    }
    if (ate) {
      w.push(`l.${col} < ?`)
      p.push(ate)
    }
  }
  intervalo('createdAt', f.criadoDe, f.criadoAte)
  intervalo('lastOpenedAt', f.abertoDe, f.abertoAte)
  if (f.nuncaAberto) w.push('l.lastOpenedAt IS NULL')
  if (f.origem) {
    w.push('l.source = ?')
    p.push(f.origem)
  }
  if (f.marcados) w.push('l.checked = 1')
  if (typeof f.importId === 'number') {
    w.push('l.importId = ?')
    p.push(f.importId)
  }

  for (const termo of termosDaBusca(f.termo)) {
    const like = `%${escaparLike(termo)}%`
    const partes = [
      "l.searchText LIKE ? ESCAPE '\\'",
      "l.categoryId IN (SELECT id FROM link_categories WHERE nameKey LIKE ? ESCAPE '\\')",
      "l.id IN (SELECT m.linkId FROM link_tag_map m JOIN link_tags t ON t.id = m.tagId WHERE t.nameKey LIKE ? ESCAPE '\\')",
      // L7: resumo, conceitos e palavras-chave entram na busca convencional
      "l.id IN (SELECT linkId FROM link_enrichment WHERE searchText LIKE ? ESCAPE '\\')"
    ]
    p.push(like, like, like, like)
    const proj = projetosPorTermo(termo)
    if (proj.length) {
      partes.push(`l.id IN (SELECT linkId FROM link_projects WHERE projectId IN (${lista(proj.length)}))`)
      p.push(...proj)
    }
    w.push(`(${partes.join(' OR ')})`)
  }
  return { where: w.length ? `WHERE ${w.join(' AND ')}` : '', params: p }
}
