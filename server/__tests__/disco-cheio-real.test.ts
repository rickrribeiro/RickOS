// Disco cheio DE VERDADE (fechamento da Fase 2b): cada cenário monta uma imagem de disco pequena e sintética
// (hdiutil, HFS+, `nobrowse`) dentro da pasta temporária, enche o volume com um arquivo de enchimento e exercita
// o motor nativo. Nunca toca o volume principal: o enchimento é só dentro da imagem montada. Para liberar espaço
// apaga-se o enchimento, NUNCA o -wal ou o -shm do banco.
//
// Só macOS e motor nativo, sob demanda: RICKOS_TESTE_DISCO_CHEIO=1 npx tsx --test --import ./server/__tests__/isolamento.ts server/__tests__/disco-cheio-real.test.ts
//
// Distinção: isto testa ENOSPC real no meio do commit, do checkpoint e da cópia consistente. Não é teste de queda
// de energia: SIGKILL ou falta de espaço não provam nada sobre o que o hardware fez com o cache do disco.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as sql from '../database/sql'

const ATIVO = process.env.RICKOS_TESTE_DISCO_CHEIO === '1' && process.platform === 'darwin' && dbm.motorDoBanco() === 'nativo'
const montados: string[] = []

after(() => {
  dbm.closeDb()
  for (const m of montados) spawnSync('/usr/bin/hdiutil', ['detach', m, '-force'], { stdio: 'ignore' })
})

interface Volume {
  mnt: string
  dados: string
  enchimento: string
}

function montar(mb: number): Volume {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-disco-cheio-')))
  const img = path.join(base, 'volume.dmg')
  const mnt = path.join(base, 'mnt')
  fs.mkdirSync(mnt)
  execFileSync('/usr/bin/hdiutil', ['create', '-size', `${mb}m`, '-fs', 'HFS+', '-volname', 'rickos-teste', '-layout', 'NONE', img], { stdio: 'ignore' })
  execFileSync('/usr/bin/hdiutil', ['attach', '-nobrowse', '-noautoopen', '-mountpoint', mnt, img], { stdio: 'ignore' })
  montados.push(mnt)
  const dados = path.join(mnt, 'dados')
  fs.mkdirSync(dados)
  return { mnt, dados, enchimento: path.join(mnt, 'enchimento.bin') }
}

const livre = (mnt: string): number => {
  const s = fs.statfsSync(mnt)
  return s.bavail * s.bsize
}

