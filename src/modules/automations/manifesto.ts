import { definirModuloFront } from '../../modulos/tipos'
import { criarJobsApi, criarRulesApi } from './api'

/** Automações no front: página `automations` (fim do grupo Organização), `window.api.rules` e `window.api.jobs`. */
export const manifesto = definirModuloFront({
  id: 'automacoes',
  paginas: [{ id: 'automations', carregar: () => import('./pages/AutomationsPage').then((m) => m.AutomationsPage) }],
  navegacao: [{ grupo: 'Organização', pagina: 'automations', labelKey: 'nav.page.automations', icon: 'automations' }],
  traducoes: [{ arquivo: 'automations', prefixo: 'automations.' }],
  icones: ['automations'],
  apis: [
    { nome: 'rules', criar: criarRulesApi },
    { nome: 'jobs', criar: criarJobsApi }
  ]
})
