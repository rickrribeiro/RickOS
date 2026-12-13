// Gravação atômica obrigatória (server/database/db.ts): com a integridade referencial ligada E desligada.
// Só pastas temporárias; falhas injetadas por etapa e falhas reais (EACCES, kill -9).
//  - `escreverAtomico` (usado pela substituição/restauração em qualquer motor): testado direto;
//  - gravação do arquivo inteiro pelo saveDb: só no motor sql.js (no nativo não existe);
//  - equivalentes no motor nativo: permissões de banco/WAL/índice, troca do arquivo por fora, pasta sem escrita.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import * as sqlCamada from '../database/sql'
import * as dbm from '../database/db'
import { setConfig } from '../config'

const nativo = process.env.RICKOS_MOTOR_BANCO === 'nativo'
const soSqlJs = { skip: nativo && 'só no motor sql.js (gravação do arquivo inteiro pelo saveDb)' }
const soNativo = { skip: !nativo && 'só no motor nativo' }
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
    it('grava com 600, sem temporários, e as FKs seguem a política de antes (independentes da gravação)', soSqlJs, async () => {
      const { dir, arq } = await abrirNova(integridade)
      assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
      assert.deepEqual(tmpsDaPasta(dir), [])
      const fk = (await dbm.getDb()).exec('PRAGMA foreign_keys')[0].values[0][0]
      assert.equal(fk, integridade === '1' ? 1 : 0, 'gravação atômica não liga FKs sozinha')
    })

    for (const etapa of ['criar-temporario', 'escrever', 'fsync', 'rename'] as const) {
      it(`falha em "${etapa}" (ENOSPC): arquivo anterior intacto, só o próprio temporário removido, fail-stop`, soSqlJs, async () => {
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

    it('falha do fsync da pasta depois da troca: arquivo novo no lugar, durabilidade indeterminada, fail-stop', soSqlJs, async () => {
      const { arq } = await abrirNova(integridade)
      const antes = sha(arq)
      ;(await dbm.getDb()).run("INSERT INTO t_atomica (v) VALUES ('trocada')")
      dbm.injetarFalhaDeGravacao({ etapa: 'fsync-pasta', codigo: 'EIO' })
      assert.throws(() => dbm.saveDb(), /já substituiu o anterior.*\(EIO\): durabilidade indeterminada/)
      assert.notEqual(sha(arq), antes, 'a troca aconteceu (não afirmamos que nada chegou ao disco)')
      await assert.rejects(dbm.getDb(), /Persistência interrompida/)
      dbm.recarregarDoArquivo()
    })

    it('fsync de pasta não suportado (EINVAL) não é falha', soSqlJs, async () => {
      await abrirNova(integridade)
      dbm.injetarFalhaDeGravacao({ etapa: 'fsync-pasta', codigo: 'EINVAL' })
      dbm.saveDb()
      await dbm.getDb()
    })

    it('permissão negada de verdade (pasta sem escrita): erro, arquivo intacto', soSqlJs, async () => {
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

    it('alteração externa do arquivo: não sobrescreve (divergência), fail-stop', soSqlJs, async () => {
      const { arq } = await abrirNova(integridade)
      const externo = Buffer.concat([fs.readFileSync(arq)])
      fs.writeFileSync(arq, externo)
      fs.utimesSync(arq, new Date(), new Date(Date.now() + 10_000))
      assert.throws(() => dbm.saveDb(), /mudou fora deste processo/)
      assert.deepEqual(fs.readFileSync(arq), externo)
      dbm.recarregarDoArquivo()
    })

    it('arquivo existente com 644 passa a 600 na primeira gravação (nunca afrouxa)', soSqlJs, async () => {
      const { arq } = await abrirNova(integridade)
      dbm.closeDb()
      fs.chmodSync(arq, 0o644)
      await dbm.getDb()
      dbm.saveDb()
      assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
    })
  })
}

describe('escreverAtomico (substituição e restauração, qualquer motor)', () => {
  for (const etapa of ['criar-temporario', 'escrever', 'fsync', 'rename'] as const) {
    it(`falha em "${etapa}": destino anterior intacto, só o próprio temporário removido`, () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-escrever-'))
      const arq = path.join(dir, 'alvo.db')
      fs.writeFileSync(arq, 'anterior')
      const alheio = `${arq}.tmp-99999-alheio`
      fs.writeFileSync(alheio, 'temporário de outro processo')
      dbm.injetarFalhaDeGravacao({ etapa, codigo: 'ENOSPC' })
      assert.throws(() => dbm.escreverAtomico(arq, Buffer.from('novo')), new RegExp(`"${etapa}" \\(ENOSPC\\) antes da troca; o arquivo anterior ficou intacto`))
      assert.equal(fs.readFileSync(arq, 'utf8'), 'anterior')
      assert.deepEqual(tmpsDaPasta(dir), [path.basename(alheio)])
    })
  }
  it('fsync da pasta falha depois da troca: novo no lugar, durabilidade indeterminada; EINVAL não é falha', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-escrever-'))
    const arq = path.join(dir, 'alvo.db')
    dbm.injetarFalhaDeGravacao({ etapa: 'fsync-pasta', codigo: 'EIO' })
    assert.throws(() => dbm.escreverAtomico(arq, Buffer.from('novo')), /durabilidade indeterminada/)
    assert.equal(fs.readFileSync(arq, 'utf8'), 'novo')
    dbm.injetarFalhaDeGravacao({ etapa: 'fsync-pasta', codigo: 'EINVAL' })
    dbm.escreverAtomico(arq, Buffer.from('de novo'))
    assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
  })
})

