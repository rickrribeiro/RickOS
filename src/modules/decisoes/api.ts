import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoDecisoes } from '../../../shared/decisoes/contrato'
import { clienteDe } from '../../api/contratos'
import { subscribe } from '../../api/transport'

/** `window.api.decisoes`: canais `decisoes:*` + evento SSE `decisoes:update` (sessões, decisões, resultados). */
export type DecisoesApi = ClienteDe<typeof contratoDecisoes.canais> & {
  onUpdate: (cb: () => void) => () => void
}

export function criarDecisoesApi(): DecisoesApi {
  return { ...clienteDe(contratoDecisoes), onUpdate: (cb) => subscribe('decisoes:update', () => cb()) }
}
