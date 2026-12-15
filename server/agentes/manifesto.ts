import { contratoAgents, contratoExecutions, contratoSkills } from '../../shared/agentesContrato'
import { definirModuloServidor } from '../manifesto'
import { registerAgentesRpc } from './rpc'

/** Catálogo de agentes e skills e histórico de execuções: contratos `skills`, `agents`, `executions`. Sem jobs. */
export const manifesto = definirModuloServidor({
  id: 'agentes',
  contratos: [contratoSkills, contratoAgents, contratoExecutions],
  registrarRpc: registerAgentesRpc,
  migracoes: [],
  apiPublica: 'server/agentes/publico.ts'
})
