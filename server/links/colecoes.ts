/**
 * Coleções (L5): grupos MANUAIS e ordenados de links, diferentes dos filtros salvos (consultas). Um link pode estar
 * em várias. Excluir uma coleção apaga só a coleção e as associações; os links ficam. Sem IA, sem rede.
 */
import { tt } from '../i18n'
import type { Colecao, DadosColecao, LinkV2 } from '../../shared/links/tipos'
import { agora, all, exec, idValido, idsValidos, lastId, ler, obterVarios, one, ph, texto, tx } from './repo'

type Linha = { id: number; name: string; description: string | null; color: string; icon: string | null; favorite: number; sortOrder: number; count: number }
const deLinha = (r: Linha): Colecao => ({ id: r.id, name: r.name, description: r.description, color: r.color, icon: r.icon, favorite: r.favorite === 1, sortOrder: r.sortOrder, count: r.count })

function cor(v: unknown): string | undefined {
  if (v === undefined) return undefined
  if (typeof v !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(v)) throw new Error(tt('links.erro.dadosInvalidos'))
  return v
}

export async function listarColecoes(): Promise<Colecao[]> {
  return ler((db) =>
    all<Linha>(
      db,
      `SELECT c.*, (SELECT count(*) FROM link_collection_items i JOIN links l ON l.id = i.linkId WHERE i.collectionId = c.id AND l.archivedAt IS NULL) AS count
       FROM link_collections c ORDER BY c.sortOrder, c.name COLLATE NOCASE`
    ).map(deLinha)
  )
}

const obterColecao = async (id: number): Promise<Colecao> => {
  const c = (await listarColecoes()).find((x) => x.id === id)
  if (!c) throw new Error(tt('links.erro.naoEncontrado'))
  return c
}

/** Cria a coleção (opcionalmente já com links, na ordem dada). */
export async function criarColecao(d: DadosColecao, linkIds: unknown = []): Promise<Colecao> {
  const name = texto(d?.name, 80)
  if (!name) throw new Error(tt('links.erro.dadosInvalidos'))
  const ids = idsValidos(linkIds, 5000)
  const id = await tx((db) => {
    const ordem = Number(one<{ m: number | null }>(db, 'SELECT max(sortOrder) AS m FROM link_collections')?.m ?? 0) + 1
    exec(db, 'INSERT INTO link_collections (name, description, icon, color, favorite, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      name, texto(d.description, 2000), texto(d.icon, 8), cor(d.color) ?? '#6366f1', d.favorite ? 1 : 0, ordem, agora()
    ])
    const cid = lastId(db)
    inserirMembros(db, cid, ids)
    return cid
  })
  return obterColecao(id)
}

export async function atualizarColecao(id: unknown, p: Partial<DadosColecao>): Promise<Colecao> {
  const cid = idValido(id)
  await tx((db) => {
    if (!one(db, 'SELECT id FROM link_collections WHERE id = ?', [cid])) throw new Error(tt('links.erro.naoEncontrado'))
    if (p?.name !== undefined) {
      const name = texto(p.name, 80)
      if (!name) throw new Error(tt('links.erro.dadosInvalidos'))
      exec(db, 'UPDATE link_collections SET name = ? WHERE id = ?', [name, cid])
    }
    if (p?.description !== undefined) exec(db, 'UPDATE link_collections SET description = ? WHERE id = ?', [texto(p.description, 2000), cid])
    if (p?.icon !== undefined) exec(db, 'UPDATE link_collections SET icon = ? WHERE id = ?', [texto(p.icon, 8), cid])
    if (p?.color !== undefined) exec(db, 'UPDATE link_collections SET color = ? WHERE id = ?', [cor(p.color)!, cid])
    if (p?.favorite !== undefined) exec(db, 'UPDATE link_collections SET favorite = ? WHERE id = ?', [p.favorite ? 1 : 0, cid])
  })
  return obterColecao(cid)
}