for (const integridade of ['0', '1'] as const) {
  describe(`motor nativo (integridade referencial = ${integridade})`, () => {
    it('banco, WAL e índice compartilhado com 600, sem temporários; FKs pela política (nunca o padrão do driver)', soNativo, async () => {
      const { dir, arq } = await abrirNova(integridade)
      for (const f of [arq, `${arq}-wal`, `${arq}-shm`]) assert.equal(fs.statSync(f).mode & 0o777, 0o600, path.basename(f))
      assert.deepEqual(tmpsDaPasta(dir), [])
      assert.equal((await dbm.getDb()).exec('PRAGMA foreign_keys')[0].values[0][0], integridade === '1' ? 1 : 0)
      assert.equal((await dbm.getDb()).exec('PRAGMA journal_mode')[0].values[0][0], 'wal')
    })

    it('arquivo trocado por fora (restauração manual com o app aberto): nada é gravado no arquivo antigo, fail-stop', soNativo, async () => {
      const { dir, arq } = await abrirNova(integridade)
      const outro = path.join(dir, 'outro.db')
      fs.copyFileSync(arq, outro)
      fs.renameSync(outro, arq) // novo inode no caminho
      const antes = sha(arq)
      await assert.rejects(sqlCamada.tx((c) => c.run("INSERT INTO t_atomica (v) VALUES ('perdida')")), /substituído ou removido fora deste processo/)
      assert.equal(sha(arq), antes)
      await assert.rejects(dbm.getDb(), /Persistência interrompida/)
      dbm.recarregarDoArquivo()
    })

    it('arquivo existente com 644 passa a 600 na abertura (nunca afrouxa)', soNativo, async () => {
      const { arq } = await abrirNova(integridade)
      dbm.closeDb()
      fs.chmodSync(arq, 0o644)
      await dbm.getDb()
      assert.equal(fs.statSync(arq).mode & 0o777, 0o600)
    })

    it('pasta sem escrita (permissão real): abertura recusada, arquivo intacto', soNativo, async () => {
      const { dir, arq } = await abrirNova(integridade)
      dbm.closeDb()
      const antes = sha(arq)
      fs.chmodSync(dir, 0o500)
      try {
        await assert.rejects(dbm.getDb())
      } finally {
        fs.chmodSync(dir, 0o700)
      }
      assert.equal(sha(arq), antes)
      dbm.recarregarDoArquivo()
    })
  })
}

describe('interrupção abrupta', { timeout: 60_000 }, () => {
  it('kill -9 no meio de gravações contínuas: o arquivo é sempre um banco íntegro', async () => {
    for (let rodada = 0; rodada < 3; rodada++) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-kill9-'))
      const filho = spawn(process.execPath, ['--import', 'tsx', path.join(import.meta.dirname, 'fixtures', 'abrir-banco.ts'), 'martelar'], {
        env: { ...process.env, RICKOS_DATA_DIR: dir, RICKOS_INTEGRIDADE_REFERENCIAL: '0' },
        stdio: ['ignore', 'pipe', 'inherit']
      })
      let confirmadas = 0
      filho.stdout!.on('data', (b: Buffer) => {
        for (const m of b.toString().matchAll(/OK (\d+)/g)) confirmadas = Number(m[1])
      })
      await new Promise<void>((res) => filho.stdout!.once('data', () => res()))
      await new Promise((r) => setTimeout(r, 150 + rodada * 120))
      filho.kill('SIGKILL')
      await new Promise((r) => filho.once('exit', r))
      // leitura independente do que está no disco (arquivo + WAL no nativo), como a próxima abertura veria
      const d = new DatabaseSync(path.join(dir, 'timetracker.db'), { readOnly: true })
      const um = (q: string): unknown => Object.values(d.prepare(q).get() as object)[0]
      assert.equal(um('PRAGMA integrity_check'), 'ok')
      // toda escrita CONFIRMADA antes do kill sobreviveu (cada uma só é confirmada depois de gravada)
      assert.ok(Number(um('SELECT count(*) FROM fixture_trava')) >= Math.max(1, confirmadas), `confirmadas ${confirmadas}`)
      d.close()
    }
  })
})
