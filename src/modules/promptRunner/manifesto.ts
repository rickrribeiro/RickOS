import { definirModuloFront } from '../../modulos/tipos'

/**
 * Prompt Runner no front (módulo `promptRunner`; servidor em server/aiconv/): página `ai-runner` no grupo IA, entre
 * os agentes e o histórico do módulo `agentes` (os manifestos encaixam em ordem alfabética: `agentes` antes, então
 * a âncora `ai-agents` já existe). `window.api.aiConv` ainda é do hub (canais `conv:*` sem contrato tipado); as
 * traduções (`locales/<idioma>/ai.ts`) são compartilhadas com `agentes`.
 */
export const manifesto = definirModuloFront({
  id: 'promptRunner',
  paginas: [{ id: 'ai-runner', carregar: () => import('./pages/PromptRunnerPage').then((m) => m.PromptRunnerPage) }],
  navegacao: [{ grupo: 'IA', pagina: 'ai-runner', labelKey: 'nav.page.ai-runner', icon: 'runner', depoisDe: 'ai-agents' }]
})
