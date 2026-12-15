import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { identidadesServidor, type ManifestoServidor } from '../manifesto'
import { montarRegistro } from '../../shared/modulos/registro'
import { passoDeMigracaoLegada, prepararMigracoesDeModulos } from '../database/migracoesDeModulos'
import { migrarLinksV2, migrarLinksV2Importacao, migrarLinksV2Rotina } from '../links/migracao'
import { desfazerDepositoEmLoja, gruposDeInvestimento, preencherFormaDePagamento } from '../financas/migracoesLegadas'

/**
 * Passos de migrações centrais antigas entregues pelos manifestos (a plataforma de banco não importa o domínio):
 * cada número vem de um módulo só, a falta é erro alto e os de Links V2 (50–52) chegam pelo manifesto de links.
 */
describe('passos de migração legada pelos manifestos', () => {
  it('Links V2 (50–52) e Finanças (31, 32, 41) vêm dos manifestos; número sem passo é erro alto', async () => {
    await prepararMigracoesDeModulos()
    assert.equal(passoDeMigracaoLegada(50), migrarLinksV2)
    assert.equal(passoDeMigracaoLegada(51), migrarLinksV2Importacao)
    assert.equal(passoDeMigracaoLegada(52), migrarLinksV2Rotina)
    assert.equal(passoDeMigracaoLegada(31), preencherFormaDePagamento)
    assert.equal(passoDeMigracaoLegada(32), desfazerDepositoEmLoja)
    assert.equal(passoDeMigracaoLegada(41), gruposDeInvestimento)
    assert.throws(() => passoDeMigracaoLegada(49), /v49 precisa do passo de um módulo e nenhum manifesto o declara/)
  })

  it('o mesmo número em dois módulos é recusado pelo registro', () => {
    const passo = (): void => undefined
    const a: ManifestoServidor = { id: 'a', passosDeMigracaoLegada: { 50: passo } }
    const b: ManifestoServidor = { id: 'b', passosDeMigracaoLegada: { 50: passo } }
    assert.throws(() => montarRegistro([a, b], identidadesServidor), /v50/)
  })
})
