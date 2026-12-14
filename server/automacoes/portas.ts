/**
 * Portas do módulo `automacoes`: o que os motores (regras e agentes agendados) precisam de outros domínios, que
 * ainda não têm API pública no servidor. Quem compõe o servidor (hoje o legado `server/rpc.ts`) as liga uma vez, no
 * boot, com `configurarAutomacoes`; o módulo não importa hubs. Motor sem portas ligadas falha alto, não some calado.
 * Quando tarefas, estudos, projetos, finanças e o Inbox tiverem `publico.ts`, cada porta vira um import direto.
 */

export interface TarefaDoDia {
  tagIsProductive: number | null
  endTime: string | null
}
export interface BranchEscaneada {
  status: string
  idleDays?: number | null
  repoName: string
}
export interface Orcamento {
  categoryId: number | null
  amount: number
}
export interface TransacaoDoMes {
  type: string
  categoryId: number | null
  amount: number
  /** Conta nos totais (regras de transferência/estorno de Finanças, aplicadas por quem fornece). */
  contaNosTotais: boolean
}

export interface PortasDasAutomacoes {
  /** Tarefas do time tracker que começam no intervalo [inicio, fim) (ISO). */
  tarefas(inicioIso: string, fimIso: string): Promise<TarefaDoDia[]>
  /** Quantos flashcards estão vencidos neste instante. */
  flashcardsVencidos(agoraIso: string): Promise<number>
  /** Branches locais com status e dias parada (varredura em cache, até 30 min). */
  branches(): Promise<BranchEscaneada[]>
  orcamentos(mes: string): Promise<Orcamento[]>
  transacoes(mes: string): Promise<TransacaoDoMes[]>
  nomeDaCategoria(id: number): Promise<string | null>
  /** Cria um item no Inbox (tabela de outro módulo: só pela porta). */
  criarNoInbox(titulo: string, corpo: string, origem: 'agent' | 'rule', prioridade: number): Promise<void>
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
