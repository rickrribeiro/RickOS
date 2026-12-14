import { cachedScan } from '../services/gitscan'

/**
 * API pública de Projetos para outros módulos do servidor (ADR-A02). Só leitura do painel de git; o resto é dos canais
 * de shared/projetosContrato.ts.
 */

/** Branch local como as regras de automação a veem (sem caminhos nem mensagens de commit). */
export interface BranchEscaneada {
  status: string
  idleDays?: number | null
  repoName: string
}

/**
 * Branches dos repositórios conhecidos com status e dias parada, da varredura em cache (até `maxIdadeMs`; mais velha
 * que isso, varre de novo: git local e PRs pelo gh).
 */
export async function branchesEscaneadas(maxIdadeMs = 30 * 60 * 1000): Promise<BranchEscaneada[]> {
  return (await cachedScan(maxIdadeMs)).branches.map((b) => ({ status: b.status, idleDays: b.idleDays, repoName: b.repoName }))
}
