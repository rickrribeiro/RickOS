import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoEnt, type EntAtualizado } from '../../../shared/entretenimentoContrato'
import { clienteDe } from '../../api/contratos'
import { subscribe } from '../../api/transport'

/** `window.api.ent`: cliente derivado do contrato `shared/entretenimentoContrato.ts` (canais `ent:*`). */
export type EntApi = ClienteDe<typeof contratoEnt.canais>

export type EntWindowApi = EntApi & {
  onUpdated: (cb: (p: EntAtualizado) => void) => () => void
}

/** `window.api.ent`: canais `ent:<método>` + evento `ent:updated` (registrado pelo manifesto do front). */
export function criarEntApi(): EntWindowApi {
  return { ...clienteDe(contratoEnt), onUpdated: (cb) => subscribe('ent:updated', (p) => cb(p as EntAtualizado)) }
}

/** URL de uma capa local (mesma origem no desktop e na web). */
export const urlDaCapa = (nome: string | null | undefined): string | null => (nome ? `/api/ent/capa/${encodeURIComponent(nome)}` : null)
