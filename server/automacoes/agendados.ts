import type { ScheduledJob } from '../../shared/automacoes'
import { escritasIndependentes } from '../database/autocommit'
import { broadcast } from '../events'
import { tt } from '../i18n'
import { executarChamada } from '../ia/gateway'
import { iaDesligada } from '../ia/interruptor'
import { notify } from '../services/notifications'
import { criarNoInbox } from './inbox'
import { getScheduledJobs, marcarAgendado, recuperarInterrompidos, reivindicarAgendado } from './repo'
import type { PortasDasAutomacoes } from './portas'

/**
 * Agentes agendados (job `automacoes.agendados`; docs/operacao/confiabilidade.md). Cada agendamento ligado roda no
 * máximo uma vez por DIA LOCAL, a partir da sua hora local (semântica de calendário do usuário: viajando, vale o fuso
 * atual do computador). A chamada é paga e sem deduplicação no provedor, então a política é "no máximo uma vez":
 *
 *  1. reivindicação atômica e persistida (`reivindicarAgendado`, um UPDATE condicional) ANTES da IA: dois disparos
 *     ao mesmo tempo, ou o relógio/fuso voltando para um dia local já executado, não chamam a IA de novo;
 *  2. `em-execucao` gravado logo antes da chamada; depois, `sucesso` (resposta no Inbox) ou `falha` (com aviso);
 *  3. queda no meio: o próximo boot (`recuperarAgendadosInterrompidos`) marca `desconhecido` e avisa uma vez; nada
 *     é repetido sozinho. Nova tentativa só pelo pedido explícito do usuário (`executarAgendadoAgora`).
 *
 * Execução perdida (computador desligado ou suspenso): ao voltar, roda só a do dia atual (uma por agendamento),
 * nunca uma por dia perdido.
 */

/** Executa o prompt (padrão: gateway de IA, chamada `automacoes.agendado`). Testes passam um executor falso. */
export type ExecutorDoAgendado = (prompt: string, claudeCommand: string, limiteMs: number) => Promise<string>

/** Limite de uma execução: um CLI pendurado não pode travar os agendamentos dos dias seguintes. */
export const LIMITE_DO_AGENDADO_MS = 30 * 60_000

export const executorPadrao: ExecutorDoAgendado = (prompt, claudeCommand, limiteMs) =>
  executarChamada('automacoes.agendado', { prompt }, { claudeCommand, timeoutMs: limiteMs, usage: { source: 'agendador' } })

/**
 * Escritas de uma execução, independentes por desenho: a reivindicação vem antes da IA (no máximo uma vez); o item
 * no Inbox e o estado final são o desfecho da etapa de I/O (a IA no meio não é transacional). Testado em
 * __tests__/jobs.test.ts e __tests__/confiabilidade.test.ts.
 */
const MOTIVO = 'agendamento: reivindicar antes da IA; Inbox e estado final são o desfecho da chamada'
const independentes = <T>(fn: () => Promise<T>): Promise<T> => escritasIndependentes(MOTIVO, fn)

export const diaLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/** Erro curto, sem a saída da ferramenta: categoria + começo da mensagem. */
export function erroCurto(e: unknown): string {
  const msg = (e instanceof Error ? e.message : String(e)).replace(/\s+/g, ' ').trim()
  const categoria = /tempo esgotado|timeout|timed out/i.test(msg) ? 'tempo esgotado' : 'erro'
  return `${categoria}: ${msg.slice(0, 200)}`
}

/** Depois de ganhar a reivindicação: grava `em-execucao`, chama a IA e grava o desfecho (nunca lança por falha da IA). */
async function executarReivindicado(job: ScheduledJob, p: PortasDasAutomacoes, executar: ExecutorDoAgendado, agora: () => Date): Promise<void> {
  await marcarAgendado(job.id, 'em-execucao', agora().toISOString())
  broadcast('jobs:updated', { jobId: job.id })
  let texto: string
  try {
    texto = ((await executar(job.prompt, await p.comandoDoClaude(), LIMITE_DO_AGENDADO_MS)) || '').trim()
  } catch (e) {
    const erro = erroCurto(e)
    await marcarAgendado(job.id, 'falha', agora().toISOString(), erro)
    broadcast('jobs:updated', { jobId: job.id })
    // sem nova tentativa automática (chamada paga): o aviso aponta para "Rodar agora" na página de Automações
    void notify({ title: `🤖 ${job.name}`, body: tt('automacoes.agendadoFalhou', { erro }), source: 'agendador', page: 'automations' })
    return
  }
  if (texto) await criarNoInbox(`🤖 ${job.name}`, texto.slice(0, 4000), 'agent', 1)
  await marcarAgendado(job.id, 'sucesso', agora().toISOString())
  broadcast('jobs:updated', { jobId: job.id })
  if (texto) {
    broadcast('inbox:updated', { jobId: job.id })
    void notify({ title: `🤖 ${job.name}`, body: tt('rpc.oAgenteAgendadoTerminouResultado'), source: 'agendador', page: 'inbox' })
  }
}

