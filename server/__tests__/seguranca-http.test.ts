import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

/**
 * Segurança HTTP do servidor (P0), contra uma instância REAL e isolada: diretório temporário, porta
 * aleatória, dados fictícios. Testes negativos (origem externa, Origin null, Host não autorizado,
 * DNS rebinding, sem/má/expirada credencial, SSE sem autorização, alteração sem autorização,
 * preflight e requisição simples) e os caminhos legítimos (Electron: main abre a sessão; navegador/
 * PWA: cookie + Origin permitido; clientes fora do navegador: Bearer no header).
 */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-seg-'))
process.env.RICKOS_DATA_DIR = DIR
delete process.env.RICKOS_TOKEN
delete process.env.RICKOS_ALLOWED_ORIGINS
delete process.env.RICKOS_ALLOWED_HOSTS
delete process.env.RICKOS_DEV_WEB
const PORTA = 20000 + Math.floor(Math.random() * 20000)
const BASE = `http://127.0.0.1:${PORTA}`
const ESTATICO = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-seg-web-'))
fs.writeFileSync(path.join(ESTATICO, 'index.html'), '<!doctype html><title>rickOS</title>')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let srv: import('../index').StartedServer
let seg: typeof import('../seguranca')

interface Resp {
  status: number
  headers: http.IncomingHttpHeaders
  body: string
}

function req(o: { method?: string; path: string; headers?: Record<string, string>; body?: string; ateBytes?: number }): Promise<Resp> {
  return new Promise((ok, falha) => {
    const r = http.request({ host: '127.0.0.1', port: PORTA, method: o.method ?? 'GET', path: o.path, headers: { host: `127.0.0.1:${PORTA}`, ...(o.headers ?? {}) } }, (res) => {
      let body = ''
      res.setEncoding('utf8')
      res.on('data', (d: string) => {
        body += d
        if (o.ateBytes && body.length >= o.ateBytes) {
          res.destroy()
          ok({ status: res.statusCode ?? 0, headers: res.headers, body })
        }
      })
      res.on('end', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body }))
      res.on('error', () => ok({ status: res.statusCode ?? 0, headers: res.headers, body }))
    })
    r.on('error', falha)
    if (o.body) r.write(o.body)
    r.end()
  })
}

const rpc = (canal: string, headers: Record<string, string> = {}, args: unknown[] = ['__chave_de_teste__']): Promise<Resp> =>
  req({ method: 'POST', path: `/api/rpc/${canal}`, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ args }) })

let cookie = ''
const bearer = (): Record<string, string> => ({ authorization: `Bearer ${srv.chave}` })

before(async () => {
  const { startServer } = await import('../index')
  seg = await import('../seguranca')
  srv = await startServer({ port: PORTA, host: '127.0.0.1', token: '', staticDir: ESTATICO }, { semAgendador: true })
})
after(async () => {
  await srv.close()
})

