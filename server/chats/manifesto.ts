import { contratoContacts } from '../../shared/contatosContrato'
import { definirModuloServidor } from '../manifesto'
import { registerContatosRpc } from './contatosRpc'

/**
 * Mensagens no servidor: por enquanto só o contrato `contacts` (CRM). A Central de Mensagens (`chats:*`) segue no
 * adaptador legado (registerChatRpc em server/rpc.ts).
 */
export const manifesto = definirModuloServidor({
  id: 'mensagens',
  contratos: [contratoContacts],
  registrarRpc: registerContatosRpc,
  migracoes: []
})
