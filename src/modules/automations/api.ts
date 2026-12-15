import { contratoJobs, contratoRules } from '../../../shared/automacoesContrato'
import type { ClienteDe } from '../../../shared/contratos/rpc'
import { clienteDe } from '../../api/contratos'

/** `window.api.rules` e `window.api.jobs`: clientes derivados de shared/automacoesContrato.ts. */
export type RulesApi = ClienteDe<typeof contratoRules.canais>
export type JobsApi = ClienteDe<typeof contratoJobs.canais>
export const criarRulesApi = (): RulesApi => clienteDe(contratoRules)
export const criarJobsApi = (): JobsApi => clienteDe(contratoJobs)
