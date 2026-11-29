import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

/**
 * Sign in with ChatGPT (POC) SEM REDE: fetch falso, JWKS gerado aqui e id_token assinado no teste.
 * Fluxo oficial (registro dinâmico, PKCE S256, loopback 127.0.0.1, escopo do plano), validação do
 * id_token, armazenamento cifrado 0600, refresh serializado com rotação, revogação, corpo da
 * Responses API (store=false, stream=true, nada proibido), leitura do SSE e erros documentados.
 */
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-chatgpt-'))
process.env.RICKOS_DATA_DIR = DIR

/* eslint-disable @typescript-eslint/consistent-type-imports */
let conta: typeof import('../chatgpt/conta')
let motor: typeof import('../motores/chatgpt')
let gateway: typeof import('../gateway')

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const JWK = { ...(publicKey.export({ format: 'jwk' }) as Record<string, unknown>), kid: 'k1', alg: 'RS256', use: 'sig' }
const ISS = 'https://auth.openai.com'
const b64 = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url')
function idToken(claims: Record<string, unknown>, chave = privateKey): string {
  const cab = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' })
  const corpo = b64({ iss: ISS, sub: 'user-1', email: 'pessoa@example.com', exp: Math.floor(Date.now() / 1000) + 3600, iat: Math.floor(Date.now() / 1000), ...claims })
  const sig = crypto.sign('RSA-SHA256', Buffer.from(`${cab}.${corpo}`), chave).toString('base64url')
  return `${cab}.${corpo}.${sig}`
}

interface Pedido {
  url: string
  method: string
  headers: Record<string, string>
  body: string
}
const pedidos: Pedido[] = []
let tokenResp: (form: URLSearchParams) => { status: number; body: unknown } = () => ({ status: 500, body: {} })
let respostasSse: () => { status: number; corpo: string; json?: unknown } = () => ({ status: 200, corpo: '' })

function sse(eventos: unknown[]): string {
  return eventos.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join('')
}

const fetchFalso = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input)
  const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]))
  const body = typeof init?.body === 'string' ? init.body : ''
  pedidos.push({ url, method: init?.method ?? 'GET', headers, body })
  const json = (status: number, b: unknown): Response => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })
  if (url === `${ISS}/.well-known/openid-configuration`) return json(200, { issuer: ISS, jwks_uri: `${ISS}/jwks`, revocation_endpoint: `${ISS}/oauth/revoke` })
  if (url === `${ISS}/jwks`) return json(200, { keys: [JWK] })
  if (url === `${ISS}/api/accounts/oauth/token`) {
    const r = tokenResp(new URLSearchParams(body))
    return json(r.status, r.body)
  }
  if (url === `${ISS}/oauth/revoke`) return new Response('', { status: 200 })
  if (url === 'https://api.openai.com/v1/models') return json(200, { models: [{ slug: 'gpt-6.2-sol', display_name: 'GPT-6.2 Sol', visibility: 'list', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }, { effort: 'high' }] }, { slug: 'oculto', display_name: 'X', visibility: 'hidden' }] })
  if (url === 'https://api.openai.com/v1/responses') {
    const r = respostasSse()
    if (r.status !== 200) return json(r.status, r.json ?? {})
    return new Response(r.corpo, { status: 200, headers: { 'Content-Type': 'text/event-stream', 'x-request-id': 'req_123' } })
  }
  return json(404, { error: 'not found' })
}) as typeof fetch

let cofreMem: string | null = null
before(async () => {
  const { definirCofreDeTeste } = await import('../chatgpt/cofre')
  definirCofreDeTeste({ descricao: 'teste', ler: () => cofreMem, gravar: (v) => (cofreMem = v), apagar: () => (cofreMem = null) })
  conta = await import('../chatgpt/conta')
  motor = await import('../motores/chatgpt')
  gateway = await import('../gateway')
  conta.definirFetchDeTeste(fetchFalso)
})
after(() => conta.definirFetchDeTeste(null))
beforeEach(() => {
  pedidos.length = 0
})

const ESCOPO_OK = 'chatgpt.tokens.use.direct email offline_access openid profile resource.invoke'

