import { nomeDoCanal, type Canais, type ClienteDe, type Contrato } from '../../shared/contratos/rpc'
import { invoke } from './transport'

/** Cliente tipado de um contrato público: um método por canal, derivado do contrato (sem lista de métodos à mão). */
export function clienteDe<C extends Canais>(contrato: Contrato<string, C>): ClienteDe<C> {
  const out: Record<string, (...args: unknown[]) => Promise<unknown>> = {}
  for (const nome of Object.keys(contrato.canais)) out[nome] = (...args: unknown[]) => invoke(nomeDoCanal(contrato.ns, nome), ...args)
  return out as ClienteDe<C>
}
