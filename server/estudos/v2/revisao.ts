import { all, read } from '../sql'
import * as repo from './repo'

/**
 * Revisão de unidade/fase (granularidade aprovada), SEM IA: contagem dos cartões de cada unidade
 * (pelo nó da unidade, onde a prática grava os cartões aprovados) para montar o escopo do SRS.
 * Não cria, não duplica nem reagenda cartões; não promove competência.
 */
export interface CartoesDaUnidade {
  unidadeUid: string
  nodeId: number
  /** Aprovados (entram no SRS). */
  ativos: number
  /** Sugeridos pela prática e ainda não aprovados (não entram no SRS). */
  sugeridos: number
  /** Ativos com alguma direção para revisar agora (vencida) — novos contam à parte. */
  vencidos: number
  novos: number
}

export async function cartoesPorUnidade(topicId: number, agora = new Date()): Promise<CartoesDaUnidade[]> {
  return read((db) => {
    repo.exigirTopicoV2(db, topicId)
    const iso = agora.toISOString()
    return all<CartoesDaUnidade>(
      db,
      `SELECT n.v2EntityUid AS unidadeUid, n.id AS nodeId,
              COALESCE(SUM(CASE WHEN c.status = 'active' THEN 1 ELSE 0 END), 0) AS ativos,
              COALESCE(SUM(CASE WHEN c.status = 'suggested' THEN 1 ELSE 0 END), 0) AS sugeridos,
              COALESCE(SUM(CASE WHEN c.status = 'active' AND EXISTS (SELECT 1 FROM study_card_states s WHERE s.cardId = c.id AND s.suspended = 0 AND s.lastReviewedAt IS NOT NULL AND (s.nextReviewAt IS NULL OR s.nextReviewAt <= ?)) THEN 1 ELSE 0 END), 0) AS vencidos,
              COALESCE(SUM(CASE WHEN c.status = 'active' AND NOT EXISTS (SELECT 1 FROM study_card_states s WHERE s.cardId = c.id AND s.lastReviewedAt IS NOT NULL) THEN 1 ELSE 0 END), 0) AS novos
         FROM study_nodes n
         LEFT JOIN study_flashcards c ON c.nodeId = n.id
        WHERE n.topicId = ? AND n.v2EntityUid IS NOT NULL AND COALESCE(n.v2Archived, 0) = 0
        GROUP BY n.id`,
      [iso, topicId]
    )
  })
}
