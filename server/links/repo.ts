/**
 * Links V2 — repositório (LK-103, LK-104, LK-106, LK-107). Docs: docs/links/arquitetura.md.
 *
 * - Toda escrita: transação síncrona → COMMIT → saveDb(). Se o saveDb() falhar, o erro PROPAGA: nada é
 *   informado como salvo (CA-LOTE-5).
 * - NENHUMA função daqui chama IA (testado em semIa.test.ts).
 * - A coluna legada `tags` (JSON) é mantida espelhada a cada mudança de tags (ADR-L01): a versão anterior do app
 *   continua vendo as tags, e os canais legados passam por aqui, sem divergência silenciosa.
 */
import crypto from 'crypto'
import type { Database } from 'sql.js'
import { getDb, saveDb } from '../database/db'
import { broadcast } from '../events'
import { tt } from '../i18n'
import {
  classificarRisco, dominio, nomeExibido, nomeKey, normalizarTexto, redigir, textoDeBusca, tituloProvisorio,
  urlAbrir, urlKey, validarUrl
} from '../../shared/links/url'
import {
  ehFinalidade, ESTADOS_CONSUMO, FINALIDADES, INTENCOES, LIMITES, type EstadoConsumo, type IntencaoConsumo, ORDENS, type CategoriaLinks, type ContagensLinks, type DadosLink, type Finalidade,
  type FiltrosLinks, type LinkV2, type OperacaoLote, type OrdemLinks, type PaginaLinks, type PatchLink, type PreviaLote,
  type PreviaMesclagem, type ProjetoResumo, type ResumoLink, type RedundanciaTag, type ResultadoLote, type SugestaoTag, type TagLinks,
  type TagResumo
} from '../../shared/links/tipos'
import { montarWhere, ORDEM_SQL, type Param } from './busca'
import { ehData, validarRegra, type RegraRecorrencia } from '../../shared/links/recorrencia'

// ── SQL ──────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>

export function all<T = Row>(db: Database, sql: string, params: Param[] = []): T[] {
  const st = db.prepare(sql)
  try {
    st.bind(params as never)
    const out: T[] = []
    while (st.step()) out.push(st.getAsObject() as T)
    return out
  } finally {
    st.free()
  }
}
export const one = <T = Row>(db: Database, sql: string, params: Param[] = []): T | null => all<T>(db, sql, params)[0] ?? null
export function exec(db: Database, sql: string, params: Param[] = []): void {
  const st = db.prepare(sql)
  try {
    st.run(params as never)
  } finally {
    st.free()
  }
}
export const lastId = (db: Database): number => Number(one<{ id: number }>(db, 'SELECT last_insert_rowid() AS id')?.id ?? 0)
export const ph = (n: number): string => Array(n).fill('?').join(', ')

/** Divide listas grandes para não estourar o limite de parâmetros do SQLite. */
export function emBlocos<T>(xs: T[], n = 500): T[][] {
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n))
  return out
}

let relogio = (): Date => new Date()
/** Só para testes. */
export function definirRelogio(fn: (() => Date) | null): void {
  relogio = fn ?? ((): Date => new Date())
}
export const agora = (): string => relogio().toISOString()

export async function tx<T>(fn: (db: Database) => T, evento = true): Promise<T> {
  const db = await getDb()
  db.run('BEGIN')
  let r: T
  try {
    r = fn(db)
    db.run('COMMIT')
  } catch (e) {
    try {
      db.run('ROLLBACK')
    } catch {
      /* nada a desfazer */
    }
    throw e
  }
  saveDb() // depois do COMMIT; se falhar, o erro chega ao cliente (nada de "salvo")
  if (evento) broadcast('links:changed', {})
  return r
}
export const ler = async <T>(fn: (db: Database) => T): Promise<T> => fn(await getDb())

// ── Validação ────────────────────────────────────────────────────────────────

function erroUrl(motivo: string): Error {
  const chave = {
    vazia: 'links.erro.urlVazia',
    esquema_perigoso: 'links.erro.esquemaPerigoso',
    esquema_nao_permitido: 'links.erro.esquemaNaoPermitido',
    longa_demais: 'links.erro.urlLonga'
  }[motivo] as Parameters<typeof tt>[0] | undefined
  return new Error(tt(chave ?? 'links.erro.urlInvalida'))
}

function validarUrlOuFalhar(raw: unknown): string {
  const v = validarUrl(typeof raw === 'string' ? raw : '')
  if (!v.ok) throw erroUrl(v.motivo)
  return v.original
}

export function texto(v: unknown, max: number = LIMITES.texto): string | null {
  if (v === null || v === undefined) return null
  if (typeof v !== 'string') throw new Error(tt('links.erro.dadosInvalidos'))
  const t = v.trim()
  if (t.length > max) throw new Error(tt('links.erro.textoLongo', { max }))
  return t || null
}

export function idValido(v: unknown): number {
  if (!Number.isInteger(v) || (v as number) <= 0) throw new Error(tt('links.erro.dadosInvalidos'))
  return v as number
}

export function idsValidos(v: unknown, max: number = LIMITES.lote): number[] {
  if (!Array.isArray(v)) throw new Error(tt('links.erro.dadosInvalidos'))
  const ids = [...new Set(v.map(idValido))]
  if (ids.length > max) throw new Error(tt('links.erro.loteGrande', { max }))
  return ids
}

// ── Leitura e montagem do DTO ────────────────────────────────────────────────

interface LinhaLink {
  id: number
  title: string
  url: string
  checked: number
  lastOpenedAt: string | null
  createdAt: string
  purpose: string
  archivedAt: string | null
  domain: string | null
  description: string | null
  note: string | null
  reason: string | null
  categoryId: number | null
  pinned: number
  sortOrder: number | null
  openCount: number
  updatedAt: string | null
  source: string
  isInternal: number
  importId: number | null
  originGroup: string | null
  recurrence: string | null
  recurLastDoneOn: string | null
  recurLastOutcome: string | null
  recurSnoozedUntil: string | null
  consumeIntent: string | null
  consumeState: string | null
  consumedAt: string | null
  queuePosition: number | null
  queuedAt: string | null
}

const COLS_L4 = ', l.recurrence, l.recurLastDoneOn, l.recurLastOutcome, l.recurSnoozedUntil, l.consumeIntent, l.consumeState, l.consumedAt, l.queuePosition, l.queuedAt'
const COLS = 'l.id, l.title, l.url, l.checked, l.lastOpenedAt, l.createdAt, l.purpose, l.archivedAt, l.domain, l.description, l.note, l.reason, l.categoryId, l.pinned, l.sortOrder, l.openCount, l.updatedAt, l.source, l.isInternal, l.importId, l.originGroup' + COLS_L4

