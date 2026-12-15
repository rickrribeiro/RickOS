import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, it } from 'node:test'
import { setConfig } from '../config'
import type { BancoSql } from '../database/bancoSql'
import * as dbm from '../database/db'
import { usarMigracoesDeModulos, type MigracaoDeModulo, type MigracoesDoModulo } from '../database/migracoesDeModulos'
import { alvos } from '../database/protecaoDeMigracao'

/**
 * Migrações por módulo não perdem dados em silêncio (docs/operacao/migracoes-por-modulo.md). Roda nos dois motores
 * e com a integridade referencial ligada e desligada. Além da recusa, compara o CONTEÚDO das tabelas que deviam
 * ficar iguais (a contagem de linhas sozinha não prova preservação).
 */
const L = dbm.VERSAO_LEGADA
const BASE: MigracaoDeModulo[] = [
  { id: '0001-pais', descricao: '', sql: ['CREATE TABLE teste_pai (id INTEGER PRIMARY KEY, nome TEXT NOT NULL)', "INSERT INTO teste_pai (id, nome) VALUES (1, 'um'), (2, 'dois'), (3, 'três')"] },
  {
    id: '0002-filhos',
    descricao: '',
    sql: [
      'CREATE TABLE teste_filho (id INTEGER PRIMARY KEY, paiId INTEGER NOT NULL REFERENCES teste_pai(id) ON DELETE CASCADE, valor TEXT)',
      'CREATE INDEX idx_teste_filho_pai ON teste_filho(paiId)',
      "INSERT INTO teste_filho (paiId, valor) VALUES (1, 'a'), (1, 'b'), (2, 'c')"
    ]
  },
  {
    id: '0003-avulsa',
    descricao: '',
    sql: [
      'CREATE TABLE teste_avulsa (id INTEGER PRIMARY KEY, texto TEXT, n INTEGER)',
      'CREATE INDEX idx_teste_avulsa_n ON teste_avulsa(n)',
      'CREATE TABLE teste_log (msg TEXT)',
      "CREATE TRIGGER trg_teste_avulsa AFTER UPDATE ON teste_avulsa BEGIN INSERT INTO teste_log VALUES ('upd'); END",
      "INSERT INTO teste_avulsa (texto, n) VALUES ('x', 1), ('y', 2), ('z', 3)"
    ]
  }
]
const modulo = (...extra: MigracaoDeModulo[]): MigracoesDoModulo[] => [{ modulo: 'teste', migracoes: [...BASE, ...extra] }]

async function abrir(dir: string, mods: MigracoesDoModulo[]): Promise<BancoSql> {
  dbm.closeDb()
  usarMigracoesDeModulos(mods)
  setConfig({ dataDir: dir })
  return dbm.getDb()
}
const dump = (b: BancoSql): string =>
  ['teste_pai', 'teste_filho', 'teste_avulsa', 'teste_log']
    .map((t) => `${t}:${JSON.stringify(b.exec(`SELECT * FROM ${t} ORDER BY rowid`)[0]?.values ?? [])}`)
    .concat(JSON.stringify(b.exec("SELECT type, name FROM sqlite_master WHERE name LIKE '%teste%' ORDER BY type, name")[0]?.values ?? []))
    .join('\n')
const nivel = (b: BancoSql): number => Number(b.exec('PRAGMA user_version')[0].values[0][0])

