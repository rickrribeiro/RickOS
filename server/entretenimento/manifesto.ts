import { contratoEnt } from '../../shared/entretenimentoContrato'
import { definirModuloServidor } from '../manifesto'
import { registerEntretenimentoRpc } from './rpc'
import { rotasEntretenimento } from './rotas'

/** Entretenimento no servidor: contrato `ent:*` e a rota das capas. Sem jobs (o Radar só roda por clique). */
export const manifesto = definirModuloServidor({
  id: 'entretenimento',
  contratos: [contratoEnt],
  registrarRpc: registerEntretenimentoRpc,
  rotas: rotasEntretenimento
})
