import type { FinanceRule, TransactionKind, InvestmentGroupDef } from '../../shared/finance'
import { tt } from '../i18n'
import { apagarConfiguracaoNaTransacao } from '../configuracoes'
import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Persistência de Finanças (contas, categorias, regras, transações, recorrência, orçamentos, investimentos e
 * grupos; tabelas do módulo `financas`). Movido de server/database/queries.ts sem mudança de comportamento
 * (Fase 5, Onda 4; diferencial em __tests__/diferencial.test.ts, com valores monetários). Armazenamento e
 * arredondamento dos valores são os de antes: REAL, sem conversão.
 */

function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

function lastInsertId(db: Conexao): number {
  return db.ultimoId
}

// ══════════════════════════════════════════════════════════════════════════════
// Finance (accounts, categories, transactions, budgets, investments)
// ══════════════════════════════════════════════════════════════════════════════

export interface DbAccount {
  id: number
  name: string
  currency: string
  balance: number
  externalId?: string | null
  syncedAt?: string | null
}
export interface DbCategory {
  id: number
  name: string
  type: string
  color: string
  fixedIncome?: number // receita: 1 = fixa (salário), 0 = extra
}
export interface DbTransaction {
  id: number
  accountId: number | null
  categoryId: number | null
  amount: number
  currency: string
  type: string
  description: string | null
  date: string
  ignoredReason?: string | null // não nulo = fora de todos os cálculos
  externalId?: string | null // id da transação no Pluggy
  externalSig?: string | null // como o banco mandou na última importação (detecta mudança do banco)
  pending?: number // 1 = pendente no banco
  investment?: number // 1 = aplicação/resgate de investimento (fora de receitas/gastos)
  transfer?: number // 1 = transferência entre contas próprias (fora de receitas/gastos)
  paymentMethod?: string | null // credito | debito | pix | ted | boleto | transferencia | saque | deposito
  recurring?: number // 1 = recorrente
  installmentNumber?: number | null // parcela n (Pluggy)
  installmentTotal?: number | null // de N
  refundOf?: number | null // estorno: id da compra estornada; -1 = não parear
}
export interface DbBudget {
  id: number
  categoryId: number | null
  month: string
  amount: number
}
export interface DbInvestment {
  id: number
  name: string
  type: string | null
  amount: number
  currency: string
  externalId?: string | null
  externalName?: string | null
  details?: string | null // JSON InvestmentDetails
  groupKey?: string | null // grupo escolhido pelo usuário (null = inferido pelo tipo)
}
export interface DbInvestmentHistory {
  id: number
  investmentId: number
  month: string
  amount: number
  closed: number // 1 = encerrado a partir deste mês
}

// ── Accounts ──
export async function getAccounts(): Promise<DbAccount[]> {
  const db = await conexao()
  return getAll<DbAccount>(db, 'SELECT * FROM accounts ORDER BY name')
}
export async function createAccount(name: string, currency: string, balance: number): Promise<DbAccount> {
  const db = await conexao()
  run(db, 'INSERT INTO accounts (name, currency, balance) VALUES (?, ?, ?)', [name, currency, balance])
  return getOne<DbAccount>(db, 'SELECT * FROM accounts WHERE id = ?', [lastInsertId(db)])!
}
export async function updateAccount(id: number, name: string, currency: string, balance: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE accounts SET name = ?, currency = ?, balance = ? WHERE id = ?', [name, currency, balance, id])
}
export async function deleteAccount(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM accounts WHERE id = ?', [id])
}

// ── Categories ──
export async function getCategories(): Promise<DbCategory[]> {
  const db = await conexao()
  return getAll<DbCategory>(db, 'SELECT * FROM categories ORDER BY type DESC, name')
}
export async function createCategory(name: string, type: string, color: string): Promise<DbCategory> {
  const db = await conexao()
  run(db, 'INSERT INTO categories (name, type, color) VALUES (?, ?, ?)', [name, type, color])
  return getOne<DbCategory>(db, 'SELECT * FROM categories WHERE id = ?', [lastInsertId(db)])!
}
export async function updateCategory(id: number, name: string, color: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE categories SET name = ?, color = ? WHERE id = ?', [name, color, id])
}
export async function setCategoryFixedIncome(id: number, fixed: boolean): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE categories SET fixedIncome = ? WHERE id = ?', [fixed ? 1 : 0, id])
}
/** Exclui a categoria; transações dela ficam sem categoria e as metas e regras dela somem. */
export async function deleteCategory(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM finance_rules WHERE categoryId = ?', [id])
    run(db, 'UPDATE transactions SET categoryId = NULL WHERE categoryId = ?', [id])
    run(db, 'DELETE FROM budgets WHERE categoryId = ?', [id])
    run(db, 'DELETE FROM categories WHERE id = ?', [id])
  })
}