/** Conexão completa: authorize → callback → troca de código → id_token → credenciais. */
async function conectar(o: { escopo?: string; clientIdNoCallback?: string | null; claims?: Record<string, unknown> } = {}): Promise<{ url: URL; r: { ok: boolean; mensagem: string } }> {
  const { url } = await conta.iniciarConexao()
  const u = new URL(url)
  const nonce = u.searchParams.get('nonce')!
  tokenResp = (f) => (f.get('grant_type') === 'authorization_code' ? { status: 200, body: { access_token: 'AT-1', refresh_token: 'RT-1', id_token: idToken({ aud: f.get('client_id'), nonce, ...(o.claims ?? {}) }), token_type: 'Bearer', expires_in: 3600, scope: o.escopo ?? ESCOPO_OK } } : { status: 400, body: { error: 'invalid_grant' } })
  const q = new URLSearchParams({ code: 'CODE', state: u.searchParams.get('state')! })
  const cid = o.clientIdNoCallback === undefined ? 'oaiapp_teste' : o.clientIdNoCallback
  if (cid) q.set('client_id', cid)
  const r = await conta.tratarCallback(`/auth/callback?${q.toString()}`)
  return { url: u, r }
}

function limpar(): void {
  for (const f of ['credenciais.enc', 'credenciais.v2.enc', 'registro.json']) fs.rmSync(path.join(DIR, 'chatgpt', f), { force: true })
}
const lerC = (): Record<string, unknown> => conta.credenciaisDeTeste.ler() as unknown as Record<string, unknown>
const gravarC = (c: Record<string, unknown>): void => conta.credenciaisDeTeste.gravar(c)

