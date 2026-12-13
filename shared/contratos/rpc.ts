/**
 * Contrato público tipado de um módulo (Fase 3, entrega 3.4; docs/arquitetura/contratos.md).
 *
 * UMA fonte por canal: o objeto do contrato. Dele saem o nome do canal (`<ns>:<nome>`), os tipos dos argumentos
 * (inferidos dos validadores), o tipo de retorno, o tipo (consulta × comando), a validação em tempo de execução,
 * a visibilidade, o registro dos handlers no servidor (`server/contratos.ts`) e o cliente do front
 * (`src/api/contratos.ts`). Nada aqui importa servidor nem front: é TypeScript puro, usado pelos dois lados.
 *
 * Os metadados para agentes DESCREVEM o canal; não autorizam nada nem expõem o canal como ferramenta de IA.
 * Quem decide o que um agente pode chamar é o código que monta as ferramentas dele (hoje: nenhuma usa contratos).
 */

/** Valida um valor recebido pela rede e devolve-o tipado; erro = mensagem curta (sem o valor, que pode ser pessoal). */
export interface Validador<T> {
  readonly descricao: string
  readonly opcional?: boolean
  validar(v: unknown): { ok: true; valor: T } | { ok: false; erro: string }
}

const ok = <T>(valor: T) => ({ ok: true as const, valor })
const falha = (erro: string) => ({ ok: false as const, erro })
const ehObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Validadores mínimos (sem biblioteca: o projeto não tem nenhuma, e a validação de domínio já mora nos repositórios).
 * Checam a FORMA na fronteira da rede (tipo, inteiro positivo, tamanho, enum); as regras de negócio continuam no domínio.
 */
export const v = {
  /** Inteiro positivo (ids de linha). */
  id: (): Validador<number> => ({ descricao: 'id', validar: (x) => (Number.isSafeInteger(x) && (x as number) > 0 ? ok(x as number) : falha('id inválido')) }),
  texto: (max = 10_000): Validador<string> => ({
    descricao: `texto(≤${max})`,
    validar: (x) => (typeof x === 'string' && x.length <= max ? ok(x) : falha(typeof x === 'string' ? 'texto longo demais' : 'texto esperado'))
  }),
  booleano: (): Validador<boolean> => ({ descricao: 'booleano', validar: (x) => (typeof x === 'boolean' ? ok(x) : falha('booleano esperado')) }),
  /** Um dos valores literais. */
  um: <const L extends readonly string[]>(valores: L): Validador<L[number]> => ({
    descricao: valores.join('|'),
    validar: (x) => (typeof x === 'string' && valores.includes(x) ? ok(x as L[number]) : falha(`esperado um de: ${valores.join(', ')}`))
  }),
  /**
   * Objeto (não nulo, não lista) com o formato T. Só confere que é um objeto e, se dado, que as chaves conhecidas
   * têm o tipo primitivo certo: o formato fino é do domínio (que já valida cada campo e devolve erro traduzido).
   */
  objeto: <T>(campos?: Partial<Record<keyof T & string, 'string' | 'number' | 'boolean' | 'object'>>): Validador<T> => ({
    descricao: 'objeto',
    validar: (x) => {
      if (!ehObjeto(x)) return falha('objeto esperado')
      for (const [k, tipo] of Object.entries(campos ?? {})) {
        const valor = x[k]
        if (valor === undefined || valor === null) continue
        if (tipo === 'object' ? typeof valor !== 'object' : typeof valor !== tipo) return falha(`campo ${k}: ${tipo} esperado`)
      }
      return ok(x as T)
    }
  }),
  /** Lista de no máximo `max` itens, cada um validado. */
  lista: <T>(item: Validador<T>, max = 10_000): Validador<T[]> => ({
    descricao: `lista<${item.descricao}>`,
    validar: (x) => {
      if (!Array.isArray(x) || x.length > max) return falha('lista esperada')
      for (const i of x) {
        const r = item.validar(i)
        if (!r.ok) return r
      }
      return ok(x as T[])
    }
  }),
  /** Aceita `undefined` e `null` (o transporte converte undefined em null e o restaura; null chega dos clientes antigos). */
  opcional: <T>(base: Validador<T>): Validador<T | undefined> => ({
    descricao: `${base.descricao}?`,
    opcional: true,
    validar: (x) => (x === undefined || x === null ? ok(undefined) : base.validar(x))
  }),
  /** Id de pedido para idempotência (`umaVez`): opcional; formato inválido é ignorado pelo domínio, não recusado. */
  reqId: (): Validador<string | undefined> => ({ descricao: 'reqId?', opcional: true, validar: (x) => (typeof x === 'string' || x === undefined || x === null ? ok((x ?? undefined) as string | undefined) : falha('reqId inválido')) })
}

/** Só leitura × escreve/age. */
export type TipoDeCanal = 'consulta' | 'comando'

/** `remota`: qualquer cliente autenticado (desktop, web, celular). `local`: só deste computador (como CANAIS_SO_LOCAIS). */
export type Visibilidade = 'remota' | 'local'

/** Efeitos colaterais declarados. `ia` e `rede` saem do computador; `arquivo` grava fora do banco (capas, backups). */
export type Efeito = 'banco' | 'arquivo' | 'rede' | 'ia'

