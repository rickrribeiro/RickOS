import { definirModuloFront } from '../../modulos/tipos'
import { criarContactsApi } from './api'

/** Mensagens no front: por enquanto só `window.api.contacts` (CRM); `chats` segue no createApi legado. */
export const manifesto = definirModuloFront({
  id: 'mensagens',
  paginas: [],
  apis: [{ nome: 'contacts', criar: criarContactsApi }]
})
