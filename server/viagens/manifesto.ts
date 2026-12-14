import { contratoTripDocs, contratoTrips } from '../../shared/viagensContrato'
import { definirModuloServidor } from '../manifesto'
import { registerViagensRpc } from './rpc'

/** Viagens no servidor: contratos `trips` e `tripDocs`. Hospedagens (`stays:*`) seguem no adaptador legado (server/rpc.ts). */
export const manifesto = definirModuloServidor({
  id: 'viagens',
  contratos: [contratoTrips, contratoTripDocs],
  registrarRpc: registerViagensRpc,
  apiPublica: 'server/viagens/publico.ts',
  migracoes: []
})
