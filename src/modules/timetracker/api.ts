import type { ClienteDe } from '../../../shared/contratos/rpc'
import { contratoDayConfig, contratoStats, contratoTags, contratoTasks } from '../../../shared/timetrackerContrato'
import { clienteDe } from '../../api/contratos'

/** `window.api.tags/tasks/stats/dayConfig`: clientes derivados de shared/timetrackerContrato.ts. */
export type TagsApi = ClienteDe<typeof contratoTags.canais>
export type StatsApi = ClienteDe<typeof contratoStats.canais>
export type DayConfigApi = ClienteDe<typeof contratoDayConfig.canais>
type TasksDoContrato = ClienteDe<typeof contratoTasks.canais>
/** `start` mantém o início opcional do cliente legado (padrão: agora, no relógio do cliente). */
export type TasksApi = Omit<TasksDoContrato, 'start'> & {
  start: (title: string, tagId: number | null, secondaryTagId: number | null, startTime?: string, studyNodeId?: number | null, projectId?: number | null) => ReturnType<TasksDoContrato['start']>
}

export const criarTagsApi = (): TagsApi => clienteDe(contratoTags)
export const criarStatsApi = (): StatsApi => clienteDe(contratoStats)
export const criarDayConfigApi = (): DayConfigApi => clienteDe(contratoDayConfig)
export function criarTasksApi(): TasksApi {
  const c = clienteDe(contratoTasks)
  return { ...c, start: (title, tagId, secondaryTagId, startTime, studyNodeId, projectId) => c.start(title, tagId, secondaryTagId, startTime || new Date().toISOString(), studyNodeId ?? undefined, projectId ?? undefined) }
}
