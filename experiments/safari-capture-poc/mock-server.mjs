// Servidor de mentira para o PoC do rickOS Capture. Sem dependências, sem banco:
// guarda as capturas em memória e responde por item. NÃO toca no banco do rickOS.
//   node experiments/safari-capture-poc/mock-server.mjs   (porta 4399; MOCK_FAIL=0.3 simula falhas)
import http from 'node:http'

const PORT = Number(process.env.PORT || 4399)
const FAIL = Number(process.env.MOCK_FAIL || 0)
const TOKEN = process.env.MOCK_TOKEN || ''
const MAX_BODY = 1_000_000
const seen = new Map() // captureId → resposta (idempotência: reenvio devolve o mesmo resultado)

function cors(res, origin) {
  // PoC: aceita só origens de extensão. Produção decide isso em L6 (ver docs/links/arquitetura.md).
  if (origin && /^(safari-web-extension|chrome-extension|moz-extension):\/\//.test(origin)) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('access-control-allow-headers', 'content-type, authorization')
    res.setHeader('access-control-allow-methods', 'POST, OPTIONS')
  }
}

http.createServer((req, res) => {
  const origin = req.headers.origin
  cors(res, origin)
  if (req.method === 'OPTIONS') return res.writeHead(204).end()
  if (req.method !== 'POST' || req.url !== '/capture') return res.writeHead(404).end()
  if (TOKEN && req.headers.authorization !== `Bearer ${TOKEN}`) return res.writeHead(401).end()
  let size = 0
  const chunks = []
  req.on('data', (c) => {
    size += c.length
    if (size > MAX_BODY) { res.writeHead(413).end(); req.destroy() } else chunks.push(c)
  })
  req.on('end', () => {
    let body
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return res.writeHead(400).end() }
    if (seen.has(body.captureId)) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(seen.get(body.captureId)))
    const results = (body.items || []).map((it) => {
      const ok = /^https?:\/\//i.test(it.url || '') && Math.random() >= FAIL
      return { ref: it.ref, ok, url: it.url, error: ok ? undefined : 'falha simulada ou URL inválida' }
    })
    const out = { captureId: body.captureId, results }
    seen.set(body.captureId, out)
    console.log(`[mock] origem=${origin} escopo=${body.scope} itens=${results.length} ok=${results.filter((r) => r.ok).length}`)
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out))
  })
}).listen(PORT, '127.0.0.1', () => console.log(`[mock] ouvindo em http://127.0.0.1:${PORT}/capture`))
