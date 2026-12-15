import { contratoCalendar } from '../../shared/calendarioContrato'
import { definirModuloServidor } from '../manifesto'
import { registerCalendarioRpc } from './rpc'

/** Calendário no servidor: contrato `calendar`. A conexão e a sincronização do Google (`google:*`) seguem no adaptador legado. */
export const manifesto = definirModuloServidor({
  id: 'calendario',
  contratos: [contratoCalendar],
  registrarRpc: registerCalendarioRpc,
  apiPublica: 'server/calendario/publico.ts',
  migracoes: []
})
