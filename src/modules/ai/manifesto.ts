import { definirModuloFront } from '../../modulos/tipos'
import { criarAgentsApi, criarExecutionsApi, criarSkillsApi } from './agentesApi'

/**
 * Catálogo de agentes e skills e histórico (módulo `agentes`): páginas `ai-skills`, `ai-agents` e `ai-history`, nessa
 * ordem no grupo IA (o Prompt Runner, módulo `promptRunner`, entra depois de `ai-agents`); `window.api.skills`, `agents`, `executions`. As traduções
 * (`locales/<idioma>/ai.ts`) são compartilhadas com o Prompt Runner e por isso não são declaradas aqui.
 */
export const manifesto = definirModuloFront({
  id: 'agentes',
  paginas: [
    { id: 'ai-skills', carregar: () => import('./pages/SkillsPage').then((m) => m.SkillsPage) },
    { id: 'ai-agents', carregar: () => import('./pages/AgentsPage').then((m) => m.AgentsPage) },
    { id: 'ai-history', carregar: () => import('./pages/HistoryPage').then((m) => m.HistoryPage) }
  ],
  navegacao: [
    { grupo: 'IA', pagina: 'ai-skills', labelKey: 'nav.page.ai-skills', icon: 'skills' },
    { grupo: 'IA', pagina: 'ai-agents', labelKey: 'nav.page.ai-agents', icon: 'agents' },
    { grupo: 'IA', pagina: 'ai-history', labelKey: 'nav.page.ai-history', icon: 'history' }
  ],
  apis: [
    { nome: 'skills', criar: criarSkillsApi },
    { nome: 'agents', criar: criarAgentsApi },
    { nome: 'executions', criar: criarExecutionsApi }
  ]
})
