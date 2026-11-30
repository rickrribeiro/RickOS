/**
 * Sessões de navegação (L5): snapshot de um contexto para retomar depois. Guarda URL, título, ordem e janela COMO
 * ESTAVAM na captura (editar ou excluir o link permanente não altera a sessão). Não guarda estado de página
 * (formulários, cookies, histórico das abas). Salvar uma sessão não cria links permanentes nem fecha abas:
 * transformar itens em links é uma ação explícita.
 */
import { tt } from '../i18n'
import { redigir, urlAbrir, urlKey, validarUrl } from '../../shared/links/url'
import { ehFinalidade, type DadosSessao, type Finalidade, type ItemSessao, type SessaoResumo } from '../../shared/links/tipos'
import { adicionarMembros } from './colecoes'
import { agora, all, criar, exec, idValido, idsValidos, lastId, ler, linhaOuFalhar, one, texto, tx } from './repo'

const MAX_ITENS = 2000

export async function listarSessoes(arquivadas = false): Promise<SessaoResumo[]> {
  return ler((db) =>
    all<SessaoResumo>(
      db,
      `SELECT s.id, s.name, s.note, s.source, s.capturedAt, s.archivedAt,
         (SELECT count(*) FROM link_session_items i WHERE i.sessionId = s.id) AS itens,
         (SELECT count(DISTINCT windowIndex) FROM link_session_items i WHERE i.sessionId = s.id) AS janelas
       FROM link_sessions s WHERE ${arquivadas ? 's.archivedAt IS NOT NULL' : 's.archivedAt IS NULL'} ORDER BY s.capturedAt DESC, s.id DESC`
    )
  )
}

export async function criarSessao(d: DadosSessao): Promise<SessaoResumo> {
  const name = texto(d?.name, 120)
  if (!name || !Array.isArray(d.itens) || !d.itens.length) throw new Error(tt('links.erro.dadosInvalidos'))
  if (d.itens.length > MAX_ITENS) throw new Error(tt('links.erro.loteGrande', { max: MAX_ITENS }))
  if (!['selecao', 'safari', 'importacao'].includes(d.source)) throw new Error(tt('links.erro.dadosInvalidos'))
  const capturedAt = typeof d.capturedAt === 'string' && !Number.isNaN(Date.parse(d.capturedAt)) ? d.capturedAt : agora()
  const id = await tx((db) => {
    exec(db, 'INSERT INTO link_sessions (name, note, source, capturedAt, createdAt) VALUES (?, ?, ?, ?, ?)', [name, texto(d.note, 4000), d.source, capturedAt, agora()])
    const sid = lastId(db)
    let pos = 0
    for (const it of d.itens) {
      const v = validarUrl(typeof it?.url === 'string' ? it.url : '')
      if (!v.ok) continue // URL inválida/perigosa não entra (o resto da sessão sim)
      const linkId = Number.isInteger(it.linkId) && one(db, 'SELECT id FROM links WHERE id = ?', [it.linkId as number]) ? (it.linkId as number) : null
      const janela = Number.isInteger(it.windowIndex) && (it.windowIndex as number) >= 0 ? (it.windowIndex as number) : 0
      exec(db, 'INSERT INTO link_session_items (sessionId, position, windowIndex, url, title, linkId) VALUES (?, ?, ?, ?, ?, ?)', [sid, ++pos, janela, v.original, texto(it.title, 500), linkId])
    }
    if (!pos) throw new Error(tt('links.erro.dadosInvalidos'))
    return sid
  })
  return (await listarSessoes()).find((s) => s.id === id)!
}

export async function itensDaSessao(id: unknown): Promise<ItemSessao[]> {
  const sid = idValido(id)
  return ler((db) => {
    if (!one(db, 'SELECT id FROM link_sessions WHERE id = ?', [sid])) throw new Error(tt('links.erro.naoEncontrado'))
    const linhas = all<{ id: number; position: number; windowIndex: number; url: string; title: string | null; linkId: number | null }>(
      db,
      // vínculo só vale se o link ainda existe (com ou sem FK ativa na conexão)
      'SELECT i.id, i.position, i.windowIndex, i.url, i.title, l.id AS linkId FROM link_session_items i LEFT JOIN links l ON l.id = i.linkId WHERE i.sessionId = ? ORDER BY i.windowIndex, i.position',
      [sid]
    )
    return linhas.map((r) => ({
      id: r.id,
      position: r.position,
      windowIndex: r.windowIndex,
      url: r.url,
      title: r.title,
      abrir: urlAbrir(r.url),
      urlExibicao: redigir(r.url),
      // vínculo da captura ou um link existente com a mesma URL (exata conservadora)
      linkId: r.linkId ?? one<{ id: number }>(db, 'SELECT id FROM links WHERE urlKey = ? ORDER BY id LIMIT 1', [urlKey(r.url)])?.id ?? null
    }))
  })
}

