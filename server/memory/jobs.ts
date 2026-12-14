import { getSetting, setSetting } from '../database/queries'
import { broadcast } from '../events'
import { notify } from '../services/notifications'
import { AiBudgetError } from './ai'
import { analyzeMemories, processEventBatch, pruneEvents } from './agent'
import { pruneTraces } from './context'
import { all, currentOwner, exec, expireDueSync, jparse, nowIso, one } from './repo'
import { conexao, persistirAgora, tx } from '../database/sql'
import { emUnidade, escritasIndependentes } from '../database/autocommit'

/**
 * Jobs da Memória Pessoal sobre a tabela `memory_jobs`:
 *  • `dedupeKey` único por período → o mesmo job não roda duas vezes (idempotência);
 *  • claim por status dentro do processo + um runner por vez;
 *  • retries com backoff exponencial até `maxAttempts`, erro registrado;
 *  • execuções manuais longas (IA) rodam em background e avisam por `memory:job`.
 * Tudo de IA é DESLIGADO por padrão (agente, consolidação, notificações).
 */

export interface JobView {
  id: number
  kind: string
  status: string
  attempts: number
  error: string | null
  stats: Record<string, unknown>
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

const running = new Set<string>()

/** Executa (ou retoma após falha) o job `kind` do período `periodKey`. */
export async function runJob<T extends object>(kind: string, periodKey: string, fn: () => Promise<T>, params: object = {}): Promise<{ ran: boolean; id: number; result?: T; error?: string }> {
  return emUnidade(`job ${kind}`, () => executarJob(kind, periodKey, fn, params))
}

/** Desfecho de um job: escrito depois do I/O; a reivindicação já foi confirmada e a reconciliação cobre a queda. */
const DESFECHO = 'desfecho do job depois do I/O (a reivindicação já foi confirmada; reconciliarInterrompidos cobre a queda)'

async function executarJob<T extends object>(kind: string, periodKey: string, fn: () => Promise<T>, params: object): Promise<{ ran: boolean; id: number; result?: T; error?: string }> {
  const owner = currentOwner()
  const db = await conexao()
  const key = `${kind}:${periodKey}`
  if (running.has(key)) return { ran: false, id: 0 }
  // reivindicação: registrar o job, ler o estado e marcá-lo como em execução numa transação só
  const claim = await tx((c) => {
    exec(c, 'INSERT OR IGNORE INTO memory_jobs (ownerId, kind, dedupeKey, params, runAfter, createdAt) VALUES (?,?,?,?,?,?)', [owner, kind, key, JSON.stringify(params), nowIso(), nowIso()])
    const job = one<{ id: number; status: string; attempts: number; maxAttempts: number; runAfter: string }>(c, 'SELECT id, status, attempts, maxAttempts, runAfter FROM memory_jobs WHERE ownerId = ? AND dedupeKey = ?', [owner, key])!
    const retryable = job.status === 'failed' && job.attempts < job.maxAttempts && job.runAfter <= nowIso()
    if ((job.status !== 'queued' && !retryable) || running.has(key)) return { job, ran: false }
    exec(c, "UPDATE memory_jobs SET status='running', attempts=attempts+1, startedAt=?, error=NULL WHERE id=?", [nowIso(), job.id])
    return { job, ran: true }
  })
  const { job } = claim
  if (!claim.ran) return { ran: false, id: job.id }
  running.add(key)
  broadcast('memory:job', { id: job.id, kind, status: 'running' })
  try {
    const result = await fn()
    escritasIndependentes(DESFECHO, () => exec(db, "UPDATE memory_jobs SET status='done', finishedAt=?, stats=? WHERE id=?", [nowIso(), JSON.stringify(result ?? {}), job.id]))
    persistirAgora()
    broadcast('memory:job', { id: job.id, kind, status: 'done', stats: result })
    broadcast('memory:updated', { kind })
    return { ran: true, id: job.id, result }
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 500)
    const attempts = job.attempts + 1
    // limite de orçamento não adianta tentar de novo hoje
    const terminal = e instanceof AiBudgetError || attempts >= job.maxAttempts
    const backoffMin = 5 * 2 ** attempts
    escritasIndependentes(DESFECHO, () =>
      exec(db, 'UPDATE memory_jobs SET status=?, finishedAt=?, error=?, runAfter=?, maxAttempts=? WHERE id=?', [
        'failed',
        nowIso(),
        msg,
        new Date(Date.now() + backoffMin * 60_000).toISOString(),
        terminal ? attempts : job.maxAttempts,
        job.id
      ])
    )
    persistirAgora()
    broadcast('memory:job', { id: job.id, kind, status: 'failed', error: msg })
    return { ran: true, id: job.id, error: msg }
  } finally {
    running.delete(key)
  }
}

