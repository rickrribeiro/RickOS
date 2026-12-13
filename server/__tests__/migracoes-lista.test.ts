// Invariantes da lista MIGRATIONS (server/database/db.ts). Não abre banco nenhum.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { VERSAO_LEGADA, VERSOES_MIGRACOES } from '../database/db'

describe('lista de migrações', () => {
  it('versões começam em 1, crescem de 1 em 1 e não se repetem', () => {
    // Uma lacuna ou repetição significa migração perdida num merge ou numerada errado: o banco subiria de versão
    // sem passar por ela.
    VERSOES_MIGRACOES.forEach((v, i) => assert.equal(v, i + 1, `migração na posição ${i} deveria ser a versão ${i + 1}`))
  })

  it('a versão legada é a última migração central declarada', () => {
    assert.equal(VERSAO_LEGADA, VERSOES_MIGRACOES[VERSOES_MIGRACOES.length - 1])
  })

  it('MIGRATIONS central congelada em v53: migração nova vai para o manifesto do módulo', () => {
    // v53 é o nível que o 341ee46 (degrau 1 da reversão de motor) abre, e a base do nível das migrações por
    // módulo (server/database/migracoesDeModulos.ts). Uma migração central nova mudaria os dois em silêncio.
    assert.equal(VERSAO_LEGADA, 53, 'não acrescente em MIGRATIONS: declare a migração no manifesto do módulo (docs/operacao/migracoes-por-modulo.md)')
  })
})