// ── Finance rules (categorização automática) ──
export async function getFinanceRules(): Promise<FinanceRule[]> {
  const db = await conexao()
  return getAll<FinanceRule>(db, 'SELECT id, categoryId, keywords, active, position FROM finance_rules ORDER BY position, id')
}
export async function createFinanceRule(categoryId: number, keywords: string): Promise<void> {
  const db = await conexao()
  const max = getOne<{ m: number | null }>(db, 'SELECT MAX(position) AS m FROM finance_rules')
  run(db, 'INSERT INTO finance_rules (categoryId, keywords, active, position, createdAt) VALUES (?, ?, 1, ?, ?)', [
    categoryId,
    keywords,
    (max?.m ?? -1) + 1,
    new Date().toISOString()
  ])
}
export async function updateFinanceRule(id: number, categoryId: number, keywords: string, active: boolean): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE finance_rules SET categoryId = ?, keywords = ?, active = ? WHERE id = ?', [categoryId, keywords, active ? 1 : 0, id])
}
export async function deleteFinanceRule(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM finance_rules WHERE id = ?', [id])
}
/** Sobe (-1) ou desce (+1) a regra na prioridade, renumerando as posições. */
export async function moveFinanceRule(id: number, dir: -1 | 1): Promise<void> {
  return tx((db) => {
    const rules = getAll<FinanceRule>(db, 'SELECT id, categoryId, keywords, active, position FROM finance_rules ORDER BY position, id')
    const i = rules.findIndex((r) => r.id === id)
    const j = i + dir
    if (i < 0 || j < 0 || j >= rules.length) return
    ;[rules[i], rules[j]] = [rules[j], rules[i]]
    rules.forEach((r, pos) => run(db, 'UPDATE finance_rules SET position = ? WHERE id = ?', [pos, r.id]))
  })
}
// ── Sugestões de regras (IA) ──
export interface DbRuleSuggestionRow {
  id: number
  categoryId: number
  keywords: string
  reason: string | null
  matches: number
  uncategorized: number
  examples: string
  status: string
  createdAt: string
}
export async function getRuleSuggestions(status?: 'pending' | 'rejected'): Promise<DbRuleSuggestionRow[]> {
  const db = await conexao()
  return status
    ? getAll<DbRuleSuggestionRow>(db, 'SELECT * FROM finance_rule_suggestions WHERE status = ? ORDER BY uncategorized DESC, matches DESC, id', [status])
    : getAll<DbRuleSuggestionRow>(db, 'SELECT * FROM finance_rule_suggestions ORDER BY id')
}
export async function insertRuleSuggestion(r: Omit<DbRuleSuggestionRow, 'id' | 'status' | 'createdAt'>): Promise<number> {
  const db = await conexao()
  run(db, 'INSERT INTO finance_rule_suggestions (categoryId, keywords, reason, matches, uncategorized, examples, status, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    r.categoryId,
    r.keywords,
    r.reason,
    r.matches,
    r.uncategorized,
    r.examples,
    'pending',
    new Date().toISOString()
  ])
  return getOne<{ id: number }>(db, 'SELECT MAX(id) AS id FROM finance_rule_suggestions')?.id ?? 0
}
export async function updateRuleSuggestion(id: number, r: Pick<DbRuleSuggestionRow, 'keywords' | 'reason' | 'matches' | 'uncategorized' | 'examples'>): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE finance_rule_suggestions SET keywords = ?, reason = ?, matches = ?, uncategorized = ?, examples = ? WHERE id = ?', [
    r.keywords,
    r.reason,
    r.matches,
    r.uncategorized,
    r.examples,
    id
  ])
}
export async function getRuleSuggestion(id: number): Promise<DbRuleSuggestionRow | null> {
  const db = await conexao()
  return getOne<DbRuleSuggestionRow>(db, 'SELECT * FROM finance_rule_suggestions WHERE id = ?', [id]) ?? null
}
export async function setRuleSuggestionStatus(id: number, status: 'rejected'): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE finance_rule_suggestions SET status = ? WHERE id = ?', [status, id])
}
export async function deleteRuleSuggestion(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM finance_rule_suggestions WHERE id = ?', [id])
}
/** Aplica categorias vindas das Regras; como em `categorizeNew`, a regra desfaz a marcação automática de transferência. */
export async function setTransactionsCategory(changes: { id: number; categoryId: number }[]): Promise<void> {
  return tx((db) => {
    for (const c of changes) run(db, 'UPDATE transactions SET categoryId = ?, transfer = 0 WHERE id = ?', [c.categoryId, c.id])
  })
}

