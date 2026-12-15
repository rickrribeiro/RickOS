import { definirModuloFront } from '../../modulos/tipos'
import { criarDecisoesApi } from './api'

/** Central de Decisões no front: uma página (quatro abas) no grupo IA, `window.api.decisoes`. */
export const manifesto = definirModuloFront({
  id: 'decisoes',
  paginas: [{ id: 'decisoes', carregar: () => import('./pages/DecisoesPage').then((m) => m.DecisoesPage) }],
  navegacao: [{ grupo: 'IA', pagina: 'decisoes', labelKey: 'nav.page.decisoes', icon: 'decisions', depoisDe: 'ai-history' }],
  traducoes: [{ arquivo: 'decisoes', prefixo: 'decisoes.' }],
  icones: ['decisions'],
  apis: [{ nome: 'decisoes', criar: criarDecisoesApi }]
})
