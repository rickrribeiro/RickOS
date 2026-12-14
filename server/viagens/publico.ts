import type { Conexao } from '../database/sql'

/**
 * API pública de Viagens (módulo `viagens`) para outros domínios.
 *
 * Quem guarda linhas que apontam para uma viagem (hoje: Passagens) depende de Viagens, nunca o contrário. Para a
 * exclusão de uma viagem limpar essas linhas na MESMA transação sem Viagens importar o dependente, o dependente se
 * registra aqui ao ser ligado (Passagens: `ligarPassagensAsViagens`, chamado ao registrar os canais dela).
 */
export type LimpezaDeViagem = (c: Conexao, tripId: number) => void

const limpezas = new Set<LimpezaDeViagem>()

/** Registra o que roda dentro da transação de `deleteTrip`, antes de apagar a viagem. Idempotente. */
export function aoApagarViagem(fn: LimpezaDeViagem): void {
  limpezas.add(fn)
}

/** Uso interno de Viagens (`deleteTrip`). */
export function limparDependentesDaViagemNaTransacao(c: Conexao, tripId: number): void {
  for (const fn of limpezas) fn(c, tripId)
}
