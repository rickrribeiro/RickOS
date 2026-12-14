import type { Conexao } from '../database/sql'
import { aoApagarViagem } from '../viagens/publico'

/**
 * API pública de Passagens (módulo `passagens`) para outros domínios e para a composição do servidor.
 */

/**
 * Viagem `tripId` está sendo apagada, dentro da transação de `deleteTrip`: monitores perdem o vínculo (FK `SET NULL`)
 * e os alertas antigos dessa viagem saem (FK `CASCADE`). Explícito para dar o mesmo resultado com as FKs ligadas ou
 * desligadas (política em docs/banco-integridade-e-operacao.md).
 */
export function desvincularViagemNaTransacao(c: Conexao, tripId: number): void {
  c.run('UPDATE flight_monitors SET tripId = NULL WHERE tripId = ?', [tripId])
  c.run('DELETE FROM flight_watches WHERE tripId = ?', [tripId])
}

/** Liga a limpeza acima à exclusão de viagens (Passagens depende de Viagens, não o contrário). Idempotente. */
export function ligarPassagensAsViagens(): void {
  aoApagarViagem(desvincularViagemNaTransacao)
}
