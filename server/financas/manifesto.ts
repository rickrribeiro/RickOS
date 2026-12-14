import { CONTRATOS_DE_FINANCAS } from '../../shared/financasContrato'
import { definirModuloServidor } from '../manifesto'
import { desfazerDepositoEmLoja, gruposDeInvestimento, preencherFormaDePagamento } from './migracoesLegadas'
import { registerFinancasRpc } from './rpc'

/**
 * Módulo `financas` no servidor: contratos de contas, categorias, transações, manutenção, regras, orçamentos,
 * investimentos, grupos e Open Finance (Pluggy); API pública em publico.ts; e o código das migrações centrais antigas
 * 31, 32 e 41, que db.ts executa pelo número sem importar o domínio.
 */
export const manifesto = definirModuloServidor({
  id: 'financas',
  contratos: [...CONTRATOS_DE_FINANCAS],
  registrarRpc: registerFinancasRpc,
  apiPublica: 'server/financas/publico.ts',
  passosDeMigracaoLegada: { 31: preencherFormaDePagamento, 32: desfazerDepositoEmLoja, 41: gruposDeInvestimento }
})
