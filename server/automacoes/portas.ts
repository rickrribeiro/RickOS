import { comandoGlobalDoClaude } from '../ia/comando'
import { branchesEscaneadas, type BranchEscaneada } from '../projetos/publico'

/**
 * Fontes de outros domínios que os motores (regras e agentes agendados) leem, por parâmetro: os jobs do manifesto
 * usam `PORTAS_PADRAO` (APIs públicas de Projetos e da plataforma de IA, importadas direto); os testes passam fontes
 * falsas. Até a Fase 5b eram ligadas no boot pelo hub `server/rpc.ts` (`configurarAutomacoes`); o resto já era
 * import direto (Inbox por server/tarefas/publico.ts, fila de revisão por server/estudos/publico.ts, tarefas do dia
 * por server/timetracker/publico.ts, orçamentos/transações/categorias por server/financas/publico.ts).
 */
export type { BranchEscaneada }

export interface PortasDasAutomacoes {
  /** Branches locais com status e dias parada (varredura em cache, até 30 min). */
  branches(): Promise<BranchEscaneada[]>
  /** Comando do Claude Code configurado pelo usuário (global). */
  comandoDoClaude(): Promise<string>
}

export const PORTAS_PADRAO: PortasDasAutomacoes = {
  branches: () => branchesEscaneadas(30 * 60 * 1000),
  comandoDoClaude: () => comandoGlobalDoClaude()
}
