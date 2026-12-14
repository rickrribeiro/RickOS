import type { ClienteDe } from '../../../shared/contratos/rpc'
import {
  contratoCycles,
  contratoDelegations,
  contratoGit,
  contratoGithub,
  contratoMilestones,
  contratoProjectNotes,
  contratoProjects
} from '../../../shared/projetosContrato'
import { clienteDe } from '../../api/contratos'
import { subscribe } from '../../api/transport'

/**
 * `window.api.projects/milestones/cycles/delegations/projectNotes/github/git`: clientes derivados de
 * shared/projetosContrato.ts. `projects:claudeSession` fica de fora do front: quem o chama é o hook do Claude Code.
 */
type ProjectsDoContrato = ClienteDe<typeof contratoProjects.canais>
export type ProjectsApi = Omit<ProjectsDoContrato, 'claudeSession'> & {
  /** SSE `projects:updated` (algum projeto mudou no servidor). */
  onChanged: (cb: () => void) => () => void
}
export type MilestonesApi = ClienteDe<typeof contratoMilestones.canais>
export type CyclesApi = ClienteDe<typeof contratoCycles.canais>
export type DelegationsApi = ClienteDe<typeof contratoDelegations.canais>
export type ProjectNotesApi = ClienteDe<typeof contratoProjectNotes.canais>
export type GithubApi = ClienteDe<typeof contratoGithub.canais>
export type GitApi = ClienteDe<typeof contratoGit.canais>

export function criarProjectsApi(): ProjectsApi {
  const { claudeSession: _somenteDoHook, ...c } = clienteDe(contratoProjects)
  return { ...c, onChanged: (cb) => subscribe('projects:updated', () => cb()) }
}
export const criarMilestonesApi = (): MilestonesApi => clienteDe(contratoMilestones)
export const criarCyclesApi = (): CyclesApi => clienteDe(contratoCycles)
export const criarDelegationsApi = (): DelegationsApi => clienteDe(contratoDelegations)
export const criarProjectNotesApi = (): ProjectNotesApi => clienteDe(contratoProjectNotes)
export const criarGithubApi = (): GithubApi => clienteDe(contratoGithub)
export const criarGitApi = (): GitApi => clienteDe(contratoGit)
