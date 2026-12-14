import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoContacts } from '../../../shared/contatosContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.contacts`: cliente derivado de shared/contatosContrato.ts. */
export type ContactsApi = ClienteDe<typeof contratoContacts.canais>
export const criarContactsApi = (): ContactsApi => clienteDe(contratoContacts)
