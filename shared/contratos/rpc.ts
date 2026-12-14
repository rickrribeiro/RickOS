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
 * O que cada campo é de fato (verificado × declarativo × reservado): `CLASSIFICACAO_DOS_METADADOS`, abaixo.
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
  /** Número finito (inteiro ou não). */
  numero: (): Validador<number> => ({ descricao: 'numero', validar: (x) => (typeof x === 'number' && Number.isFinite(x) ? ok(x) : falha('número esperado')) }),
  /** Inteiro seguro, opcionalmente dentro de [min, max] (flags 0/1 do legado: `v.inteiro(0, 1)`). */
  inteiro: (min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER): Validador<number> => ({
    descricao: `inteiro[${min === Number.MIN_SAFE_INTEGER ? '' : min}..${max === Number.MAX_SAFE_INTEGER ? '' : max}]`,
    validar: (x) => (Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= max ? ok(x as number) : falha('inteiro fora da faixa'))
  }),
  /** Um dos valores numéricos literais (enumeração numérica: `v.umNumero([0, 1, 2, 3] as const)`). */
  umNumero: <const L extends readonly number[]>(valores: L): Validador<L[number]> => ({
    descricao: valores.join('|'),
    validar: (x) => (typeof x === 'number' && valores.includes(x) ? ok(x as L[number]) : falha(`esperado um de: ${valores.join(', ')}`))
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
  /**
   * Objeto com campos validados um a um: `obrigatorios` têm de estar presentes (não `undefined`/`null`, salvo se o
   * validador do campo aceitar, como `v.anulavel`); `opcionais` são validados só quando presentes. Chaves fora das
   * duas listas passam sem mudança (clientes antigos mandam campos a mais; o domínio decide o que usar). O erro diz o
   * campo e a regra, nunca o valor.
   */
  objetoCom: <O extends Record<string, Validador<unknown>>, P extends Record<string, Validador<unknown>> = Record<never, never>>(
    obrigatorios: O,
    opcionais?: P
  ): Validador<{ [K in keyof O]: O[K] extends Validador<infer T> ? T : never } & { [K in keyof P]?: P[K] extends Validador<infer T> ? T : never }> => ({
    descricao: `objeto{${[...Object.keys(obrigatorios), ...Object.keys(opcionais ?? {}).map((k) => `${k}?`)].join(', ')}}`,
    validar: (x) => {
      if (!ehObjeto(x)) return falha('objeto esperado')
      const out: Record<string, unknown> = { ...x }
      for (const [k, val] of Object.entries(obrigatorios)) {
        const r = val.validar(x[k])
        if (!r.ok) return falha(`campo ${k}: ${r.erro}`)
        out[k] = r.valor
      }
      for (const [k, val] of Object.entries(opcionais ?? {})) {
        if (x[k] === undefined) continue
        const r = (val.opcional ? val : v.opcional(val)).validar(x[k])
        if (!r.ok) return falha(`campo ${k}: ${r.erro}`)
        if (r.valor === undefined) delete out[k]
        else out[k] = r.valor
      }
      return ok(out as never)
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
  /**
   * Aceita `null` (e `undefined`, que o transporte troca por null) e devolve `null`; o resto passa pelo `base`. Ao
   * contrário de `opcional`, a posição continua obrigatória: serve para o `null` explícito no meio dos argumentos
   * (ex.: `refId` de uma meta livre) e entrega `null` ao domínio, que o grava como NULL.
   */
  anulavel: <T>(base: Validador<T>): Validador<T | null> => ({
    descricao: `${base.descricao}|null`,
    validar: (x) => (x === undefined || x === null ? ok(null) : base.validar(x))
  }),
  /**
   * Opcional E anulável, com três estados (o transporte preserva `undefined`): ausente = `undefined` (o domínio
   * mantém o valor), `null` = `null` (o domínio limpa), o resto passa pelo `base`. Para canais legados em que omitir
   * e mandar null significam coisas diferentes (ex.: recorrência de uma tarefa ao editar).
   */
  manterOuLimpar: <T>(base: Validador<T>): Validador<T | null | undefined> => ({
    descricao: `${base.descricao}|null?`,
    opcional: true,
    validar: (x) => (x === undefined ? ok(undefined) : x === null ? ok(null) : base.validar(x))
  }),
  /** Id de pedido para idempotência (`umaVez`): opcional; formato inválido é ignorado pelo domínio, não recusado. */
  reqId: (): Validador<string | undefined> => ({ descricao: 'reqId?', opcional: true, validar: (x) => (typeof x === 'string' || x === undefined || x === null ? ok((x ?? undefined) as string | undefined) : falha('reqId inválido')) })
}

/** Só leitura × escreve/age. */
export type TipoDeCanal = 'consulta' | 'comando'

/** `remota`: qualquer cliente autenticado (desktop, web, celular). `local`: só deste computador (como CANAIS_SO_LOCAIS). */
export type Visibilidade = 'remota' | 'local'

/**
 * Efeitos colaterais declarados. `ia` e `rede` saem do computador; `arquivo` grava fora do banco (capas, backups);
 * `processo` roda um programa local que muda estado fora do banco (git fetch/prune/branch, gh, abrir o editor, CLI).
 * Ler com um programa sem mudar nada (git log/status) não é efeito: o canal continua consulta.
 */
export type Efeito = 'banco' | 'arquivo' | 'rede' | 'ia' | 'processo'

/**
 * Origem do conteúdo que o canal DEVOLVE. `proprio`: digitado ou aprovado pelo usuário, ou calculado localmente.
 * `externo`: veio de fora sem revisão do usuário (web, resposta de IA, mensagem de terceiros, arquivo importado,
 * erro de provedor) e é **não confiável**: um agente que o ler trata como dado, nunca como instrução.
 */
export type OrigemDoConteudo = 'proprio' | 'externo'

/**
 * Metadados para agentes e revisores. Não são permissão nem sandbox. `aprovacaoHumana` diz que um agente NÃO deve
 * chamar o canal sem o usuário confirmar a ação específica; quem garante isso é quem expõe o canal (ainda ninguém).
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
  /** Conteúdo devolvido de origem externa / não confiável? Ver `OrigemDoConteudo`. */
  conteudo: OrigemDoConteudo
}

/**
 * O que cada campo do contrato é DE FATO. O `tsc` exige uma entrada por campo (campo novo precisa ser classificado).
 *  - `verificado`: imposto ou testado; `como` diz onde. É o único tipo em que se pode confiar como garantia.
 *  - `declarativo`: descrição para revisores e agentes; no máximo a COERÊNCIA entre declarações é checada na
 *    definição (`definirContrato`), nunca o comportamento real. Não é mecanismo de segurança.
 *  - `reservado`: para consumidores futuros (o Jarvis/orquestrador que exporá canais como ferramentas); hoje
 *    nada o lê. Não remover por falta de consumidor; não apresentar como efetivo.
 */
export type ClasseDeMetadado = 'verificado' | 'declarativo' | 'reservado'
export const CLASSIFICACAO_DOS_METADADOS: Record<Exclude<keyof DefinicaoDeCanal<[], unknown>, 'agente'> | `agente.${keyof MetaAgente}`, { classe: ClasseDeMetadado; como: string }> = {
  tipo: { classe: 'verificado', como: "consulta não grava: teste 'consultas não gravam' de cada módulo, sobre banco com dados" },
  args: { classe: 'verificado', como: 'validados na fronteira por registrarContrato (HTTP 400), antes do handler' },
  retorno: { classe: 'verificado', como: 'só tipo: o tsc confere a implementação (ImplementacaoDe) e o cliente (ClienteDe)' },
  visibilidade: { classe: 'verificado', como: "'local' é imposto pelo servidor (server/index.ts, canalSoLocal: 403 fora deste computador, mesmo autenticado); usado pelos canais de Projetos com efeito no host (Fase 6A.3)" },
  descricao: { classe: 'declarativo', como: '-' },
  'agente.efeitos': { classe: 'declarativo', como: 'coerência na definição: consulta sem efeitos, comando com efeitos, ia exige aprovacaoHumana' },
  'agente.reversivel': { classe: 'declarativo', como: '-' },
  'agente.sensibilidade': { classe: 'declarativo', como: '-' },
  'agente.aprovacaoHumana': { classe: 'reservado', como: 'nenhum canal é exposto a agente; quem expuser tem de impor' },
  'agente.duracaoTipicaMs': { classe: 'reservado', como: '-' },
  'agente.conteudo': { classe: 'reservado', como: "quem expuser o canal a uma IA marca a saída 'externo' como não confiável" }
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
