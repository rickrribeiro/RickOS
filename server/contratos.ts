import { nomeDoCanal, validarArgs, type Canais, type Contrato, type ImplementacaoDe } from '../shared/contratos/rpc'
import { tt } from './i18n'

/**
 * Registro de contratos públicos no servidor (Fase 3, entrega 3.4; docs/arquitetura/contratos.md). Adaptador sobre
 * o mesmo `handle(canal, fn)` dos canais legados: um canal de contrato chega ao handler com os argumentos já
 * validados (aridade, tipos e tamanhos da definição); argumento inválido é recusado antes de tocar no domínio.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Handle = (channel: string, fn: (event: unknown, ...args: any[]) => unknown) => void

export class ErroDeContrato extends Error {}

const registrados = new Map<string, Contrato<string, Canais>>()

export function registrarContrato<NS extends string, C extends Canais>(handle: Handle, contrato: Contrato<NS, C>, impl: ImplementacaoDe<C>): void {
  if (registrados.has(contrato.ns) && registrados.get(contrato.ns) !== contrato) throw new Error(`contrato ${contrato.ns} registrado duas vezes`)
  registrados.set(contrato.ns, contrato as unknown as Contrato<string, Canais>)
  for (const nome of Object.keys(contrato.canais)) {
    const d = contrato.canais[nome]
    const fn = impl[nome] as (...a: unknown[]) => unknown
    if (typeof fn !== 'function') throw new Error(`${contrato.ns}:${nome} sem implementação`)
    const canal = nomeDoCanal(contrato.ns, nome)
    handle(canal, (_e, ...args: unknown[]) => {
      const r = validarArgs(d, args)
      if (!r.ok) throw new ErroDeContrato(tt('rpc.argumentoInvalido', { channel: canal, erro: r.erro }))
      return fn(...r.args)
    })
  }
}

/** Contratos registrados neste processo (para os testes de arquitetura e a visibilidade). */
export function contratosRegistrados(): Contrato<string, Canais>[] {
  return [...registrados.values()]
}

/** Canal de contrato que só aceita chamadas deste computador (`visibilidade: 'local'`). */
export function canalSoLocal(canal: string): boolean {
  const i = canal.indexOf(':')
  const c = registrados.get(canal.slice(0, i))
  return c?.canais[canal.slice(i + 1)]?.visibilidade === 'local'
}
