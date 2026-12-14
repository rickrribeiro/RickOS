// Guarda de operações destrutivas remotas (server/seguranca.ts + rota RPC) e a suspensão do envio ao Drive.
// Servidor real numa pasta temporária; nada de dados reais.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import * as dbm from '../database/db'
import { setConfig } from '../config'
import { requisicaoLocal } from '../seguranca'

const sha = (b: Uint8Array): string => crypto.createHash('sha256').update(b).digest('hex')
setConfig({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-remoto-')) })
// HOME temporário: se a guarda falhasse, hookInstall gravaria em ~/.claude (aqui, no temporário)
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-remoto-home-'))

describe('operações destrutivas remotas', () => {
  it('local = socket loopback e nenhum cabeçalho de proxy', () => {
    assert.equal(requisicaoLocal({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), true)
    assert.equal(requisicaoLocal({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }), true)
    assert.equal(requisicaoLocal({ socket: { remoteAddress: '192.168.0.20' }, headers: {} }), false)
    assert.equal(requisicaoLocal({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '127.0.0.1' } }), false, 'proxy local: o cliente real é desconhecido')
    assert.equal(requisicaoLocal({ socket: { remoteAddress: '127.0.0.1' }, headers: { forwarded: 'for=10.0.0.1' } }), false)
  })

  it('HTTP: importar/restaurar/zerar finanças e os canais de Projetos com efeito no host, por proxy ou remoto → 403, mesmo autenticado; Drive suspenso', async () => {
    const porta = await new Promise<number>((res) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as net.AddressInfo).port
        s.close(() => res(p))
      })
    })
    const { startServer } = await import('../index')
    const srv = await startServer({ port: porta, host: '127.0.0.1', token: '', staticDir: null }, { semAgendador: true })
    const chamar = (canal: string, args: unknown[], extra: Record<string, string> = {}): Promise<{ status: number; body: string }> =>
      new Promise((res, rej) => {
        const corpo = JSON.stringify({ args })
        const r = http.request({ host: '127.0.0.1', port: porta, method: 'POST', path: `/api/rpc/${canal}`, headers: { host: `127.0.0.1:${porta}`, 'content-type': 'application/json', authorization: `Bearer ${srv.chave}`, ...extra } }, (resp) => {
          let b = ''
          resp.on('data', (c: Buffer) => (b += c.toString()))
          resp.on('end', () => res({ status: resp.statusCode ?? 0, body: b }))
        })
        r.on('error', rej)
        r.end(corpo)
      })
    try {
      const antes = sha(fs.readFileSync(dbm.dbFilePath()))
      for (const canal of ['app:importDbData', 'app:restoreSnapshot', 'finance:resetImportedData']) {
        const r = await chamar(canal, ['x'], { 'x-forwarded-for': '203.0.113.9' })
        assert.equal(r.status, 403, canal)
        assert.match(r.body, /só pode ser feita no computador/)
      }
      assert.equal(sha(fs.readFileSync(dbm.dbFilePath())), antes, 'nada mudou')
      const local = JSON.parse((await chamar('app:importDbData', ['bGl4bw=='])).body) as { result: { ok: boolean; error: string } }
      assert.equal(local.result.ok, false, 'local chega ao fluxo seguro (e o lixo é recusado na validação)')
      assert.match(local.result.error, /Nada foi trocado/)
      const drive = JSON.parse((await chamar('app:exportDbToDrive', ['x@example.com'])).body) as { result: { ok: boolean; error: string } }
      assert.equal(drive.result.ok, false)
      assert.match(drive.result.error, /suspenso/)

      // 6A.3: canais de Projetos com efeito no host (arquivo, processo, git, hooks, delegações) só deste computador
      const { CONTRATOS_DE_PROJETOS } = await import('../../shared/projetosContrato')
      const locais = CONTRATOS_DE_PROJETOS.flatMap((c) => Object.entries(c.canais).filter(([, d]) => d.visibilidade === 'local').map(([k]) => `${c.ns}:${k}`))
      assert.equal(locais.length, 22)
      for (const canal of locais) {
        const r = await chamar(canal, [], { 'x-forwarded-for': '203.0.113.9' })
        assert.equal(r.status, 403, canal)
        assert.match(r.body, /só pode ser feita no computador/, canal)
      }
      assert.equal(fs.existsSync(path.join(process.env.HOME!, '.claude')), false, 'hookInstall não rodou')
      const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-remoto-repos-'))
      const daqui = await chamar('projects:detectRepos', [pasta])
      assert.equal(daqui.status, 200, 'deste computador o canal local funciona')
      assert.deepEqual((JSON.parse(daqui.body) as { result: { repos: unknown[] } }).result.repos, [])
      // consulta de Projetos continua remota
      assert.equal((await chamar('projects:getAll', [], { 'x-forwarded-for': '203.0.113.9' })).status, 200)
    } finally {
      await srv.close()
    }
  })
})
