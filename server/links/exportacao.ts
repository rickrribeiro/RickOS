/**
 * Exportação JSON (LK-309) no formato próprio `rickos-links` v1, o mesmo que a importação restaura.
 * - integral: recuperação/backup (notas, motivo, datas, aberturas, grupo de origem, projetos, recorrência, consumo,
 *   fila e, desde a L5, coleções com os membros exportados; em "tudo", também sessões e filtros salvos).
 * - compartilhar: só URL, título, finalidade, categoria, tags e descrição; links com URL sensível
 *   (credenciais/tokens) ou internos ficam de fora, e são contados em `omitidos`.
 */
import { FORMATO_JSON, LIMITES_IMPORTACAO, VERSAO_JSON, type ArquivoJson, type ColecaoJson, type FiltroSalvoJson, type ItemJson, type SessaoJson } from '../../shared/links/importacao'
import type { FiltrosLinks, LinkV2 } from '../../shared/links/tipos'
import * as repo from './repo'
import { all, ler } from './repo'
import { listarFiltros } from './rotina'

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

let estudosDe = new Map<number, string[]>()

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
    projetos: l.projects.map((p) => ({ id: p.id, nome: p.name })),
    recorrencia: l.recurrence,
    recorrenciaUltima: l.recurLastDoneOn,
    recorrenciaResultado: l.recurLastOutcome,
    intencao: l.consumeIntent,
    estadoConsumo: l.consumeState,
    consumidoEm: l.consumedAt,
    posicaoFila: l.queuePosition,
    naFilaDesde: l.queuedAt,
    enriquecimento: l.resumo ? { resumo: l.resumo.summary, conceitos: l.resumo.keyPoints, palavrasChave: l.resumo.keywords, geradoEm: l.resumo.generatedAt } : null,
    estudos: estudosDe.get(l.id) ?? []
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
  estudosDe = new Map()
  if (integral) {
    for (const r of await ler((db) => all<{ linkId: number; name: string }>(db, 'SELECT ls.linkId, t.name FROM link_study ls JOIN study_topics t ON t.id = ls.topicId'))) {
      estudosDe.set(r.linkId, [...(estudosDe.get(r.linkId) ?? []), r.name])
    }
  }
  const extras = integral ? await extrasIntegral(incluidos, p.escopo === 'tudo') : {}
  return {
    omitidos: links.length - incluidos.length,
    arquivo: {
      ...extras,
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

/** Coleções (só com os membros exportados) e, se for tudo, sessões e filtros salvos (com refs por nome). */
async function extrasIntegral(links: LinkV2[], tudo: boolean): Promise<Pick<ArquivoJson, 'colecoes' | 'sessoes' | 'filtrosSalvos'>> {
  const urlDe = new Map(links.map((l) => [l.id, l.url]))
  const dados = await ler((db) => ({
    colecoes: all<{ id: number; name: string; description: string | null; color: string; icon: string | null; favorite: number; sortOrder: number }>(db, 'SELECT * FROM link_collections ORDER BY sortOrder'),
    membros: all<{ collectionId: number; linkId: number }>(db, 'SELECT collectionId, linkId FROM link_collection_items ORDER BY collectionId, position'),
    sessoes: tudo ? all<{ id: number; name: string; note: string | null; source: string; capturedAt: string; archivedAt: string | null }>(db, 'SELECT * FROM link_sessions ORDER BY capturedAt') : [],
    itens: tudo ? all<{ sessionId: number; windowIndex: number; url: string; title: string | null }>(db, 'SELECT sessionId, windowIndex, url, title FROM link_session_items ORDER BY sessionId, position') : [],
    categorias: all<{ id: number; name: string }>(db, 'SELECT id, name FROM link_categories'),
    tags: all<{ id: number; name: string }>(db, 'SELECT id, name FROM link_tags')
  }))
  const colecoes: ColecaoJson[] = dados.colecoes
    .map((c) => ({
      nome: c.name,
      descricao: c.description,
      cor: c.color,
      icone: c.icon,
      favorita: c.favorite === 1,
      ordem: c.sortOrder,
      links: dados.membros.filter((m) => m.collectionId === c.id && urlDe.has(m.linkId)).map((m) => urlDe.get(m.linkId)!)
    }))
    .filter((c) => tudo || c.links.length > 0)
  const sessoes: SessaoJson[] = dados.sessoes.map((s) => ({
    nome: s.name,
    nota: s.note,
    origem: s.source,
    capturadaEm: s.capturedAt,
    arquivadaEm: s.archivedAt,
    itens: dados.itens.filter((i) => i.sessionId === s.id).map((i) => ({ url: i.url, titulo: i.title, janela: i.windowIndex }))
  }))
  const nomeCol = new Map(dados.colecoes.map((c) => [c.id, c.name]))
  const nomeCat = new Map(dados.categorias.map((c) => [c.id, c.name]))
  const nomeTag = new Map(dados.tags.map((t) => [t.id, t.name]))
  const filtrosSalvos: FiltroSalvoJson[] = tudo
    ? (await listarFiltros()).map((f) => ({
        nome: f.name,
        consulta: f.query as Record<string, unknown>,
        fixado: f.pinned,
        ordem: f.sortOrder,
        refs: {
          categoria: typeof f.query.categoriaId === 'number' ? (nomeCat.get(f.query.categoriaId) ?? null) : null,
          tags: (f.query.tagIds ?? []).map((id) => nomeTag.get(id)).filter((n): n is string => !!n),
          colecao: typeof f.query.colecaoId === 'number' ? (nomeCol.get(f.query.colecaoId) ?? null) : null
        }
      }))
    : []
  return { colecoes, ...(tudo ? { sessoes, filtrosSalvos } : {}) }
}
