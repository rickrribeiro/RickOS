// Encerramento controlado do servidor standalone (server/main.ts): processo real, pasta temporária, porta livre.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import { motorDoBanco } from '../database/db'
import { caminhoDaTrava } from '../database/trava'

const MAIN = path.join(import.meta.dirname, '..', 'main.ts')
const filhos: ChildProcess[] = []
after(() => {
  for (const f of filhos) if (f.exitCode === null && f.signalCode === null) f.kill('SIGKILL')
})

async function portaLivre(): Promise<number> {
  return new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => res(p))
    })
  })
}

async function subir(): Promise<{ filho: ChildProcess; dir: string; porta: number; saida: () => string; fim: Promise<number | null> }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-encerra-'))
  const porta = await portaLivre()
  const filho = spawn(process.execPath, ['--import', 'tsx', MAIN], { env: { ...process.env, RICKOS_DATA_DIR: dir, RICKOS_PORT: String(porta) }, stdio: ['ignore', 'pipe', 'pipe'] })
  filhos.push(filho)
  let out = ''
  filho.stdout!.on('data', (b: Buffer) => (out += b.toString()))
  filho.stderr!.on('data', (b: Buffer) => (out += b.toString()))
  const fim = new Promise<number | null>((r) => filho.on('exit', (c) => r(c)))
  for (let i = 0; i < 200 && !/servidor em http/.test(out); i++) await new Promise((r) => setTimeout(r, 50))
  assert.match(out, /servidor em http/, out)
  return { filho, dir, porta, saida: () => out, fim }
}

async function gravarNota(porta: number, dir: string, valor: string): Promise<void> {
  const chave = fs.readFileSync(path.join(dir, 'access.key'), 'utf8').trim()
  const r = await fetch(`http://127.0.0.1:${porta}/api/rpc/settings:set`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${chave}` }, body: JSON.stringify({ args: ['teste_encerramento', valor] }) })
  assert.equal(r.status, 200, await r.text())
}

/** Lê o que está no DISCO (arquivo + WAL, se houver) por uma conexão própria, somente leitura. */
async function lerNota(dir: string): Promise<unknown> {
  const d = new DatabaseSync(path.join(dir, 'timetracker.db'), { readOnly: true })
  try {
    return (d.prepare("SELECT value FROM settings WHERE key = 'teste_encerramento'").get() as { value?: unknown } | undefined)?.value
  } finally {
    d.close()
  }
}

describe('encerramento do servidor', { timeout: 120_000 }, () => {
  for (const sinal of ['SIGTERM', 'SIGINT'] as const) {
    it(`${sinal}: grava, libera a trava, sai com 0; um segundo sinal não reinicia o encerramento`, async () => {
      const s = await subir()
      await gravarNota(s.porta, s.dir, `valor-${sinal}`)
      s.filho.kill(sinal)
      s.filho.kill(sinal)
      assert.equal(await s.fim, 0, s.saida())
      assert.equal(await lerNota(s.dir), `valor-${sinal}`)
      assert.ok(!fs.existsSync(caminhoDaTrava(path.join(s.dir, 'timetracker.db'))), 'trava liberada')
      assert.equal((s.saida().match(/encerrando \(/g) ?? []).length, 1)
    })
  }

  const nativo = motorDoBanco() === 'nativo'

  it('gravação final falha (pasta sem escrita): sai com 1 e o arquivo fica no último estado gravado (sql.js)', { skip: nativo && 'nativo: não há gravação final (ver o teste seguinte)' }, async () => {
    const s = await subir()
    await gravarNota(s.porta, s.dir, 'gravado')
    const arq = path.join(s.dir, 'timetracker.db')
    const antes = crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex')
    fs.chmodSync(s.dir, 0o500)
    try {
      s.filho.kill('SIGTERM')
      assert.equal(await s.fim, 1, s.saida())
    } finally {
      fs.chmodSync(s.dir, 0o700)
    }
    assert.match(s.saida(), /encerramento com falha de persistência/)
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex'), antes)
    assert.equal(await lerNota(s.dir), 'gravado')
  })

  it('pasta sem escrita no encerramento (nativo): o confirmado já está no disco; checkpoint no arquivo, sai com 0, nada se perde', { skip: !nativo && 'só no motor nativo' }, async () => {
    const s = await subir()
    await gravarNota(s.porta, s.dir, 'gravado')
    fs.chmodSync(s.dir, 0o500)
    try {
      s.filho.kill('SIGTERM')
      assert.equal(await s.fim, 0, s.saida())
    } finally {
      fs.chmodSync(s.dir, 0o700)
    }
    assert.equal(await lerNota(s.dir), 'gravado')
  })

  it('SIGKILL logo depois de uma escrita confirmada: a escrita está no disco (sem depender de encerramento)', async () => {
    const s = await subir()
    await gravarNota(s.porta, s.dir, 'confirmado-antes-do-kill')
    s.filho.kill('SIGKILL')
    await s.fim
    assert.equal(await lerNota(s.dir), 'confirmado-antes-do-kill')
  })
})