export async function atualizarSessao(id: unknown, p: { name?: unknown; note?: unknown; arquivada?: unknown }): Promise<SessaoResumo> {
  const sid = idValido(id)
  await tx((db) => {
    if (!one(db, 'SELECT id FROM link_sessions WHERE id = ?', [sid])) throw new Error(tt('links.erro.naoEncontrado'))
    if (p?.name !== undefined) {
      const name = texto(p.name, 120)
      if (!name) throw new Error(tt('links.erro.dadosInvalidos'))
      exec(db, 'UPDATE link_sessions SET name = ? WHERE id = ?', [name, sid])
    }
    if (p?.note !== undefined) exec(db, 'UPDATE link_sessions SET note = ? WHERE id = ?', [texto(p.note, 4000), sid])
    if (p?.arquivada !== undefined) exec(db, 'UPDATE link_sessions SET archivedAt = ? WHERE id = ?', [p.arquivada ? agora() : null, sid])
  })
  const todas = [...(await listarSessoes()), ...(await listarSessoes(true))]
  return todas.find((s) => s.id === sid)!
}

/** Exclui a sessão e os itens dela. Links permanentes não são tocados. */
export async function excluirSessao(id: unknown): Promise<void> {
  const sid = idValido(id)
  await tx((db) => {
    exec(db, 'DELETE FROM link_session_items WHERE sessionId = ?', [sid])
    exec(db, 'DELETE FROM link_sessions WHERE id = ?', [sid])
  })
}

/**
 * Ação explícita: transforma itens em links permanentes. Item que já tem link (vinculado ou mesma URL) reaproveita
 * o existente; os demais são criados com a finalidade escolhida. Devolve os ids dos links, na ordem dos itens.
 */
export async function itensParaLinks(sessaoId: unknown, itemIds: unknown, finalidade: unknown = 'inbox'): Promise<{ criados: number; existentes: number; linkIds: number[] }> {
  const sid = idValido(sessaoId)
  const ids = idsValidos(itemIds, MAX_ITENS)
  if (!ehFinalidade(finalidade)) throw new Error(tt('links.erro.finalidadeInvalida'))
  const itens = (await itensDaSessao(sid)).filter((i) => ids.includes(i.id))
  const fonte = (await origemDa(sid)) === 'safari' ? 'safari' : 'manual'
  let criados = 0
  let existentes = 0
  const linkIds: number[] = []
  for (const it of itens) {
    let lid = it.linkId
    if (lid) existentes++
    else {
      lid = (await criar({ url: it.url, title: it.title, purpose: finalidade as Finalidade, source: fonte })).id
      criados++
    }
    linkIds.push(lid)
    await tx((db) => exec(db, 'UPDATE link_session_items SET linkId = ? WHERE id = ? AND sessionId = ?', [lid, it.id, sid]), false)
  }
  return { criados, existentes, linkIds }
}

/** Ação explícita: adiciona itens a uma coleção (itens sem link viram links do Inbox antes, como avisado na interface). */
export async function itensParaColecao(sessaoId: unknown, itemIds: unknown, colecaoId: unknown): Promise<{ criados: number; adicionados: number }> {
  const cid = idValido(colecaoId)
  const r = await itensParaLinks(sessaoId, itemIds, 'inbox')
  const adicionados = await adicionarMembros(cid, r.linkIds)
  return { criados: r.criados, adicionados }
}

async function origemDa(sid: number): Promise<string> {
  return ler((db) => one<{ source: string }>(db, 'SELECT source FROM link_sessions WHERE id = ?', [sid])?.source ?? 'manual')
}

/** Itens de uma sessão a partir de links permanentes (criar sessão da seleção). */
export async function sessaoDeLinks(nome: unknown, nota: unknown, linkIds: unknown): Promise<SessaoResumo> {
  const ids = idsValidos(linkIds, MAX_ITENS)
  const linhas = await ler((db) => ids.map((id) => linhaOuFalhar(db, id)))
  return criarSessao({ name: String(nome ?? ''), note: typeof nota === 'string' ? nota : null, source: 'selecao', itens: linhas.map((l) => ({ url: l.url, title: l.title, linkId: l.id })) })
}

