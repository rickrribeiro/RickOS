import type { ClienteDe } from '../../../shared/contratos/rpc'
import type { contratoEnt, EntAtualizado } from '../../../shared/entretenimentoContrato'

/** `window.api.ent`: cliente derivado do contrato `shared/entretenimentoContrato.ts` (canais `ent:*`). */
export type EntApi = ClienteDe<typeof contratoEnt.canais>

export type EntWindowApi = EntApi & {
  onUpdated: (cb: (p: EntAtualizado) => void) => () => void
}

/** URL de uma capa local (mesma origem no desktop e na web). */
export const urlDaCapa = (nome: string | null | undefined): string | null => (nome ? `/api/ent/capa/${encodeURIComponent(nome)}` : null)