describe('segurança HTTP · chave e sessão', () => {
  it('chave de acesso criada no diretório de dados com 0600; nunca exposta pelo /api/health', async () => {
    const arq = path.join(DIR, 'access.key')
    assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
    assert.equal(fs.readFileSync(arq, 'utf8').trim(), srv.chave)
    const h = await req({ path: '/api/health' })
    assert.equal(h.status, 200)
    assert.ok(!h.body.includes(srv.chave))
    // identidade para clientes (Electron confere ambiente e schema); versão/commit só autenticado
    const j = JSON.parse(h.body) as Record<string, unknown>
    assert.equal(j.ambiente, 'test')
    assert.equal(typeof j.schema, 'number')
    assert.equal(j.persistencia, 'ok')
    assert.ok(!('build' in j), 'sem autenticação, nada de versão/commit')
    const ha = JSON.parse((await req({ path: '/api/health', headers: { authorization: `Bearer ${srv.chave}` } })).body) as { build?: { origem: string } }
    assert.equal(ha.build?.origem, 'checkout')
  })

  it('login: chave errada 401; certa vira cookie HttpOnly + SameSite=Strict (por porta); a chave não volta na resposta', async () => {
    const errado = await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ chave: 'x'.repeat(43) }) })
    assert.equal(errado.status, 401)
    const ok = await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ chave: srv.chave }) })
    assert.equal(ok.status, 200)
    const sc = String(ok.headers['set-cookie'])
    assert.match(sc, new RegExp(`^rickos_sid_${PORTA}=`))
    assert.match(sc, /HttpOnly/)
    assert.match(sc, /SameSite=Strict/)
    assert.ok(!ok.body.includes(srv.chave))
    cookie = sc.split(';')[0]
    const st = await req({ path: '/api/session', headers: { cookie } })
    assert.equal(JSON.parse(st.body).autenticado, true)
  })

  it('login de outra origem é recusado (CSRF de login)', async () => {
    const r = await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: JSON.stringify({ chave: srv.chave }) })
    assert.equal(r.status, 403)
    assert.equal(r.headers['set-cookie'], undefined)
  })

  it('Electron: o main (sem Origin) troca a chave por sessão; o renderer usa só o cookie, com a origem da interface', async () => {
    const s = await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chave: srv.chave }) })
    assert.equal(s.status, 200)
    const c = String(s.headers['set-cookie']).split(';')[0]
    const r = await rpc('settings:get', { cookie: c, origin: BASE })
    assert.equal(r.status, 200, r.body)
    assert.equal(r.headers['access-control-allow-origin'], BASE)
  })
})