/** Uma passada do job: roda os agendamentos ligados cuja hora local já chegou e que ainda não rodaram hoje. */
export async function rodarAgendados(p: PortasDasAutomacoes, executar: ExecutorDoAgendado = executorPadrao, agora: Date = new Date()): Promise<void> {
  // IA desligada (Configurações → IA): não reivindica nada; religada, roda a do dia atual, como execução perdida
  if (await iaDesligada()) return
  const jobs = (await getScheduledJobs()).filter((j) => j.enabled)
  const hoje = diaLocal(agora)
  for (const job of jobs) {
    if (agora.getHours() < job.hour) continue
    // filtro barato; quem decide é a reivindicação atômica (dia local estritamente posterior ao último)
    if ((job.lastRunAt ?? '').slice(0, 10) >= hoje) continue
    await independentes(async () => {
      if (await reivindicarAgendado(job.id, hoje, agora.toISOString())) await executarReivindicado(job, p, executar, () => agora)
    })
  }
}

/**
 * Nova tentativa pedida pelo usuário ("Rodar agora"): roda mesmo que hoje já tenha rodado, falhado ou ficado com
 * resultado desconhecido, nunca ao lado de uma execução em curso. Devolve assim que reivindica; a IA segue em
 * segundo plano e o desfecho chega por `jobs:updated` (e pelo aviso, se falhar).
 */
export async function executarAgendadoAgora(
  id: number,
  p: PortasDasAutomacoes,
  executar: ExecutorDoAgendado = executorPadrao
): Promise<{ ok: true } | { ok: false; motivo: 'inexistente' | 'em-execucao' | 'ia-desligada' }> {
  const job = (await getScheduledJobs()).find((j) => j.id === id)
  if (!job) return { ok: false, motivo: 'inexistente' }
  if (await iaDesligada()) return { ok: false, motivo: 'ia-desligada' }
  const agora = new Date()
  if (!(await reivindicarAgendado(id, diaLocal(agora), agora.toISOString(), true))) return { ok: false, motivo: 'em-execucao' }
  void independentes(() => executarReivindicado(job, p, executar, () => new Date())).catch((e) => console.error('[automacoes.agendados] rodar agora', e instanceof Error ? e.message : e))
  return { ok: true }
}

/**
 * Recuperação no boot (primeira passada do job neste processo): ver `recuperarInterrompidos`. Um aviso agrupado
 * para os de resultado desconhecido; como o estado muda uma vez, o aviso não se repete nos boots seguintes.
 */
export async function recuperarAgendadosInterrompidos(agora: Date = new Date()): Promise<{ naoExecutados: number; desconhecidos: number }> {
  const r = await recuperarInterrompidos(agora.toISOString())
  if (r.desconhecidos.length) {
    void notify({
      title: tt('automacoes.agendadosInterrompidosTitulo', { count: r.desconhecidos.length }),
      body: tt('automacoes.agendadosInterrompidosCorpo', { nomes: r.desconhecidos.join(', ') }),
      source: 'agendador',
      page: 'automations'
    })
  }
  if (r.naoExecutados.length || r.desconhecidos.length) broadcast('jobs:updated', {})
  return { naoExecutados: r.naoExecutados.length, desconhecidos: r.desconhecidos.length }
}

let recuperado = false
/** Tick do job do manifesto: recupera uma vez por processo (antes de qualquer execução deste processo), depois roda. */
export async function tickDosAgendados(p: PortasDasAutomacoes): Promise<void> {
  if (!recuperado) {
    await recuperarAgendadosInterrompidos()
    recuperado = true
  }
  await rodarAgendados(p)
}
