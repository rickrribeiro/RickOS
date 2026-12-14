import { definirModuloFront } from '../../modulos/tipos'
import {
  criarAccountsApi,
  criarAccountsHistoryApi,
  criarBudgetsApi,
  criarCategoriesApi,
  criarFinanceApi,
  criarFinanceRulesApi,
  criarInvestmentGroupsApi,
  criarInvestmentsApi,
  criarPluggyApi,
  criarTransactionsApi
} from './api'

/** Finanças no front: os clientes `window.api.*` do domínio (páginas ainda no registro legado de App.tsx). */
export const manifesto = definirModuloFront({
  id: 'financas',
  paginas: [],
  apis: [
    { nome: 'accounts', criar: criarAccountsApi },
    { nome: 'accountsHistory', criar: criarAccountsHistoryApi },
    { nome: 'categories', criar: criarCategoriesApi },
    { nome: 'transactions', criar: criarTransactionsApi },
    { nome: 'finance', criar: criarFinanceApi },
    { nome: 'financeRules', criar: criarFinanceRulesApi },
    { nome: 'budgets', criar: criarBudgetsApi },
    { nome: 'investments', criar: criarInvestmentsApi },
    { nome: 'investmentGroups', criar: criarInvestmentGroupsApi },
    { nome: 'pluggy', criar: criarPluggyApi }
  ]
})
