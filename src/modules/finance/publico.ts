import { useFinanceStore } from './store/financeStore'

/**
 * API pública de Finanças no front: formatação de valores, o desfecho de uma sincronização Pluggy (Configurações),
 * as transações para o resumo da Home e o câmbio (Configurações). Regras e lançamentos ficam na página do módulo.
 */
export { formatMoney, sumByCurrency } from './util'
export { finishPluggySync } from './pluggySync'

type Estado = ReturnType<typeof useFinanceStore.getState>

export function useTransacoes(): { transactions: Estado['transactions']; refresh: Estado['refresh'] } {
  const transactions = useFinanceStore((s) => s.transactions)
  const refresh = useFinanceStore((s) => s.refresh)
  return { transactions, refresh }
}

export function useCambio(): { base: Estado['base']; rates: Estado['rates']; refresh: Estado['refresh']; saveFxConfig: Estado['saveFxConfig'] } {
  const base = useFinanceStore((s) => s.base)
  const rates = useFinanceStore((s) => s.rates)
  const refresh = useFinanceStore((s) => s.refresh)
  const saveFxConfig = useFinanceStore((s) => s.saveFxConfig)
  return { base, rates, refresh, saveFxConfig }
}