/**
 * Cria ou atualiza a conta vinda do Open Finance (pelo id do Pluggy) com o saldo atual.
 * O nome só é definido na criação (o usuário pode renomear depois).
 */
export async function upsertExternalAccount(externalId: string, name: string, currency: string, balance: number): Promise<{ id: number; created: boolean }> {
  return tx((db) => {
    const now = new Date().toISOString()
    const cur = getOne<DbAccount>(db, 'SELECT * FROM accounts WHERE externalId = ?', [externalId])
    const month = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
    const record = (id: number): void =>
      run(
        db,
        'INSERT INTO account_balance_history (accountId, month, balance, syncedAt) VALUES (?, ?, ?, ?) ON CONFLICT(accountId, month) DO UPDATE SET balance = excluded.balance, syncedAt = excluded.syncedAt',
        [id, month, balance, now]
      )
    if (cur) {
      run(db, 'UPDATE accounts SET balance = ?, currency = ?, syncedAt = ? WHERE id = ?', [balance, currency, now, cur.id])
      record(cur.id)
      return { id: cur.id, created: false }
    }
    run(db, 'INSERT INTO accounts (name, currency, balance, externalId, syncedAt) VALUES (?, ?, ?, ?, ?)', [name, currency, balance, externalId, now])
    const id = lastInsertId(db)
    record(id)
    return { id, created: true }
  })
}
export interface DbInvestmentMovement {
  externalId: string
  externalInvestmentId: string
  investmentName: string | null
  investmentKind: string | null
  date: string
  type: string
  movementType: string | null
  amount: number
  netAmount: number | null
  quantity: number | null
}
export async function upsertInvestmentMovements(rows: DbInvestmentMovement[]): Promise<void> {
  return tx((db) => {
    for (const r of rows) {
      run(
        db,
        `INSERT INTO investment_movements (externalId, externalInvestmentId, investmentName, investmentKind, date, type, movementType, amount, netAmount, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(externalId) DO UPDATE SET investmentName = excluded.investmentName, investmentKind = excluded.investmentKind, date = excluded.date,
           type = excluded.type, movementType = excluded.movementType, amount = excluded.amount, netAmount = excluded.netAmount, quantity = excluded.quantity`,
        [r.externalId, r.externalInvestmentId, r.investmentName, r.investmentKind, r.date, r.type, r.movementType, r.amount, r.netAmount, r.quantity]
      )
    }
  })
}
export async function getInvestmentMovements(): Promise<DbInvestmentMovement[]> {
  const db = await conexao()
  return getAll<DbInvestmentMovement>(db, 'SELECT * FROM investment_movements ORDER BY date')
}
/**
 * Saldo separado da conta (dinheiro reservado que o banco não manda pelo Open Finance), por mês.
 * Mês sem registro herda o último valor anterior (ver `reservedAtMonth` no front).
 */
export async function getAccountReservedHistory(): Promise<{ accountId: number; month: string; amount: number; updatedAt: string }[]> {
  const db = await conexao()
  return getAll(db, 'SELECT accountId, month, amount, updatedAt FROM account_reserved_history ORDER BY month')
}
export async function setAccountReserved(accountId: number, month: string, amount: number): Promise<void> {
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error(tt('db.mesInvalido', { month }))
  const db = await conexao()
  run(
    db,
    'INSERT INTO account_reserved_history (accountId, month, amount, updatedAt) VALUES (?, ?, ?, ?) ON CONFLICT(accountId, month) DO UPDATE SET amount = excluded.amount, updatedAt = excluded.updatedAt',
    [accountId, month, amount, new Date().toISOString()]
  )
}
export async function getAccountBalanceHistory(): Promise<{ accountId: number; month: string; balance: number; syncedAt: string }[]> {
  const db = await conexao()
  return getAll(db, 'SELECT accountId, month, balance, syncedAt FROM account_balance_history ORDER BY month')
}
/** Liga à conta as transações que ainda não têm conta. Retorna quantas. */
export async function assignAccountToUnlinked(accountId: number): Promise<number> {
  const db = await conexao()
  const n = getOne<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM transactions WHERE accountId IS NULL')?.n ?? 0
  if (n) run(db, 'UPDATE transactions SET accountId = ? WHERE accountId IS NULL', [accountId])
  return n
}

