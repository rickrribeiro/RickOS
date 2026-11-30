/**
 * L4 — rotina dos links: "Para abrir hoje" (recorrência), consumo do Ver depois, fila prioritária manual, radar
 * determinístico e filtros salvos (L2b). Nada aqui chama IA, rede ou cria tarefas/notificações: tudo é leitura
 * determinística ou ação explícita do usuário. "Hoje" vem sempre do aparelho (ADR-L04).
 */
import { tt } from '../i18n'
import { ehData, situacao } from '../../shared/links/recorrencia'
import {
  LIMIARES_PADRAO, LIMIARES_RADAR, REGRAS_RADAR, type DestinoConsumo, type FiltroSalvo, type FiltrosLinks, type GrupoRadar,
  type ItemParaHoje, type LimiaresRadar, type LinkV2, type RegraRadar
} from '../../shared/links/tipos'
import { agora, all, exec, idValido, idsValidos, lastId, ler, linhaOuFalhar, obterVarios, one, ph, texto, tx } from './repo'

const hojeOuFalhar = (v: unknown): string => {
  if (!ehData(v)) throw new Error(tt('links.erro.dadosInvalidos'))
  return v
}
const menosDias = (hoje: string, n: number): string => new Date(Date.parse(`${hoje}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)

// ── Para abrir hoje ──────────────────────────────────────────────────────────

/** Todos os Primários recorrentes (não arquivados) com a situação de hoje; pendentes primeiro. */
export async function paraHoje(hojeBruto: unknown): Promise<ItemParaHoje[]> {
  const hoje = hojeOuFalhar(hojeBruto)
  const ids = await ler((db) => all<{ id: number }>(db, "SELECT id FROM links WHERE recurrence IS NOT NULL AND purpose = 'primary' AND archivedAt IS NULL").map((r) => r.id))
  const links = ids.length ? await obterVarios(ids) : []
  const itens: ItemParaHoje[] = []
  for (const link of links) {
    if (!link.recurrence) continue
    const s = situacao({ regra: link.recurrence, ultimaResolvida: link.recurLastDoneOn, adiadoAte: link.recurSnoozedUntil }, hoje)
    itens.push({ link, ...s })
  }
  return itens.sort((a, b) => Number(b.pendente) - Number(a.pendente) || a.proxima.localeCompare(b.proxima) || a.link.title.localeCompare(b.link.title))
}

/** Concluir (feito hoje) ou pular a ocorrência atual. Não acumula: resolve a pendência inteira. */
export async function resolverRecorrencia(id: unknown, acao: unknown, hojeBruto: unknown): Promise<LinkV2> {
  const lid = idValido(id)
  const hoje = hojeOuFalhar(hojeBruto)
  if (acao !== 'concluir' && acao !== 'pular') throw new Error(tt('links.erro.dadosInvalidos'))
  await tx((db) => {
    const l = linhaOuFalhar(db, lid)
    if (!l.recurrence) throw new Error(tt('links.erro.dadosInvalidos'))
    exec(db, 'UPDATE links SET recurLastDoneOn = ?, recurLastOutcome = ?, recurSnoozedUntil = NULL WHERE id = ?', [hoje, acao === 'concluir' ? 'done' : 'skipped', lid])
  })
  return (await obterVarios([lid]))[0]
}

/** Adiar até uma data futura (sem mudar a regra). `null` desfaz o adiamento. */
export async function adiarRecorrencia(id: unknown, ate: unknown, hojeBruto: unknown): Promise<LinkV2> {
  const lid = idValido(id)
  const hoje = hojeOuFalhar(hojeBruto)
  if (ate !== null && (!ehData(ate) || ate <= hoje)) throw new Error(tt('links.erro.dadosInvalidos'))
  await tx((db) => {
    linhaOuFalhar(db, lid)
    exec(db, 'UPDATE links SET recurSnoozedUntil = ? WHERE id = ?', [ate, lid])
  })
  return (await obterVarios([lid]))[0]
}

// ── Consumo ──────────────────────────────────────────────────────────────────

/** Concluir um conteúdo: estado "consumido", sai da fila e vai para o destino escolhido. */
export async function concluirConsumo(id: unknown, destino: unknown): Promise<LinkV2> {
  const lid = idValido(id)
  if (!['manter', 'library', 'primary', 'arquivar'].includes(String(destino))) throw new Error(tt('links.erro.dadosInvalidos'))
  const d = destino as DestinoConsumo
  await tx((db) => {
    linhaOuFalhar(db, lid)
    const t = agora()
    exec(db, "UPDATE links SET consumeState = 'done', consumedAt = ?, queuePosition = NULL, queuedAt = NULL, updatedAt = ? WHERE id = ?", [t, t, lid])
    if (d === 'library' || d === 'primary') exec(db, 'UPDATE links SET purpose = ? WHERE id = ?', [d, lid])
    if (d === 'arquivar') exec(db, 'UPDATE links SET archivedAt = ? WHERE id = ?', [t, lid])
  })
  return (await obterVarios([lid]))[0]
}

// ── Fila prioritária (manual) ────────────────────────────────────────────────

export async function listarFila(): Promise<LinkV2[]> {
  const ids = await ler((db) => all<{ id: number }>(db, 'SELECT id FROM links WHERE queuePosition IS NOT NULL AND archivedAt IS NULL ORDER BY queuePosition, id').map((r) => r.id))
  return ids.length ? obterVarios(ids) : []
}

/** Adiciona ao fim da fila (os que já estão ficam onde estão). Conteúdo sem estado passa a "pendente". */
export async function adicionarFila(ids: unknown): Promise<void> {
  const lista = idsValidos(ids, 500)
  await tx((db) => {
    let fim = Number(one<{ m: number | null }>(db, 'SELECT max(queuePosition) AS m FROM links')?.m ?? 0)
    const t = agora()
    for (const id of lista) {
      linhaOuFalhar(db, id)
      exec(db, "UPDATE links SET queuePosition = ?, queuedAt = ?, consumeState = COALESCE(consumeState, 'pending') WHERE id = ? AND queuePosition IS NULL", [++fim, t, id])
    }
  })
}

export async function removerFila(ids: unknown): Promise<void> {
  const lista = idsValidos(ids, 500)
  await tx((db) => exec(db, `UPDATE links SET queuePosition = NULL, queuedAt = NULL WHERE id IN (${ph(lista.length)})`, lista))
}

/** Nova ordem completa da fila (ids na ordem desejada). Ids fora da fila são ignorados. */
export async function reordenarFila(ids: unknown): Promise<void> {
  const lista = idsValidos(ids, 5000)
  await tx((db) => lista.forEach((id, i) => exec(db, 'UPDATE links SET queuePosition = ? WHERE id = ? AND queuePosition IS NOT NULL', [i + 1, id])))
}

// ── Radar ────────────────────────────────────────────────────────────────────

const MAX_POR_REGRA = 50

function limiares(v: unknown): LimiaresRadar {
  const r = { ...LIMIARES_PADRAO }
  if (v && typeof v === 'object') {
    for (const k of Object.keys(r) as Array<keyof LimiaresRadar>) {
      const n = (v as Record<string, unknown>)[k]
      if ((LIMIARES_RADAR as readonly unknown[]).includes(n)) r[k] = n as number
    }
  }
  return r
}

/**
 * Radar determinístico. Biblioteca e arquivados nunca entram; itens adiados (por link e regra) ficam de fora
 * até a data. Só leitura: nada muda no link.
 */
export async function radar(hojeBruto: unknown, limiaresBrutos?: unknown): Promise<GrupoRadar[]> {
  const hoje = hojeOuFalhar(hojeBruto)
  const lim = limiares(limiaresBrutos)
  const corte = (n: number): string => menosDias(hoje, n)
  const base = "archivedAt IS NULL AND purpose <> 'library'"
  const consultas: Record<Exclude<RegraRadar, 'recorrencia'>, [string, unknown[]]> = {
    inbox_antigo: [`${base} AND purpose = 'inbox' AND substr(createdAt, 1, 10) < ? ORDER BY createdAt`, [corte(lim.inbox_antigo)]],
    ver_depois_esquecido: [
      `${base} AND purpose = 'later' AND COALESCE(consumeState, 'pending') = 'pending' AND substr(COALESCE(lastOpenedAt, createdAt), 1, 10) < ? ORDER BY COALESCE(lastOpenedAt, createdAt)`,
      [corte(lim.ver_depois_esquecido)]
    ],
    em_andamento_parado: [
      `${base} AND consumeState = 'in_progress' AND substr(COALESCE(lastOpenedAt, updatedAt, createdAt), 1, 10) < ? ORDER BY COALESCE(lastOpenedAt, updatedAt, createdAt)`,
      [corte(lim.em_andamento_parado)]
    ],
    fila_parada: [
      `${base} AND queuePosition IS NOT NULL AND COALESCE(consumeState, 'pending') <> 'done' AND substr(COALESCE(lastOpenedAt, queuedAt), 1, 10) < ? AND substr(COALESCE(queuedAt, ''), 1, 10) < ? ORDER BY queuePosition`,
      [corte(lim.fila_parada), corte(lim.fila_parada)]
    ]
  }
  const adiados = await ler((db) => all<{ linkId: number; rule: string }>(db, 'SELECT linkId, rule FROM link_radar_state WHERE snoozedUntil > ?', [hoje]))
  const fora = new Set(adiados.map((a) => `${a.rule}:${a.linkId}`))
  const grupos: GrupoRadar[] = []

  const recorrentes = (await paraHoje(hoje)).filter((i) => i.pendente && !fora.has(`recorrencia:${i.link.id}`)).map((i) => i.link)
  grupos.push({ regra: 'recorrencia', total: recorrentes.length, itens: recorrentes.slice(0, MAX_POR_REGRA) })
  for (const regra of REGRAS_RADAR) {
    if (regra === 'recorrencia') continue
    const [where, params] = consultas[regra]
    const ids = await ler((db) => all<{ id: number }>(db, `SELECT id FROM links WHERE ${where}`, params as never).map((r) => r.id))
    const visiveis = ids.filter((id) => !fora.has(`${regra}:${id}`))
    grupos.push({ regra, total: visiveis.length, itens: visiveis.length ? await obterVarios(visiveis.slice(0, MAX_POR_REGRA)) : [] })
  }
  return grupos
}

/** Adia um item do radar (só naquela regra) até a data. Não muda finalidade nem estado do link. */
export async function adiarRadar(linkId: unknown, regra: unknown, ate: unknown, hojeBruto: unknown): Promise<void> {
  const lid = idValido(linkId)
  const hoje = hojeOuFalhar(hojeBruto)
  if (!(REGRAS_RADAR as readonly unknown[]).includes(regra) || !ehData(ate) || ate <= hoje) throw new Error(tt('links.erro.dadosInvalidos'))
  await tx((db) => {
    linhaOuFalhar(db, lid)
    exec(db, 'INSERT INTO link_radar_state (linkId, rule, snoozedUntil) VALUES (?, ?, ?) ON CONFLICT(linkId, rule) DO UPDATE SET snoozedUntil = excluded.snoozedUntil', [lid, regra as string, ate])
  })
}

// ── Filtros salvos (L2b) ─────────────────────────────────────────────────────

const CHAVES_FILTRO = new Set([
  'termo', 'finalidades', 'arquivados', 'categoriaId', 'tagIds', 'tagsModo', 'semTags', 'projetoId', 'dominio', 'criadoDe', 'criadoAte',
  'abertoDe', 'abertoAte', 'nuncaAberto', 'origem', 'marcados', 'colecaoId', 'estudoId'
])
function limparFiltro(q: unknown): FiltrosLinks {
  if (!q || typeof q !== 'object' || Array.isArray(q)) throw new Error(tt('links.erro.dadosInvalidos'))
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(q)) if (CHAVES_FILTRO.has(k) && v !== undefined && v !== null) out[k] = v
  return out as FiltrosLinks
}
const filtroDe = (r: { id: number; name: string; query: string; pinned: number; sortOrder: number }): FiltroSalvo => ({
  id: r.id,
  name: r.name,
  query: JSON.parse(r.query) as FiltrosLinks,
  pinned: r.pinned === 1,
  sortOrder: r.sortOrder
})

export async function listarFiltros(): Promise<FiltroSalvo[]> {
  return ler((db) => all<{ id: number; name: string; query: string; pinned: number; sortOrder: number }>(db, 'SELECT * FROM link_saved_filters ORDER BY sortOrder, name COLLATE NOCASE').map(filtroDe))
}

export async function criarFiltro(nome: unknown, query: unknown, fixar?: unknown): Promise<FiltroSalvo> {
  const name = texto(nome, 80)
  if (!name) throw new Error(tt('links.erro.dadosInvalidos'))
  const q = limparFiltro(query)
  const id = await tx((db) => {
    const ordem = Number(one<{ m: number | null }>(db, 'SELECT max(sortOrder) AS m FROM link_saved_filters')?.m ?? 0) + 1
    exec(db, 'INSERT INTO link_saved_filters (name, query, pinned, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?)', [name, JSON.stringify(q), fixar ? 1 : 0, ordem, agora()])
    return lastId(db)
  })
  return (await listarFiltros()).find((f) => f.id === id)!
}

export async function atualizarFiltro(id: unknown, patch: { name?: unknown; pinned?: unknown; query?: unknown }): Promise<FiltroSalvo> {
  const fid = idValido(id)
  await tx((db) => {
    if (!one(db, 'SELECT id FROM link_saved_filters WHERE id = ?', [fid])) throw new Error(tt('links.erro.naoEncontrado'))
    if (patch?.name !== undefined) {
      const name = texto(patch.name, 80)
      if (!name) throw new Error(tt('links.erro.dadosInvalidos'))
      exec(db, 'UPDATE link_saved_filters SET name = ? WHERE id = ?', [name, fid])
    }
    if (patch?.pinned !== undefined) exec(db, 'UPDATE link_saved_filters SET pinned = ? WHERE id = ?', [patch.pinned ? 1 : 0, fid])
    if (patch?.query !== undefined) exec(db, 'UPDATE link_saved_filters SET query = ? WHERE id = ?', [JSON.stringify(limparFiltro(patch.query)), fid])
  })
  return (await listarFiltros()).find((f) => f.id === fid)!
}

export async function excluirFiltro(id: unknown): Promise<void> {
  const fid = idValido(id)
  await tx((db) => exec(db, 'DELETE FROM link_saved_filters WHERE id = ?', [fid]))
}

export async function reordenarFiltros(ids: unknown): Promise<FiltroSalvo[]> {
  const lista = idsValidos(ids, 500)
  await tx((db) => lista.forEach((id, i) => exec(db, 'UPDATE link_saved_filters SET sortOrder = ? WHERE id = ?', [i + 1, id])))
  return listarFiltros()
}

