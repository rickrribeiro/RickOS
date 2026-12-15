import type { Transaction, Investment, InvestmentHistory } from '../../../shared/financas'
import { getLocale } from '../../i18n'

/** Current month as YYYY-MM (local). */
export function currentMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

/** Shift a YYYY-MM string by `delta` months. */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })
}

const SYMBOL: Record<string, string> = { BRL: 'R$', USD: '$', JPY: '¥', EUR: '€' }

// Privacy mode: when on, formatMoney masks amounts (kept in sync by financeStore).
let moneyHidden = false
export function setMoneyHidden(v: boolean): void {
  moneyHidden = v
}

export function formatMoney(amount: number, currency = 'BRL'): string {
  const sym = SYMBOL[currency] ?? currency + ' '
  if (moneyHidden) return `${sym} ••••`
  return `${sym}${amount.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Valor curto para rótulos de gráfico: 850, 1,2k, 15k, 1,3M (respeita o modo privacidade). */
export function formatMoneyCompact(amount: number): string {
  if (moneyHidden) return '••'
  const abs = Math.abs(amount)
  const sign = amount < 0 ? '-' : ''
  const fmt = (v: number): string => v.toLocaleString(getLocale(), { maximumFractionDigits: v < 10 ? 1 : 0 })
  if (abs >= 1_000_000) return `${sign}${fmt(abs / 1_000_000)}M`
  if (abs >= 1_000) return `${sign}${fmt(abs / 1_000)}k`
  return `${sign}${Math.round(abs)}`
}

/** Sum by currency for any items carrying a currency + amount. */
export function sumByCurrency(items: { currency: string; amount: number }[]): Record<string, number> {
  const out: Record<string, number> = {}
  for (const t of items) out[t.currency] = (out[t.currency] ?? 0) + t.amount
  return out
}

/** Convert an amount to the base currency using manual rates (rate = value of 1 unit in base). */
export function convertToBase(
  amount: number,
  currency: string,
  base: string,
  rates: Record<string, number>
): number {
  if (currency === base) return amount
  const r = rates[currency]
  return r != null ? amount * r : amount // missing rate → assume 1:1 (configure em Configurações)
}

/** Sum items converted to the base currency. */
export function sumInBase(
  items: { currency: string; amount: number }[],
  base: string,
  rates: Record<string, number>
): number {
  return items.reduce((s, t) => s + convertToBase(t.amount, t.currency, base, rates), 0)
}

export type ChargeKind = 'iof' | 'juros' | 'multa'

/**
 * Encargo bancário pela descrição: IOF, juros (rotativo, mora, encargos) ou multa.
 * Receita só conta se for estorno ("Juros" recebido é rendimento, não encargo).
 */
export function chargeKind(t: { type: string; description: string | null }): ChargeKind | null {
  const d = t.description ?? ''
  if (t.type === 'income' && !/estorno/i.test(d)) return null
  if (/\biof\b/i.test(d)) return 'iof'
  if (/\bmulta\b/i.test(d)) return 'multa'
  if (/\b(juros|encargos?|mora|rotativo)\b/i.test(d)) return 'juros'
  return null
}

/**
 * Encargos líquidos em `base`, por tipo: cobranças somam, estornos subtraem (o estorno pode
 * chegar como gasto, com "estorno" na descrição, ou como receita).
 */
export function chargesInBase(
  items: { type: string; description: string | null; amount: number; currency: string }[],
  base: string,
  rates: Record<string, number>
): { total: number; count: number; byKind: Record<ChargeKind, number> } {
  const byKind: Record<ChargeKind, number> = { iof: 0, juros: 0, multa: 0 }
  let count = 0
  for (const t of items) {
    const k = chargeKind(t)
    if (!k) continue
    const v = convertToBase(t.amount, t.currency, base, rates)
    if (t.type === 'income' || /estorno/i.test(t.description ?? '')) byKind[k] -= v
    else {
      byKind[k] += v
      count++
    }
  }
  return { total: byKind.iof + byKind.juros + byKind.multa, count, byKind }
}

/** Parcela "n/N" na descrição (ex.: "Airbnb * Hm984 5/6", "Pag*Tripcom 2/3"). null se não for parcelada. */
export function installmentOf(description: string | null): { n: number; total: number } | null {
  const m = /(?<![\d/])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d/])/.exec(description ?? '')
  if (!m) return null
  const n = Number(m[1])
  const total = Number(m[2])
  return n >= 1 && total >= 2 && n <= total ? { n, total } : null
}

/** Parcela da transação: campo do Open Finance (exato) ou, sem ele, o "n/N" da descrição. */
export function installmentOfTx(t: { description: string | null; installmentNumber?: number | null; installmentTotal?: number | null }): { n: number; total: number } | null {
  if (t.installmentTotal && t.installmentTotal >= 2 && t.installmentNumber) return { n: t.installmentNumber, total: t.installmentTotal }
  return installmentOf(t.description)
}

/** Faz parte da fatura inicial: despesa que é parcela 2ª em diante (compra de mês anterior), sem encargos. */
export function isStartingBillItem(t: { type: string; description: string | null; installmentNumber?: number | null; installmentTotal?: number | null }): boolean {
  if (t.type !== 'expense' || chargeKind(t)) return false
  const inst = installmentOfTx(t)
  return !!inst && inst.n >= 2
}

/**
 * Fatura inicial do mês: parcelas (2ª em diante) de compras feitas em meses anteriores que caem
 * neste mês — o quanto a fatura já começa antes de qualquer compra nova. Encargos (ex.: IOF de
 * uma compra parcelada) ficam de fora.
 */
export function startingBillInBase(
  items: { type: string; description: string | null; amount: number; currency: string; installmentNumber?: number | null; installmentTotal?: number | null }[],
  base: string,
  rates: Record<string, number>
): { total: number; count: number } {
  let total = 0
  let count = 0
  for (const t of items) {
    if (!isStartingBillItem(t)) continue
    total += convertToBase(t.amount, t.currency, base, rates)
    count++
  }
  return { total, count }
}

/** Receita fixa (categoria marcada como fixa, ex.: Salário) × extra (todo o resto, inclusive sem categoria). */
export function splitIncome<T extends { type: string; categoryId: number | null }>(
  items: T[],
  categories: { id: number; fixedIncome?: number }[]
): { fixed: T[]; extra: T[] } {
  const fixedIds = new Set(categories.filter((c) => c.fixedIncome).map((c) => c.id))
  const fixed: T[] = []
  const extra: T[] = []
  for (const t of items) {
    if (t.type !== 'income') continue
    if (t.categoryId != null && fixedIds.has(t.categoryId)) fixed.push(t)
    else extra.push(t)
  }
  return { fixed, extra }
}

/**
 * Variação comparável entre `month` e o mês anterior: só investimentos com valor nos DOIS meses
 * (os que entraram ou saíram do registro — ex.: histórico manual trocado pelo detalhado do Open
 * Finance — ficam de fora, senão viram "variação" falsa). Retorna null se nada é comparável.
 */
export function comparableInvestmentDelta(
  ids: number[],
  history: InvestmentHistory[],
  month: string
): { now: number; prev: number; ids: number[]; entered: number; left: number } | null {
  const prevMonth = shiftMonth(month, -1)
  let now = 0
  let prev = 0
  let entered = 0
  let left = 0
  const both: number[] = []
  // valor 0 (zerado sem "encerrar") conta como fora do registro, não como queda de 100%
  const held = (v: number | null): number | null => (v != null && Math.abs(v) > 0.004 ? v : null)
  for (const id of ids) {
    const a = held(investmentValueAtMonth(history, id, month))
    const b = held(investmentValueAtMonth(history, id, prevMonth))
    if (a != null && b != null) {
      now += a
      prev += b
      both.push(id)
    } else if (a != null) entered++
    else if (b != null) left++
  }
  return both.length ? { now, prev, ids: both, entered, left } : null
}

/**
 * Value of an investment for a given month, carrying forward the most recent
 * snapshot at or before that month (holdings persist until re-entered). null if
 * the investment had no snapshot yet by then or was closed (encerrado) by then.
 */
export function investmentValueAtMonth(
  history: InvestmentHistory[],
  investmentId: number,
  month: string
): number | null {
  const rows = history.filter((h) => h.investmentId === investmentId && h.month <= month)
  if (!rows.length) return null
  const latest = rows.reduce((a, b) => (b.month > a.month ? b : a))
  return latest.closed ? null : latest.amount
}

/** Total portfolio value at a month (carry-forward per investment), converted to base. */
export function portfolioAtMonth(
  investments: Investment[],
  history: InvestmentHistory[],
  month: string,
  base: string,
  rates: Record<string, number>
): number {
  let total = 0
  for (const inv of investments) {
    const v = investmentValueAtMonth(history, inv.id, month)
    if (v != null) total += convertToBase(v, inv.currency, base, rates)
  }
  return total
}

export interface ParsedCsvRow {
  date: string
  description: string
  amount: number
  type: 'income' | 'expense'
  currency?: string
  card?: boolean // veio de extrato/fatura de cartão de crédito
}

/** Keyword rules → seed category name. Used to auto-categorize imported rows. */
const CATEGORY_RULES: { name: string; keywords: string[] }[] = [
  { name: 'Transporte', keywords: ['uber', '99', 'taxi', 'metro', 'metrô', 'gasolina', 'posto', 'combust', 'passagem', 'voo', 'latam', 'gol', 'azul'] },
  { name: 'Alimentação', keywords: ['ifood', 'rappi', 'restaurante', 'mercado', 'supermerc', 'padaria', 'lanche', 'food', 'café', 'cafe', 'bar ', 'pizza', 'burger'] },
  { name: 'Moradia', keywords: ['aluguel', 'condominio', 'condomínio', 'luz', 'agua', 'água', 'energia', 'internet', 'vivo', 'claro', 'tim ', 'gás', 'gas '] },
  { name: 'Lazer', keywords: ['cinema', 'netflix', 'spotify', 'steam', 'show', 'ingresso', 'disney', 'hbo', 'prime'] },
  { name: 'Salário', keywords: ['salario', 'salário', 'salary', 'provento', 'pagamento recebido'] }
]

/** Match a transaction description to a seed category id (by name), or null. */
export function matchCategoryId(
  description: string,
  categories: { id: number; name: string }[]
): number | null {
  const d = description.toLowerCase()
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((k) => d.includes(k))) {
      const cat = categories.find((c) => c.name.toLowerCase() === rule.name.toLowerCase())
      if (cat) return cat.id
    }
  }
  return null
}

/** Parse a bank-export CSV into rows. Best-effort: auto-detects delimiter and common headers. */
export function parseBankCsv(text: string): ParsedCsvRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  if (lines.length < 2) return []
  const delim = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ','

  const split = (line: string): string[] =>
    line.split(delim).map((c) => c.trim().replace(/^"|"$/g, ''))

  const header = split(lines[0]).map((h) => h.toLowerCase())
  const findCol = (...keys: string[]): number =>
    header.findIndex((h) => keys.some((k) => h.includes(k)))

  const dateCol = findCol('data', 'date')
  const amountCol = findCol('valor', 'amount', 'value', 'montante')
  const descCol = findCol('desc', 'title', 'histór', 'lança', 'estabelecimento', 'merchant', 'payee', 'reference')
  const currencyCol = findCol('currency', 'moeda', 'ccy')

  if (dateCol < 0 || amountCol < 0) return []
  // Fatura de cartão (ex.: Nubank "date,title,amount"): compra vem POSITIVA e pagamento/estorno negativo —
  // o contrário de extrato de conta (saída negativa).
  const isCard = header.some((h) => h === 'title') && header.some((h) => h === 'amount')

  const rows: ParsedCsvRow[] = []
  for (let i = 1; i < lines.length; i++) {
    const cols = split(lines[i])
    if (cols.length <= Math.max(dateCol, amountCol)) continue
    const raw = cols[amountCol]
    // normalize "1.234,56" (BR) and "1,234.56"/"1234.56"
    let normalized = raw.replace(/[^\d.,-]/g, '')
    if (normalized.includes(',') && normalized.includes('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.')
    } else if (normalized.includes(',')) {
      normalized = normalized.replace(',', '.')
    }
    const value = parseFloat(normalized)
    if (isNaN(value)) continue
    const currency = currencyCol >= 0 ? cols[currencyCol].toUpperCase().slice(0, 3) : undefined
    rows.push({
      date: normalizeDate(cols[dateCol]),
      description: descCol >= 0 ? cols[descCol] : '',
      amount: Math.abs(value),
      type: (isCard ? value > 0 : value < 0) ? 'expense' : 'income',
      card: isCard || undefined,
      currency: currency && /^[A-Z]{3}$/.test(currency) ? currency : undefined
    })
  }
  return rows
}

/** Accepts DD/MM/YYYY or YYYY-MM-DD → returns YYYY-MM-DD. */
function normalizeDate(s: string): string {
  const br = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/)
  if (br) return `${br[3]}-${br[2]}-${br[1]}`
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  return s
}

/** Serialize transactions to CSV text. */
export function transactionsToCsv(txs: Transaction[], categoryName: (id: number | null) => string): string {
  const header = 'date;type;category;description;amount;currency'
  const lines = txs.map((t) =>
    [t.date, t.type, categoryName(t.categoryId), (t.description ?? '').replace(/;/g, ','), t.amount, t.currency].join(';')
  )
  return [header, ...lines].join('\n')
}