/** Carrega tags e projetos de uma página inteira com uma consulta por relação (sem N+1). */
function montar(db: Database, linhas: LinhaLink[]): LinkV2[] {
  const ids = linhas.map((l) => l.id)
  const tags = new Map<number, TagResumo[]>()
  const projs = new Map<number, ProjetoResumo[]>()
  const resumos = new Map<number, ResumoLink>()
  for (const bloco of emBlocos(ids)) {
    for (const r of all<{ linkId: number; summary: string; keyPoints: string; keywords: string; generatedAt: string }>(
      db,
      `SELECT linkId, summary, keyPoints, keywords, generatedAt FROM link_enrichment WHERE linkId IN (${ph(bloco.length)})`,
      bloco
    )) {
      resumos.set(r.linkId, { summary: r.summary, keyPoints: listaJson(r.keyPoints), keywords: listaJson(r.keywords), generatedAt: r.generatedAt })
    }
    for (const r of all<{ linkId: number; id: number; name: string; color: string | null }>(
      db,
      `SELECT m.linkId, t.id, t.name, t.color FROM link_tag_map m JOIN link_tags t ON t.id = m.tagId WHERE m.linkId IN (${ph(bloco.length)}) ORDER BY t.nameKey`,
      bloco
    )) {
      const arr = tags.get(r.linkId) ?? []
      arr.push({ id: r.id, name: r.name, color: r.color })
      tags.set(r.linkId, arr)
    }
    for (const r of all<{ linkId: number; id: number; name: string }>(
      db,
      `SELECT lp.linkId, p.id, p.name FROM link_projects lp JOIN projects p ON p.id = lp.projectId WHERE lp.linkId IN (${ph(bloco.length)}) ORDER BY p.name COLLATE NOCASE`,
      bloco
    )) {
      const arr = projs.get(r.linkId) ?? []
      arr.push({ id: r.id, name: r.name })
      projs.set(r.linkId, arr)
    }
  }
  return linhas.map((l) => {
    const risco = classificarRisco(l.url)
    return {
      id: l.id,
      url: l.url,
      abrir: urlAbrir(l.url),
      urlExibicao: redigir(l.url),
      sensivel: risco.sensivel,
      interno: risco.interno,
      title: l.title,
      domain: l.domain,
      purpose: ehFinalidade(l.purpose) ? l.purpose : 'inbox',
      archivedAt: l.archivedAt,
      description: l.description,
      note: l.note,
      reason: l.reason,
      categoryId: l.categoryId,
      pinned: l.pinned === 1,
      sortOrder: l.sortOrder,
      openCount: l.openCount ?? 0,
      lastOpenedAt: l.lastOpenedAt,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt ?? l.createdAt,
      source: l.source,
      importId: l.importId ?? null,
      originGroup: l.originGroup ?? null,
      checked: l.checked === 1,
      tags: tags.get(l.id) ?? [],
      projects: projs.get(l.id) ?? [],
      recurrence: lerRegra(l.recurrence),
      recurLastDoneOn: l.recurLastDoneOn ?? null,
      recurLastOutcome: l.recurLastOutcome === 'done' || l.recurLastOutcome === 'skipped' ? l.recurLastOutcome : null,
      recurSnoozedUntil: l.recurSnoozedUntil ?? null,
      consumeIntent: (INTENCOES as readonly string[]).includes(l.consumeIntent ?? '') ? (l.consumeIntent as IntencaoConsumo) : null,
      consumeState: (ESTADOS_CONSUMO as readonly string[]).includes(l.consumeState ?? '') ? (l.consumeState as EstadoConsumo) : null,
      consumedAt: l.consumedAt ?? null,
      queuePosition: l.queuePosition ?? null,
      queuedAt: l.queuedAt ?? null,
      resumo: resumos.get(l.id) ?? null
    }
  })
}

export function linhaOuFalhar(db: Database, id: number): LinhaLink {
  const l = one<LinhaLink>(db, `SELECT ${COLS} FROM links l WHERE l.id = ?`, [id])
  if (!l) throw new Error(tt('links.erro.naoEncontrado'))
  return l
}

function projetosQueCasam(db: Database): (termo: string) => number[] {
  let cache: Array<{ id: number; chave: string }> | null = null
  return (termo) => {
    cache ??= all<{ id: number; name: string }>(db, 'SELECT id, name FROM projects').map((p) => ({ id: p.id, chave: normalizarTexto(p.name) }))
    return cache.filter((p) => p.chave.includes(termo)).map((p) => p.id)
  }
}

export async function listar(filtros: FiltrosLinks = {}, ordem: OrdemLinks = 'recentes', limite = 100, offset = 0): Promise<PaginaLinks> {
  const ord = (ORDENS as readonly string[]).includes(ordem) ? ordem : 'recentes'
  const lim = Math.max(1, Math.min(LIMITES.pagina, Math.floor(Number(limite) || 100)))
  const off = Math.max(0, Math.floor(Number(offset) || 0))
  return ler((db) => {
    const { where, params } = montarWhere(filtros ?? {}, projetosQueCasam(db))
    const total = Number(one<{ n: number }>(db, `SELECT count(*) AS n FROM links l ${where}`, params)?.n ?? 0)
    const linhas = all<LinhaLink>(db, `SELECT ${COLS} FROM links l ${where} ORDER BY ${ORDEM_SQL[ord]} LIMIT ? OFFSET ?`, [...params, lim, off])
    return { itens: montar(db, linhas), total }
  })
}

/** Ids que casam com os filtros (para "abrir por tag" e seleção de todos os resultados). */
export async function idsQueCasam(filtros: FiltrosLinks = {}, ordem: OrdemLinks = 'recentes', limite: number = LIMITES.lote): Promise<number[]> {
  return ler((db) => {
    const { where, params } = montarWhere(filtros ?? {}, projetosQueCasam(db))
    return all<{ id: number }>(db, `SELECT l.id FROM links l ${where} ORDER BY ${ORDEM_SQL[ordem] ?? ORDEM_SQL.recentes} LIMIT ?`, [...params, Math.min(limite, 50_000)]).map((r) => r.id)
  })
}

export async function obter(id: number): Promise<LinkV2> {
  return ler((db) => montar(db, [linhaOuFalhar(db, idValido(id))])[0])
}

