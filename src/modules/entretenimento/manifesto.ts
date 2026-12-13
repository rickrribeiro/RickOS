import { definirModuloFront } from '../../modulos/tipos'
import { EntretenimentoPage } from './pages/EntretenimentoPage'

/** Entretenimento no front: uma página (abas internas), item em Pessoal, `window.api.ent`. */
export const manifesto = definirModuloFront({
  id: 'entretenimento',
  paginas: [{ id: 'entretenimento', componente: EntretenimentoPage }],
  navegacao: [{ grupo: 'Pessoal', pagina: 'entretenimento', labelKey: 'nav.page.entretenimento', icon: 'entertainment' }],
  traducoes: { arquivo: 'entretenimento', prefixo: 'ent.' },
  icones: ['entertainment'],
  api: 'ent'
})
