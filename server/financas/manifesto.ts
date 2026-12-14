import { definirModuloServidor } from '../manifesto'
import { desfazerDepositoEmLoja, gruposDeInvestimento, preencherFormaDePagamento } from './migracoesLegadas'

/**
 * Módulo `financas` no servidor. Por enquanto só o código das migrações centrais antigas 31, 32 e 41, que db.ts
 * executa pelo número sem importar o domínio; canais e persistência ainda estão no legado (Onda 4).
 */
export const manifesto = definirModuloServidor({
  id: 'financas',
  passosDeMigracaoLegada: { 31: preencherFormaDePagamento, 32: desfazerDepositoEmLoja, 41: gruposDeInvestimento }
})
