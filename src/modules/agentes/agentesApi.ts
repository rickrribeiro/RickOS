import type { Agent, Skill } from '../../../shared/agentes'
import { contratoAgents, contratoExecutions, contratoSkills } from '../../../shared/agentesContrato'
import type { ClienteDe } from '../../../shared/contratos/rpc'
import { clienteDe } from '../../api/contratos'
import { downloadText, pickJson } from '../../api/files'

/**
 * Clientes do módulo `agentes`, derivados de shared/agentesContrato.ts: `window.api.skills`, `agents` e
 * `executions`. `export`/`import` acrescentam o download e a escolha do arquivo (o servidor só devolve/recebe o
 * conteúdo); arquivo que não é um objeto JSON não é importado (null), como antes.
 */

const objetoJson = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)

async function baixar(f: Promise<{ name: string; mime: string; content: string } | null>): Promise<boolean> {
  const arquivo = await f
  if (!arquivo) return false
  downloadText(arquivo)
  return true
}

export type SkillsApi = ClienteDe<typeof contratoSkills.canais> & { export: (id: string) => Promise<boolean>; import: () => Promise<Skill | null> }
export type AgentsApi = ClienteDe<typeof contratoAgents.canais> & { export: (id: string) => Promise<boolean>; import: () => Promise<Agent | null> }
export type ExecutionsApi = ClienteDe<typeof contratoExecutions.canais>

export function criarSkillsApi(): SkillsApi {
  const c = clienteDe(contratoSkills)
  return {
    ...c,
    export: (id) => baixar(c.exportFile(id)),
    import: async () => {
      const obj = await pickJson<unknown>()
      return objetoJson(obj) ? c.importData(obj) : null
    }
  }
}

export function criarAgentsApi(): AgentsApi {
  const c = clienteDe(contratoAgents)
  return {
    ...c,
    export: (id) => baixar(c.exportFile(id)),
    import: async () => {
      const obj = await pickJson<unknown>()
      return objetoJson(obj) ? c.importData(obj) : null
    }
  }
}

export const criarExecutionsApi = (): ExecutionsApi => clienteDe(contratoExecutions)