/** Enche o volume deixando ~`sobra` bytes livres (escreve de verdade: HFS+ não tem arquivo esparso). */
function encher(v: Volume, sobra: number): void {
  const fd = fs.openSync(v.enchimento, 'a')
  const bloco = Buffer.alloc(64 * 1024)
  try {
    while (livre(v.mnt) - bloco.length > sobra) fs.writeSync(fd, bloco)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

const liberar = (v: Volume): void => fs.rmSync(v.enchimento, { force: true })

/** Arquivos que sobraram na pasta de dados (para provar: sem temporários nem parciais). */
const sobras = (dir: string): string[] => fs.readdirSync(dir).filter((f) => /\.tmp-|\.tmp$|-journal$|^\.timetracker/.test(f))

async function abrirCom(v: Volume, linhas: number): Promise<void> {
  dbm.closeDb()
  setConfig({ dataDir: v.dados })
  await sql.tx((c) => {
    c.run('CREATE TABLE IF NOT EXISTS confirmado (id INTEGER PRIMARY KEY, v TEXT)')
    for (let i = 0; i < linhas; i++) c.run('INSERT INTO confirmado (v) VALUES (?)', [`linha ${i} ${'x'.repeat(500)}`])
  })
}

/** Reabre num PROCESSO NOVO (retomada real), grava e fecha; depois confere tudo por uma conexão própria. */
function reiniciarEConferir(v: Volume, linhasEsperadas: number): void {
  const r = spawnSync(process.execPath, ['--import', 'tsx', path.join(__dirname, 'fixtures', 'abrir-banco.ts'), 'abrir-e-sair'], {
    env: { ...process.env, RICKOS_DATA_DIR: v.dados },
    encoding: 'utf8',
    timeout: 60_000
  })
  assert.equal(r.status, 0, `reinício falhou: ${r.stdout}${r.stderr}`)
  assert.match(r.stdout, /ABERTO/)
  const d = new DatabaseSync(path.join(v.dados, 'timetracker.db'), { readOnly: true })
  try {
    assert.equal(Object.values(d.prepare('PRAGMA integrity_check').get() as object)[0], 'ok')
    assert.equal(Number(Object.values(d.prepare('SELECT count(*) FROM confirmado').get() as object)[0]), linhasEsperadas, 'todas as transações confirmadas, nenhuma a mais')
  } finally {
    d.close()
  }
  assert.equal(fs.statSync(path.join(v.dados, 'timetracker.db-wal'), { throwIfNoEntry: false })?.size ?? 0, 0, 'encerramento limpo zerou o WAL')
}

describe('disco cheio real (imagem hdiutil sintética)', { skip: !ATIVO && 'só com RICKOS_TESTE_DISCO_CHEIO=1, no macOS e no motor nativo' }, () => {
  it('durante o COMMIT: SQLITE_FULL é grave (fail-stop), a transação não entra, nada parcial; liberado o espaço, retoma', async () => {
    const v = montar(24)
    await abrirCom(v, 200)
    encher(v, 256 * 1024)
    const grande = 'y'.repeat(4 * 1024 * 1024)
    await assert.rejects(
      sql.tx((c) => c.run('INSERT INTO confirmado (v) VALUES (?)', [grande])),
      (e: Error) => /SQLITE_FULL|database or disk is full|cheio/i.test(e.message)
    )
    await assert.rejects(sql.tx((c) => c.run("INSERT INTO confirmado (v) VALUES ('depois')")), /interrompid/i, 'fail-stop: nada mais é aceito neste processo')
    assert.deepEqual(sobras(v.dados), [])
    dbm.closeDb()
    liberar(v)
    reiniciarEConferir(v, 200) // as 200 confirmadas; a grande não entrou (o processo de retomada grava na tabela dele)
  })

  it('durante o CHECKPOINT do encerramento: o commit já estava no WAL; o checkpoint falha sem perder nada; liberado o espaço, retoma', async () => {
    const v = montar(24)
    await abrirCom(v, 10)
    const tamanho = 3 * 1024 * 1024
    encher(v, tamanho + 1536 * 1024) // cabe o WAL (≈3 MB), não cabe o crescimento do arquivo principal no checkpoint
    await sql.tx((c) => {
      for (let i = 0; i < 6; i++) c.run('INSERT INTO confirmado (v) VALUES (?)', ['z'.repeat(tamanho / 6)])
    })
    const avisos: string[] = []
    const warn = console.warn
    console.warn = (m: string) => void avisos.push(String(m))
    try {
      dbm.closeDb()
    } finally {
      console.warn = warn
    }
    assert.ok(avisos.some((a) => /checkpoint no encerramento/.test(a)), `o encerramento avisa do checkpoint incompleto: ${avisos.join(' | ')}`)
    assert.ok((fs.statSync(path.join(v.dados, 'timetracker.db-wal')).size ?? 0) > 0, 'os dados confirmados continuam no WAL')
    // ainda sem espaço, um leitor independente já vê tudo (WAL incluído)
    const d = new DatabaseSync(path.join(v.dados, 'timetracker.db'), { readOnly: true })
    try {
      assert.equal(Number(Object.values(d.prepare('SELECT count(*) FROM confirmado').get() as object)[0]), 16)
    } finally {
      d.close()
    }
    assert.deepEqual(sobras(v.dados), [])
    liberar(v)
    reiniciarEConferir(v, 16)
  })

  it('durante a CÓPIA CONSISTENTE (VACUUM INTO: backup, snapshot): a cópia falha e some; o banco ativo segue gravando', async () => {
    const v = montar(24)
    await abrirCom(v, 3000) // ~1,6 MB
    encher(v, 512 * 1024)
    const destino = path.join(v.dados, 'copia.db')
    assert.throws(() => dbm.capturarBancoPara(destino), /SQLITE_FULL|disk is full|cheio/i)
    assert.ok(!fs.existsSync(destino), 'nenhuma cópia parcial com o nome final')
    assert.deepEqual(sobras(v.dados), [], 'nenhum temporário')
    dbm.snapshotDailyIfNeeded() // melhor esforço: não lança, não deixa nada
    assert.deepEqual(fs.existsSync(path.join(v.dados, 'snapshots')) ? fs.readdirSync(path.join(v.dados, 'snapshots')) : [], [])
    // falha de backup não é falha de durabilidade: o banco ativo continua aceitando escrita
    await sql.tx((c) => c.run("INSERT INTO confirmado (v) VALUES ('depois da cópia falhar')"))
    liberar(v)
    dbm.capturarBancoPara(destino)
    const copia = new DatabaseSync(destino, { readOnly: true })
    try {
      assert.equal(Object.values(copia.prepare('PRAGMA integrity_check').get() as object)[0], 'ok')
      assert.equal(Number(Object.values(copia.prepare('SELECT count(*) FROM confirmado').get() as object)[0]), 3001)
    } finally {
      copia.close()
    }
    dbm.closeDb()
    reiniciarEConferir(v, 3001)
  })
})
