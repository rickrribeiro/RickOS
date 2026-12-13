// Invariantes da lista MIGRATIONS (server/database/db.ts). Não abre banco nenhum.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { VERSAO_ALVO, VERSOES_MIGRACOES } from '../database/db'

describe('lista de migrações', () => {
  it('versões começam em 1, crescem de 1 em 1 e não se repetem', () => {
    // Uma lacuna ou repetição significa migração perdida num merge ou numerada errado: o banco subiria de versão
    // sem passar por ela.
    VERSOES_MIGRACOES.forEach((v, i) => assert.equal(v, i + 1, `migração na posição ${i} deveria ser a versão ${i + 1}`))
  })

  it('a versão-alvo é a última migração declarada', () => {
    assert.equal(VERSAO_ALVO, VERSOES_MIGRACOES[VERSOES_MIGRACOES.length - 1])
  })
})
