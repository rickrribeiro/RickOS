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
} from '../../shared/financasContrato'
import { setSetting } from '../configuracoes'
import { registrarContrato, type Handle } from '../contratos'
import { backupDbFile } from '../database/db'
import { tt } from '../i18n'
import { categorizeNew, previewFinanceRules } from '../services/financeRules'
import { approveRuleSuggestion, isAnalyzingRules, listRuleSuggestions, rejectRuleSuggestion, suggestFinanceRules } from '../services/financeRuleSuggestions'
import { createConnectToken, pluggyConfigured, reclassifyInvestmentFlags, syncPluggy, syncPluggyInvestments } from '../services/pluggy'
import { recomputeRecurring, recurringSuggestions } from '../services/recurring'
import { reconcileRefunds } from '../services/refunds'
import * as repo from './repo'

/** Depois de mexer em transações, recalcula estornos e recorrência (sem travar a resposta em caso de erro). */
async function afterTxChange<T>(r: T): Promise<T> {
  await reconcileRefunds().catch((e) => console.error('[estornos]', e))
  await recomputeRecurring().catch((e) => console.error('[recorrência]', e))
  return r
}

/**
 * Canais de Finanças e do Open Finance, definidos em shared/financasContrato.ts (argumentos já validados na
 * fronteira). Mesmos passos, na mesma ordem, dos handlers legados de server/rpc.ts ("IPC: Finance" e "IPC: Open
 * Finance (Pluggy)").
 */
export function registerFinancasRpc(handle: Handle): void {
  registrarContrato(handle, contratoAccounts, {
    getAll: () => repo.getAccounts(),
    create: (name, currency, balance) => repo.createAccount(name, currency, balance),
    update: (id, name, currency, balance) => repo.updateAccount(id, name, currency, balance),
    delete: (id) => repo.deleteAccount(id),
    balanceHistory: () => repo.getAccountBalanceHistory(),
    reservedHistory: () => repo.getAccountReservedHistory(),
    setReserved: (accountId, month, amount) => repo.setAccountReserved(accountId, month, amount)
  })

  registrarContrato(handle, contratoCategories, {
    getAll: () => repo.getCategories(),
    create: (name, type, color) => repo.createCategory(name, type, color),
    update: (id, name, color) => repo.updateCategory(id, name, color),
    setFixedIncome: (id, fixed) => repo.setCategoryFixedIncome(id, fixed),
    delete: (id) => repo.deleteCategory(id)
  })

  registrarContrato(handle, contratoTransactions, {
    getAll: (month) => repo.getTransactions(month),
    create: async (accountId, categoryId, amount, currency, type, description, date) =>
      afterTxChange(await repo.createTransaction(accountId, categoryId, amount, currency, type, description, date)),
    update: async (id, accountId, categoryId, amount, currency, type, description, date) =>
      afterTxChange(await repo.updateTransaction(id, accountId, categoryId, amount, currency, type, description, date)),
    delete: async (id) => afterTxChange(await repo.deleteTransaction(id)),
    recurringOverrides: () => repo.getRecurringOverrides(),
    recurringSuggestions: () => recurringSuggestions(),
    setRecurring: async (key, recurring) => {
      await repo.setRecurringOverride(key, recurring)
      return recomputeRecurring()
    },
    setIgnored: async (id, reason) => afterTxChange(await repo.setTransactionIgnored(id, reason)),
    setPaymentMethod: (id, method) => repo.setTransactionPaymentMethod(id, method),
    setKind: async (id, kind) => afterTxChange(await repo.setTransactionKind(id, kind)),
    bulk: async (rows) => afterTxChange(await repo.bulkInsertTransactions(await categorizeNew(rows)))
  })

  registrarContrato(handle, contratoFinance, {
    /** Manutenção: backup completo do banco e depois zera transações, investimentos e contas. */
    resetImportedData: async () => {
      const backup = backupDbFile('timetracker.backup-pre-reset-financas')
      if (!backup) throw new Error(tt('rpc.bancoNaoCarregadoNadaFoi'))
      const removed = await repo.resetFinanceImportedData() // transação: já gravada ao retornar
      return { backup, removed }
    }
  })

  registrarContrato(handle, contratoFinanceRules, {
    getAll: () => repo.getFinanceRules(),
    create: (categoryId, keywords) => repo.createFinanceRule(categoryId, keywords),
    update: (id, categoryId, keywords, active) => repo.updateFinanceRule(id, categoryId, keywords, active),
    delete: (id) => repo.deleteFinanceRule(id),
    // o contrato aceita -1..1 (não há `v.um` numérico); 0 chega ao domínio como no legado
    move: (id, dir) => repo.moveFinanceRule(id, dir as -1 | 1),
    preview: (month) => previewFinanceRules(month),
    apply: (changes) => repo.setTransactionsCategory(changes),
    suggestions: () => listRuleSuggestions(),
    analyzing: () => isAnalyzingRules(),
    suggest: (month) => suggestFinanceRules(month),
    approveSuggestion: (id, categoryId, keywords) => approveRuleSuggestion(id, categoryId, keywords),
    rejectSuggestion: (id) => rejectRuleSuggestion(id)
  })

  registrarContrato(handle, contratoBudgets, {
    getForMonth: (month) => repo.getBudgets(month),
    set: (categoryId, month, amount) => repo.setBudget(categoryId, month, amount)
  })

  registrarContrato(handle, contratoInvestments, {
    getAll: () => repo.getInvestments(),
    history: () => repo.getInvestmentHistory(),
    create: (name, type, amount, currency, month, groupKey) => repo.createInvestment(name, type, amount, currency, month, groupKey),
    setGroup: (id, groupKey) => repo.setInvestmentGroup(id, groupKey),
    setValue: (investmentId, month, amount) => repo.setInvestmentValue(investmentId, month, amount),
    delete: (id) => repo.deleteInvestment(id),
    close: (id, month) => repo.closeInvestment(id, month),
    rename: (id, name) => repo.renameInvestment(id, name),
    movements: () => repo.getInvestmentMovements()
  })

  registrarContrato(handle, contratoInvestmentGroups, {
    getAll: () => repo.getInvestmentGroups(),
    create: (label, icon) => repo.createInvestmentGroup(label, icon),
    update: (key, label, icon) => repo.updateInvestmentGroup(key, label, icon),
    delete: (key) => repo.deleteInvestmentGroup(key),
    move: (key, dir) => repo.moveInvestmentGroup(key, dir as -1 | 1)
  })

  registrarContrato(handle, contratoPluggy, {
    sync: async (month) => {
      const r = await syncPluggy(month)
      await setSetting('pluggy_last_sync', new Date().toISOString())
      return afterTxChange(r)
    },
    status: () => pluggyConfigured(),
    /** Manutenção: recalcula a marcação de investimento das transações importadas com o detector atual. */
    reclassifyInvestments: async () => afterTxChange(await reclassifyInvestmentFlags()),
    syncInvestments: async () => {
      const r = await syncPluggyInvestments()
      await setSetting('pluggy_investments_last_sync', new Date().toISOString())
      return r
    },
    connectToken: () => createConnectToken()
  })
}