describe('Sign in with ChatGPT · OAuth oficial', () => {
  it('PKCE S256 (conferido com openssl dgst -sha256 | base64url) e URL do authorize do registro inicial', async () => {
    assert.equal(conta.desafioPkce('dBjftJeZ4CVP-mJ92K9mJ94Lr4qgJQZvfV1zv2nWbcU'), 'AIit19RLFlxb6J7C6_hDgp-X0oxArLVIV6OFuMVyWgs')
    limpar()
    const { url } = await conta.iniciarConexao()
    conta.cancelarConexao()
    const u = new URL(url)
    assert.equal(u.origin + u.pathname, 'https://auth.openai.com/api/accounts/authorize')
    const p = u.searchParams
    assert.equal(p.get('client_id'), 'dynamic_agent_client')
    assert.equal(p.get('agent_name_hint'), 'rickOS')
    assert.match(p.get('ext_agent_host_id')!, /^urn:uuid:[0-9a-f-]{36}$/)
    assert.equal(p.get('response_type'), 'code')
    assert.match(p.get('redirect_uri')!, /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)
    assert.deepEqual(p.get('scope')!.split(' ').sort(), ['chatgpt.tokens.use.direct', 'email', 'offline_access', 'openid', 'profile', 'resource.invoke'])
    assert.equal(p.get('resource'), 'https://api.openai.com/v1')
    assert.equal(p.get('code_challenge_method'), 'S256')
    assert.ok(p.get('state') && p.get('nonce') && p.get('code_challenge'))
    assert.equal(p.get('id_token_hint'), null, 'o id_token nunca vai numa URL que passa pelo front')
  })

  it('conecta: troca o código com o client_id emitido, valida o id_token e guarda tokens cifrados (0600)', async () => {
    limpar()
    const { url, r } = await conectar()
    assert.equal(r.ok, true, r.mensagem)
    const troca = pedidos.find((x) => x.url.endsWith('/oauth/token'))!
    const f = new URLSearchParams(troca.body)
    assert.equal(f.get('grant_type'), 'authorization_code')
    assert.equal(f.get('client_id'), 'oaiapp_teste', 'nunca dynamic_agent_client na troca')
    assert.equal(f.get('redirect_uri'), url.searchParams.get('redirect_uri'))
    assert.equal(f.get('resource'), 'https://api.openai.com/v1')
    assert.equal(conta.desafioPkce(f.get('code_verifier')!), url.searchParams.get('code_challenge'))
    const e = conta.estado()
    assert.deepEqual({ c: e.conectado, p: e.planoAutorizado, email: e.email }, { c: true, p: true, email: 'pessoa@example.com' })
    const arq = conta.credenciaisDeTeste.arquivo()
    assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
    const bruto = fs.readFileSync(arq, 'utf8')
    assert.ok(!bruto.includes('AT-1') && !bruto.includes('RT-1'), 'tokens não ficam em texto claro')
    assert.ok(!JSON.stringify(e).match(/AT-1|RT-1|eyJ/), 'o estado público não leva token')
    // reautorização: reusa o client_id emitido, sem agent_name_hint
    const { url: u2 } = await conta.iniciarConexao()
    conta.cancelarConexao()
    assert.equal(new URL(u2).searchParams.get('client_id'), 'oaiapp_teste')
    assert.equal(new URL(u2).searchParams.get('agent_name_hint'), null)
  })

  it('recusa: state diferente, acesso negado, registro sem client_id, nonce errado, assinatura errada e escopo sem o plano', async () => {
    limpar()
    await conta.iniciarConexao()
    assert.equal((await conta.tratarCallback('/auth/callback?code=x&state=forjado&client_id=oaiapp_x')).ok, false)
    assert.equal(conta.estado().conectando, true, 'state forjado não encerra a conexão pendente')
    const { url } = await conta.iniciarConexao()
    const st = new URL(url).searchParams.get('state')!
    assert.equal((await conta.tratarCallback(`/auth/callback?error=access_denied&state=${st}`)).ok, false)
    assert.equal(conta.estado().conectado, false)
    limpar()
    assert.equal((await conectar({ clientIdNoCallback: null })).r.ok, false, 'registro novo sem client_id emitido = incompleto')
    limpar()
    assert.equal((await conectar({ claims: { nonce: 'outro' } })).r.ok, false)
    limpar()
    assert.equal((await conectar({ claims: { iss: 'https://evil.example' } })).r.ok, false)
    limpar()
    const outra = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    const { url: u3 } = await conta.iniciarConexao()
    const n3 = new URL(u3).searchParams.get('nonce')!
    tokenResp = (f) => ({ status: 200, body: { access_token: 'AT', refresh_token: 'RT', id_token: idToken({ aud: f.get('client_id'), nonce: n3 }, outra), token_type: 'Bearer', expires_in: 3600, scope: ESCOPO_OK } })
    assert.equal((await conta.tratarCallback(`/auth/callback?code=c&state=${new URL(u3).searchParams.get('state')}&client_id=oaiapp_teste`)).ok, false, 'assinatura de outra chave')
    limpar()
    const semPlano = await conectar({ escopo: 'openid profile email offline_access' })
    assert.equal(semPlano.r.ok, false)
    assert.equal(conta.estado().conectado, false, 'sem chatgpt.tokens.use.direct não guarda tokens')
    assert.equal(fs.existsSync(conta.credenciaisDeTeste.arquivo()), false)
  })

  it('refresh serializado com rotação; erro terminal apaga os tokens; sair revoga e mantém registro e host', async () => {
    limpar()
    await conectar()
    // força expiração
    const arq = conta.credenciaisDeTeste.arquivo()
    const c = lerC()
    gravarC({ ...c, expires_at: Date.now() - 1000 })
    let n = 0
    tokenResp = (f) => {
      n++
      assert.equal(f.get('grant_type'), 'refresh_token')
      assert.equal(f.get('client_id'), 'oaiapp_teste')
      assert.equal(f.get('refresh_token'), 'RT-1')
      assert.equal(f.get('scope'), null, 'sem scope: mantém a concessão')
      return { status: 200, body: { access_token: 'AT-2', refresh_token: 'RT-2', token_type: 'Bearer', expires_in: 3600, scope: ESCOPO_OK } }
    }
    const [a, b] = await Promise.all([conta.tokenDeAcesso(), conta.tokenDeAcesso()])
    assert.deepEqual([a, b, n], ['AT-2', 'AT-2', 1])
    assert.equal(await conta.tokenDeAcesso(), 'AT-2')
    const c2 = lerC()
    assert.equal(c2.refresh_token, 'RT-2', 'guarda o refresh token rotacionado')
    // revogação
    pedidos.length = 0
    const r = await conta.desconectar()
    assert.equal(r.revogado, true)
    const rev = pedidos.find((x) => x.url.endsWith('/oauth/revoke'))!
    assert.deepEqual(Object.fromEntries(new URLSearchParams(rev.body)), { token: 'RT-2', token_type_hint: 'refresh_token', client_id: 'oaiapp_teste' })
    assert.equal(conta.estado().conectado, false)
    assert.equal(conta.estado().clienteRegistrado, true)
    assert.ok(fs.existsSync(path.join(DIR, 'chatgpt', 'host.json')))
    // erro terminal no refresh
    await conectar()
    const c3 = lerC()
    gravarC({ ...c3, expires_at: Date.now() - 1000 })
    tokenResp = () => ({ status: 400, body: { error: 'refresh_token_reused' } })
    await assert.rejects(() => conta.tokenDeAcesso())
    assert.equal(conta.estado().conectado, false)
  })

  it('modelos: só os visíveis da conta, com os esforços que a conta informar', async () => {
    limpar()
    await conectar()
    const ms = await conta.listarModelos()
    assert.deepEqual(ms, [{ slug: 'gpt-6.2-sol', nome: 'GPT-6.2 Sol', esforcos: ['low', 'medium', 'high'], esforcoPadrao: null }])
    assert.equal(pedidos.find((x) => x.url.endsWith('/v1/models'))!.headers.authorization, 'Bearer AT-1')
  })
})

