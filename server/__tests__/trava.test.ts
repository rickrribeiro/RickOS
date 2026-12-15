// Trava de escritor único (server/database/trava.ts). Só pastas temporárias; processos filhos reais para
// concorrência, kill -9 e falha de inicialização.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { adquirirTrava, caminhoDaTrava, estadoDaTrava, exigirTrava, liberarTrava, usarSonda } from '../database/trava'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-trava-')))
const pasta = (nome: string): string => {
  const d = path.join(base, nome)
  fs.mkdirSync(d, { recursive: true })
  return d
}
const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const travaDe = (pid: number, extra: Record<string, unknown> = {}): string => JSON.stringify({ formato: 2, pid, inicio: 'Mon Jan  1 00:00:00 2024', token: 'outro', host: os.hostname(), arquivo: 'x', desde: '2024-01-01T00:00:00Z', ...extra })

after(() => usarSonda(null))

describe('trava: regras (sonda de processos simulada)', () => {
  it('cria com 600 e é idempotente para o dono; exigirTrava passa', () => {
    usarSonda(null)
    const db = path.join(pasta('a'), 'timetracker.db')
    adquirirTrava(db)
    adquirirTrava(db)
    assert.equal(fs.statSync(caminhoDaTrava(db)).mode & 0o777, 0o600)
    assert.equal(estadoDaTrava(db).situacao, 'propria')
    exigirTrava(db)
    liberarTrava(db)
    assert.ok(!fs.existsSync(caminhoDaTrava(db)))
  })

  it('outro processo vivo com o mesmo início: recusa e não toca na trava', () => {
    usarSonda({ vivo: () => true, inicio: (pid) => (pid === 4242 ? 'Mon Jan  1 00:00:00 2024' : 'eu') })
    const db = path.join(pasta('b'), 'timetracker.db')
    fs.writeFileSync(caminhoDaTrava(db), travaDe(4242))
    const antes = fs.readFileSync(caminhoDaTrava(db), 'utf8')
    assert.throws(() => adquirirTrava(db), /Outro processo \(pid 4242/)
    assert.equal(fs.readFileSync(caminhoDaTrava(db), 'utf8'), antes)
  })

  it('formato antigo (só pid) de processo vivo: recusa (não dá para provar que é órfã)', () => {
    usarSonda({ vivo: () => true, inicio: () => 'x' })
    const db = path.join(pasta('b2'), 'timetracker.db')
    fs.writeFileSync(caminhoDaTrava(db), JSON.stringify({ pid: 4242, desde: 'x' }))
    assert.throws(() => adquirirTrava(db), /Outro processo/)
  })

  it('processo morto: trava órfã retomada', () => {
    usarSonda({ vivo: (pid) => pid === process.pid, inicio: () => 'eu' })
    const db = path.join(pasta('c'), 'timetracker.db')
    fs.writeFileSync(caminhoDaTrava(db), travaDe(4243))
    adquirirTrava(db)
    assert.equal(estadoDaTrava(db).situacao, 'propria')
    liberarTrava(db)
  })

  it('pid reaproveitado (vivo, início diferente): retomada', () => {
    usarSonda({ vivo: () => true, inicio: (pid) => (pid === 4244 ? 'outro início' : 'eu') })
    const db = path.join(pasta('d'), 'timetracker.db')
    fs.writeFileSync(caminhoDaTrava(db), travaDe(4244))
    assert.equal(estadoDaTrava(db).situacao, 'orfa')
    adquirirTrava(db)
    exigirTrava(db)
    liberarTrava(db)
  })

  it('trava ilegível, de outra máquina ou de processo vivo sem início legível: recusa (indeterminada)', () => {
    usarSonda({ vivo: () => true, inicio: (pid) => (pid === process.pid ? 'eu' : null) })
    const casos: [string, string][] = [
      ['ilegivel', '{"pid":'],
      ['host', travaDe(4245, { host: 'outra-maquina.invalid' })],
      ['sem-inicio', travaDe(4246)]
    ]
    for (const [nome, conteudo] of casos) {
      const db = path.join(pasta(`e-${nome}`), 'timetracker.db')
      fs.writeFileSync(caminhoDaTrava(db), conteudo)
      assert.throws(() => adquirirTrava(db), /indeterminada/, nome)
      assert.equal(fs.readFileSync(caminhoDaTrava(db), 'utf8'), conteudo, `${nome}: trava intacta`)
    }
  })

  it('liberar nunca remove a trava de outro; exigirTrava falha se a trava foi tomada', () => {
    usarSonda({ vivo: () => true, inicio: () => 'eu' })
    const db = path.join(pasta('f'), 'timetracker.db')
    adquirirTrava(db)
    fs.writeFileSync(caminhoDaTrava(db), travaDe(4247, { inicio: 'eu' }))
    assert.throws(() => exigirTrava(db), /não detém mais a trava/)
    liberarTrava(db)
    assert.ok(fs.existsSync(caminhoDaTrava(db)), 'trava do outro continua lá')
  })

  it('caminhos equivalentes (link simbólico na pasta e no arquivo) dão a mesma trava', () => {
    usarSonda(null)
    const dir = pasta('g')
    const db = path.join(dir, 'timetracker.db')
    fs.writeFileSync(db, '')
    const linkPasta = path.join(base, 'g-link')
    fs.symlinkSync(dir, linkPasta)
    const linkArq = path.join(pasta('g2'), 'timetracker.db')
    fs.symlinkSync(db, linkArq)
    assert.equal(caminhoDaTrava(path.join(linkPasta, 'timetracker.db')), caminhoDaTrava(db))
    assert.equal(caminhoDaTrava(linkArq), caminhoDaTrava(db))
    adquirirTrava(path.join(linkPasta, 'timetracker.db'))
    assert.equal(estadoDaTrava(linkArq).situacao, 'propria')
    liberarTrava(db)
  })

  it('retomada concorrente: mutex de processo vivo recusa; mutex de processo morto é limpo', () => {
    usarSonda({ vivo: (pid) => pid === process.pid || pid === 4300, inicio: () => 'eu' })
    const db = path.join(pasta('h'), 'timetracker.db')
    fs.writeFileSync(caminhoDaTrava(db), travaDe(4248))
    fs.writeFileSync(`${caminhoDaTrava(db)}.retomada`, '4300')
    assert.throws(() => adquirirTrava(db), /está retomando/)
    fs.writeFileSync(`${caminhoDaTrava(db)}.retomada`, '4301')
    adquirirTrava(db)
    assert.ok(!fs.existsSync(`${caminhoDaTrava(db)}.retomada`))
    liberarTrava(db)
  })
})

// ── Processos reais ────────────────────────────────────────────────────────────
const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'abrir-banco.ts')
const filhos: ChildProcess[] = []
after(() => {
  for (const f of filhos) if (f.exitCode === null) f.kill('SIGKILL')
})

