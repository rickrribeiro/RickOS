import { definirModuloServidor } from '../manifesto'
import { JOB_PREVIAS } from './previas'

/**
 * Estudos no servidor: por enquanto só o job das prévias Git abandonadas (server/estudos/previas.ts). Os canais
 * `estudos:*` e `study:*` seguem no adaptador legado (registerEstudosRpc em server/rpc.ts).
 */
export const manifesto = definirModuloServidor({
  id: 'estudos',
  jobs: [JOB_PREVIAS],
  apiPublica: 'server/estudos/publico.ts',
  migracoes: []
})