describe('Sign in with ChatGPT · Responses API', () => {
  it('corpo: store=false, stream=true, instructions, reasoning/text só quando pedidos e nenhum campo proibido', () => {
    const b = motor.corpoResponses({ modelo: 'm', prompt: 'p', sistema: 's', effort: 'high', schemaSaida: { type: 'object' } })
    assert.equal(b.store, false)
    assert.equal(b.stream, true)
    assert.equal(b.instructions, 's')
    assert.deepEqual(b.input, [{ role: 'user', content: 'p' }])
    assert.deepEqual(b.reasoning, { effort: 'high' })
    assert.deepEqual(b.text, { format: { type: 'json_schema', name: 'saida', schema: { type: 'object' }, strict: true } })
    const comVerb = motor.corpoResponses({ modelo: 'm', prompt: 'p', schemaSaida: { type: 'object' }, verbosity: 'high' })
    assert.deepEqual(comVerb.text, { format: { type: 'json_schema', name: 'saida', schema: { type: 'object' }, strict: true }, verbosity: 'high' }, 'verbosity só acrescenta text.verbosity')
    assert.deepEqual(Object.keys(comVerb).sort(), Object.keys(motor.corpoResponses({ modelo: 'm', prompt: 'p', schemaSaida: { type: 'object' } })).sort(), 'nenhum outro campo muda')
    assert.deepEqual(motor.corpoResponses({ modelo: 'm', prompt: 'p', verbosity: 'low' }).text, { verbosity: 'low' })
    const minimo = motor.corpoResponses({ modelo: 'm', prompt: 'p' })
    assert.deepEqual(Object.keys(minimo).sort(), ['input', 'model', 'store', 'stream'])
    for (const proibido of ['max_output_tokens', 'background', 'temperature', 'top_p', 'metadata', 'user', 'previous_response_id', 'truncation', 'conversation', 'prompt'])
      assert.ok(!(proibido in b), proibido)
  })

  it('pelo gateway: streaming, modelo efetivo e uso; sucesso só com response.completed', async () => {
    limpar()
    await conectar()
    respostasSse = () => ({ status: 200, corpo: sse([{ type: 'response.created' }, { type: 'response.output_text.delta', delta: 'Olá, ' }, { type: 'response.output_text.delta', delta: 'mundo.' }, { type: 'response.completed', response: { id: 'resp_1', model: 'gpt-6.2-sol-2026-11', status: 'completed', usage: { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 2 }, output_tokens_details: { reasoning_tokens: 3 } } } }]) })
    const chunks: string[] = []
    let meta: unknown = null
    let tokens: unknown = null
    const out = await gateway.executarChamada('ia.chatgptPoc', { prompt: 'diga oi' }, { motor: 'chatgpt', modelo: 'gpt-6.2-sol', effort: 'low', onChunk: (c) => chunks.push(c), onMeta: (m) => (meta = m), onTokens: (t) => (tokens = t) })
    assert.equal(out, 'Olá, mundo.')
    assert.deepEqual(chunks, ['Olá, ', 'mundo.'])
    const m = meta as Record<string, unknown>
    assert.deepEqual({ a: m.modeloEfetivo, b: m.respostaId, c: m.requestId, d: m.status }, { a: 'gpt-6.2-sol-2026-11', b: 'resp_1', c: 'req_123', d: 'completed' })
    assert.deepEqual(m.usageBruto, { input_tokens: 10, output_tokens: 5, input_tokens_details: { cached_tokens: 2 }, output_tokens_details: { reasoning_tokens: 3 } }, 'usage original, sem zeros inventados')
    assert.deepEqual(m.eventos, { 'response.created': 1, 'response.output_text.delta': 2, 'response.completed': 1 })
    const auditavel = JSON.stringify(m.corpoEnviado)
    assert.ok(!auditavel.includes('diga oi') && auditavel.includes('"sha256"'), 'o corpo auditável leva o hash do prompt, não o texto')
    assert.deepEqual(tokens, { input: 10, output: 5, cached: 2, reasoning: 3 })
    const req = pedidos.find((x) => x.url.endsWith('/v1/responses'))!
    assert.equal(req.headers.authorization, 'Bearer AT-1')
    const corpo = JSON.parse(req.body) as Record<string, unknown>
    assert.deepEqual({ m: corpo.model, s: corpo.store, st: corpo.stream, r: corpo.reasoning, p: (corpo.input as { content: string }[])[0].content }, { m: 'gpt-6.2-sol', s: false, st: true, r: { effort: 'low' }, p: 'diga oi' })
  })

  it('erros documentados: limite, recurso não suportado (param), incompleta e stream cortado; nada de cair em API paga', async () => {
    limpar()
    await conectar()
    const rodar = (): Promise<string> => gateway.executarChamada('ia.chatgptPoc', { prompt: 'x' }, { motor: 'chatgpt', modelo: 'gpt-6.2-sol' })
    respostasSse = () => ({ status: 200, corpo: sse([{ type: 'response.output_text.delta', delta: 'a' }, { type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'limit' } } }]) })
    await assert.rejects(rodar, (e: { codigo?: string }) => e.codigo === 'subscription_sharing_usage_limit_exceeded')
    respostasSse = () => ({ status: 400, corpo: '', json: { error: { code: 'subscription_sharing_unsupported_capability', param: 'text.format' } } })
    await assert.rejects(rodar, (e: { codigo?: string; param?: string; status?: number }) => e.codigo === 'subscription_sharing_unsupported_capability' && e.param === 'text.format' && e.status === 400)
    respostasSse = () => ({ status: 200, corpo: sse([{ type: 'response.incomplete', response: { incomplete_details: { reason: 'max_output_tokens' } } }]) })
    await assert.rejects(rodar, (e: { codigo?: string }) => e.codigo === 'incomplete')
    respostasSse = () => ({ status: 200, corpo: sse([{ type: 'response.output_text.delta', delta: 'cortado' }]) })
    await assert.rejects(rodar, (e: { codigo?: string }) => e.codigo === 'interrompida')
    const chamadasPagas = pedidos.filter((x) => x.headers.authorization && !x.headers.authorization.startsWith('Bearer AT-'))
    assert.deepEqual(chamadasPagas, [], 'só o token do plano; nenhuma API key')
  })

  it('o motor chatgpt só roda nas chamadas que o aceitam; o Lesson Author V1.1 o tem como alternativa, não padrão', async () => {
    await assert.rejects(() => gateway.executarChamada('estudos.v2.arquitetoV13', {} as never, { motor: 'chatgpt' }), /não aceita o motor chatgpt/)
    const { DEFINICOES } = await import('../../../shared/prompts/catalogo')
    assert.equal(DEFINICOES['estudos.v2.aulaV11'].motor, 'codex')
    assert.ok(DEFINICOES['estudos.v2.aulaV11'].alternativas?.chatgpt)
    for (const [id, d] of Object.entries(DEFINICOES)) if (id !== 'ia.chatgptPoc') assert.notEqual(d.motor, 'chatgpt', `${id} não pode ter chatgpt como padrão`)
  })

  it('Memória Pessoal: o motor e a POC nunca a leem (só o perfil aprovado no briefing #9 chega às aulas)', () => {
    const raiz = path.resolve(__dirname, '../../..')
    const MEMORIA = /from ['"][./]*(server\/)?memory\/|from ['"]\.\.\/memory|from ['"]\.\.\/\.\.\/memory|getMemoryContext|getMemoryCandidates|window\.api\.memory/
    const alvos = ['server/ia/motores/chatgpt.ts', 'server/ia/chatgpt/conta.ts', 'server/ia/chatgpt/poc.ts', 'server/ia/chatgpt/rpc.ts', 'shared/prompts/ia/chatgptPoc.ts', 'src/modules/settings/components/ChatgptSection.tsx']
    assert.deepEqual(alvos.filter((f) => MEMORIA.test(fs.readFileSync(path.join(raiz, f), 'utf8'))), [])
  })

  it('segurança: a página do callback escapa HTML e não deixa script', () => {
    const html = conta.pagina('<b>t</b>', '<script>alert(1)</script>"\'&')
    assert.ok(!html.includes('<script>alert') && !html.includes('<b>t</b>'))
    assert.ok(html.includes('&lt;script&gt;') && html.includes("default-src 'none'"))
  })

  it('segurança: desconectar durante um refresh não ressuscita a sessão', async () => {
    limpar()
    await conectar()
    const arq = conta.credenciaisDeTeste.arquivo()
    const c = lerC()
    gravarC({ ...c, expires_at: Date.now() - 1000 })
    let soltar!: () => void
    const segura = new Promise<void>((r) => (soltar = r))
    const original = tokenResp
    tokenResp = () => ({ status: 200, body: { access_token: 'AT-NOVO', refresh_token: 'RT-NOVO', token_type: 'Bearer', expires_in: 3600, scope: ESCOPO_OK } })
    conta.definirFetchDeTeste((async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/oauth/token')) await segura
      return fetchFalso(input, init)
    }) as typeof fetch)
    const emCurso = conta.tokenDeAcesso().catch((e: Error) => e)
    await new Promise((r) => setTimeout(r, 30))
    const saida = conta.desconectar()
    soltar()
    await saida
    const r = await emCurso
    conta.definirFetchDeTeste(fetchFalso)
    tokenResp = original
    assert.ok(r instanceof Error, 'o refresh interrompido não devolve token')
    assert.equal(conta.estado().conectado, false)
    assert.equal(fs.existsSync(arq), false, 'nada regravado depois de sair')
  })

  it('segurança: trava de refresh entre processos — espera a trava e usa o token já renovado pelo outro processo', async () => {
    limpar()
    await conectar()
    const arq = conta.credenciaisDeTeste.arquivo()
    const c = lerC()
    gravarC({ ...c, expires_at: Date.now() - 1000 })
    const trava = path.join(DIR, 'chatgpt', 'refresh.lock')
    fs.writeFileSync(trava, '99999', { mode: 0o600 }) // "outro processo" renovando
    let posts = 0
    tokenResp = () => {
      posts++
      return { status: 400, body: { error: 'refresh_token_reused' } }
    }
    setTimeout(() => {
      gravarC({ ...c, access_token: 'AT-OUTRO', refresh_token: 'RT-OUTRO', expires_at: Date.now() + 3_600_000 })
      fs.rmSync(trava, { force: true })
    }, 300)
    assert.equal(await conta.tokenDeAcesso(), 'AT-OUTRO')
    assert.equal(posts, 0, 'não gasta o refresh token que o outro processo já rotacionou')
  })

  it('cofre: sem cofre do sistema a conexão é recusada (fail-closed); a chave das credenciais nunca fica no diretório de dados', async () => {
    const { definirCofreDeTeste } = await import('../chatgpt/cofre')
    definirCofreDeTeste(null)
    await assert.rejects(() => conta.iniciarConexao(), /cofre/i)
    definirCofreDeTeste({ descricao: 'teste', ler: () => cofreMem, gravar: (v) => (cofreMem = v), apagar: () => (cofreMem = null) })
    limpar()
    await conectar()
    assert.ok(cofreMem && cofreMem.length >= 40)
    assert.ok(fs.readFileSync(conta.credenciaisDeTeste.arquivo(), 'utf8').startsWith('kc1:'))
    const varrer = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? varrer(path.join(d, e.name)) : [path.join(d, e.name)]))
    const comChave = varrer(DIR).filter((f) => fs.readFileSync(f).includes(Buffer.from(cofreMem!)))
    assert.deepEqual(comChave, [], 'a chave do cofre não aparece em nenhum arquivo do diretório de dados')
    // sem a chave do cofre, o arquivo sozinho não abre
    const salva = cofreMem
    cofreMem = null
    assert.equal(conta.credenciaisDeTeste.ler(), null)
    cofreMem = salva
  })

  it('formato antigo (chave no mesmo diretório): detectado, NÃO migrado; desconectar revoga com ele e apaga', async () => {
    limpar()
    const { cifrarBlob } = await import('../../services/secrets')
    fs.writeFileSync(path.join(DIR, 'chatgpt', 'credenciais.enc'), cifrarBlob(JSON.stringify({ client_id: 'oaiapp_teste', subject: 'user-1', email: null, refresh_token: 'RT-V1', access_token: 'AT-V1', scopes: ['chatgpt.tokens.use.direct'], expires_at: Date.now() + 3_600_000 })), { mode: 0o600 })
    assert.equal(conta.estado().formatoAntigo, true)
    assert.equal(conta.estado().conectado, false)
    await assert.rejects(() => conta.tokenDeAcesso(), /formato antigo/)
    assert.equal(fs.existsSync(conta.credenciaisDeTeste.arquivo()), false, 'nada foi migrado em silêncio')
    pedidos.length = 0
    assert.equal((await conta.desconectar()).revogado, true)
    assert.equal(new URLSearchParams(pedidos.find((x) => x.url.endsWith('/oauth/revoke'))!.body).get('token'), 'RT-V1')
    assert.equal(fs.existsSync(path.join(DIR, 'chatgpt', 'credenciais.enc')), false)
    assert.equal(conta.estado().formatoAntigo, false)
  })

  it('callback que termina depois de cancelar a conexão não grava nada', async () => {
    limpar()
    const { url } = await conta.iniciarConexao()
    const u = new URL(url)
    let soltar!: () => void
    const segura = new Promise<void>((r) => (soltar = r))
    tokenResp = (f) => ({ status: 200, body: { access_token: 'AT-X', refresh_token: 'RT-X', id_token: idToken({ aud: f.get('client_id'), nonce: u.searchParams.get('nonce') }), token_type: 'Bearer', expires_in: 3600, scope: ESCOPO_OK } })
    conta.definirFetchDeTeste((async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/oauth/token')) await segura
      return fetchFalso(input, init)
    }) as typeof fetch)
    const r = conta.tratarCallback(`/auth/callback?code=c&state=${u.searchParams.get('state')}&client_id=oaiapp_teste`)
    await new Promise((x) => setTimeout(x, 20))
    conta.cancelarConexao()
    soltar()
    assert.equal((await r).ok, false)
    conta.definirFetchDeTeste(fetchFalso)
    assert.equal(fs.existsSync(conta.credenciaisDeTeste.arquivo()), false)
  })

  it('segurança: o banco do app nunca recebe tokens', async () => {
    limpar()
    await conectar()
    const { saveDb } = await import('../../database/db')
    saveDb()
    const bytes = fs.readFileSync(path.join(DIR, 'timetracker.db'))
    for (const s of ['AT-1', 'RT-1', 'eyJhbGciOi']) assert.equal(bytes.includes(Buffer.from(s)), false, s)
  })

  it('não fica conexão pendente nem listener aberto ao fim', () => {
    conta.cancelarConexao()
    assert.equal(conta.estado().conectando, false)
  })
})