describe('segurança HTTP · negativos', () => {
  it('sem credencial: RPC, SSE, export do banco e anexos → 401 (ausência de Origin não autentica)', async () => {
    assert.equal((await rpc('settings:get')).status, 401)
    assert.equal((await req({ path: '/api/events' })).status, 401)
    assert.equal((await req({ path: '/api/export/db' })).status, 401)
    assert.equal((await req({ path: '/api/estudos/anexo/x.png' })).status, 401)
    assert.equal((await req({ path: '/api/chats/asset?t=x' })).status, 401)
    assert.equal((await req({ path: '/api/ent/capa/0123456789abcdef01234567.png' })).status, 401, 'rota de manifesto de módulo também passa pela guarda')
    // autenticado, a rota declarada no manifesto do Entretenimento serve a capa (arquivo sintético)
    const { pastaCapas } = await import('../entretenimento/capas')
    fs.writeFileSync(path.join(pastaCapas(), '0123456789abcdef01234567.png'), Buffer.from('89504e470d0a1a0a', 'hex'))
    const capa = await req({ path: '/api/ent/capa/0123456789abcdef01234567.png', headers: bearer() })
    assert.equal(capa.status, 200)
    assert.equal(capa.headers['content-type'], 'image/png')
    assert.equal(capa.headers['content-security-policy'], "default-src 'none'")
    // argumento recusado pelo contrato: 400 (erro do cliente), com a mensagem; canal inexistente: 404
    const invalido = await rpc('ent:obter', bearer(), ['x'])
    assert.equal(invalido.status, 400)
    assert.match(invalido.body, /ent:obter/)
    assert.equal((await rpc('ent:naoExiste', bearer(), [])).status, 404)
  })

  it('token inválido, token em query string e sessão expirada → 401 (e a chave nunca vai para o log)', async () => {
    const logs: string[] = []
    const orig = console.warn
    console.warn = (...a: unknown[]) => void logs.push(a.join(' '))
    after(() => {
      console.warn = orig
      assert.ok(logs.length > 0, 'recusas registradas')
      assert.ok(!logs.join('\n').includes(srv.chave), 'a chave enviada na URL não aparece no log')
    })
    assert.equal((await rpc('settings:get', { authorization: 'Bearer ' + 'y'.repeat(43) })).status, 401)
    assert.equal((await req({ method: 'POST', path: `/api/rpc/settings:get?token=${encodeURIComponent(srv.chave)}`, headers: { 'content-type': 'application/json' }, body: '{"args":[]}' })).status, 401)
    assert.equal((await req({ path: `/api/events?token=${encodeURIComponent(srv.chave)}` })).status, 401)
    const s = await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ chave: srv.chave }) })
    const c = String(s.headers['set-cookie']).split(';')[0]
    seg.expirarSessaoDeTeste(decodeURIComponent(c.split('=')[1]))
    assert.equal((await rpc('settings:get', { cookie: c, origin: BASE })).status, 401)
  })

  it('origem externa e Origin "null" → 403 sem cabeçalhos CORS (mesmo com credencial válida)', async () => {
    for (const origin of ['https://evil.example', 'null', 'http://127.0.0.1:1', 'http://localhost']) {
      const r = await rpc('settings:get', { ...bearer(), origin })
      assert.equal(r.status, 403, origin)
      assert.equal(r.headers['access-control-allow-origin'], undefined, origin)
      const c = await rpc('settings:get', { cookie, origin })
      assert.equal(c.status, 403, `cookie ${origin}`)
    }
  })

  it('Host não autorizado e DNS rebinding simulado → 403 (inclusive o front estático)', async () => {
    for (const host of [`evil.example:${PORTA}`, 'evil.example', `127.0.0.1.nip.io:${PORTA}`]) {
      assert.equal((await rpc('settings:get', { ...bearer(), host })).status, 403, host)
      assert.equal((await req({ path: '/', headers: { host } })).status, 403, `estático ${host}`)
    }
    // rebinding: página em evil.example (resolvendo para 127.0.0.1) chamando a própria origem
    const r = await rpc('settings:get', { host: `evil.example:${PORTA}`, origin: `http://evil.example:${PORTA}`, cookie })
    assert.equal(r.status, 403)
  })

  it('preflight: origem externa recusada sem CORS; origem permitida recebe CORS só para ela', async () => {
    const ruim = await req({ method: 'OPTIONS', path: '/api/rpc/settings:set', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } })
    assert.equal(ruim.status, 403)
    assert.equal(ruim.headers['access-control-allow-origin'], undefined)
    const bom = await req({ method: 'OPTIONS', path: '/api/rpc/settings:set', headers: { origin: BASE, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } })
    assert.equal(bom.status, 204)
    assert.equal(bom.headers['access-control-allow-origin'], BASE)
    assert.notEqual(bom.headers['access-control-allow-origin'], '*')
  })

  it('alteração sem autorização: requisição simples (text/plain, form) e cookie sem Origin (CSRF) → recusadas e nada muda', async () => {
    const simples = await req({ method: 'POST', path: '/api/rpc/settings:set', headers: { 'content-type': 'text/plain', origin: 'https://evil.example', cookie }, body: '{"args":["seg_teste","1"]}' })
    assert.equal(simples.status, 403)
    const form = await req({ method: 'POST', path: '/api/rpc/settings:set', headers: { 'content-type': 'application/x-www-form-urlencoded', cookie }, body: 'args=1' })
    assert.equal(form.status, 403, 'cookie sem Origin em POST = CSRF')
    const semNada = await rpc('settings:set', {}, ['seg_teste', '1'])
    assert.equal(semNada.status, 401)
    const lido = await rpc('settings:get', bearer(), ['seg_teste'])
    assert.equal(JSON.parse(lido.body).result, null, 'nenhuma alteração aconteceu')
    const legit = await rpc('settings:set', { cookie, origin: BASE }, ['seg_teste', '1'])
    assert.equal(legit.status, 200, 'o caminho legítimo continua funcionando')
  })

  it('SSE: sem credencial não abre; cookie com Sec-Fetch-Site cross-site e sem Origin → 403; origem externa → 403; mesma origem recebe eventos', async () => {
    assert.equal((await req({ path: '/api/events' })).status, 401)
    assert.equal((await req({ path: '/api/events', headers: { cookie, 'sec-fetch-site': 'cross-site' } })).status, 403)
    assert.equal((await req({ path: '/api/events', headers: { cookie, origin: 'https://evil.example' } })).status, 403)
    const { broadcast } = await import('../events')
    setTimeout(() => broadcast('teste:seg', { ok: 1 }), 150)
    const r = await req({ path: '/api/events', headers: { cookie, 'sec-fetch-site': 'same-origin' }, ateBytes: 60 })
    assert.equal(r.status, 200)
    assert.match(r.body, /retry: 3000|teste:seg/)
  })

  it('agente do Beeper: sem a chave do agente → 401; Host externo → 403', async () => {
    const r = await req({ method: 'POST', path: '/api/chats/agent/events', headers: { 'content-type': 'application/json' }, body: '{"events":[]}' })
    assert.equal(r.status, 401)
    const h = await req({ method: 'POST', path: '/api/chats/agent/events', headers: { 'content-type': 'application/json', host: 'evil.example' }, body: '{"events":[]}' })
    assert.equal(h.status, 403)
  })

  it('limite de tentativas de login → 429', async () => {
    seg.limparFalhasDeTeste()
    let ultimo = 0
    for (let i = 0; i < 11; i++) ultimo = (await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chave: 'errada' }) })).status
    assert.equal(ultimo, 429)
    seg.limparFalhasDeTeste()
  })

  it('cabeçalhos de defesa: nosniff, sem Referer, sem iframe externo; HTML sem object/embed; anexos mantêm a CSP própria', async () => {
    for (const r of [await req({ path: '/' }), await req({ path: '/api/health' }), await rpc('settings:get', bearer())]) {
      assert.equal(r.headers['x-content-type-options'], 'nosniff')
      assert.equal(r.headers['referrer-policy'], 'no-referrer')
      assert.equal(r.headers['x-frame-options'], 'DENY')
    }
    const html = await req({ path: '/' })
    assert.match(String(html.headers['content-type']), /^text\/html/)
    assert.equal(html.headers['content-security-policy'], "object-src 'none'; base-uri 'self'")
    assert.equal((await req({ path: '/api/health' })).headers['content-security-policy'], undefined, 'JSON não recebe CSP de página')
  })

  it('logout invalida o cookie', async () => {
    const s = await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ chave: srv.chave }) })
    const c = String(s.headers['set-cookie']).split(';')[0]
    assert.equal((await req({ method: 'DELETE', path: '/api/session', headers: { cookie: c, origin: BASE } })).status, 200)
    assert.equal((await rpc('settings:get', { cookie: c, origin: BASE })).status, 401)
  })
})

