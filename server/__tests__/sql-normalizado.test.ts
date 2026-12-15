import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { checksumDaMigracao } from '../database/migracoesDeModulos'
import { foraDeLiterais, normalizarSql } from '../database/sqlNormalizado'

/**
 * A normalização do checksum das migrações (e do fingerprint do schema) só pode absorver formatação: mudança de
 * significado tem de mudar o resultado. Casos: comentários, literais, identificadores entre aspas, espaços e
 * maiúsculas.
 */
const igual = (a: string, b: string): void => assert.equal(normalizarSql(a), normalizarSql(b), `${a}  ≡  ${b}`)
const diferente = (a: string, b: string): void => assert.notEqual(normalizarSql(a), normalizarSql(b), `${a}  ≢  ${b}`)

describe('normalização do SQL das migrações', () => {
  it('formatação não muda: espaços, quebras, maiúsculas fora de aspas, comentários, ; final', () => {
    igual('CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)', 'create   table t(\n  id integer primary key ,\n  v text\n);')
    igual('ALTER TABLE t ADD COLUMN x TEXT -- coluna nova', '/* nota */ alter table t add column x text')
    igual("INSERT INTO t (v) VALUES ('a')", "insert into T (V) values ('a');;")
  })

  it('literal de texto é preservado: maiúsculas, espaços, -- e /* */ dentro dele contam', () => {
    diferente("INSERT INTO t (v) VALUES ('Ab')", "INSERT INTO t (v) VALUES ('ab')")
    diferente("INSERT INTO t (v) VALUES ('a  b')", "INSERT INTO t (v) VALUES ('a b')")
    diferente("INSERT INTO t (v) VALUES ('x -- y')", "INSERT INTO t (v) VALUES ('x ')")
    diferente("INSERT INTO t (v) VALUES ('/* a */')", "INSERT INTO t (v) VALUES ('  ')")
    diferente("INSERT INTO t (v) VALUES ('it''s')", "INSERT INTO t (v) VALUES ('it''S')")
  })

  it('identificador entre aspas é preservado ("…", `…`, […]): no SQLite "…" pode ser literal de texto', () => {
    diferente('CREATE TABLE t (v TEXT DEFAULT "ABC")', 'CREATE TABLE t (v TEXT DEFAULT "abc")')
    diferente('CREATE TABLE "a  b" (id)', 'CREATE TABLE "a b" (id)')
    diferente('CREATE TABLE "x--y" (id)', 'CREATE TABLE "x" (id)')
    diferente('CREATE TABLE `A b` (id)', 'CREATE TABLE `a b` (id)')
    diferente('CREATE TABLE [a  b] (id)', 'CREATE TABLE [a b] (id)')
    igual('CREATE TABLE "a""b" (id)', 'create table "a""b"(id)')
  })

  it('mudança semântica fora de aspas muda: nome, tipo, operador, número, ordem', () => {
    diferente('CREATE TABLE t (v TEXT)', 'CREATE TABLE t (v INTEGER)')
    diferente('CREATE INDEX i ON t (a, b)', 'CREATE INDEX i ON t (b, a)')
    diferente('UPDATE t SET n = n - 1', 'UPDATE t SET n = n -- 1')
    diferente('UPDATE t SET n = 10', 'UPDATE t SET n = 1 0')
    diferente('SELECT a < = b', 'SELECT a <= b')
  })

  it('checksum segue a normalização; separador ";" só conta fora de aspas', () => {
    const m = (sql: string[]) => checksumDaMigracao({ id: 'x', descricao: '', sql })
    assert.equal(m(['CREATE TABLE t (id)']), m(['create table t(id);']))
    assert.notEqual(m(["INSERT INTO t VALUES ('A')"]), m(["INSERT INTO t VALUES ('a')"]))
    assert.equal(foraDeLiterais(normalizarSql("INSERT INTO t VALUES ('a;b', \"c;d\")")).includes(';'), false)
    assert.equal(foraDeLiterais(normalizarSql('DELETE FROM a; DELETE FROM b')).includes(';'), true)
  })
})