export async function obterVarios(ids: number[]): Promise<LinkV2[]> {
  const lista = idsValidos(ids)
  return ler((db) => {
    const linhas: LinhaLink[] = []
    for (const b of emBlocos(lista)) linhas.push(...all<LinhaLink>(db, `SELECT ${COLS} FROM links l WHERE l.id IN (${ph(b.length)})`, b))
    const pos = new Map(lista.map((id, i) => [id, i]))
    return montar(db, linhas.sort((a, b) => pos.get(a.id)! - pos.get(b.id)!))
  })
}

export async function contagens(): Promise<ContagensLinks> {
  return ler((db) => {
    const porFinalidade = Object.fromEntries(FINALIDADES.map((f) => [f, 0])) as Record<Finalidade, number>
    for (const r of all<{ purpose: string; n: number }>(db, 'SELECT purpose, count(*) AS n FROM links WHERE archivedAt IS NULL GROUP BY purpose')) {
      if (ehFinalidade(r.purpose)) porFinalidade[r.purpose] = r.n
    }
    const g = one<{ total: number; arquivados: number; marcados: number }>(
      db,
      'SELECT count(*) AS total, sum(archivedAt IS NOT NULL) AS arquivados, sum(checked = 1 AND archivedAt IS NULL) AS marcados FROM links'
    )!
    const total = Number(g.total ?? 0)
    const arquivados = Number(g.arquivados ?? 0)
    return { total, arquivados, ativos: total - arquivados, marcados: Number(g.marcados ?? 0), porFinalidade }
  })
}

// ── Tags (internas) ──────────────────────────────────────────────────────────

/** Devolve o id da tag pelo nameKey, criando com a grafia dada se não existir. */
export function garantirTag(db: Database, nomeBruto: string): number {
  const nome = nomeExibido(nomeBruto)
  const key = nomeKey(nome)
  if (!key) throw new Error(tt('links.erro.nomeObrigatorio'))
  if (nome.length > LIMITES.nomeTag) throw new Error(tt('links.erro.textoLongo', { max: LIMITES.nomeTag }))
  const ex = one<{ id: number }>(db, 'SELECT id FROM link_tags WHERE nameKey = ?', [key])
  if (ex) return ex.id
  exec(db, 'INSERT INTO link_tags (name, nameKey, createdAt) VALUES (?, ?, ?)', [nome, key, agora()])
  return lastId(db)
}

/** Reescreve o JSON legado `links.tags` a partir de `link_tag_map`. */
export function espelharTags(db: Database, linkIds: number[]): void {
  for (const b of emBlocos([...new Set(linkIds)])) {
    const nomes = new Map<number, string[]>(b.map((id) => [id, []]))
    for (const r of all<{ linkId: number; name: string }>(
      db,
      `SELECT m.linkId, t.name FROM link_tag_map m JOIN link_tags t ON t.id = m.tagId WHERE m.linkId IN (${ph(b.length)}) ORDER BY t.nameKey`,
      b
    )) nomes.get(r.linkId)?.push(r.name)
    for (const [id, ns] of nomes) exec(db, 'UPDATE links SET tags = ? WHERE id = ?', [JSON.stringify(ns), id])
  }
}

function definirTagsDoLink(db: Database, linkId: number, nomes: string[]): void {
  if (!Array.isArray(nomes)) throw new Error(tt('links.erro.dadosInvalidos'))
  const limpos = nomes.map((n) => (typeof n === 'string' ? nomeExibido(n) : '')).filter(Boolean)
  if (limpos.length > LIMITES.tagsPorLink) throw new Error(tt('links.erro.muitasTags', { max: LIMITES.tagsPorLink }))
  const ids = [...new Set(limpos.map((n) => garantirTag(db, n)))]
  exec(db, 'DELETE FROM link_tag_map WHERE linkId = ?', [linkId])
  for (const t of ids) exec(db, 'INSERT OR IGNORE INTO link_tag_map (linkId, tagId) VALUES (?, ?)', [linkId, t])
  espelharTags(db, [linkId])
}

function definirProjetosDoLink(db: Database, linkId: number, projectIds: number[]): void {
  const ids = idsValidos(projectIds, 100)
  for (const p of ids) if (!one(db, 'SELECT 1 AS x FROM projects WHERE id = ?', [p])) throw new Error(tt('links.erro.projetoInexistente'))
  exec(db, 'DELETE FROM link_projects WHERE linkId = ?', [linkId])
  for (const p of ids) exec(db, 'INSERT OR IGNORE INTO link_projects (linkId, projectId, createdAt) VALUES (?, ?, ?)', [linkId, p, agora()])
}

export function validarCategoria(db: Database, v: unknown): number | null {
  if (v === null || v === undefined) return null
  const id = idValido(v)
  if (!one(db, 'SELECT 1 AS x FROM link_categories WHERE id = ?', [id])) throw new Error(tt('links.erro.categoriaInexistente'))
  return id
}

// ── CRUD ─────────────────────────────────────────────────────────────────────

/** Recalcula os campos derivados (urlKey, domínio, busca, interno) a partir do estado atual da linha. */
export function recalcularDerivados(db: Database, id: number): void {
  const l = linhaOuFalhar(db, id)
  exec(db, 'UPDATE links SET urlKey = ?, domain = ?, isInternal = ?, searchText = ? WHERE id = ?', [
    urlKey(l.url),
    dominio(l.url),
    classificarRisco(l.url).interno ? 1 : 0,
    textoDeBusca({ title: l.title, url: l.url, description: l.description, note: l.note, reason: l.reason }),
    id
  ])
}

