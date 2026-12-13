import { contratoEnt } from '../../shared/entretenimentoContrato'
import { definirModuloServidor } from '../manifesto'
import { registerEntretenimentoRpc } from './rpc'
import { rotasEntretenimento } from './rotas'

/** Entretenimento no servidor: contrato `ent:*` e a rota das capas. Sem jobs (o Radar só roda por clique). */
export const manifesto = definirModuloServidor({
  id: 'entretenimento',
  contratos: [contratoEnt],
  registrarRpc: registerEntretenimentoRpc,
  rotas: rotasEntretenimento,
  // Mudança de schema das tabelas ent_* entra aqui (docs/operacao/migracoes-por-modulo.md); as tabelas existentes
  // continuam em server/database/schema.ts. Lista vazia não ativa nada (nem registro, nem nível).
  migracoes: []
})
