/**
 * Portas do módulo `automacoes`: o que os motores (regras e agentes agendados) precisam de outros domínios, que
 * ainda não têm API pública no servidor. Quem compõe o servidor (hoje o legado `server/rpc.ts`) as liga uma vez, no
 * boot, com `configurarAutomacoes`; o módulo não importa hubs. Motor sem portas ligadas falha alto, não some calado.
 * Quando cada domínio tiver `publico.ts`, a porta dele vira um import direto (já são: o Inbox, em ./inbox.ts
 * por server/tarefas/publico.ts, a fila de revisão, por server/estudos/publico.ts, as tarefas do dia, por
 * server/timetracker/publico.ts, e orçamentos/transações/categorias, por server/financas/publico.ts).
 */

export interface BranchEscaneada {
  status: string
  idleDays?: number | null
  repoName: string
}

export interface PortasDasAutomacoes {
  /** Branches locais com status e dias parada (varredura em cache, até 30 min). */
  branches(): Promise<BranchEscaneada[]>
  /** Comando do Claude Code configurado pelo usuário (global). */
  comandoDoClaude(): Promise<string>
}

let portas: PortasDasAutomacoes | null = null

export function configurarAutomacoes(p: PortasDasAutomacoes): void {
  portas = p
}

export function portasDasAutomacoes(): PortasDasAutomacoes {
  if (!portas) throw new Error('[rickOS] automações: portas não configuradas (configurarAutomacoes no boot do servidor)')
  return portas
}