/**
 * Metadados para agentes e revisores. Descritivos: não são permissão nem sandbox. `aprovacaoHumana` diz que um
 * agente NÃO deve chamar o canal sem o usuário confirmar a ação específica; quem garante isso é quem expõe o canal.
 */
export interface MetaAgente {
  /** O que o canal lê ou devolve: `pessoal` = dados do usuário; `publico` = nada pessoal. */
  sensibilidade: 'pessoal' | 'publico'
  efeitos: readonly Efeito[]
  /** Desfaz? `sim`, `parcial` (há desfazer/backup), `nao`. Só comandos. */
  reversivel?: 'sim' | 'parcial' | 'nao'
  aprovacaoHumana: boolean
  /** Duração esperada; acima disso, o cliente deve mostrar progresso. Não interrompe nada. */
  duracaoTipicaMs: number
}

export interface DefinicaoDeCanal<V extends readonly Validador<unknown>[], R> {
  tipo: TipoDeCanal
  args: V
  /** Só tipo: `retorno<T>()`. */
  retorno: Retorno<R>
  visibilidade?: Visibilidade
  agente: MetaAgente
  descricao: string
}

declare const marcaRetorno: unique symbol
export interface Retorno<R> {
  readonly [marcaRetorno]?: R
}
export const retorno = <R>(): Retorno<R> => ({})

type Obrigatorios<V> = V extends readonly [...infer A, Validador<infer T>] ? [...Obrigatorios<A>, T] : []
/** Tupla de argumentos; posições finais opcionais (`v.opcional`, `v.reqId`) viram parâmetros opcionais. */
export type ArgsDe<V> = V extends readonly [...infer A, Validador<infer T>] ? (undefined extends T ? [...ArgsDe<A>, T?] : [...Obrigatorios<A>, T]) : []
export type RetornoDe<C> = C extends DefinicaoDeCanal<readonly Validador<unknown>[], infer R> ? R : never

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Canais = Record<string, DefinicaoDeCanal<any, any>>

export interface Contrato<NS extends string, C extends Canais> {
  ns: NS
  canais: C
}

export function canal<const V extends readonly Validador<unknown>[], R>(d: DefinicaoDeCanal<V, R>): DefinicaoDeCanal<V, R> {
  return d
}

export function definirContrato<const NS extends string, C extends Canais>(ns: NS, canais: C): Contrato<NS, C> {
  if (!/^[a-z][a-zA-Z]*$/.test(ns)) throw new Error(`namespace de contrato inválido: ${ns}`)
  for (const [nome, d] of Object.entries(canais)) {
    if (!/^[a-z][a-zA-Z0-9]*$/.test(nome)) throw new Error(`canal inválido: ${ns}:${nome}`)
    const obrigatorioDepoisDeOpcional = d.args.findIndex((a: Validador<unknown>, i: number) => !a.opcional && d.args.slice(0, i).some((b: Validador<unknown>) => b.opcional))
    if (obrigatorioDepoisDeOpcional >= 0) throw new Error(`${ns}:${nome}: argumento obrigatório depois de opcional`)
    if (d.tipo === 'consulta' && d.agente.efeitos.length) throw new Error(`${ns}:${nome}: consulta não declara efeitos`)
    if (d.tipo === 'comando' && !d.agente.efeitos.length) throw new Error(`${ns}:${nome}: comando sem efeitos declarados`)
    if (d.agente.efeitos.includes('ia') && !d.agente.aprovacaoHumana) throw new Error(`${ns}:${nome}: canal que chama IA exige aprovação humana`)
  }
  return { ns, canais }
}

/** Nome completo do canal no transporte. */
export const nomeDoCanal = (ns: string, nome: string): string => `${ns}:${nome}`

/** Métodos tipados do cliente: um por canal. */
export type ClienteDe<C extends Canais> = { [K in keyof C]: (...args: ArgsDe<C[K]['args']>) => Promise<RetornoDe<C[K]>> }

/** Implementação no servidor: uma função por canal, mesmos argumentos (já validados), mesmo retorno. */
export type ImplementacaoDe<C extends Canais> = { [K in keyof C]: (...args: ArgsDe<C[K]['args']>) => Promise<RetornoDe<C[K]>> | RetornoDe<C[K]> }

/** Valida a lista de argumentos recebida: aridade e cada posição. Erro diz posição e regra, nunca o valor. */
export function validarArgs(d: DefinicaoDeCanal<readonly Validador<unknown>[], unknown>, args: unknown[]): { ok: true; args: unknown[] } | { ok: false; erro: string } {
  if (args.length > d.args.length) return { ok: false, erro: `argumentos demais (${args.length} > ${d.args.length})` }
  const out: unknown[] = []
  for (let i = 0; i < d.args.length; i++) {
    const r = d.args[i].validar(args[i])
    if (!r.ok) return { ok: false, erro: `argumento ${i + 1}: ${r.erro}` }
    out.push(r.valor)
  }
  // tira undefined do fim: o handler recebe a mesma aridade que um chamador que omitiu os opcionais
  while (out.length && out[out.length - 1] === undefined) out.pop()
  return { ok: true, args: out }
}
