import { contratoJobs, contratoRules } from '../../shared/automacoesContrato'
import { definirModuloServidor } from '../manifesto'
import { rodarAgendados } from './agendados'
import { jobPeriodico } from './job'
import { portasDasAutomacoes } from './portas'
import { avaliarRegras } from './regras'
import { registerAutomacoesRpc } from './rpc'

/** Jobs do módulo (mesmos tempos de antes em startScheduler). */
export const JOB_REGRAS = jobPeriodico('automacoes.regras', 'Avalia as regras ligadas (foco, revisões, branches, orçamento).', 15_000, 60_000, () => avaliarRegras(portasDasAutomacoes()))
export const JOB_AGENDADOS = jobPeriodico('automacoes.agendados', 'Roda os agentes agendados do dia e manda a resposta ao Inbox.', 20_000, 5 * 60_000, () => rodarAgendados(portasDasAutomacoes()))

/** Automações: contratos `rules` e `jobs`, motor de regras e agentes agendados como jobs. Sem migrações. */
export const manifesto = definirModuloServidor({
  id: 'automacoes',
  contratos: [contratoRules, contratoJobs],
  registrarRpc: registerAutomacoesRpc,
  jobs: [JOB_REGRAS, JOB_AGENDADOS],
  migracoes: [],
  apiPublica: 'server/automacoes/publico.ts'
})
