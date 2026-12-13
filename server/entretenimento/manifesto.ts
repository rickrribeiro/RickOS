import { contratoEnt } from '../../shared/entretenimentoContrato'
import { definirModuloServidor } from '../manifesto'
import { registerEntretenimentoRpc } from './rpc'

/** Entretenimento no servidor: contrato `ent:*`. Sem jobs (o Radar só roda por clique). */
export const manifesto = definirModuloServidor({
  id: 'entretenimento',
  contratos: [contratoEnt],
  registrarRpc: registerEntretenimentoRpc
})
