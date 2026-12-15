import { countsInTotals } from '../../shared/finance'
import { getBudgets, getCategories, getTransactions } from './repo'

/**
 * API pública de Finanças para outros módulos do servidor (ADR-A02). Hoje: o que a regra "orçamento estourando"
 * (automações) lê. Só leitura; quem decide o que conta nos totais é Finanças (`countsInTotals`: fora ignoradas,
 * investimentos e transferências).
 */

export interface OrcamentoDoMes {
  categoryId: number | null
  amount: number
}

export interface TransacaoDoMes {
  type: string
  categoryId: number | null
  amount: number
  /** Conta nos totais (regras de transferência/estorno/ignorada de Finanças). */
  contaNosTotais: boolean
}

/** Orçamentos do mês (`YYYY-MM`). */
export async function orcamentosDoMes(mes: string): Promise<OrcamentoDoMes[]> {
  return (await getBudgets(mes)).map((b) => ({ categoryId: b.categoryId, amount: b.amount }))
}

/** Transações do mês (`YYYY-MM`), com o veredito de Finanças sobre entrar nos totais. */
export async function transacoesDoMes(mes: string): Promise<TransacaoDoMes[]> {
  return (await getTransactions(mes)).map((t) => ({ type: t.type, categoryId: t.categoryId, amount: t.amount, contaNosTotais: countsInTotals(t) }))
}

/** Nome da categoria, ou null se não existe. */
export async function nomeDaCategoria(id: number): Promise<string | null> {
  return (await getCategories()).find((c) => c.id === id)?.name ?? null
}
