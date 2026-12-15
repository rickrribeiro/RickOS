import { definirModuloFront } from '../../modulos/tipos'
import { criarEntApi } from './api'

/** Entretenimento no front: uma página (abas internas), item em Pessoal, `window.api.ent`. */
export const manifesto = definirModuloFront({
  id: 'entretenimento',
  paginas: [{ id: 'entretenimento', carregar: () => import('./pages/EntretenimentoPage').then((m) => m.EntretenimentoPage) }],
  navegacao: [{ grupo: 'Pessoal', pagina: 'entretenimento', labelKey: 'nav.page.entretenimento', icon: 'entertainment' }],
  traducoes: [{ arquivo: 'entretenimento', prefixo: 'ent.' }],
  icones: ['entertainment'],
  apis: [{ nome: 'ent', criar: criarEntApi }]
})
