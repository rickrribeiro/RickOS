import type { ArquivoExportado } from '../../shared/agentes'
import { contratoAgents, contratoExecutions, contratoSkills } from '../../shared/agentesContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as repo from './repo'

/** Canais `skills:*`, `agents:*` e `executions:*`, definidos em shared/agentesContrato.ts (argumentos já validados). */
export function registerAgentesRpc(handle: Handle): void {
  registrarContrato(handle, contratoSkills, {
    getAll: () => repo.getSkills(),
    create: (name, description, category, tags, content) => repo.createSkill(name, description, category, tags, content),
    update: (id, name, description, category, tags, content) => repo.updateSkill(id, name, description, category, tags, content),
    delete: (id) => repo.deleteSkill(id),
    toggleFavorite: (id) => repo.toggleSkillFavorite(id),
    exportFile: async (id): Promise<ArquivoExportado | null> => {
      const skill = (await repo.getSkills()).find((s) => s.id === id)
      if (!skill) return null
      return { name: `${skill.name}.skill.json`, mime: 'application/json', content: JSON.stringify(skill, null, 2) }
    },
    importData: async (obj) => {
      if (!obj || !obj.name) return null
      return repo.importSkill(obj as typeof obj & { name: string })
    }
  })
  registrarContrato(handle, contratoAgents, {
    getAll: () => repo.getAgents(),
    create: (name, description, role, systemPrompt, defaultSkillIds, tags, projectId) => repo.createAgent(name, description, role, systemPrompt, defaultSkillIds, tags, projectId),
    update: (id, name, description, role, systemPrompt, defaultSkillIds, tags, projectId) => repo.updateAgent(id, name, description, role, systemPrompt, defaultSkillIds, tags, projectId),
    delete: (id) => repo.deleteAgent(id),
    toggleFavorite: (id) => repo.toggleAgentFavorite(id),
    exportFile: async (id): Promise<ArquivoExportado | null> => {
      const agent = (await repo.getAgents()).find((a) => a.id === id)
      if (!agent) return null
      return { name: `${agent.name}.agent.json`, mime: 'application/json', content: JSON.stringify(agent, null, 2) }
    },
    importData: async (obj) => {
      if (!obj || !obj.name) return null
      return repo.importAgent(obj as typeof obj & { name: string })
    }
  })
  registrarContrato(handle, contratoExecutions, {
    getAll: () => repo.getExecutions(),
    create: (agentId, skillIds, userPrompt, finalPrompt, response) => repo.createExecution(agentId, skillIds, userPrompt, finalPrompt, response),
    delete: (id) => repo.deleteExecution(id)
  })
}