function abrir(dir: string, modo: 'segurar' | 'abrir-e-sair', env: NodeJS.ProcessEnv = {}): { filho: ChildProcess; pronto: Promise<string>; fim: Promise<number | null> } {
  const filho = spawn(process.execPath, ['--import', 'tsx', FIXTURE, modo], { env: { ...process.env, RICKOS_DATA_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
  filhos.push(filho)
  let out = ''
  const pronto = new Promise<string>((res) => {
    filho.stdout!.on('data', (b: Buffer) => {
      out += b.toString()
      if (/^(ABERTO|ERRO)/m.test(out)) res(out.trim())
    })
    filho.on('exit', () => res(out.trim()))
  })
  const fim = new Promise<number | null>((res) => filho.on('exit', (c) => res(c)))
  return { filho, pronto, fim }
}

describe('trava: processos reais', { timeout: 60_000 }, () => {
  it('segundo processo no mesmo banco falha antes de modificar; banco distinto funciona em paralelo', async () => {
    usarSonda(null)
    const dir = pasta('p1')
    const a = abrir(dir, 'segurar', { RICKOS_INTEGRIDADE_REFERENCIAL: '0' })
    assert.equal(await a.pronto, 'ABERTO')
    const db = path.join(dir, 'timetracker.db')
    const antes = sha(db)
    const b = abrir(dir, 'abrir-e-sair', { RICKOS_INTEGRIDADE_REFERENCIAL: '0' })
    assert.match(await b.pronto, /^ERRO .*Outro processo \(pid \d+/)
    assert.equal(await b.fim, 3)
    assert.equal(sha(db), antes, 'o segundo processo não gravou nada')
    const outro = abrir(pasta('p1-outro'), 'abrir-e-sair')
    assert.equal(await outro.pronto, 'ABERTO')
    assert.equal(await outro.fim, 0)
    a.filho.kill('SIGTERM')
    assert.equal(await a.fim, 0)
    assert.ok(!fs.existsSync(caminhoDaTrava(db)), 'encerramento normal libera a trava')
  })

  it('kill -9 deixa trava órfã, que o próximo processo retoma', async () => {
    const dir = pasta('p2')
    const a = abrir(dir, 'segurar')
    assert.equal(await a.pronto, 'ABERTO')
    a.filho.kill('SIGKILL')
    await a.fim
    const db = path.join(dir, 'timetracker.db')
    assert.ok(fs.existsSync(caminhoDaTrava(db)), 'SIGKILL não libera')
    assert.equal(estadoDaTrava(db).situacao, 'orfa')
    const b = abrir(dir, 'abrir-e-sair')
    assert.equal(await b.pronto, 'ABERTO')
    assert.equal(await b.fim, 0)
    assert.ok(!fs.existsSync(caminhoDaTrava(db)))
  })

  it('falha de inicialização (arquivo que não é banco) não deixa trava nem altera o arquivo', async () => {
    const dir = pasta('p3')
    const db = path.join(dir, 'timetracker.db')
    fs.writeFileSync(db, 'isto não é um banco SQLite '.repeat(200))
    const antes = sha(db)
    const a = abrir(dir, 'abrir-e-sair')
    assert.match(await a.pronto, /^ERRO/)
    await a.fim
    assert.equal(sha(db), antes)
    assert.ok(!fs.existsSync(caminhoDaTrava(db)))
  })
})
