/**
 * Detector de escritas em autocommit (fechamento da Fase 2b).
 *
 * No motor nativo cada `c.run` fora de `tx()` é um commit durável sozinho. Duas escritas assim na mesma unidade
 * de trabalho deixam de ser tudo-ou-nada: uma interrupção entre elas grava só a primeira. O detector conta essas
 * escritas por unidade e reage na SEGUNDA, antes de executá-la:
 *
 *   test          lança (a operação para antes da segunda escrita; o teste quebra)
 *   development   avisa no console (uma vez por par de comandos) e deixa seguir
 *   stable        desligado (custo zero; nada muda em produção)
 *
 * Unidade de trabalho:
 *   - um contexto aberto com `emUnidade(nome, fn)`: requisição RPC, tarefa do agendador, job. Vale através de
 *     awaits (AsyncLocalStorage), sem misturar requisições concorrentes;
 *   - fora de contexto: o trecho síncrono atual (até o próximo await). JavaScript não intercala nada dentro dele,
 *     então isso não mistura operações independentes.
 *
 * Exceção: `escritasIndependentes(motivo, fn)` para operações que são legitimamente separadas (manutenção
 * idempotente depois da escrita principal, desfecho de uma etapa de I/O). Restrita a quem a chama, justificada
 * pelo motivo, e cada uso tem teste. Uma escrita dentro de `tx()` nunca conta.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { ambienteDoProcesso } from '../ambiente'

export type ModoDetector = 'erro' | 'aviso' | 'desligado'

interface Unidade {
  nome: string
  primeira: string | null
  independente: string | null
}

const contexto = new AsyncLocalStorage<Unidade>()
let segmento: Unidade | null = null
let modoForcado: ModoDetector | null = null
const avisados = new Set<string>()

export class ErroDeAutocommit extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'ErroDeAutocommit'
  }
}

/** Regra do modo: Stable sempre desligado; fora dele RICKOS_DETECTOR_AUTOCOMMIT=erro|aviso|desligado; senão erro em teste, aviso em Development. */
export function modoPara(ambiente: string, pedido: string | undefined): ModoDetector {
  if (ambiente === 'stable') return 'desligado'
  if (pedido === 'erro' || pedido === 'aviso' || pedido === 'desligado') return pedido
  return ambiente === 'test' ? 'erro' : 'aviso'
}

/** Modo efetivo deste processo. */
export function modoDoDetector(): ModoDetector {
  if (modoForcado) return modoForcado
  try {
    return modoPara(ambienteDoProcesso(), process.env.RICKOS_DETECTOR_AUTOCOMMIT)
  } catch {
    return 'desligado'
  }
}

/** Só para testes do próprio detector. */
export function definirModoDoDetector(m: ModoDetector | null): void {
  modoForcado = m
}

/** Executa `fn` como uma unidade de trabalho (requisição, tarefa, job): suas escritas em autocommit são contadas juntas. */
export function emUnidade<T>(nome: string, fn: () => T): T {
  return contexto.run({ nome, primeira: null, independente: null }, fn)
}

/**
 * Exceção explícita: dentro de `fn`, cada escrita em autocommit é independente por decisão (o motivo vai na
 * mensagem do detector se algo der errado e serve de documentação). Não abre transação nem muda a persistência.
 */
export function escritasIndependentes<T>(motivo: string, fn: () => T): T {
  if (!motivo.trim()) throw new Error('[rickOS] escritasIndependentes() exige o motivo')
  const atual = contexto.getStore()
  return contexto.run({ nome: atual?.nome ?? 'trecho', primeira: null, independente: motivo }, fn)
}

const LEITURA = /^\s*(SELECT|EXPLAIN|PRAGMA)\b/i // PRAGMA não grava dados (e dentro de transação alguns nem têm efeito)
const resumo = (sql: string): string => sql.replace(/\s+/g, ' ').trim().slice(0, 90)

/** Chamado pela camada ANTES de cada `c.run` fora de transação. */
export function registrarAutocommit(sql: string): void {
  const modo = modoDoDetector()
  if (modo === 'desligado' || LEITURA.test(sql)) return
  let u = contexto.getStore()
  if (u?.independente) return
  if (!u) {
    if (!segmento) {
      segmento = { nome: 'trecho síncrono', primeira: null, independente: null }
      queueMicrotask(() => (segmento = null))
    }
    u = segmento
  }
  if (u.primeira === null) {
    u.primeira = resumo(sql)
    return
  }
  const msg =
    `[rickOS] duas escritas em autocommit na mesma unidade (${u.nome}) fora de tx(): ` +
    `"${u.primeira}" e depois "${resumo(sql)}". No motor nativo cada uma é um commit próprio: ` +
    'agrupe numa tx() síncrona (depois dos awaits) ou, se forem independentes de propósito, use escritasIndependentes(motivo, fn).'
  if (modo === 'erro') throw new ErroDeAutocommit(msg)
  const chave = `${u.nome}|${u.primeira}|${resumo(sql)}`
  if (!avisados.has(chave)) {
    avisados.add(chave)
    console.warn(msg)
  }
}
