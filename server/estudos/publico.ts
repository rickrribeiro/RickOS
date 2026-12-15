import { getReviewQueue } from './repo'

/**
 * API pública de Estudos para outros módulos do servidor (ADR-A02).
 *
 * Fila de revisão: quantos itens estão vencidos (uma unidade por DIREÇÃO do cartão) na fila diária padrão, com os
 * mesmos filtros da página de revisão: só tópicos Ativos (e arquivados com "revisar quando arquivado") e o limite de
 * novos do dia. É o mesmo total que `study:due` devolve em lista.
 */
export async function contarRevisoesVencidas(agora: Date = new Date()): Promise<number> {
  return (await getReviewQueue({}, agora)).items.length
}
