import type { Project, ProjectMilestone, ProjectOverview } from '../../../../shared/projetos'
import type { Todo } from '../../../../shared/tarefas'
import { statusLabel, stageLabel, fmtMinutes } from './constants'
import type { IdChamadaIa, ParamsDe } from '../../../../shared/prompts/catalogo'
import { promptResumoProjeto } from '../../../../shared/prompts/projetos/resumoProjeto'
import { executarJson, executarTexto } from '../../../api/ia'

/** Chamada do catálogo de IA com JSON na resposta (plataforma: src/api/ia.ts); origem padrão 'projetos'. */
export const runJson = <T, K extends IdChamadaIa = IdChamadaIa>(chamada: K, params: ParamsDe<K>, source = 'projetos'): Promise<T> => executarJson<T, K>(chamada, params, source)

/** Texto livre (markdown) de uma chamada do catálogo de IA; origem padrão 'projetos'. */
export const runText = <K extends IdChamadaIa>(chamada: K, params: ParamsDe<K>, source = 'projetos'): Promise<string> => executarTexto(chamada, params, source)

/** Contexto compacto de um projeto para prompts. */
export async function projectContext(p: Project, ov?: ProjectOverview | null): Promise<string> {
  const [milestones, todos, events, commits, tasks] = await Promise.all([
    window.api.milestones.getAll(),
    window.api.todos.getAll(),
    window.api.projects.events(p.id, 25),
    window.api.projects.commits(p.id, 15).catch(() => []),
    window.api.projects.tasks(p.id, 15).catch(() => [])
  ])
  const ms = milestones.filter((m: ProjectMilestone) => m.projectId === p.id)
  const pt = todos.filter((t: Todo) => t.projectId === p.id)
  return promptResumoProjeto({
    p,
    situacao: statusLabel(p.status),
    estagio: p.stage ? stageLabel(p.stage) : null,
    horas: ov ? { total: fmtMinutes(ov.minutesTotal), ultimos7d: fmtMinutes(ov.minutes7d), ultimaAtividade: ov.lastActivityAt?.slice(0, 10) ?? 'nunca' } : null,
    marcos: ms,
    tarefas: pt.map((t) => ({ title: t.title, done: t.status === 'done' })),
    commits,
    sessoes: tasks,
    eventos: events
  })
}
