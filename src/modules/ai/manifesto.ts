import { definirModuloFront } from '../../modulos/tipos'
import { criarAgentsApi, criarExecutionsApi, criarSkillsApi } from './agentesApi'

/** Catálogo de agentes e skills e histórico (módulo `agentes`): `window.api.skills`, `agents`, `executions`. */
export const manifesto = definirModuloFront({
  id: 'agentes',
  paginas: [],
  apis: [
    { nome: 'skills', criar: criarSkillsApi },
    { nome: 'agents', criar: criarAgentsApi },
    { nome: 'executions', criar: criarExecutionsApi }
  ]
})