/** Dispara um job manual em background e devolve o id na hora. */
export async function startManualJob<T extends object>(kind: string, fn: () => Promise<T>, params: object = {}): Promise<number> {
  const period = `manual-${Date.now()}`
  const p = runJob(kind, period, fn, params)
  // o id já existe depois do INSERT; espera só até o job aparecer
  const db = await conexao()
  for (let i = 0; i < 20; i++) {
    const row = one<{ id: number }>(db, 'SELECT id FROM memory_jobs WHERE ownerId = ? AND dedupeKey = ?', [currentOwner(), `${kind}:${period}`])
    if (row) {
      void p.catch(() => undefined)
      return Number(row.id)
    }
    await new Promise((r) => setTimeout(r, 5))
  }
  const r = await p
  return r.id
}

export async function listJobs(limit = 30): Promise<JobView[]> {
  const db = await conexao()
  return all<JobView & { stats: string }>(db, 'SELECT id, kind, status, attempts, error, stats, createdAt, startedAt, finishedAt FROM memory_jobs WHERE ownerId = ? ORDER BY id DESC LIMIT ?', [
    currentOwner(),
    Math.min(200, limit)
  ]).map((j) => ({ ...j, id: Number(j.id), attempts: Number(j.attempts), stats: jparse(j.stats, {}) }))
}

export async function getJob(id: number): Promise<JobView | null> {
  return (await listJobs(200)).find((j) => j.id === id) ?? null
}

const dayKey = (d = new Date()): string => d.toISOString().slice(0, 10)
const intervalKey = (minutes: number, d = new Date()): string => String(Math.floor(d.getTime() / (minutes * 60_000)))

/** Notificação agrupada (uma por execução), só se o usuário ligou. */
async function maybeNotify(title: string, body: string): Promise<void> {
  if ((await getSetting('memory_notifications')) !== '1') return
  await notify({ title, body, source: 'memoria', page: 'memory' })
}

/**
 * Jobs sem chamada de IA, seguros para repetir depois de uma queda (só manutenção local idempotente). Qualquer outro
 * tipo pode ter chamado a IA paga sem registrar o resultado: fica com resultado desconhecido (Fase 6E).
 */
const SEGUROS_PARA_REPETIR = new Set(['housekeeping'])
const DESCONHECIDO = 'interrompido durante chamada de IA: resultado desconhecido; sem nova tentativa automática'

/**
 * Depois de uma queda (kill, falta de energia, fail-stop) um job fica em 'running' e um lote de eventos em
 * 'processing' para sempre: a reivindicação foi confirmada, o desfecho não. O que ESTE processo não está executando
 * (o conjunto `running` é só deste processo; a trava garante um processo por banco):
 *  - job seguro (`SEGUROS_PARA_REPETIR`): volta para retentativa, como antes;
 *  - job que chama IA: 'failed' terminal (maxAttempts = attempts), o mesmo período não roda de novo sozinho; a nova
 *    tentativa é explícita (Analisar / Consolidar agora / o período seguinte);
 *  - lote de eventos: 'failed' com o motivo; volta à fila só por `retentarEventosInterrompidos` (pedido do usuário).
 * Cada linha muda uma vez: o boot seguinte não encontra nada.
 */
