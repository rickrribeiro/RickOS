import { contratoJobs, contratoRules } from '../../shared/automacoesContrato'
import { registrarContrato, type Handle } from '../contratos'
import { saudeDosJobs } from '../jobs'
import { executarAgendadoAgora } from './agendados'
import { PORTAS_PADRAO } from './portas'
import * as repo from './repo'

/** Canais `rules:*` e `jobs:*`, definidos em shared/automacoesContrato.ts (argumentos já validados na fronteira). */
export function registerAutomacoesRpc(handle: Handle): void {
  registrarContrato(handle, contratoRules, {
    getAll: () => repo.getRules(),
    create: (type, params) => repo.createRule(type, params),
    update: (id, enabled, params) => repo.updateRule(id, enabled, params),
    delete: (id) => repo.deleteRule(id)
  })
  registrarContrato(handle, contratoJobs, {
    getAll: () => repo.getScheduledJobs(),
    create: (name, prompt, hour) => repo.createScheduledJob(name, prompt, hour),
    update: (id, name, prompt, hour, enabled) => repo.updateScheduledJob(id, name, prompt, hour, enabled),
    delete: (id) => repo.deleteScheduledJob(id),
    runNow: (id) => executarAgendadoAgora(id, PORTAS_PADRAO),
    saude: () => saudeDosJobs()
  })
}
