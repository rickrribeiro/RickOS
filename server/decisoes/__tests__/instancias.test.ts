// Cenário 15: duas instalações fictícias (pasta de dados, porta e chave próprias), em processos separados, não
// compartilham nada: tokens, instância, sessões, decisões nem tickets. Sem mecanismo novo de isolamento: é o que
// dataDir + porta + chaves já garantem.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

const MAIN = path.resolve(import.meta.dirname, '../../main.ts')
const CLI = path.resolve(import.meta.dirname, '../../../scripts/decisoes/rickos-decisoes.mjs')
const filhos: ChildProcess[] = []
after(() => {
  for (const f of filhos) if (f.exitCode === null && f.signalCode === null) f.kill('SIGTERM')
})

interface Instancia {
  nome: string
  dir: string
  porta: number
  chave: string
  central: string
  cfg: { url: string; instancia: string; token: string; tokenAgente: string }
}

const portaLivre = (): Promise<number> =>
  new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => res(p))
    })
  })

async function rpc(i: Pick<Instancia, 'porta'>, token: string, canal: string, args: unknown[]): Promise<{ status: number; result: unknown; error?: string }> {
  const r = await fetch(`http://127.0.0.1:${i.porta}/api/rpc/${canal}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ args }) })
  const j = (await r.json().catch(() => ({}))) as { result?: unknown; error?: string }
  return { status: r.status, result: j.result, error: j.error }
}

async function subir(nome: string): Promise<Instancia> {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `rickos-${nome}-`)))
  const porta = await portaLivre()
  const home = path.join(dir, 'home')
  fs.mkdirSync(home)
  const filho = spawn(process.execPath, ['--import', 'tsx', MAIN], { env: { ...process.env, HOME: home, RICKOS_DATA_DIR: path.join(dir, 'dados'), RICKOS_PORT: String(porta) }, stdio: ['ignore', 'pipe', 'pipe'] })
  filhos.push(filho)
  let out = ''
  filho.stdout!.on('data', (b: Buffer) => (out += b.toString()))
  filho.stderr!.on('data', (b: Buffer) => (out += b.toString()))
  for (let i = 0; i < 300 && !/servidor em http/.test(out); i++) await new Promise((r) => setTimeout(r, 50))
  assert.match(out, /servidor em http/, out)
  const chave = fs.readFileSync(path.join(dir, 'dados', 'access.key'), 'utf8').trim()
  const ativ = await rpc({ porta }, chave, 'decisoes:ativarCredenciais', [])
  assert.equal(ativ.status, 200, ativ.error)
  const central = (ativ.result as { config: string }).config
  return { nome, dir, porta, chave, central, cfg: JSON.parse(fs.readFileSync(central, 'utf8')) }
}

const token = (arq: string): string => fs.readFileSync(arq, 'utf8').trim()
const cli = (i: Instancia, ...a: string[]): Promise<{ codigo: number; json: Record<string, unknown> | null }> =>
  new Promise((res) => {
    const c = spawn(process.execPath, [CLI, '--config', i.central, ...a], { stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    c.stdout.on('data', (d: Buffer) => (out += d.toString()))
    c.on('close', (codigo) => res({ codigo: codigo ?? -1, json: out.trim() ? JSON.parse(out) : null }))
  })

describe('duas instâncias fictícias não compartilham nada (cenário 15)', { timeout: 120_000 }, () => {
  let a: Instancia
  let b: Instancia
  before(async () => {
    ;[a, b] = await Promise.all([subir('instancia-alfa'), subir('instancia-beta')])
  })

  it('identidade, chaves e configuração distintas', () => {
    assert.notEqual(a.cfg.instancia, b.cfg.instancia)
    assert.notEqual(a.chave, b.chave)
    assert.notEqual(token(a.cfg.token), token(b.cfg.token))
    assert.notEqual(token(a.cfg.tokenAgente), token(b.cfg.tokenAgente))
    assert.ok(a.cfg.url.endsWith(`:${a.porta}`) && b.cfg.url.endsWith(`:${b.porta}`))
    assert.ok(!a.central.startsWith(b.dir) && !b.central.startsWith(a.dir))
  })

  it('credenciais de uma não valem na outra; evento com a instância da outra é recusado', async () => {
    const ev = (inst: string) => ({ v: 1, instancia: inst, fonte: 'hook', motor: 'claude', sessao: 'sess-alfa', id: 'e1', tipo: 'sessao.inicio', em: new Date().toISOString() })
    assert.equal((await rpc(a, token(a.cfg.token), 'decisoes:evento', [ev(a.cfg.instancia)])).status, 200)
    for (const t of [a.chave, token(a.cfg.token), token(a.cfg.tokenAgente)]) assert.equal((await rpc(b, t, 'decisoes:sessoes', [])).status, 401)
    assert.equal((await rpc(b, token(a.cfg.token), 'decisoes:evento', [ev(a.cfg.instancia)])).status, 401)
    const outra = await rpc(b, token(b.cfg.token), 'decisoes:evento', [ev(a.cfg.instancia)])
    assert.match(outra.error ?? '', /outra instância/)
  })

  it('sessões, decisões e tickets ficam na instância de origem', async () => {
    const p = await cli(a, 'solicitar', '--motor', 'claude', '--sessao', 'sess-alfa', '--pergunta', 'Decisão só da alfa?')
    assert.equal(p.codigo, 0)
    const { id, ticket } = p.json as { id: string; ticket: string }
    assert.equal(((await rpc(a, a.chave, 'decisoes:pendentes', [])).result as unknown[]).length, 1)
    assert.deepEqual((await rpc(b, b.chave, 'decisoes:pendentes', [])).result, [])
    assert.deepEqual((await rpc(b, b.chave, 'decisoes:sessoes', [])).result, [])
    assert.equal((await cli(b, 'status', id, '--ticket', ticket)).codigo, 1, 'ticket da alfa não existe na beta')
    assert.equal((await rpc(b, b.chave, 'decisoes:responder', [id, { texto: 'x' }])).status, 500)
    assert.equal(((await cli(a, 'status', id, '--ticket', ticket)).json as { estado: string }).estado, 'pendente')
  })
})