for (const fk of ['0', '1'] as const) {
  describe(`migrações por módulo · proteção de dados (integridade referencial = ${fk})`, () => {
    afterEach(() => {
      dbm.closeDb()
      usarMigracoesDeModulos(null)
      delete process.env.RICKOS_INTEGRIDADE_REFERENCIAL
    })

    /** Banco com as migrações-base aplicadas; devolve a pasta e o dump antes da migração sob teste. */
    async function preparado(): Promise<{ dir: string; antes: string }> {
      process.env.RICKOS_INTEGRIDADE_REFERENCIAL = fk
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-migprot-'))
      const b = await abrir(dir, modulo())
      assert.equal(nivel(b), L + BASE.length)
      return { dir, antes: dump(b) }
    }

    async function recusada(m: MigracaoDeModulo, motivo: RegExp): Promise<void> {
      const { dir, antes } = await preparado()
      await assert.rejects(abrir(dir, modulo(m)), motivo)
      const b = await abrir(dir, modulo())
      assert.equal(nivel(b), L + BASE.length, 'nível intacto')
      assert.equal(dump(b), antes, 'conteúdo, índices e triggers intactos')
    }

    it('remover tabela referenciada (reconstrução do pai) é bloqueado', () =>
      recusada(
        {
          id: '0004-reconstroi-pai',
          descricao: '',
          sql: ['CREATE TABLE teste_pai_novo (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, extra TEXT)', 'INSERT INTO teste_pai_novo (id, nome) SELECT id, nome FROM teste_pai', 'DROP TABLE teste_pai', 'ALTER TABLE teste_pai_novo RENAME TO teste_pai']
        },
        /remover a tabela teste_pai, referenciada por chave estrangeira/
      ))

    it('renomear tabela referenciada é bloqueado', () => recusada({ id: '0004-renomeia', descricao: '', sql: ['ALTER TABLE "main"."teste_pai" RENAME TO teste_pai_antigo'] }, /renomear a tabela teste_pai/))

    it('DELETE no pai que apagaria filhos em cascata (ou deixaria órfãos) é recusado', () =>
      recusada({ id: '0004-apaga-pai', descricao: '', sql: ['DELETE FROM teste_pai WHERE id = 1'] }, /teste_filho \(3 → 1\)|violação\(ões\) de chave estrangeira/))

    it('reconstrução que esquece de recriar índice e trigger é recusada', () =>
      recusada(
        {
          id: '0004-reconstroi-sem-indice',
          descricao: '',
          sql: ['CREATE TABLE teste_avulsa_nova (id INTEGER PRIMARY KEY, texto TEXT, n INTEGER, novo TEXT)', 'INSERT INTO teste_avulsa_nova (id, texto, n) SELECT id, texto, n FROM teste_avulsa', 'DROP TABLE teste_avulsa', 'ALTER TABLE teste_avulsa_nova RENAME TO teste_avulsa']
        },
        /removeria sem DROP explícito: index:idx_teste_avulsa_n, trigger:trg_teste_avulsa/
      ))

    it('reconstrução que perde linhas é recusada', () =>
      recusada(
        {
          id: '0004-reconstroi-perdendo',
          descricao: '',
          sql: [
            'CREATE TABLE teste_avulsa_nova (id INTEGER PRIMARY KEY, texto TEXT, n INTEGER)',
            'INSERT INTO teste_avulsa_nova (id, texto, n) SELECT id, texto, n FROM teste_avulsa WHERE n < 3',
            'DROP TABLE teste_avulsa',
            'ALTER TABLE teste_avulsa_nova RENAME TO teste_avulsa',
            'CREATE INDEX idx_teste_avulsa_n ON teste_avulsa(n)',
            "CREATE TRIGGER trg_teste_avulsa AFTER UPDATE ON teste_avulsa BEGIN INSERT INTO teste_log VALUES ('upd'); END"
          ]
        },
        /teste_avulsa \(3 → 2\)/
      ))

    it('efeito colateral de trigger em outra tabela é recusado', () =>
      recusada({ id: '0004-dispara-trigger', descricao: '', sql: ["UPDATE teste_avulsa SET texto = 'w' WHERE n = 1"] }, /teste_log \(0 → 1\)/))

    it('DELETE explícito numa migração não autoriza outra migração da mesma fila a mudar a mesma tabela', async () => {
      const { dir, antes } = await preparado()
      const limpa: MigracaoDeModulo = { id: '0004-limpa-log', descricao: '', sql: ['DELETE FROM teste_log'] }
      const dispara: MigracaoDeModulo = { id: '0005-dispara-trigger', descricao: '', sql: ["UPDATE teste_avulsa SET texto = 'w'"] }
      await assert.rejects(abrir(dir, modulo(limpa, dispara)), /migração teste:0005-dispara-trigger mudaria o número de linhas .*teste_log \(0 → 3\)/)
      const b = await abrir(dir, modulo())
      assert.equal(nivel(b), L + BASE.length, 'nada aplicado, nem a 0004')
      assert.equal(dump(b), antes)
    })

    it('reconstrução completa de tabela não referenciada passa e preserva conteúdo, índice, trigger e as outras tabelas', async () => {
      const { dir, antes } = await preparado()
      const b = await abrir(
        dir,
        modulo({
          id: '0004-reconstroi-certo',
          descricao: 'coluna nova com default calculado',
          sql: [
            'CREATE TABLE teste_avulsa_nova (id INTEGER PRIMARY KEY, texto TEXT, n INTEGER, dobro INTEGER)',
            'INSERT INTO teste_avulsa_nova (id, texto, n, dobro) SELECT id, texto, n, n * 2 FROM teste_avulsa',
            'DROP TABLE teste_avulsa',
            'ALTER TABLE teste_avulsa_nova RENAME TO teste_avulsa',
            'CREATE INDEX idx_teste_avulsa_n ON teste_avulsa(n)',
            "CREATE TRIGGER trg_teste_avulsa AFTER UPDATE ON teste_avulsa BEGIN INSERT INTO teste_log VALUES ('upd'); END"
          ]
        })
      )
      assert.equal(nivel(b), L + BASE.length + 1)
      const linha = (d: string, t: string) => d.split('\n').find((l) => l.startsWith(`${t}:`))
      const depois = dump(b)
      for (const t of ['teste_pai', 'teste_filho', 'teste_log']) assert.equal(linha(depois, t), linha(antes, t), `${t} inalterada`)
      assert.deepEqual(b.exec('SELECT id, texto, n, dobro FROM teste_avulsa ORDER BY id')[0].values, [
        [1, 'x', 1, 2],
        [2, 'y', 2, 4],
        [3, 'z', 3, 6]
      ])
      assert.equal(depois.split('\n').pop(), antes.split('\n').pop(), 'mesmos índices, triggers e tabelas')
      // o trigger recriado funciona
      b.run("UPDATE teste_avulsa SET texto = 'w' WHERE id = 1")
      assert.equal(b.exec('SELECT COUNT(*) FROM teste_log')[0].values[0][0], 1)
    })

    it('DELETE explícito na própria tabela (sem filhos atingidos) é permitido', async () => {
      const { dir } = await preparado()
      const b = await abrir(dir, modulo({ id: '0004-limpa', descricao: '', sql: ['DELETE FROM teste_avulsa WHERE n = 3'] }))
      assert.equal(b.exec('SELECT COUNT(*) FROM teste_avulsa')[0].values[0][0], 2)
    })
  })
}

describe('migrações por módulo · alvos de cada comando', () => {
  it('reconhece nome com aspas, crases, colchetes, esquema e IF EXISTS', () => {
    assert.deepEqual(alvos('DROP TABLE IF EXISTS "Teste ""Pai"""'), { dropTabela: 'teste "pai"' })
    assert.deepEqual(alvos('drop table main.`x`'), { dropTabela: 'x' })
    assert.deepEqual(alvos('ALTER TABLE "main"."p" RENAME TO q'), { renomeia: 'p' })
    assert.deepEqual(alvos('ALTER TABLE [y] RENAME TO z'), { renomeia: 'y' })
    assert.deepEqual(alvos('ALTER TABLE y ADD COLUMN z TEXT'), {})
    assert.deepEqual(alvos('INSERT OR IGNORE INTO t (a) VALUES (1)'), { escreve: 't' })
    assert.deepEqual(alvos('-- limpeza\nDELETE FROM "t"'), { escreve: 't' })
    assert.deepEqual(alvos('DROP INDEX IF EXISTS idx_a'), { dropObjeto: 'idx_a' })
    assert.deepEqual(alvos('UPDATE t SET a = 1'), {})
  })
})