describe('segurança HTTP · credencial restrita do hook (6A.2)', () => {
  it('token do hook só abre projects:claudeSession; em qualquer outra rota 403; rotacionar e revogar invalidam', async () => {
    const arq = seg.arquivoTokenDoHook()
    const comHook = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` })
    // chave geral copiada no hook.key (formato antigo) não é token do hook: continua sendo só a chave geral
    fs.mkdirSync(path.dirname(arq), { recursive: true })
    fs.writeFileSync(arq, srv.chave + '\n', { mode: 0o600 })
    assert.equal(seg.tokenDoHook(), null)
    seg.emitirTokenDoHook()
    const t1 = fs.readFileSync(arq, 'utf8').trim()
    assert.notEqual(t1, srv.chave)
    const ok = await rpc('projects:claudeSession', comHook(t1), [{ cwd: '/pasta-sintetica-inexistente' }])
    assert.equal(ok.status, 200)
    assert.equal(JSON.parse(ok.body).result.accepted, false)
    for (const canal of ['projects:getAll', 'projects:hookUninstall', 'settings:getAll', 'app:exportDb']) assert.equal((await rpc(canal, comHook(t1), [])).status, 403, canal)
    assert.equal((await req({ path: '/api/events', headers: comHook(t1), ateBytes: 1 })).status, 403)
    assert.equal((await req({ method: 'POST', path: '/api/session', headers: { 'content-type': 'application/json', origin: BASE }, body: JSON.stringify({ chave: t1 }) })).status, 401, 'não abre sessão de navegador')
    const h = JSON.parse((await req({ path: '/api/health', headers: comHook(t1) })).body) as Record<string, unknown>
    assert.ok(!('build' in h), 'health não trata o hook como cliente autenticado')
    seg.emitirTokenDoHook()
    assert.equal((await rpc('projects:claudeSession', comHook(t1), [{ cwd: '/x' }])).status, 401, 'token anterior caiu na rotação')
    const t2 = fs.readFileSync(arq, 'utf8').trim()
    seg.revogarTokenDoHook()
    assert.equal((await rpc('projects:claudeSession', comHook(t2), [{ cwd: '/x' }])).status, 401, 'revogado')
  })
})

describe('segurança HTTP · credenciais de observação e de agente (6B.9)', () => {
  it('cada token abre só as rotas da sua finalidade; um não vale pelo outro; nenhum responde decisão nem administra', async () => {
    const com = (t: string): Record<string, string> => ({ authorization: `Bearer ${t}` })
    seg.emitirToken('observacao')
    seg.emitirToken('agente')
    const obs = fs.readFileSync(seg.arquivoDoToken('observacao'), 'utf8').trim()
    const ag = fs.readFileSync(seg.arquivoDoToken('agente'), 'utf8').trim()
    assert.notEqual(obs, ag)
    // fora do escopo: 403 na guarda, antes de qualquer handler
    for (const canal of ['decisoes:solicitar', 'decisoes:responder', 'decisoes:listar', 'projects:getAll', 'conv:send', 'settings:set', 'app:exportDb', 'projects:claudeSession']) assert.equal((await rpc(canal, com(obs), [])).status, 403, `observação: ${canal}`)
    for (const canal of ['decisoes:evento', 'decisoes:hook', 'decisoes:resultado', 'decisoes:responder', 'decisoes:listar', 'decisoes:encerrar', 'conv:respond', 'projects:getAll', 'settings:set']) assert.equal((await rpc(canal, com(ag), [])).status, 403, `agente: ${canal}`)
    assert.equal((await req({ path: '/api/events', headers: com(ag), ateBytes: 1 })).status, 403, 'agente não assina eventos')
    // dentro do escopo: passa da guarda (o handler decide o resto)
    for (const [t, canal] of [[obs, 'decisoes:evento'], [ag, 'decisoes:consultar']] as const) assert.notEqual((await rpc(canal, com(t), [])).status, 403, canal)
    seg.revogarToken('agente')
    assert.equal((await rpc('decisoes:consultar', com(ag), [])).status, 401, 'revogado')
    seg.revogarToken('observacao')
  })
})

describe('segurança HTTP · política (fail-closed e PWA)', () => {
  it('origem extra inválida impede subir; dev:web só libera as duas origens do Vite', () => {
    process.env.RICKOS_ALLOWED_ORIGINS = 'javascript:alert(1)'
    assert.throws(() => seg.montarPolitica())
    process.env.RICKOS_ALLOWED_ORIGINS = 'https://ok.example/caminho'
    assert.throws(() => seg.montarPolitica(), /só esquema/)
    delete process.env.RICKOS_ALLOWED_ORIGINS
    process.env.RICKOS_DEV_WEB = '1'
    process.env.RICKOS_WEB_PORT = '5399'
    const p = seg.montarPolitica()
    assert.ok(p.origens.has('http://127.0.0.1:5399') && p.origens.has('http://localhost:5399'))
    assert.ok(!p.origens.has('http://127.0.0.1:5400'))
    delete process.env.RICKOS_DEV_WEB
    delete process.env.RICKOS_WEB_PORT
    seg.montarPolitica()
  })

  it('PWA na rede (host 0.0.0.0 com token): hosts = endereços desta máquina na porta; URL pública entra como origem', async () => {
    const { setConfig, getConfig } = await import('../config')
    const antes = { ...getConfig() }
    setConfig({ host: '0.0.0.0', token: 'T'.repeat(40), publicUrl: 'https://rickos.example.com' })
    const p = seg.montarPolitica()
    const ips = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4').map((a) => `${a!.address}:${antes.port}`)
    for (const h of ips) assert.ok(p.hosts.has(h), h)
    assert.ok(p.hosts.has('rickos.example.com') && p.origens.has('https://rickos.example.com'))
    assert.ok(!p.origens.has('null'))
    setConfig(antes)
    seg.montarPolitica()
  })
})
