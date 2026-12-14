import { escritasIndependentes } from '../database/autocommit'
import { broadcast } from '../events'
import { tt } from '../i18n'
import { executarChamada } from '../ia/gateway'
import { notify } from '../services/notifications'
import { criarNoInbox } from './inbox'
import { getScheduledJobs, setJobRan } from './repo'
import type { PortasDasAutomacoes } from './portas'

/**
 * Agentes agendados (job `automacoes.agendados`): cada job ligado roda uma vez por dia, a partir da sua hora; a
 * resposta vai para o Inbox. Movido de server/rpc.ts sem mudança de decisão. O job é marcado como executado ANTES
 * de chamar a IA: se gravar falhar (fail-stop), nada é chamado; se a IA falhar, só tenta de novo amanhã.
 */

/** Executa o prompt do job (padrão: gateway de IA, chamada `automacoes.agendado`). Testes passam um executor falso. */
export type ExecutorDoAgendado = (prompt: string, claudeCommand: string) => Promise<string>

export const executorPadrao: ExecutorDoAgendado = (prompt, claudeCommand) =>
  executarChamada('automacoes.agendado', { prompt }, { claudeCommand, timeoutMs: 0, usage: { source: 'agendador' } })

/**
 * Escritas de um agendamento, independentes por desenho: marcar como executado é a reivindicação (vem antes da IA,
 * para nunca rodar duas vezes); o item no Inbox e a notificação são o desfecho da etapa de I/O (a IA no meio não é
 * transacional). Testado em __tests__/jobs.test.ts.
 */
const MOTIVO = 'agendamento: marcar antes da IA; Inbox e notificação são o desfecho da chamada'

const diaLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export async function rodarAgendados(p: PortasDasAutomacoes, executar: ExecutorDoAgendado = executorPadrao, agora: Date = new Date()): Promise<void> {
  const jobs = (await getScheduledJobs()).filter((j) => j.enabled)
  const todayStr = diaLocal(agora)
  for (const job of jobs) {
    if (agora.getHours() < job.hour) continue
    // lastRunAt is stored as local YYYY-MM-DD to compare against "today"
    if ((job.lastRunAt ? job.lastRunAt.slice(0, 10) : '') === todayStr) continue
    await escritasIndependentes(MOTIVO, async () => {
      await setJobRan(job.id, todayStr) // mark first to avoid double-run if it takes long
      try {
        const text = ((await executar(job.prompt, await p.comandoDoClaude())) || '').trim()
        if (text) {
          await criarNoInbox(`🤖 ${job.name}`, text.slice(0, 4000), 'agent', 1)
          broadcast('inbox:updated', { jobId: job.id })
          void notify({ title: `🤖 ${job.name}`, body: tt('rpc.oAgenteAgendadoTerminouResultado'), source: 'agendador', page: 'inbox' })
        }
      } catch {
        // leave it marked as run today; try again tomorrow
      }
    })
  }
}
