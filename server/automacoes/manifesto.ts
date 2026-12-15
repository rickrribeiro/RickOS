import { contratoJobs, contratoRules } from '../../shared/automacoesContrato'
import { definirModuloServidor } from '../manifesto'
import { tickDosAgendados } from './agendados'
import { jobPeriodico } from '../jobs'
import { MIGRACAO_ESTADO_DOS_AGENDADOS } from './migracoes'
import { PORTAS_PADRAO } from './portas'
import { avaliarRegras } from './regras'
import { registerAutomacoesRpc } from './rpc'

/** Jobs do módulo (mesmos tempos de antes em startScheduler). */
export const JOB_REGRAS = jobPeriodico('automacoes.regras', 'Avalia as regras ligadas (foco, revisões, branches, orçamento).', 15_000, 60_000, () => avaliarRegras(PORTAS_PADRAO))
export const JOB_AGENDADOS = jobPeriodico('automacoes.agendados', 'Roda os agentes agendados do dia e manda a resposta ao Inbox.', 20_000, 5 * 60_000, () => tickDosAgendados(PORTAS_PADRAO))

/** Automações: contratos `rules` e `jobs`, motor de regras e agentes agendados como jobs; estado dos agendados (6E.1). */
export const manifesto = definirModuloServidor({
  id: 'automacoes',
  contratos: [contratoRules, contratoJobs],
  registrarRpc: registerAutomacoesRpc,
  jobs: [JOB_REGRAS, JOB_AGENDADOS],
  migracoes: [MIGRACAO_ESTADO_DOS_AGENDADOS],
  apiPublica: 'server/automacoes/publico.ts'
})
