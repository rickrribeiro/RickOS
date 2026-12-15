import { contratoDecisoes } from '../../shared/decisoes/contrato'
import { definirModuloServidor } from '../manifesto'
import { MIGRACAO_DECISOES, MIGRACAO_OBSERVACAO, MIGRACAO_RESULTADOS } from './migracoes'
import { JOB_RETENCAO } from './retencao'
import { registerDecisoesRpc } from './rpc'

/** Central de Decisões e observabilidade de agentes (Fase 6B; docs/decisoes/README.md). */
export const manifesto = definirModuloServidor({
  id: 'decisoes',
  contratos: [contratoDecisoes],
  registrarRpc: registerDecisoesRpc,
  jobs: [JOB_RETENCAO],
  migracoes: [MIGRACAO_OBSERVACAO, MIGRACAO_DECISOES, MIGRACAO_RESULTADOS]
})
