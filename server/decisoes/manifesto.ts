import { definirModuloServidor } from '../manifesto'
import { MIGRACAO_OBSERVACAO } from './migracoes'

/** Central de Decisões e observabilidade de agentes (Fase 6B; docs/decisoes/README.md). */
export const manifesto = definirModuloServidor({
  id: 'decisoes',
  migracoes: [MIGRACAO_OBSERVACAO]
})
