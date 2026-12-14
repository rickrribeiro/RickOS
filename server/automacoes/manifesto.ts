import { contratoJobs, contratoRules } from '../../shared/automacoesContrato'
import { definirModuloServidor } from '../manifesto'
import { registerAutomacoesRpc } from './rpc'

/** Automações: contratos `rules` e `jobs`. Os motores (regras, agentes agendados) ainda rodam em startScheduler. */
export const manifesto = definirModuloServidor({
  id: 'automacoes',
  contratos: [contratoRules, contratoJobs],
  registrarRpc: registerAutomacoesRpc,
  migracoes: []
})
