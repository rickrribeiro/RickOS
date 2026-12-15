import type { Agent, PromptExecution, Skill } from '../../shared/agentes'
import { createExecution, getAgents, getSkills } from './repo'

export { desvincularAgentesDoProjetoNaTransacao } from './repo'

/**
 * API pública do módulo `agentes` para o resto do servidor (ADR-A02): o que outros módulos podem pedir ao catálogo
 * sem conhecer as tabelas. Só leitura do catálogo e o registro de uma execução no histórico.
 */

/** O agente (ou null) e as skills, na ordem pedida, que existem no catálogo; ids desconhecidos são ignorados. */
export async function agenteESkills(agentId: string | null | undefined, skillIds: readonly string[]): Promise<{ agente: Agent | null; skills: Skill[] }> {
  const agente = agentId ? (await getAgents()).find((a) => a.id === agentId) ?? null : null
  const todas = skillIds.length ? await getSkills() : []
  return { agente, skills: skillIds.map((id) => todas.find((x) => x.id === id)).filter((x): x is Skill => !!x) }
}

/** Registra uma execução no histórico (e soma o uso de cada skill citada). */
export function registrarExecucao(agentId: string | null, skillIds: string, userPrompt: string, finalPrompt: string, response: string | null): Promise<PromptExecution> {
  return createExecution(agentId, skillIds, userPrompt, finalPrompt, response)
}