/** Exclui SÓ a coleção (as associações caem em cascata); nenhum link é apagado. */
export async function excluirColecao(id: unknown): Promise<void> {
  const cid = idValido(id)
  await tx((db) => {
    exec(db, 'DELETE FROM link_collection_items WHERE collectionId = ?', [cid])
    exec(db, 'DELETE FROM link_collections WHERE id = ?', [cid])
  })
}

export async function reordenarColecoes(ids: unknown): Promise<Colecao[]> {
  const lista = idsValidos(ids, 1000)
  await tx((db) => lista.forEach((id, i) => exec(db, 'UPDATE link_collections SET sortOrder = ? WHERE id = ?', [i + 1, id])))
  return listarColecoes()
}

/** Membros na ordem manual (arquivados incluídos; a interface os mostra como tal). */
export async function membros(id: unknown): Promise<LinkV2[]> {
  const cid = idValido(id)
  const ids = await ler((db) => all<{ linkId: number }>(db, 'SELECT linkId FROM link_collection_items WHERE collectionId = ? ORDER BY position, linkId', [cid]).map((r) => r.linkId))
  return ids.length ? obterVarios(ids) : []
}

function inserirMembros(db: Parameters<Parameters<typeof tx>[0]>[0], cid: number, ids: number[]): number {
  let fim = Number(one<{ m: number | null }>(db, 'SELECT max(position) AS m FROM link_collection_items WHERE collectionId = ?', [cid])?.m ?? 0)
  let n = 0
  for (const lid of ids) {
    if (!one(db, 'SELECT id FROM links WHERE id = ?', [lid])) continue
    if (one(db, 'SELECT 1 AS x FROM link_collection_items WHERE collectionId = ? AND linkId = ?', [cid, lid])) continue
    exec(db, 'INSERT INTO link_collection_items (collectionId, linkId, position) VALUES (?, ?, ?)', [cid, lid, ++fim])
    n++
  }
  return n
}

/** Adiciona ao fim (quem já é membro fica onde está). Devolve quantos entraram. */
export async function adicionarMembros(id: unknown, linkIds: unknown): Promise<number> {
  const cid = idValido(id)
  const ids = idsValidos(linkIds, 5000)
  return tx((db) => {
    if (!one(db, 'SELECT id FROM link_collections WHERE id = ?', [cid])) throw new Error(tt('links.erro.naoEncontrado'))
    return inserirMembros(db, cid, ids)
  })
}

export async function removerMembros(id: unknown, linkIds: unknown): Promise<void> {
  const cid = idValido(id)
  const ids = idsValidos(linkIds, 5000)
  await tx((db) => exec(db, `DELETE FROM link_collection_items WHERE collectionId = ? AND linkId IN (${ph(ids.length)})`, [cid, ...ids]))
}

export async function reordenarMembros(id: unknown, linkIds: unknown): Promise<void> {
  const cid = idValido(id)
  const ids = idsValidos(linkIds, 5000)
  await tx((db) => ids.forEach((lid, i) => exec(db, 'UPDATE link_collection_items SET position = ? WHERE collectionId = ? AND linkId = ?', [i + 1, cid, lid])))
}

/** Coleções de que um link faz parte (para o menu "Coleções…" do link). */
export async function colecoesDoLink(linkId: unknown): Promise<number[]> {
  const lid = idValido(linkId)
  return ler((db) => all<{ collectionId: number }>(db, 'SELECT collectionId FROM link_collection_items WHERE linkId = ?', [lid]).map((r) => r.collectionId))
}

/**
 * Conversão EXPLÍCITA do conjunto legado "Abrir marcados" numa coleção. Não desmarca nada: "Abrir marcados"
 * continua funcionando como antes.
 */
export async function colecaoDosMarcados(d: DadosColecao): Promise<Colecao> {
  const ids = await ler((db) => all<{ id: number }>(db, 'SELECT id FROM links WHERE checked = 1 AND archivedAt IS NULL ORDER BY title COLLATE NOCASE').map((r) => r.id))
  return criarColecao(d, ids)
}
