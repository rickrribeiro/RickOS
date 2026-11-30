// rickOS Capture — prova de conceito (NÃO é código de produção).
// Objetivo: medir o que a API de abas do Safari entrega e validar o protocolo
// "salvar → servidor confirma por item → só então fechar, se a URL não mudou".
/* global browser, chrome */
const api = typeof browser !== 'undefined' ? browser : chrome

const $ = (id) => document.getElementById(id)
const log = (...a) => { $('log').textContent += a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' ') + '\n' }

const SAFE_SCHEMES = /^(https?):\/\//i

async function loadPrefs() {
  const p = await api.storage.local.get(['server', 'token'])
  if (p.server) $('server').value = p.server
  if (p.token) $('token').value = p.token
}
async function savePrefs() {
  await api.storage.local.set({ server: $('server').value.trim(), token: $('token').value })
}

/** Snapshot mínimo: só URL/título/posição. Nada de conteúdo, cookies ou formulários. */
function snapshot(tab) {
  return {
    tabId: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    url: tab.url ?? null,
    title: tab.title ?? null,
    incognito: !!tab.incognito,
    pinned: !!tab.pinned
  }
}

async function query(scope) {
  if (scope === 'current') return api.tabs.query({ active: true, currentWindow: true })
  if (scope === 'highlighted') return api.tabs.query({ highlighted: true, currentWindow: true })
  if (scope === 'window') return api.tabs.query({ currentWindow: true })
  return api.tabs.query({})
}

async function probe() {
  const all = await api.tabs.query({})
  const wins = await api.windows.getAll({ populate: false }).catch((e) => ({ error: String(e) }))
  const semUrl = all.filter((t) => !t.url).length
  const semTitulo = all.filter((t) => !t.title).length
  const privadas = all.filter((t) => t.incognito).length
  const hl = await api.tabs.query({ highlighted: true, currentWindow: true }).catch((e) => ({ error: String(e) }))
  log('— diagnóstico —')
  log('abas visíveis via tabs.query({}):', all.length)
  log('janelas:', Array.isArray(wins) ? wins.length : wins)
  log('sem url:', semUrl, '| sem título:', semTitulo, '| privadas:', privadas)
  log('highlighted na janela atual:', Array.isArray(hl) ? hl.length : hl)
  log('esquemas:', [...new Set(all.map((t) => (t.url || '(vazio)').split(':')[0]))].join(', '))
  const perm = await api.permissions.contains({ origins: ['<all_urls>'] }).catch((e) => String(e))
  log('<all_urls> concedido:', perm)
}

async function capture(scope) {
  await savePrefs()
  const tabs = await query(scope)
  const items = []
  const ignored = []
  for (const t of tabs) {
    const s = snapshot(t)
    if (s.incognito) { ignored.push([s.tabId, 'privada']); continue }
    if (!s.url || !SAFE_SCHEMES.test(s.url)) { ignored.push([s.tabId, s.url ? 'esquema' : 'sem url (permissão do site?)']); continue }
    items.push(s)
  }
  log(`— captura (${scope}) — ${items.length} válidas, ${ignored.length} ignoradas`)
  if (ignored.length) log('ignoradas:', ignored)
  if (!items.length) return

  const server = $('server').value.trim().replace(/\/$/, '')
  const headers = { 'content-type': 'application/json' }
  if ($('token').value) headers.authorization = `Bearer ${$('token').value}`
  let res
  try {
    const r = await fetch(`${server}/capture`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ captureId: crypto.randomUUID(), scope, items: items.map(({ tabId, ...rest }) => ({ ref: String(tabId), ...rest })) })
    })
    if (!r.ok) { log('servidor respondeu', r.status, '— nenhuma aba será fechada'); return }
    res = await r.json()
  } catch (e) {
    log('falha de rede:', String(e), '— nenhuma aba será fechada')
    return
  }
  // Contrato: o servidor devolve, por item, { ref, ok, url } SÓ depois de persistir.
  const confirmed = new Map((res.results || []).filter((x) => x.ok).map((x) => [x.ref, x.url]))
  log('confirmadas pelo servidor:', confirmed.size, '/', items.length)

  if (!$('close').checked) return
  const toClose = []
  for (const s of items) {
    const savedUrl = confirmed.get(String(s.tabId))
    if (!savedUrl) continue
    // Revalida: a aba ainda existe e continua na MESMA URL que foi salva?
    const now = await api.tabs.get(s.tabId).catch(() => null)
    if (!now) { log('aba', s.tabId, 'sumiu — ok'); continue }
    if (now.url !== savedUrl) { log('aba', s.tabId, 'mudou de URL — mantida aberta'); continue }
    toClose.push(s.tabId)
  }
  if (toClose.length) await api.tabs.remove(toClose)
  log('fechadas:', toClose.length, '| mantidas abertas:', items.length - toClose.length)
}

document.addEventListener('DOMContentLoaded', () => {
  loadPrefs()
  $('probe').onclick = () => probe().catch((e) => log('erro', String(e)))
  $('saveCurrent').onclick = () => capture('current').catch((e) => log('erro', String(e)))
  $('saveHighlighted').onclick = () => capture('highlighted').catch((e) => log('erro', String(e)))
  $('saveWindow').onclick = () => capture('window').catch((e) => log('erro', String(e)))
  $('saveAll').onclick = () => capture('all').catch((e) => log('erro', String(e)))
})
