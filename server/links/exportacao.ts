/**
 * Exportação JSON (LK-309) no formato próprio `rickos-links` v1, o mesmo que a importação restaura.
 * - integral: recuperação/backup (notas, motivo, datas, aberturas, grupo de origem, projetos).
 * - compartilhar: só URL, título, finalidade, categoria, tags e descrição; links com URL sensível
 *   (credenciais/tokens) ou internos ficam de fora, e são contados em `omitidos`.
 */
import { FORMATO_JSON, LIMITES_IMPORTACAO, VERSAO_JSON, type ArquivoJson, type ItemJson } from '../../shared/links/importacao'
import type { FiltrosLinks, LinkV2 } from '../../shared/links/tipos'
import * as repo from './repo'

export interface PedidoExportacao {
  escopo: 'tudo' | 'ids' | 'filtros'
  ids?: number[]
  filtros?: FiltrosLinks
  modo: 'integral' | 'compartilhar'
}

export interface ResultadoExportacao {
  arquivo: ArquivoJson
  omitidos: number
}

function item(l: LinkV2, categoria: string | null, integral: boolean): ItemJson {
  const base: ItemJson = { url: l.url, titulo: l.title, finalidade: l.purpose, categoria, tags: l.tags.map((t) => t.name), descricao: l.description }
  if (!integral) return base
  return {
    ...base,
    nota: l.note,
    motivo: l.reason,
    marcado: l.checked,
    fixado: l.pinned,
    arquivadoEm: l.archivedAt,
    criadoEm: l.createdAt,
    atualizadoEm: l.updatedAt,
    ultimoAcesso: l.lastOpenedAt,
    aberturas: l.openCount,
    origem: l.source,
    grupoOrigem: l.originGroup,
    projetos: l.projects.map((p) => ({ id: p.id, nome: p.name }))
  }
}

export async function exportar(p: PedidoExportacao): Promise<ResultadoExportacao> {
  const max = LIMITES_IMPORTACAO.itens
  const ids =
    p.escopo === 'ids'
      ? (p.ids ?? []).slice(0, max)
      : await repo.idsQueCasam(p.escopo === 'filtros' ? (p.filtros ?? {}) : { arquivados: 'todos' }, 'recentes', max)
  const integral = p.modo !== 'compartilhar'
  const links = ids.length ? await repo.obterVarios(ids) : []
  const cats = await repo.listarCategorias()
  const nomeCat = new Map(cats.map((c) => [c.id, c.name]))
  const incluidos = integral ? links : links.filter((l) => !l.sensivel && !l.interno)
  const tagsUsadas = new Set(incluidos.flatMap((l) => l.tags.map((t) => t.name)))
  const catsUsadas = new Set(incluidos.map((l) => l.categoryId).filter((c): c is number => c !== null))
  return {
    omitidos: links.length - incluidos.length,
    arquivo: {
      formato: FORMATO_JSON,
      versao: VERSAO_JSON,
      modo: integral ? 'integral' : 'compartilhar',
      exportadoEm: new Date().toISOString(),
      categorias: cats.filter((c) => catsUsadas.has(c.id)).map((c) => ({ nome: c.name, cor: c.color, icone: c.icon, ordem: c.sortOrder })),
      tags: (await repo.listarTags()).filter((t) => tagsUsadas.has(t.name)).map((t) => ({ nome: t.name, cor: t.color ?? null })),
      links: incluidos.map((l) => item(l, l.categoryId === null ? null : (nomeCat.get(l.categoryId) ?? null), integral))
    }
  }
}