export async function reconciliarInterrompidos(): Promise<{ jobs: number; eventos: number }> {
  const emExecucao = [...running]
  const loteRodando = emExecucao.some((k) => k.startsWith('agent_batch:'))
  const fora = `dedupeKey NOT IN (${emExecucao.map(() => '?').join(',') || "''"})`
  const seguros = [...SEGUROS_PARA_REPETIR]
  const emSeguros = `kind IN (${seguros.map(() => '?').join(',')})`
  return tx((c) => ({
    jobs:
      exec(c, `UPDATE memory_jobs SET status='failed', error=?, finishedAt=?, runAfter=? WHERE status='running' AND ${emSeguros} AND ${fora}`, [
        'interrompido: o servidor parou durante a execução',
        nowIso(),
        nowIso(),
        ...seguros,
        ...emExecucao
      ]) +
      exec(c, `UPDATE memory_jobs SET status='failed', error=?, finishedAt=?, maxAttempts=attempts WHERE status='running' AND NOT ${emSeguros} AND ${fora}`, [
        DESCONHECIDO,
        nowIso(),
        ...seguros,
        ...emExecucao
      ]),
    eventos: loteRodando ? 0 : exec(c, "UPDATE memory_events SET status='failed', error=? WHERE status='processing'", [DESCONHECIDO])
  }))
}

/** Nova tentativa explícita (pedido do usuário) dos lotes interrompidos com resultado desconhecido. Devolve quantos voltaram. */
export async function retentarEventosInterrompidos(): Promise<number> {
  const n = await tx((c) =>
    exec(c, "UPDATE memory_events SET status='retry', error=NULL, attempts=MIN(attempts, 2) WHERE ownerId = ? AND status='failed' AND error = ?", [currentOwner(), DESCONHECIDO])
  )
  if (n) broadcast('memory:updated', { kind: 'retry' })
  return n
}

let ticking = false
let reconciliado = false
/** Chamado pelo agendador do servidor (a cada 5 min). Falhas aqui nunca afetam outros módulos. */
export async function memoryTick(now = new Date()): Promise<void> {
  if (ticking) return
  ticking = true
  try {
    if (!reconciliado) {
      await reconciliarInterrompidos()
      reconciliado = true
    }
    const db = await conexao()
    if ((await tx((c) => expireDueSync(c, currentOwner()))) > 0) {
      broadcast('memory:updated', { kind: 'expire' })
    }
    await runJob('housekeeping', dayKey(now), async () => ({ traces: await pruneTraces(), events: await pruneEvents() }))

    if ((await getSetting('memory_agent_enabled')) === '1') {
      const every = Math.max(15, Number((await getSetting('memory_agent_interval_min')) || 60))
      const pending = Number(one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM memory_events WHERE ownerId = ? AND status IN ('pending','retry')", [currentOwner()])?.n ?? 0)
      if (pending > 0) {
        const r = await runJob('agent_batch', intervalKey(every, now), () => processEventBatch())
        if (r.result && r.result.proposed > 0) await maybeNotify('🧠 Memória: novas sugestões', `${r.result.proposed} sugestão(ões) aguardando revisão no Memory Inbox.`)
      }
    }

    if ((await getSetting('memory_consolidation_enabled')) === '1') {
      const days = Math.max(1, Number((await getSetting('memory_consolidation_days')) || 7))
      const last = await getSetting('memory_consolidation_last')
      if (!last || now.getTime() - Date.parse(last) >= days * 86_400_000) {
        const r = await runJob('consolidation', dayKey(now), () => analyzeMemories('memory.consolidation'))
        if (r.ran && !r.error) {
          await setSetting('memory_consolidation_last', now.toISOString())
          if (r.result && r.result.proposed > 0) await maybeNotify('🧠 Consolidação da memória', `${r.result.proposed} sugestão(ões) de consolidação ou conflito para revisar.`)
        }
      }
    }
  } catch {
    // a memória é opcional: nenhum erro sai daqui
  } finally {
    ticking = false
  }
}
