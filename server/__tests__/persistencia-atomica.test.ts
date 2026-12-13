// Gravação atômica obrigatória (server/database/db.ts): com a integridade referencial ligada E desligada.
// Só pastas temporárias; falhas injetadas por etapa e falhas reais (EACCES, kill -9).
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import initSqlJs from 'sql.js'
import * as dbm from '../database/db'
import { setConfig } from '../config'

const sha = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
const tmpsDaPasta = (dir: string): string[] => fs.readdirSync(dir).filter((f) => f.includes('.tmp-'))

async function abrirNova(integridade: '0' | '1'): Promise<{ dir: string; arq: string }> {
  dbm.closeDb()
  dbm.recarregarDoArquivo()
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = integridade
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-atomica-'))
  setConfig({ dataDir: dir })
  const db = await dbm.getDb()
  db.run('CREATE TABLE IF NOT EXISTS t_atomica (v TEXT)')
  db.run("INSERT INTO t_atomica (v) VALUES ('inicial')")
  dbm.saveDb()
  return { dir, arq: dbm.dbFilePath() }
}

after(() => {
  dbm.injetarFalhaDeGravacao(null)
  dbm.closeDb()
  delete process.env.RICKOS_INTEGRIDADE_REFERENCIAL
})

for (const integridade of ['0', '1'] as const) {
  describe(`gravação atômica (integridade referencial = ${integridade})`, () => {
    it('grava com 600, sem temporários, e as FKs seguem a política de antes (independentes da gravação)', async () => {
      const { dir, arq } = await abrirNova(integridade)
      assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
      assert.deepEqual(tmpsDaPasta(dir), [])
      const fk = (await dbm.getDb()).exec('PRAGMA foreign_keys')[0].values[0][0]
      assert.equal(fk, integridade === '1' ? 1 : 0, 'gravação atômica não liga FKs sozinha')
    })

    for (const etapa of ['criar-temporario', 'escrever', 'fsync', 'rename'] as const) {
      it(`falha em "${etapa}" (ENOSPC): arquivo anterior intacto, só o próprio temporário removido, fail-stop`, async () => {
        const { dir, arq } = await abrirNova(integridade)
        const alheio = `${arq}.tmp-99999-alheio`
        fs.writeFileSync(alheio, 'temporário de outro processo')
        const antes = sha(arq)
        const db = await dbm.getDb()
        db.run("INSERT INTO t_atomica (v) VALUES ('nao-salva')")
        dbm.injetarFalhaDeGravacao({ etapa, codigo: 'ENOSPC' })
        assert.throws(() => dbm.saveDb(), new RegExp(`Persistência interrompida: gravação falhou em "${etapa}" \\(ENOSPC\\) antes da troca; o arquivo anterior ficou intacto`))
        assert.equal(sha(arq), antes)
        assert.deepEqual(tmpsDaPasta(dir), [path.basename(alheio)], 'temporário alheio preservado; o nosso removido')
        // fail-stop: nada de leitura/gravação, e fechar não grava o estado não confirmado
        await assert.rejects(dbm.getDb(), /Persistência interrompida/)
        assert.throws(() => dbm.saveDb(), /Persistência interrompida/)
        dbm.closeDb()
        assert.equal(sha(arq), antes, 'encerramento não gravou o estado inconsistente')
        // recuperação explícita volta ao último estado gravado
        dbm.recarregarDoArquivo()
        const n = (await dbm.getDb()).exec("SELECT count(*) FROM t_atomica WHERE v = 'nao-salva'")[0].values[0][0]
        assert.equal(n, 0)
      })
    }

    it('falha do fsync da pasta depois da troca: arquivo novo no lugar, durabilidade indeterminada, fail-stop', async () => {
      const { arq } = await abrirNova(integridade)
      const antes = sha(arq)
      ;(await dbm.getDb()).run("INSERT INTO t_atomica (v) VALUES ('trocada')")
      dbm.injetarFalhaDeGravacao({ etapa: 'fsync-pasta', codigo: 'EIO' })
      assert.throws(() => dbm.saveDb(), /já substituiu o anterior.*\(EIO\): durabilidade indeterminada/)
      assert.notEqual(sha(arq), antes, 'a troca aconteceu (não afirmamos que nada chegou ao disco)')
      await assert.rejects(dbm.getDb(), /Persistência interrompida/)
      dbm.recarregarDoArquivo()
    })

    it('fsync de pasta não suportado (EINVAL) não é falha', async () => {
      await abrirNova(integridade)
      dbm.injetarFalhaDeGravacao({ etapa: 'fsync-pasta', codigo: 'EINVAL' })
      dbm.saveDb()
      await dbm.getDb()
    })

    it('permissão negada de verdade (pasta sem escrita): erro, arquivo intacto', async () => {
      const { dir, arq } = await abrirNova(integridade)
      const antes = sha(arq)
      ;(await dbm.getDb()).run("INSERT INTO t_atomica (v) VALUES ('x')")
      fs.chmodSync(dir, 0o500)
      try {
        assert.throws(() => dbm.saveDb(), /criar-temporario" \(EACCES\)/)
      } finally {
        fs.chmodSync(dir, 0o700)
      }
      assert.equal(sha(arq), antes)
      dbm.recarregarDoArquivo()
    })

    it('alteração externa do arquivo: não sobrescreve (divergência), fail-stop', async () => {
      const { arq } = await abrirNova(integridade)
      const externo = Buffer.concat([fs.readFileSync(arq)])
      fs.writeFileSync(arq, externo)
      fs.utimesSync(arq, new Date(), new Date(Date.now() + 10_000))
      assert.throws(() => dbm.saveDb(), /mudou fora deste processo/)
      assert.deepEqual(fs.readFileSync(arq), externo)
      dbm.recarregarDoArquivo()
    })

    it('arquivo existente com 644 passa a 600 na primeira gravação (nunca afrouxa)', async () => {
      const { arq } = await abrirNova(integridade)
      dbm.closeDb()
      fs.chmodSync(arq, 0o644)
      await dbm.getDb()
      dbm.saveDb()
      assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
    })
  })
}

describe('interrupção abrupta', { timeout: 60_000 }, () => {
  it('kill -9 no meio de gravações contínuas: o arquivo é sempre um banco íntegro', async () => {
    const SQL = await initSqlJs()
    for (let rodada = 0; rodada < 3; rodada++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-kill9-'))
      const filho = spawn(process.execPath, ['--import', 'tsx', path.join(import.meta.dirname, 'fixtures', 'abrir-banco.ts'), 'martelar'], {
        env: { ...process.env, RICKOS_DATA_DIR: dir, RICKOS_INTEGRIDADE_REFERENCIAL: '0' },
        stdio: ['ignore', 'pipe', 'inherit']
      })
      await new Promise<void>((res) => filho.stdout!.once('data', () => res()))
      await new Promise((r) => setTimeout(r, 150 + rodada * 120))
      filho.kill('SIGKILL')
      await new Promise((r) => filho.once('exit', r))
      const d = new SQL.Database(fs.readFileSync(path.join(dir, 'timetracker.db')))
      assert.equal(d.exec('PRAGMA integrity_check')[0].values[0][0], 'ok')
      assert.ok(Number(d.exec('SELECT count(*) FROM fixture_trava')[0].values[0][0]) >= 1)
      d.close()
    }
  })
})
