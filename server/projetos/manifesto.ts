import { CONTRATOS_DE_PROJETOS } from '../../shared/projetosContrato'
import { definirModuloServidor } from '../manifesto'
import { registerProjetosRpc } from './rpc'

/**
 * Projetos no servidor: contratos da Central de Projetos, marcos, ciclos, delegações, notas, issues do GitHub e do
 * painel de git (shared/projetosContrato.ts); API pública em publico.ts (branches para as automações). Os jobs do radar, da sincronização de issues e da recuperação de
 * delegações continuam no agendador de server/rpc.ts; sem migrações próprias (schema atual).
 */
export const manifesto = definirModuloServidor({
  id: 'projetos',
  contratos: [...CONTRATOS_DE_PROJETOS],
  registrarRpc: registerProjetosRpc,
  apiPublica: 'server/projetos/publico.ts',
  migracoes: []
})