/**
 * Zera os dados importados do financeiro (transações, investimentos + histórico, contas) para
 * reimportar do Open Finance. Categorias, metas, regras, decisões de recorrência e pendências ficam.
 */
export async function resetFinanceImportedData(): Promise<{ transactions: number; investments: number; accounts: number }> {
  const db = await conexao()
  const count = (t: string): number => getOne<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t}`)?.n ?? 0
  const out = { transactions: count('transactions'), investments: count('investments'), accounts: count('accounts') }
  // uma transação: ou zera tudo, ou nada (antes eram 7 gravações separadas)
  await tx((c) => {
    for (const t of ['transactions', 'investment_history', 'investment_movements', 'investments', 'account_balance_history', 'accounts']) c.run(`DELETE FROM ${t}`)
    apagarConfiguracaoNaTransacao(c, 'finance_default_account') // chave própria; a tabela settings é da plataforma
  })
  return out
}

// ── Transactions ──
export async function getTransactions(month?: string): Promise<DbTransaction[]> {
  const db = await conexao()
  if (month) {
    return getAll<DbTransaction>(
      db,
      "SELECT * FROM transactions WHERE substr(date, 1, 7) = ? ORDER BY date DESC, id DESC",
      [month]
    )
  }
  return getAll<DbTransaction>(db, 'SELECT * FROM transactions ORDER BY date DESC, id DESC')
}
export async function createTransaction(
  accountId: number | null,
  categoryId: number | null,
  amount: number,
  currency: string,
  type: string,
  description: string | null,
  date: string
): Promise<DbTransaction> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO transactions (accountId, categoryId, amount, currency, type, description, date) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [accountId, categoryId, amount, currency, type, description, date]
  )
  return getOne<DbTransaction>(db, 'SELECT * FROM transactions WHERE id = ?', [lastInsertId(db)])!
}
export async function updateTransaction(
  id: number,
  accountId: number | null,
  categoryId: number | null,
  amount: number,
  currency: string,
  type: string,
  description: string | null,
  date: string
): Promise<void> {
  const db = await conexao()
  run(
    db,
    'UPDATE transactions SET accountId = ?, categoryId = ?, amount = ?, currency = ?, type = ?, description = ?, date = ? WHERE id = ?',
    [accountId, categoryId, amount, currency, type, description, date, id]
  )
}
/**
 * Atualiza uma transação importada com o que o banco mandou agora. `fields` traz só o que
 * mudou no banco; categoria e marcação de ignorada (escolhas do usuário) não são tocadas.
 */
export async function applyExternalTransactionUpdate(
  id: number,
  fields: Partial<Pick<DbTransaction, 'amount' | 'description' | 'date' | 'type' | 'paymentMethod' | 'installmentNumber' | 'installmentTotal'>>,
  externalId: string,
  externalSig: string,
  pending: number
): Promise<void> {
  const db = await conexao()
  const sets = ['externalId = ?', 'externalSig = ?', 'pending = ?']
  const vals: (string | number | null)[] = [externalId, externalSig, pending]
  for (const k of ['amount', 'description', 'date', 'type', 'paymentMethod', 'installmentNumber', 'installmentTotal'] as const) {
    if (k in fields) {
      sets.push(`${k} = ?`)
      vals.push(fields[k] ?? null)
    }
  }
  run(db, `UPDATE transactions SET ${sets.join(', ')} WHERE id = ?`, [...vals, id])
}
// ── Recorrência ──
export async function getRecurringOverrides(): Promise<{ key: string; recurring: number }[]> {
  const db = await conexao()
  return getAll<{ key: string; recurring: number }>(db, 'SELECT key, recurring FROM recurring_overrides')
}
/** recurring null = volta para a detecção automática. */
export async function setRecurringOverride(key: string, recurring: boolean | null): Promise<void> {
  const db = await conexao()
  if (recurring == null) run(db, 'DELETE FROM recurring_overrides WHERE key = ?', [key])
  else run(db, 'INSERT INTO recurring_overrides (key, recurring) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET recurring = excluded.recurring', [key, recurring ? 1 : 0])
}
/** Grava o flag `recurring` só nas transações em que ele mudou. Retorna quantas mudaram. */
export async function setTransactionsRecurring(recurringIds: Set<number>): Promise<number> {
  return tx((db) => {
    const rows = getAll<{ id: number; recurring: number }>(db, 'SELECT id, recurring FROM transactions')
    let changed = 0
    for (const r of rows) {
      const want = recurringIds.has(r.id) ? 1 : 0
      if (r.recurring !== want) {
        run(db, 'UPDATE transactions SET recurring = ? WHERE id = ?', [want, r.id])
        changed++
      }
    }
    return changed
  })
}
export async function setTransactionPaymentMethod(id: number, method: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE transactions SET paymentMethod = ? WHERE id = ?', [method, id])
}
/** Só o flag de investimento (manutenção: reclassificação a partir do Open Finance). */
export async function setTransactionInvestmentFlag(id: number, investment: boolean): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE transactions SET investment = ? WHERE id = ?', [investment ? 1 : 0, id])
}
/** Define a natureza: normal, aplicação/resgate de investimento ou transferência entre contas (exclusivas). */
export async function setTransactionKind(id: number, kind: TransactionKind): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE transactions SET investment = ?, transfer = ? WHERE id = ?', [kind === 'investment' ? 1 : 0, kind === 'transfer' ? 1 : 0, id])
}
/** Marca (motivo) ou desmarca (null) a transação como ignorada nos cálculos. */
/**
 * Marca (motivo) ou desmarca (null) a transação como ignorada. Se ela faz parte de um par
 * estorno↔compra, desmarcar desfaz o par inteiro e o estorno não é pareado de novo sozinho.
 */
export async function setTransactionIgnored(id: number, reason: string | null): Promise<void> {
  return tx((db) => {
    if (reason == null) {
      const t = getOne<{ id: number; refundOf: number | null }>(db, 'SELECT id, refundOf FROM transactions WHERE id = ?', [id])
      const refund = t?.refundOf && t.refundOf > 0 ? t : getOne<{ id: number; refundOf: number | null }>(db, 'SELECT id, refundOf FROM transactions WHERE refundOf = ?', [id])
      if (refund && refund.refundOf && refund.refundOf > 0) {
        run(db, 'UPDATE transactions SET ignoredReason = NULL WHERE id IN (?, ?)', [refund.id, refund.refundOf])
        run(db, 'UPDATE transactions SET refundOf = -1 WHERE id = ?', [refund.id])
        return
      }
    } else if (reason) {
      // ignorar um estorno à mão também é uma decisão: não parear depois
      run(db, 'UPDATE transactions SET refundOf = COALESCE(refundOf, -1) WHERE id = ? AND type = ?', [id, 'income'])
    }
    run(db, 'UPDATE transactions SET ignoredReason = ? WHERE id = ?', [reason, id])
  })
}
/** Grava pares estorno→compra: as duas ficam ignoradas (fora dos cálculos). */
export async function applyRefundPairs(pairs: [number, number][], refundReason: string, refundedReason: string): Promise<void> {
  return tx((db) => {
    for (const [refundId, purchaseId] of pairs) {
      run(db, 'UPDATE transactions SET refundOf = ?, ignoredReason = ? WHERE id = ?', [purchaseId, refundReason, refundId])
      run(db, 'UPDATE transactions SET ignoredReason = ? WHERE id = ?', [refundedReason, purchaseId])
    }
  })
}
export async function deleteTransaction(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM transactions WHERE id = ?', [id])
}
export async function bulkInsertTransactions(rows: Omit<DbTransaction, 'id'>[]): Promise<number> {
  return tx((db) => {
    for (const r of rows) {
      run(
        db,
        'INSERT INTO transactions (accountId, categoryId, amount, currency, type, description, date, ignoredReason, externalId, externalSig, pending, investment, transfer, paymentMethod, installmentNumber, installmentTotal) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [r.accountId, r.categoryId, r.amount, r.currency, r.type, r.description, r.date, r.ignoredReason ?? null, r.externalId ?? null, r.externalSig ?? null, r.pending ?? 0, r.investment ?? 0, r.transfer ?? 0, r.paymentMethod ?? null, r.installmentNumber ?? null, r.installmentTotal ?? null]
      )
    }
    return rows.length
  })
}

// ── Budgets ──
export async function getBudgets(month: string): Promise<DbBudget[]> {
  const db = await conexao()
  return getAll<DbBudget>(db, 'SELECT * FROM budgets WHERE month = ?', [month])
}
export async function setBudget(categoryId: number, month: string, amount: number): Promise<void> {
  const db = await conexao()
  const existing = getOne<DbBudget>(db, 'SELECT * FROM budgets WHERE categoryId = ? AND month = ?', [categoryId, month])
  if (existing) {
    run(db, 'UPDATE budgets SET amount = ? WHERE id = ?', [amount, existing.id])
  } else {
    run(db, 'INSERT INTO budgets (categoryId, month, amount) VALUES (?, ?, ?)', [categoryId, month, amount])
  }
}

// ── Investments ──
function currentMonthKey(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Sync investments.amount to the value of the investment's most recent month (0 se encerrado). */
function syncInvestmentLatest(db: Conexao, investmentId: number): void {
  const latest = getOne<DbInvestmentHistory>(
    db,
    'SELECT * FROM investment_history WHERE investmentId = ? ORDER BY month DESC LIMIT 1',
    [investmentId]
  )
  if (latest) run(db, 'UPDATE investments SET amount = ? WHERE id = ?', [latest.closed ? 0 : latest.amount, investmentId])
}

export async function getInvestments(): Promise<DbInvestment[]> {
  const db = await conexao()
  return getAll<DbInvestment>(db, 'SELECT * FROM investments ORDER BY name')
}
export async function getInvestmentHistory(): Promise<DbInvestmentHistory[]> {
  const db = await conexao()
  return getAll<DbInvestmentHistory>(db, 'SELECT * FROM investment_history ORDER BY month')
}
/** Cria o investimento com o valor inicial registrado em `month` (YYYY-MM; padrão: mês atual). */
export async function createInvestment(
  name: string,
  type: string | null,
  amount: number,
  currency: string,
  month?: string,
  groupKey?: string | null
): Promise<DbInvestment> {
  return tx((db) => {
    run(db, 'INSERT INTO investments (name, type, amount, currency, groupKey) VALUES (?, ?, ?, ?, ?)', [name, type, amount, currency, groupKey ?? null])
    const id = lastInsertId(db)
    run(db, 'INSERT INTO investment_history (investmentId, month, amount) VALUES (?, ?, ?)', [id, month || currentMonthKey(), amount])
    return getOne<DbInvestment>(db, 'SELECT * FROM investments WHERE id = ?', [id])!
  })
}
/** Upsert an investment's value for a given month (reabre se o mês estava encerrado). */
export async function setInvestmentValue(investmentId: number, month: string, amount: number): Promise<void> {
  return tx((db) => {
    const existing = getOne<DbInvestmentHistory>(
      db,
      'SELECT * FROM investment_history WHERE investmentId = ? AND month = ?',
      [investmentId, month]
    )
    if (existing) {
      run(db, 'UPDATE investment_history SET amount = ?, closed = 0 WHERE id = ?', [amount, existing.id])
    } else {
      run(db, 'INSERT INTO investment_history (investmentId, month, amount) VALUES (?, ?, ?)', [investmentId, month, amount])
    }
    syncInvestmentLatest(db, investmentId)
  })
}
/**
 * Encerra o investimento a partir de `month`: apaga os registros desse mês em diante e grava
 * um marcador `closed`. Os meses anteriores ficam intactos. Se não sobrar nenhum registro
 * anterior, o investimento nunca existiu antes desse mês e é excluído por completo.
 */
export async function closeInvestment(id: number, month: string): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM investment_history WHERE investmentId = ? AND month >= ?', [id, month])
    const before = getOne<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM investment_history WHERE investmentId = ?', [id])
    if (!before?.n) {
      run(db, 'DELETE FROM investments WHERE id = ?', [id])
      return
    }
    run(db, 'INSERT INTO investment_history (investmentId, month, amount, closed) VALUES (?, ?, 0, 1)', [id, month])
    syncInvestmentLatest(db, id)
  })
}
export async function renameInvestment(id: number, name: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE investments SET name = ? WHERE id = ?', [name, id])
}
/** Muda o grupo do investimento (null = volta a inferir pelo tipo). A sincronização não mexe nisso. */
export async function setInvestmentGroup(id: number, groupKey: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE investments SET groupKey = ? WHERE id = ?', [groupKey, id])
}

// ── Grupos de investimento ──
export async function getInvestmentGroups(): Promise<InvestmentGroupDef[]> {
  const db = await conexao()
  return getAll<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups ORDER BY sortOrder, label')
}
/** Cria um grupo no fim da lista (antes de "Outros", se ele for o último). */
export async function createInvestmentGroup(label: string, icon: string): Promise<InvestmentGroupDef> {
  return tx((db) => {
    const last = getOne<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups ORDER BY sortOrder DESC, label DESC LIMIT 1')
    let order = (last?.sortOrder ?? 0) + 10
    if (last?.key === 'outros') {
      // "Outros" fica sempre por último se ainda estiver lá
      order = last.sortOrder
      run(db, 'UPDATE investment_groups SET sortOrder = ? WHERE key = ?', [last.sortOrder + 10, 'outros'])
    }
    const key = `g${Date.now().toString(36)}`
    run(db, 'INSERT INTO investment_groups (key, label, icon, sortOrder, builtin) VALUES (?, ?, ?, ?, 0)', [key, label, icon || '📦', order])
    return getOne<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups WHERE key = ?', [key])!
  })
}
export async function updateInvestmentGroup(key: string, label: string, icon: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE investment_groups SET label = ?, icon = ? WHERE key = ?', [label, icon || '📦', key])
}
/** Exclui um grupo criado (os padrão não); os itens dele voltam ao grupo inferido pelo tipo. */
export async function deleteInvestmentGroup(key: string): Promise<void> {
  return tx((db) => {
    const g = getOne<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups WHERE key = ?', [key])
    if (!g || g.builtin) return
    run(db, 'UPDATE investments SET groupKey = NULL WHERE groupKey = ?', [key])
    run(db, 'DELETE FROM investment_groups WHERE key = ?', [key])
  })
}
/** Troca a posição do grupo com o vizinho (dir −1 = sobe, 1 = desce). */
export async function moveInvestmentGroup(key: string, dir: -1 | 1): Promise<void> {
  return tx((db) => {
    const all = getAll<InvestmentGroupDef>(db, 'SELECT * FROM investment_groups ORDER BY sortOrder, label')
    const i = all.findIndex((g) => g.key === key)
    const j = i + dir
    if (i < 0 || j < 0 || j >= all.length) return
    // renumera para não depender de sortOrder distintos
    const order = all.map((g) => g.key)
    ;[order[i], order[j]] = [order[j], order[i]]
    order.forEach((k, idx) => run(db, 'UPDATE investment_groups SET sortOrder = ? WHERE key = ?', [(idx + 1) * 10, k]))
  })
}

/** Vincula/atualiza o investimento com o Open Finance. `name` só muda se o usuário não renomeou. */
export async function setInvestmentExternal(
  id: number,
  externalId: string,
  externalName: string,
  details: string,
  type: string,
  name?: string
): Promise<void> {
  return tx((db) => {
    if (name) run(db, 'UPDATE investments SET name = ? WHERE id = ?', [name, id])
    run(db, 'UPDATE investments SET externalId = ?, externalName = ?, details = ?, type = ? WHERE id = ?', [externalId, externalName, details, type, id])
  })
}
/** Registro mais recente do investimento (para saber valor atual / se está encerrado). */
export async function getInvestmentLatest(id: number): Promise<DbInvestmentHistory | null> {
  const db = await conexao()
  return getOne<DbInvestmentHistory>(db, 'SELECT * FROM investment_history WHERE investmentId = ? ORDER BY month DESC LIMIT 1', [id]) ?? null
}
/** Exclui o investimento de todos os meses. */
export async function deleteInvestment(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM investment_history WHERE investmentId = ?', [id])
    run(db, 'DELETE FROM investments WHERE id = ?', [id])
  })
}
