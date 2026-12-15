import type { ClienteDe } from '../../../shared/contratos/rpc'
import {
  contratoAccounts,
  contratoBudgets,
  contratoCategories,
  contratoFinance,
  contratoFinanceRules,
  contratoInvestmentGroups,
  contratoInvestments,
  contratoPluggy,
  contratoTransactions
} from '../../../shared/financasContrato'
import { clienteDe } from '../../api/contratos'

/**
 * `window.api.accounts/accountsHistory/categories/transactions/finance/financeRules/budgets/investments/
 * investmentGroups/pluggy`: clientes derivados de shared/financasContrato.ts.
 */
type AccountsDoContrato = ClienteDe<typeof contratoAccounts.canais>
export type AccountsApi = Pick<AccountsDoContrato, 'getAll' | 'create' | 'update' | 'delete'>
/** Os canais `accounts:balanceHistory/reservedHistory/setReserved` com os nomes que o front sempre usou. */
export interface AccountsHistoryApi {
  balances: AccountsDoContrato['balanceHistory']
  reserved: AccountsDoContrato['reservedHistory']
  setReserved: AccountsDoContrato['setReserved']
}
type CategoriesDoContrato = ClienteDe<typeof contratoCategories.canais>
/** `create` mantém o tipo `string` do cliente legado; o servidor só aceita income|expense. */
export type CategoriesApi = Omit<CategoriesDoContrato, 'create'> & {
  create: (name: string, type: string, color: string) => ReturnType<CategoriesDoContrato['create']>
}
type TransactionsDoContrato = ClienteDe<typeof contratoTransactions.canais>
/** `create` mantém o tipo `string` do cliente legado; o servidor só aceita income|expense (editar aceita o gravado). */
export type TransactionsApi = Omit<TransactionsDoContrato, 'create'> & {
  create: (accountId: number | null, categoryId: number | null, amount: number, currency: string, type: string, description: string | null, date: string) => ReturnType<TransactionsDoContrato['create']>
}
export type FinanceApi = ClienteDe<typeof contratoFinance.canais>
export type FinanceRulesApi = ClienteDe<typeof contratoFinanceRules.canais>
export type BudgetsApi = ClienteDe<typeof contratoBudgets.canais>
export type InvestmentsApi = ClienteDe<typeof contratoInvestments.canais>
export type InvestmentGroupsApi = ClienteDe<typeof contratoInvestmentGroups.canais>
export type PluggyApi = ClienteDe<typeof contratoPluggy.canais>

type TipoNovo = Parameters<CategoriesDoContrato['create']>[1]

export function criarAccountsApi(): AccountsApi {
  const c = clienteDe(contratoAccounts)
  return { getAll: c.getAll, create: c.create, update: c.update, delete: c.delete }
}
export function criarAccountsHistoryApi(): AccountsHistoryApi {
  const c = clienteDe(contratoAccounts)
  return { balances: c.balanceHistory, reserved: c.reservedHistory, setReserved: c.setReserved }
}
export function criarCategoriesApi(): CategoriesApi {
  const c = clienteDe(contratoCategories)
  return { ...c, create: (name, type, color) => c.create(name, type as TipoNovo, color) }
}
export function criarTransactionsApi(): TransactionsApi {
  const c = clienteDe(contratoTransactions)
  return { ...c, create: (accountId, categoryId, amount, currency, type, description, date) => c.create(accountId, categoryId, amount, currency, type as TipoNovo, description, date) }
}
export const criarFinanceApi = (): FinanceApi => clienteDe(contratoFinance)
export const criarFinanceRulesApi = (): FinanceRulesApi => clienteDe(contratoFinanceRules)
export const criarBudgetsApi = (): BudgetsApi => clienteDe(contratoBudgets)
export const criarInvestmentsApi = (): InvestmentsApi => clienteDe(contratoInvestments)
export const criarInvestmentGroupsApi = (): InvestmentGroupsApi => clienteDe(contratoInvestmentGroups)
export const criarPluggyApi = (): PluggyApi => clienteDe(contratoPluggy)
