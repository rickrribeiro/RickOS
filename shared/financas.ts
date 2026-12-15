/**
 * Tipos de Finanças compartilhados entre servidor e front: os retornos dos contratos `accounts:*`, `categories:*`,
 * `transactions:*`, `finance:*`, `financeRules:*`, `budgets:*`, `investments:*`, `investmentGroups:*` e `pluggy:*`
 * (shared/financasContrato.ts). Copiados de src/types/index.ts sem mudar formato. Regras, sugestões, grupos e a
 * natureza da transação continuam em shared/finance.ts (reexportados aqui para quem só precisa dos tipos).
 */

export type { FinanceRule, FinanceRuleSuggestion, InvestmentGroupDef, TransactionKind } from './finance'

export interface Account {
  id: number
  name: string
  currency: string
  balance: number
  externalId?: string | null // conta do Open Finance (Pluggy)
  syncedAt?: string | null // última atualização do saldo pelo Open Finance
}

/** Saldo da conta registrado pelo Open Finance num mês (`accounts:balanceHistory`). */
export interface AccountBalanceHistory {
  accountId: number
  month: string // YYYY-MM
  balance: number
  syncedAt: string
}

/** Saldo separado da conta num mês (manual; o Open Finance não manda). */
export interface AccountReserved {
  accountId: number
  month: string
  amount: number
  updatedAt: string
}

export interface Category {
  id: number
  name: string
  type: string // income | expense
  color: string
  fixedIncome?: number // receita: 1 = fixa (salário), 0 = extra
}

export interface Transaction {
  id: number
  accountId: number | null
  categoryId: number | null
  amount: number
  currency: string
  type: string // income | expense
  description: string | null
  date: string // YYYY-MM-DD
  ignoredReason?: string | null // não nulo = fora de todos os cálculos e gráficos
  externalId?: string | null // id no Pluggy (importada do Open Finance)
  pending?: number // 1 = pendente no banco; valor/descrição ainda podem mudar
  investment?: number // 1 = aplicação (saída) / resgate (entrada) de investimento: fora de receitas/gastos
  transfer?: number // 1 = transferência entre contas próprias: fora de receitas/gastos
  paymentMethod?: string | null // credito | debito | pix | ted | boleto | transferencia | saque | deposito (null = não identificada)
  recurring?: number // 1 = recorrente (detecção automática ou exceção do usuário por estabelecimento)
  installmentNumber?: number | null // parcela n (Open Finance)
  installmentTotal?: number | null // de N
  refundOf?: number | null // estorno: id da compra estornada; -1 = não parear
}

/** Linha de `transactions:bulk` (importação de arquivo): a transação sem id. */
export type NovaTransacao = Omit<Transaction, 'id'>

/** Decisão do usuário sobre a recorrência de um estabelecimento (`recurring`: 1 = recorrente, 0 = não). */
export interface RecurringOverride {
  key: string
  recurring: number
}

export interface RulePreviewItem {
  id: number
  date: string
  description: string | null
  amount: number
  currency: string
  type: string
  toCategoryId: number
  ruleId: number
}

/** Mudança de categoria aplicada pelas Regras (`financeRules:apply`). */
export interface MudancaDeCategoria {
  id: number
  categoryId: number
}

export interface RecurringSuggestion {
  key: string // recurringKey do estabelecimento
  label: string // descrição mais recente
  type: string
  count: number
  avgAmount: number
  currency: string
  lastDate: string
}

export interface PluggySyncResult {
  imported: number
  updated: number
  skipped: number
  /** pendentes que estavam no app mas o banco não devolve mais (canceladas/substituídas) */
  vanishedPending: { id: number; date: string; description: string | null; amount: number; currency: string }[]
}

export interface Budget {
  id: number
  categoryId: number | null
  month: string // YYYY-MM
  amount: number
}

export interface Investment {
  id: number
  name: string
  type: string | null
  amount: number
  currency: string
  externalId?: string | null // id no Pluggy (sincronizado do Open Finance)
  externalName?: string | null // nome como o banco mandou
  details?: string | null // JSON InvestmentDetails
  groupKey?: string | null // grupo escolhido (null = inferido pelo tipo)
}

export interface InvestmentMovement {
  externalId: string
  externalInvestmentId: string
  investmentName: string | null // ticker ou nome
  investmentKind: string | null // Ação, FII, BDR, CDB…
  date: string // YYYY-MM-DD
  type: string // BUY | SELL | INTEREST | TAX | TRANSFER | AMORTIZATION
  movementType: string | null
  amount: number
  netAmount: number | null
  quantity: number | null
}

export interface PluggyInvestmentSyncResult {
  created: number
  updated: number
  closed: number
  movements?: number
  vanished: { id: number; name: string }[]
}

export interface InvestmentHistory {
  id: number
  investmentId: number
  month: string // YYYY-MM
  amount: number
  closed?: number // 1 = encerrado a partir deste mês
}

/** `finance:resetImportedData`: arquivo do backup feito antes e quantas linhas havia em cada tabela zerada. */
export interface ResultadoResetFinancas {
  backup: string
  removed: { transactions: number; investments: number; accounts: number }
}

/** `pluggy:reclassifyInvestments`: transações conferidas e as que mudaram de marcação ("data ±valor descrição"). */
export interface ResultadoReclassificacao {
  checked: number
  toInvestment: string[]
  fromInvestment: string[]
}