function listaJson(json: string): string[] {
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function lerRegra(json: string | null): RegraRecorrencia | null {
  if (!json) return null
  try {
    return validarRegra(JSON.parse(json))
  } catch {
    return null
  }
}

/** Campos da L4 num INSERT/UPDATE já feito. Mudar a regra limpa o adiamento; concluir grava `consumedAt`. */
function aplicarCamposL4(db: Database, id: number, p: PatchLink): void {
  if ('recurrence' in p) {
    if (p.recurrence === null) exec(db, 'UPDATE links SET recurrence = NULL, recurSnoozedUntil = NULL WHERE id = ?', [id])
    else {
      const r = validarRegra(p.recurrence)
      if (!r) throw new Error(tt('links.erro.dadosInvalidos'))
      exec(db, 'UPDATE links SET recurrence = ?, recurSnoozedUntil = NULL WHERE id = ?', [JSON.stringify(r), id])
    }
  }
  if ('consumeIntent' in p) {
    if (p.consumeIntent !== null && !(INTENCOES as readonly string[]).includes(String(p.consumeIntent))) throw new Error(tt('links.erro.dadosInvalidos'))
    exec(db, 'UPDATE links SET consumeIntent = ? WHERE id = ?', [p.consumeIntent ?? null, id])
  }
  if ('consumeState' in p) {
    if (p.consumeState !== null && !(ESTADOS_CONSUMO as readonly string[]).includes(String(p.consumeState))) throw new Error(tt('links.erro.dadosInvalidos'))
    exec(db, 'UPDATE links SET consumeState = ?, consumedAt = ? WHERE id = ?', [p.consumeState ?? null, p.consumeState === 'done' ? agora() : null, id])
  }
}

export async function criar(dados: DadosLink): Promise<LinkV2> {
  const url = validarUrlOuFalhar(dados?.url)
  const purpose = dados.purpose ?? 'inbox'
  if (!ehFinalidade(purpose)) throw new Error(tt('links.erro.finalidadeInvalida'))
  const title = texto(dados.title, LIMITES.titulo) ?? tituloProvisorio(url)
  const id = await tx((db) => {
    const categoryId = validarCategoria(db, dados.categoryId)
    const t = agora()
    exec(
      db,
      `INSERT INTO links (title, url, checked, tags, createdAt, purpose, description, note, reason, categoryId, pinned, openCount, updatedAt, source)
       VALUES (?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      [title, url, dados.checked ? 1 : 0, t, purpose, texto(dados.description), texto(dados.note), texto(dados.reason), categoryId, dados.pinned ? 1 : 0, t, dados.source ?? 'manual']
    )
    const novo = lastId(db)
    recalcularDerivados(db, novo)
    aplicarCamposL4(db, novo, dados)
    if (dados.tags?.length) definirTagsDoLink(db, novo, dados.tags)
    if (dados.projectIds?.length) definirProjetosDoLink(db, novo, dados.projectIds)
    return novo
  })
  return obter(id)
}

/** Opções de concorrência: só altera se o link ainda estiver na versão vista (`updatedAt`). */
export interface Condicao {
  seAtualizadoEm?: string
}
function exigirVersao(db: Database, lid: number, cond?: Condicao): void {
  if (!cond?.seAtualizadoEm) return
  const l = linhaOuFalhar(db, lid)
  if ((l.updatedAt ?? l.createdAt) !== cond.seAtualizadoEm) throw new Error(tt('links.erro.alteradoEmOutroLugar'))
}

export async function atualizar(id: number, patch: PatchLink, cond?: Condicao): Promise<LinkV2> {
  const lid = idValido(id)
  if (!patch || typeof patch !== 'object') throw new Error(tt('links.erro.dadosInvalidos'))
  await tx((db) => {
    linhaOuFalhar(db, lid)
    exigirVersao(db, lid, cond)
    const sets: string[] = []
    const ps: Param[] = []
    const set = (col: string, v: Param): void => {
      sets.push(`${col} = ?`)
      ps.push(v)
    }
    if ('url' in patch) set('url', validarUrlOuFalhar(patch.url))
    if ('title' in patch) {
      const t = texto(patch.title, LIMITES.titulo)
      const urlAtual = 'url' in patch ? validarUrlOuFalhar(patch.url) : linhaOuFalhar(db, lid).url
      set('title', t ?? tituloProvisorio(urlAtual))
    }
    if ('purpose' in patch) {
      if (!ehFinalidade(patch.purpose)) throw new Error(tt('links.erro.finalidadeInvalida'))
      set('purpose', patch.purpose)
    }
    if ('description' in patch) set('description', texto(patch.description))
    if ('note' in patch) set('note', texto(patch.note))
    if ('reason' in patch) set('reason', texto(patch.reason))
    if ('categoryId' in patch) set('categoryId', validarCategoria(db, patch.categoryId))
    if ('checked' in patch) set('checked', patch.checked ? 1 : 0)
    if ('pinned' in patch) set('pinned', patch.pinned ? 1 : 0)
    set('updatedAt', agora())
    exec(db, `UPDATE links SET ${sets.join(', ')} WHERE id = ?`, [...ps, lid])
    aplicarCamposL4(db, lid, patch)
    if (patch.tags !== undefined) definirTagsDoLink(db, lid, patch.tags)
    if (patch.projectIds !== undefined) definirProjetosDoLink(db, lid, patch.projectIds)
    recalcularDerivados(db, lid)
  })
  return obter(lid)
}

export async function excluir(id: number): Promise<void> {
  const lid = idValido(id)
  await tx((db) => {
    linhaOuFalhar(db, lid)
    // explícito (não depende de PRAGMA foreign_keys): sai das coleções; nas sessões o item fica, sem vínculo
    exec(db, 'DELETE FROM link_collection_items WHERE linkId = ?', [lid])
    for (const t of ['link_enrichment', 'link_study', 'link_todos']) exec(db, `DELETE FROM ${t} WHERE linkId = ?`, [lid])
    exec(db, 'UPDATE link_session_items SET linkId = NULL WHERE linkId = ?', [lid])
    exec(db, 'DELETE FROM links WHERE id = ?', [lid])
  })
}

export async function arquivar(id: number, arquivado: boolean, cond?: Condicao): Promise<LinkV2> {
  const lid = idValido(id)
  await tx((db) => {
    linhaOuFalhar(db, lid)
    exigirVersao(db, lid, cond)
    // só o estado de arquivamento muda: finalidade, categoria, tags e projetos ficam (ADR-L02)
    exec(db, 'UPDATE links SET archivedAt = ?, updatedAt = ? WHERE id = ?', [arquivado ? agora() : null, agora(), lid])
  })
  return obter(lid)
}

/** "Abrir marcados" (legado). Não mexe em updatedAt: é a composição de um conjunto, não uma edição do link. */
export async function definirMarcado(id: number, marcado: boolean): Promise<void> {
  const lid = idValido(id)
  await tx((db) => {
    linhaOuFalhar(db, lid)
    exec(db, 'UPDATE links SET checked = ? WHERE id = ?', [marcado ? 1 : 0, lid])
  })
}

/**
 * Registra aberturas PEDIDAS ao navegador pelo rickOS (não prova de visita). Chamar só depois que o pedido
 * de abertura não falhou de forma detectável (LK-105).
 */
export async function registrarAberturas(ids: number[], hoje?: string): Promise<void> {
  const lista = idsValidos(ids)
  if (!lista.length) return
  const t = agora()
  await tx((db) => {
    for (const b of emBlocos(lista)) {
      exec(db, `UPDATE links SET openCount = openCount + 1, lastOpenedAt = ? WHERE id IN (${ph(b.length)})`, [t, ...b])
      // abrir pelo rickOS resolve a ocorrência de hoje de um Primário recorrente (arquitetura §6); não mexe em consumo
      if (ehData(hoje)) {
        exec(db, `UPDATE links SET recurLastDoneOn = ?, recurLastOutcome = 'done', recurSnoozedUntil = NULL WHERE recurrence IS NOT NULL AND id IN (${ph(b.length)})`, [hoje, ...b])
      }
    }
  })
}

// ── Tags (públicas) ──────────────────────────────────────────────────────────

export async function listarTags(): Promise<TagLinks[]> {
  return ler((db) =>
    all<TagLinks>(db, 'SELECT t.id, t.name, t.color, count(m.linkId) AS count FROM link_tags t LEFT JOIN link_tag_map m ON m.tagId = t.id GROUP BY t.id ORDER BY t.nameKey')
  )
}

/** Cria a tag, ou devolve a existente com o mesmo nameKey (nunca duplica por caixa/acento/espaço). */
export async function criarTag(nome: string): Promise<TagLinks> {
  const id = await tx((db) => garantirTag(db, String(nome ?? '')))
  return (await listarTags()).find((t) => t.id === id)!
}

export async function atualizarTag(id: number, patch: { name?: string; color?: string | null }): Promise<TagLinks> {
  const tid = idValido(id)
  await tx((db) => {
    if (!one(db, 'SELECT 1 AS x FROM link_tags WHERE id = ?', [tid])) throw new Error(tt('links.erro.tagInexistente'))
    if (patch.name !== undefined) {
      const nome = nomeExibido(String(patch.name))
      const key = nomeKey(nome)
      if (!key) throw new Error(tt('links.erro.nomeObrigatorio'))
      if (nome.length > LIMITES.nomeTag) throw new Error(tt('links.erro.textoLongo', { max: LIMITES.nomeTag }))
      const outra = one<{ id: number; name: string }>(db, 'SELECT id, name FROM link_tags WHERE nameKey = ? AND id <> ?', [key, tid])
      if (outra) throw new Error(tt('links.erro.tagExiste', { nome: outra.name }))
      exec(db, 'UPDATE link_tags SET name = ?, nameKey = ? WHERE id = ?', [nome, key, tid])
      espelharTags(db, all<{ linkId: number }>(db, 'SELECT linkId FROM link_tag_map WHERE tagId = ?', [tid]).map((r) => r.linkId))
    }
    if (patch.color !== undefined) exec(db, 'UPDATE link_tags SET color = ? WHERE id = ?', [patch.color ? String(patch.color).slice(0, 32) : null, tid])
  })
  return (await listarTags()).find((t) => t.id === tid)!
}

export async function excluirTag(id: number): Promise<void> {
  const tid = idValido(id)
  await tx((db) => {
    const afetados = all<{ linkId: number }>(db, 'SELECT linkId FROM link_tag_map WHERE tagId = ?', [tid]).map((r) => r.linkId)
    exec(db, 'DELETE FROM link_tag_map WHERE tagId = ?', [tid])
    exec(db, 'DELETE FROM link_tags WHERE id = ?', [tid])
    espelharTags(db, afetados) // só a associação some; os links ficam
  })
}

function tokenDe(dados: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(dados)).digest('hex').slice(0, 24)
}

function estadoMesclagemTags(db: Database, origens: number[], destino: number): { token: string; links: number } {
  const linhas = all<{ linkId: number; tagId: number }>(
    db,
    `SELECT linkId, tagId FROM link_tag_map WHERE tagId IN (${ph(origens.length + 1)}) ORDER BY linkId, tagId`,
    [...origens, destino]
  )
  const links = new Set(linhas.filter((r) => origens.includes(r.tagId)).map((r) => r.linkId)).size
  return { token: tokenDe({ origens, destino, linhas }), links }
}

export async function previaMesclarTags(origemIds: number[], destinoId: number): Promise<PreviaMesclagem> {
  const destino = idValido(destinoId)
  const origens = idsValidos(origemIds, 100).filter((i) => i !== destino)
  return ler((db) => estadoMesclagemTags(db, origens, destino))
}

/** Move as associações das origens para o destino e apaga as origens. Exige o token da prévia. */
export async function mesclarTags(origemIds: number[], destinoId: number, token: string): Promise<{ links: number }> {
  const destino = idValido(destinoId)
  const origens = idsValidos(origemIds, 100).filter((i) => i !== destino)
  if (!origens.length) throw new Error(tt('links.erro.dadosInvalidos'))
  return tx((db) => {
    for (const i of [...origens, destino]) if (!one(db, 'SELECT 1 AS x FROM link_tags WHERE id = ?', [i])) throw new Error(tt('links.erro.tagInexistente'))
    const est = estadoMesclagemTags(db, origens, destino)
    if (est.token !== token) throw new Error(tt('links.erro.previaDesatualizada'))
    const afetados = all<{ linkId: number }>(db, `SELECT DISTINCT linkId FROM link_tag_map WHERE tagId IN (${ph(origens.length)})`, origens).map((r) => r.linkId)
    for (const l of afetados) exec(db, 'INSERT OR IGNORE INTO link_tag_map (linkId, tagId) VALUES (?, ?)', [l, destino])
    exec(db, `DELETE FROM link_tag_map WHERE tagId IN (${ph(origens.length)})`, origens)
    exec(db, `DELETE FROM link_tags WHERE id IN (${ph(origens.length)})`, origens)
    espelharTags(db, afetados)
    return { links: est.links }
  })
}

/**
 * Sugestões determinísticas: com prefixo, as que começam com ele e depois as que o contêm (por uso); sem
 * prefixo, as que mais aparecem junto das já escolhidas e depois as mais usadas. Nunca cria nada.
 */
export async function sugerirTags(opts: { prefixo?: string; selecionadas?: number[]; limite?: number } = {}): Promise<SugestaoTag[]> {
  const pref = normalizarTexto(opts.prefixo)
  const sel = (opts.selecionadas ?? []).filter((n) => Number.isInteger(n))
  const limite = Math.max(1, Math.min(50, opts.limite ?? 8))
  return ler((db) => {
    const tags = all<{ id: number; name: string; nameKey: string; count: number }>(
      db,
      'SELECT t.id, t.name, t.nameKey, count(m.linkId) AS count FROM link_tags t LEFT JOIN link_tag_map m ON m.tagId = t.id GROUP BY t.id'
    ).filter((t) => !sel.includes(t.id))
    const porUso = (a: { count: number; nameKey: string }, b: { count: number; nameKey: string }): number => b.count - a.count || a.nameKey.localeCompare(b.nameKey)
    const out: SugestaoTag[] = []
    const add = (t: { id: number; name: string; count: number }, motivo: SugestaoTag['motivo']): void => {
      if (out.length < limite && !out.some((o) => o.id === t.id)) out.push({ id: t.id, name: t.name, count: t.count, motivo })
    }
    if (pref) {
      tags.filter((t) => t.nameKey.startsWith(pref)).sort(porUso).forEach((t) => add(t, 'prefixo'))
      tags.filter((t) => t.nameKey.includes(pref)).sort(porUso).forEach((t) => add(t, 'contem'))
      return out
    }
    if (sel.length) {
      const co = all<{ tagId: number; n: number }>(
        db,
        `SELECT m2.tagId, count(*) AS n FROM link_tag_map m1 JOIN link_tag_map m2 ON m2.linkId = m1.linkId AND m2.tagId <> m1.tagId
         WHERE m1.tagId IN (${ph(sel.length)}) GROUP BY m2.tagId ORDER BY n DESC`,
        sel
      )
      for (const c of co) {
        const t = tags.find((x) => x.id === c.tagId)
        if (t) add(t, 'coocorrencia')
      }
    }
    tags.filter((t) => t.count > 0).sort(porUso).forEach((t) => add(t, 'frequente'))
    return out
  })
}

function distancia(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 1) return 2
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0][j] = j
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return d[a.length][b.length]
}

/** Possíveis redundâncias, só listadas (nunca mescladas sozinhas, CA-ORG-5). */
export async function redundanciasTags(): Promise<RedundanciaTag[]> {
  const tags = await listarTags()
  const keys = tags.map((t) => nomeKey(t.name))
  const out: RedundanciaTag[] = []
  for (let i = 0; i < tags.length; i++)
    for (let j = i + 1; j < tags.length; j++) {
      const a = keys[i]
      const b = keys[j]
      const sem = (s: string): string => s.replace(/[\s_.-]+/g, '')
      let motivo: RedundanciaTag['motivo'] | null = null
      if (a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a) motivo = 'plural'
      else if (sem(a) === sem(b)) motivo = 'separadores'
      else if (a.length >= 5 && b.length >= 5 && distancia(a, b) === 1) motivo = 'grafia'
      if (motivo) out.push({ a: tags[i], b: tags[j], motivo })
    }
  return out
}

// ── Categorias ───────────────────────────────────────────────────────────────

export async function listarCategorias(): Promise<CategoriaLinks[]> {
  return ler((db) =>
    all<CategoriaLinks>(
      db,
      `SELECT c.id, c.name, c.color, c.icon, c.sortOrder, count(l.id) AS count FROM link_categories c
       LEFT JOIN links l ON l.categoryId = c.id AND l.archivedAt IS NULL GROUP BY c.id ORDER BY c.sortOrder, c.id`
    )
  )
}

function dadosCategoria(nome: unknown): { nome: string; key: string } {
  const n = nomeExibido(String(nome ?? ''))
  const key = nomeKey(n)
  if (!key) throw new Error(tt('links.erro.nomeObrigatorio'))
  if (n.length > LIMITES.nomeCategoria) throw new Error(tt('links.erro.textoLongo', { max: LIMITES.nomeCategoria }))
  return { nome: n, key }
}

export async function criarCategoria(d: { name: string; color?: string; icon?: string | null }): Promise<CategoriaLinks> {
  const { nome, key } = dadosCategoria(d?.name)
  const id = await tx((db) => {
    const ex = one<{ name: string }>(db, 'SELECT name FROM link_categories WHERE nameKey = ?', [key])
    if (ex) throw new Error(tt('links.erro.categoriaExiste', { nome: ex.name }))
    const ordem = Number(one<{ m: number }>(db, 'SELECT coalesce(max(sortOrder), 0) AS m FROM link_categories')?.m ?? 0) + 1
    exec(db, 'INSERT INTO link_categories (name, nameKey, color, icon, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
      nome, key, (d.color ?? '#6366f1').slice(0, 32), d.icon ? String(d.icon).slice(0, 16) : null, ordem, agora()
    ])
    return lastId(db)
  })
  return (await listarCategorias()).find((c) => c.id === id)!
}

/** Cria várias de uma vez (sugestões escolhidas pelo usuário); ignora as que já existem. */
export async function criarCategorias(lista: Array<{ name: string; color?: string; icon?: string | null }>): Promise<CategoriaLinks[]> {
  if (!Array.isArray(lista) || lista.length > 50) throw new Error(tt('links.erro.dadosInvalidos'))
  await tx((db) => {
    let ordem = Number(one<{ m: number }>(db, 'SELECT coalesce(max(sortOrder), 0) AS m FROM link_categories')?.m ?? 0)
    for (const d of lista) {
      const { nome, key } = dadosCategoria(d?.name)
      if (one(db, 'SELECT 1 AS x FROM link_categories WHERE nameKey = ?', [key])) continue
      exec(db, 'INSERT INTO link_categories (name, nameKey, color, icon, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
        nome, key, (d.color ?? '#6366f1').slice(0, 32), d.icon ? String(d.icon).slice(0, 16) : null, ++ordem, agora()
      ])
    }
  })
  return listarCategorias()
}

export async function atualizarCategoria(id: number, patch: { name?: string; color?: string; icon?: string | null }): Promise<CategoriaLinks> {
  const cid = idValido(id)
  await tx((db) => {
    if (!one(db, 'SELECT 1 AS x FROM link_categories WHERE id = ?', [cid])) throw new Error(tt('links.erro.categoriaInexistente'))
    if (patch.name !== undefined) {
      const { nome, key } = dadosCategoria(patch.name)
      const outra = one<{ name: string }>(db, 'SELECT name FROM link_categories WHERE nameKey = ? AND id <> ?', [key, cid])
      if (outra) throw new Error(tt('links.erro.categoriaExiste', { nome: outra.name }))
      exec(db, 'UPDATE link_categories SET name = ?, nameKey = ? WHERE id = ?', [nome, key, cid])
    }
    if (patch.color !== undefined) exec(db, 'UPDATE link_categories SET color = ? WHERE id = ?', [String(patch.color).slice(0, 32), cid])
    if (patch.icon !== undefined) exec(db, 'UPDATE link_categories SET icon = ? WHERE id = ?', [patch.icon ? String(patch.icon).slice(0, 16) : null, cid])
  })
  return (await listarCategorias()).find((c) => c.id === cid)!
}

export async function reordenarCategorias(ids: number[]): Promise<CategoriaLinks[]> {
  const lista = idsValidos(ids, 500)
  await tx((db) => lista.forEach((id, i) => exec(db, 'UPDATE link_categories SET sortOrder = ? WHERE id = ?', [i + 1, id])))
  return listarCategorias()
}

function estadoCategoria(db: Database, origem: number, destino: number | null): PreviaMesclagem {
  const linhas = all<{ id: number }>(db, 'SELECT id FROM links WHERE categoryId = ? ORDER BY id', [origem])
  return { token: tokenDe({ origem, destino, linhas: linhas.map((l) => l.id) }), links: linhas.length }
}

/** Prévia de mesclar a categoria `origem` em `destino` (ou de excluí-la transferindo/desassociando). */
export async function previaCategoria(origemId: number, destinoId: number | null): Promise<PreviaMesclagem> {
  const origem = idValido(origemId)
  const destino = destinoId === null ? null : idValido(destinoId)
  return ler((db) => estadoCategoria(db, origem, destino))
}

/**
 * Exclui a categoria. Sem links: direto. Com links: exige escolha explícita — `destinoId` (transferir) ou
 * `null` (desassociar) — e o token da prévia. Nenhum link é apagado (CA-ORG-4). Mesclar = excluir com destino.
 */
export async function excluirCategoria(id: number, escolha?: { destinoId: number | null; token: string }): Promise<{ links: number }> {
  const cid = idValido(id)
  return tx((db) => {
    if (!one(db, 'SELECT 1 AS x FROM link_categories WHERE id = ?', [cid])) throw new Error(tt('links.erro.categoriaInexistente'))
    const em = Number(one<{ n: number }>(db, 'SELECT count(*) AS n FROM links WHERE categoryId = ?', [cid])?.n ?? 0)
    if (em > 0) {
      if (!escolha) throw new Error(tt('links.erro.categoriaEmUso', { count: em }))
      const destino = escolha.destinoId === null ? null : idValido(escolha.destinoId)
      if (destino === cid) throw new Error(tt('links.erro.dadosInvalidos'))
      if (destino !== null && !one(db, 'SELECT 1 AS x FROM link_categories WHERE id = ?', [destino])) throw new Error(tt('links.erro.categoriaInexistente'))
      if (estadoCategoria(db, cid, destino).token !== escolha.token) throw new Error(tt('links.erro.previaDesatualizada'))
      exec(db, 'UPDATE links SET categoryId = ?, updatedAt = ? WHERE categoryId = ?', [destino, agora(), cid])
    }
    exec(db, 'DELETE FROM link_categories WHERE id = ?', [cid])
    return { links: em }
  })
}

// ── Lote (LK-107) ────────────────────────────────────────────────────────────

function validarOperacao(op: OperacaoLote): void {
  const ok =
    (op?.tipo === 'finalidade' && ehFinalidade(op.valor)) ||
    (op?.tipo === 'categoria' && (op.valor === null || Number.isInteger(op.valor))) ||
    (op?.tipo === 'tags_adicionar' && Array.isArray(op.nomes) && op.nomes.length > 0 && op.nomes.length <= LIMITES.tagsPorLink) ||
    (op?.tipo === 'tags_remover' && Array.isArray(op.tagIds) && op.tagIds.length > 0) ||
    ((op?.tipo === 'projetos_adicionar' || op?.tipo === 'projetos_remover') && Array.isArray(op.projectIds) && op.projectIds.length > 0) ||
    op?.tipo === 'arquivar' ||
    op?.tipo === 'restaurar' ||
    op?.tipo === 'excluir'
  if (!ok) throw new Error(tt('links.erro.operacaoInvalida'))
}

interface EstadoLinha {
  id: number
  title: string
  updatedAt: string | null
  purpose: string
  categoryId: number | null
  archivedAt: string | null
}

/** Quais dos ids mudariam com a operação (determinístico, sem escrever). */
function afetadosPor(db: Database, linhas: EstadoLinha[], op: OperacaoLote): EstadoLinha[] {
  const ids = linhas.map((l) => l.id)
  const comRelacao = (sql: string, extra: Param[]): Set<number> => {
    const s = new Set<number>()
    for (const b of emBlocos(ids)) for (const r of all<{ linkId: number }>(db, sql.replace('$IDS', ph(b.length)), [...b, ...extra])) s.add(r.linkId)
    return s
  }
  switch (op.tipo) {
    case 'finalidade':
      return linhas.filter((l) => l.purpose !== op.valor)
    case 'categoria':
      return linhas.filter((l) => l.categoryId !== op.valor)
    case 'arquivar':
      return linhas.filter((l) => !l.archivedAt)
    case 'restaurar':
      return linhas.filter((l) => !!l.archivedAt)
    case 'excluir':
      return linhas
    case 'tags_adicionar': {
      const keys = [...new Set(op.nomes.map((n) => nomeKey(String(n))).filter(Boolean))]
      const tagIds = keys.length ? all<{ id: number }>(db, `SELECT id FROM link_tags WHERE nameKey IN (${ph(keys.length)})`, keys).map((t) => t.id) : []
      if (tagIds.length < keys.length) return linhas // alguma tag ainda não existe → todos ganham algo
      const completos = new Set<number>()
      for (const b of emBlocos(ids))
        for (const r of all<{ linkId: number }>(
          db,
          `SELECT linkId FROM link_tag_map WHERE linkId IN (${ph(b.length)}) AND tagId IN (${ph(tagIds.length)}) GROUP BY linkId HAVING count(DISTINCT tagId) = ?`,
          [...b, ...tagIds, tagIds.length]
        ))
          completos.add(r.linkId)
      return linhas.filter((l) => !completos.has(l.id))
    }
    case 'tags_remover': {
      const ts = idsValidos(op.tagIds, 100)
      const tem = comRelacao(`SELECT DISTINCT linkId FROM link_tag_map WHERE linkId IN ($IDS) AND tagId IN (${ph(ts.length)})`, ts)
      return linhas.filter((l) => tem.has(l.id))
    }
    case 'projetos_adicionar': {
      const ps = idsValidos(op.projectIds, 100)
      const completos = comRelacao(
        `SELECT linkId FROM link_projects WHERE linkId IN ($IDS) AND projectId IN (${ph(ps.length)}) GROUP BY linkId HAVING count(DISTINCT projectId) = ${ps.length}`,
        ps
      )
      return linhas.filter((l) => !completos.has(l.id))
    }
    case 'projetos_remover': {
      const ps = idsValidos(op.projectIds, 100)
      const tem = comRelacao(`SELECT DISTINCT linkId FROM link_projects WHERE linkId IN ($IDS) AND projectId IN (${ph(ps.length)})`, ps)
      return linhas.filter((l) => tem.has(l.id))
    }
  }
}

function estadoLote(db: Database, ids: number[], op: OperacaoLote): { previa: PreviaLote; afetados: EstadoLinha[] } {
  const linhas: EstadoLinha[] = []
  for (const b of emBlocos(ids)) linhas.push(...all<EstadoLinha>(db, `SELECT id, title, updatedAt, purpose, categoryId, archivedAt FROM links WHERE id IN (${ph(b.length)}) ORDER BY id`, b))
  linhas.sort((a, b) => a.id - b.id)
  const afetados = afetadosPor(db, linhas, op)
  // token = operação + estado de TODOS os selecionados (qualquer mudança entre prévia e confirmação invalida)
  const token = tokenDe({ op, linhas: linhas.map((l) => [l.id, l.updatedAt, l.purpose, l.categoryId, l.archivedAt]), afetados: afetados.map((a) => a.id) })
  return {
    previa: { token, selecionados: ids.length, afetados: afetados.length, ausentes: ids.length - linhas.length, amostra: afetados.slice(0, 5).map((a) => a.title) },
    afetados
  }
}

export async function previaLote(ids: number[], op: OperacaoLote): Promise<PreviaLote> {
  const lista = idsValidos(ids)
  if (!lista.length) throw new Error(tt('links.erro.loteVazio'))
  validarOperacao(op)
  return ler((db) => estadoLote(db, lista, op).previa)
}

/**
 * Aplica a operação numa única transação. Recalcula a prévia e exige o mesmo token: se os registros ou o
 * impacto mudaram desde a prévia, recusa (CA-LOTE-4). Nunca toca em `checked` (CA-LOTE-3).
 */
export async function aplicarLote(ids: number[], op: OperacaoLote, token: string): Promise<ResultadoLote> {
  const lista = idsValidos(ids)
  if (!lista.length) throw new Error(tt('links.erro.loteVazio'))
  validarOperacao(op)
  return tx((db) => {
    const { previa, afetados } = estadoLote(db, lista, op)
    if (previa.token !== token) throw new Error(tt('links.erro.previaDesatualizada'))
    const alvo = afetados.map((a) => a.id)
    if (!alvo.length) return { alterados: 0 }
    const t = agora()
    const porBloco = (sql: string, extra: Param[] = [], depois: Param[] = []): void => {
      for (const b of emBlocos(alvo)) exec(db, sql.replace('$IDS', ph(b.length)), [...extra, ...b, ...depois])
    }
    switch (op.tipo) {
      case 'finalidade':
        porBloco('UPDATE links SET purpose = ?, updatedAt = ? WHERE id IN ($IDS)', [op.valor, t])
        break
      case 'categoria':
        validarCategoria(db, op.valor)
        porBloco('UPDATE links SET categoryId = ?, updatedAt = ? WHERE id IN ($IDS)', [op.valor, t])
        break
      case 'arquivar':
        porBloco('UPDATE links SET archivedAt = ?, updatedAt = ? WHERE id IN ($IDS)', [t, t])
        break
      case 'restaurar':
        porBloco('UPDATE links SET archivedAt = NULL, updatedAt = ? WHERE id IN ($IDS)', [t])
        break
      case 'excluir':
        porBloco('DELETE FROM link_collection_items WHERE linkId IN ($IDS)')
        for (const tabela of ['link_enrichment', 'link_study', 'link_todos']) porBloco(`DELETE FROM ${tabela} WHERE linkId IN ($IDS)`)
        porBloco('UPDATE link_session_items SET linkId = NULL WHERE linkId IN ($IDS)')
        porBloco('DELETE FROM links WHERE id IN ($IDS)')
        break
      case 'tags_adicionar': {
        const tagIds = [...new Set(op.nomes.map((n) => garantirTag(db, String(n))))]
        for (const l of alvo) for (const tg of tagIds) exec(db, 'INSERT OR IGNORE INTO link_tag_map (linkId, tagId) VALUES (?, ?)', [l, tg])
        porBloco('UPDATE links SET updatedAt = ? WHERE id IN ($IDS)', [t])
        espelharTags(db, alvo)
        break
      }
      case 'tags_remover': {
        const ts = idsValidos(op.tagIds, 100)
        porBloco(`DELETE FROM link_tag_map WHERE linkId IN ($IDS) AND tagId IN (${ph(ts.length)})`, [], ts)
        porBloco('UPDATE links SET updatedAt = ? WHERE id IN ($IDS)', [t])
        espelharTags(db, alvo)
        break
      }
      case 'projetos_adicionar': {
        const ps = idsValidos(op.projectIds, 100)
        for (const p of ps) if (!one(db, 'SELECT 1 AS x FROM projects WHERE id = ?', [p])) throw new Error(tt('links.erro.projetoInexistente'))
        for (const l of alvo) for (const p of ps) exec(db, 'INSERT OR IGNORE INTO link_projects (linkId, projectId, createdAt) VALUES (?, ?, ?)', [l, p, t])
        porBloco('UPDATE links SET updatedAt = ? WHERE id IN ($IDS)', [t])
        break
      }
      case 'projetos_remover': {
        const ps = idsValidos(op.projectIds, 100)
        porBloco(`DELETE FROM link_projects WHERE linkId IN ($IDS) AND projectId IN (${ph(ps.length)})`, [], ps)
        porBloco('UPDATE links SET updatedAt = ? WHERE id IN ($IDS)', [t])
        break
      }
    }
    return { alterados: alvo.length }
  })
}

// ── Compatibilidade com os canais legados (links:getAll/create/update) ──────

export interface LinkLegado {
  id: number
  title: string
  url: string
  checked: number
  tags: string
  lastOpenedAt: string | null
  createdAt: string
}

export async function legadoListar(): Promise<LinkLegado[]> {
  return ler((db) => all<LinkLegado>(db, 'SELECT id, title, url, checked, tags, lastOpenedAt, createdAt FROM links ORDER BY id ASC'))
}

function tagsDoJson(json: unknown): string[] {
  if (typeof json !== 'string') return []
  try {
    const v = JSON.parse(json)
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

export async function legadoCriar(title: string, url: string, tagsJson?: string): Promise<LinkLegado> {
  const l = await criar({ url, title, tags: tagsDoJson(tagsJson) })
  return (await legadoListar()).find((x) => x.id === l.id)!
}

export async function legadoAtualizar(id: number, title: string, url: string, tagsJson?: string): Promise<void> {
  await atualizar(id, { title, url, ...(tagsJson !== undefined ? { tags: tagsDoJson(tagsJson) } : {}) })
}
