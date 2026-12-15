import { contratoContacts } from '../../shared/contatosContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as contatos from './contatos'

/** Canais dos Contatos (CRM), definidos em shared/contatosContrato.ts (argumentos já validados na fronteira). */
export function registerContatosRpc(handle: Handle): void {
  registrarContrato(handle, contratoContacts, {
    getAll: () => contatos.getContacts(),
    create: (name, location, country, state, birthday, interests, context, nextFollowUp) => contatos.createContact(name, location, country, state, birthday, interests, context, nextFollowUp),
    update: (id, name, location, country, state, birthday, interests, context, lastContactAt, nextFollowUp) =>
      contatos.updateContact(id, name, location, country, state, birthday, interests, context, lastContactAt, nextFollowUp),
    log: (id) => contatos.logContact(id),
    delete: (id) => contatos.deleteContact(id)
  })
}
