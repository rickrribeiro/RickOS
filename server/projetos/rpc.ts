import type { Project, ProjectCycle, ProjectOverview, ProjectMilestone, ProjectNote, ProjectDelegation, ProjectEvent, ProjectRepo, GithubIssue } from '../../shared/projetos'
import { contratoCycles, contratoDelegations, contratoGit, contratoGithub, contratoMilestones, contratoProjectNotes, contratoProjects } from '../../shared/projetosContrato'
import { setSetting } from '../configuracoes'
import { comCaminhoTraduzido, validarPastaDeCadastro, validarRepoDoWorkspace } from './caminhos'
import { registrarContrato, type Handle } from '../contratos'
import { broadcast } from '../events'
import { claudeHookStatus, handleClaudeSession, installClaudeHook, uninstallClaudeHook, AUTO_WHERE_KEY, HOOK_MODEL_KEY } from '../services/claudeHook'
import { acceptDelegation, cancelDelegation, delegateNextAction, discardDelegation, draftDelegationPrompt, prDelegation, reviewDelegation } from '../services/delegation'
import { createIssueViaClaude, syncGithubIssues } from '../services/github'
import { branchDetails, cachedScan, createPullRequest, deleteMergedBranch, fetchRepo, openPath, pruneWorktrees, scanGit } from '../services/gitscan'
import {
  checkProjectRadar,
  createRoadmapTemplate,
  cycleCommits,
  generateCycleChangelog,
  numberRoadmapFile,
  projectCommits,
  projectsOverview,
  readRoadmap,
  setProjectSchedule,
  setRoadmapItem,
  setRoadmapItems
} from '../services/projectHub'
import { absorbIntoWorkspace, detectChildRepos, workspaceDuplicates } from '../services/projectRepos'
import { ignoreProjectSuggestion, restoreProjectSuggestions, suggestProjects } from '../services/projectScan'
import { setTagProject } from '../timetracker/publico'
import { createLocalIssue, deleteGithubIssue, getGithubIssues } from './issues'
import * as repo from './repo'

/** Avisa os clientes que um projeto mudou (SSE `projects:updated`). */
const projectsChanged = (id?: number): void => broadcast('projects:updated', { id: id ?? null })

/**
 * As linhas do banco têm `status`/`kind` como texto; o contrato expõe os tipos do front (mesmas colunas). Só tipo:
 * nenhuma conversão em tempo de execução.
 */
const comoProjeto = (p: repo.DbProject): Project => p as unknown as Project
const comoProjetoOuNada = (p: repo.DbProject | null): Project | null => p as unknown as Project | null

/**
 * Canais de Projetos, definidos em shared/projetosContrato.ts (argumentos já validados na fronteira). Mesmos passos,
 * na mesma ordem, dos handlers legados de server/rpc.ts ("IPC: Projects", "Central de Projetos", "GitHub", "Git").
 */
export function registerProjetosRpc(handle: Handle): void {
  registrarContrato(handle, contratoProjects, {
    getAll: async () => (await repo.getProjects()).map(comoProjeto),
    get: async (id) => comoProjetoOuNada(await repo.getProject(id)),
    repos: async (projectId) => (await repo.getProjectRepos(projectId)) as ProjectRepo[],
    workspaceDuplicates: (projectId) => workspaceDuplicates(projectId),
    events: async (projectId, limit) => (await repo.getProjectEvents(projectId ?? null, limit ?? 200)) as ProjectEvent[],
    tasks: (projectId, limit) => repo.getProjectTasks(projectId, limit ?? 100),
    hours: (from, to) => repo.getProjectHours(from, to),
    unlinkedTags: () => repo.getUnlinkedTagHours(),
    overview: async () => (await projectsOverview()) as unknown as ProjectOverview[],
    commits: (projectId, limit) => projectCommits(projectId, limit ?? 30),
    roadmap: (projectId) => readRoadmap(projectId),
    suggestions: () => suggestProjects(),
    detectRepos: (localPath) => detectChildRepos(localPath),
    hookStatus: () => claudeHookStatus(),
    // cadastro da pasta: recusa raiz, pasta pessoal, pastas protegidas e dados do rickOS antes de gravar
    create: async (name, description, githubRepoUrl, color, claudeCommand, localPath, stage, businessModel, pricing, audience) => {
      const pasta = comCaminhoTraduzido(() => validarPastaDeCadastro(localPath))
      return comoProjeto(await repo.createProject(name, description, githubRepoUrl, color, claudeCommand, pasta, stage ?? 'ideia', businessModel ?? null, pricing ?? null, audience ?? null))
    },
    update: async (id, name, description, githubRepoUrl, color, archived, claudeCommand, localPath, stage, businessModel, pricing, audience) => {
      const pasta = comCaminhoTraduzido(() => validarPastaDeCadastro(localPath))
      return comoProjeto(await repo.updateProject(id, name, description, githubRepoUrl, color, archived, claudeCommand, pasta, stage ?? 'ideia', businessModel ?? null, pricing ?? null, audience ?? null))
    },
    setStage: (id, stage) => repo.setProjectStage(id, stage),
    delete: (id) => repo.deleteProject(id),
    ignoreSuggestion: (dir) => ignoreProjectSuggestion(dir),
    restoreSuggestions: () => restoreProjectSuggestions(),
    setRepos: async (projectId, repos) => {
      // cadastro: cada repositório fica dentro da pasta do projeto (projetos/caminhos.ts), antes de gravar qualquer um
      const pasta = (await repo.getProject(projectId))?.localPath ?? null
      const linhas = repos
        .map((r) => ({ name: String(r.name ?? '').trim(), path: String(r.path ?? '').trim(), githubRepoUrl: r.githubRepoUrl?.trim() || null }))
        .filter((r) => r.path)
        .map((r) => ({ ...r, path: comCaminhoTraduzido(() => validarRepoDoWorkspace(pasta, r.path)), name: r.name || r.path.split('/').pop() || r.path }))
      return (await repo.setProjectRepos(projectId, linhas)) as ProjectRepo[]
    },
    absorb: async (targetId, sourceId) => {
      await absorbIntoWorkspace(targetId, sourceId)
      projectsChanged(targetId)
      return true
    },
    patch: async (id, fields) => {
      const campos = { ...(fields as Record<string, string | number | null>) }
      if ('localPath' in campos) campos.localPath = comCaminhoTraduzido(() => validarPastaDeCadastro(campos.localPath == null ? null : String(campos.localPath)))
      const p = await repo.patchProject(id, campos, { linkTodo: true })
      projectsChanged(id)
      return comoProjeto(p)
    },
    setStatus: async (id, status, payload) => {
      const p = await repo.setProjectStatus(id, status, payload ?? {})
      projectsChanged(id)
      return comoProjeto(p)
    },
    completeNextAction: async (id, next, size, todoId) => {
      const p = await repo.completeNextAction(id, next, size ?? null, todoId ?? null)
      projectsChanged(id)
      return comoProjeto(p)
    },
    addEvent: async (projectId, kind, text) => {
      await repo.addProjectEvent(projectId, kind, text)
      projectsChanged(projectId)
    },
    linkTodos: (todoIds, projectId, milestoneId) => repo.linkTodosToProject(todoIds, projectId, milestoneId ?? null),
    setTodoMilestone: (todoId, milestoneId) => repo.setTodoMilestone(todoId, milestoneId),
    linkTag: (tagId, projectId) => setTagProject(tagId, projectId),
    radarCheck: () => checkProjectRadar(true),
    setSchedule: async (projectId, days, start, minutes, syncCalendar) => {
      const r = await setProjectSchedule(projectId, days, start, minutes, syncCalendar)
      projectsChanged(projectId)
      return r
    },
    roadmapSet: (projectId, line, expected, mark) => setRoadmapItem(projectId, line, expected, mark),
    roadmapCreate: (projectId) => createRoadmapTemplate(projectId),
    roadmapSetMany: (projectId, items, mark) => setRoadmapItems(projectId, items, mark),
    roadmapNumber: (projectId) => numberRoadmapFile(projectId),
    claudeSession: (payload) => handleClaudeSession(payload),
    hookInstall: () => installClaudeHook(),
    hookUninstall: () => uninstallClaudeHook(),
    hookConfig: async (enabled, model) => {
      await setSetting(AUTO_WHERE_KEY, enabled ? '1' : '0')
      if (model != null) await setSetting(HOOK_MODEL_KEY, model.trim())
      return claudeHookStatus()
    }
  })

  registrarContrato(handle, contratoMilestones, {
    getAll: async () => (await repo.getProjectMilestones()) as ProjectMilestone[],
    create: async (projectId, title, targetDate) => (await repo.createProjectMilestone(projectId, title, targetDate)) as ProjectMilestone,
    toggle: (id, done) => repo.toggleProjectMilestone(id, done),
    delete: (id) => repo.deleteProjectMilestone(id),
    update: (id, title, targetDate, cycleId, description) => repo.updateProjectMilestone(id, title, targetDate, cycleId, description)
  })

  registrarContrato(handle, contratoCycles, {
    getAll: async (projectId) => (await repo.getProjectCycles(projectId ?? null)) as ProjectCycle[],
    commits: (id) => cycleCommits(id),
    create: async (projectId, name, goal, startDate, dueDate) => (await repo.createProjectCycle(projectId, name, goal, startDate, dueDate)) as ProjectCycle,
    update: (id, name, goal, dueDate) => repo.updateProjectCycle(id, name, goal, dueDate),
    extend: (id, newDueDate, reason) => repo.extendProjectCycle(id, newDueDate, reason),
    close: async (id, status, retrospective) => {
      await repo.closeProjectCycle(id, status, retrospective)
      // sempre deixa um changelog (agrupado pelos commits) — a versão com IA é opcional
      const c = await repo.getProjectCycle(id)
      if (status === 'concluido' && c && !c.changelog) await generateCycleChangelog(id, false).catch(() => undefined)
    },
    delete: (id) => repo.deleteProjectCycle(id),
    changelog: (id, useAi) => generateCycleChangelog(id, useAi)
  })

  registrarContrato(handle, contratoDelegations, {
    getAll: async (projectId) => (await repo.getDelegations(projectId ?? null)) as ProjectDelegation[],
    review: (id) => reviewDelegation(id),
    start: async (projectId, action, instructions) => (await delegateNextAction(projectId, action, instructions)) as ProjectDelegation,
    draftPrompt: (projectId, action, instructions) => draftDelegationPrompt(projectId, action, instructions),
    cancel: (id) => cancelDelegation(id),
    discard: (id) => discardDelegation(id),
    accept: (id) => acceptDelegation(id),
    pr: (id) => prDelegation(id)
  })

  registrarContrato(handle, contratoProjectNotes, {
    getAll: async (projectId) => (await repo.getProjectNotes(projectId)) as ProjectNote[],
    save: async (note) => (await repo.saveProjectNote(note)) as ProjectNote,
    delete: (id) => repo.deleteProjectNote(id)
  })

  registrarContrato(handle, contratoGithub, {
    getIssues: async () => (await getGithubIssues()) as GithubIssue[],
    sync: () => syncGithubIssues(true),
    createLocal: async (repoName, title, body) => (await createLocalIssue(repoName, title, body)) as GithubIssue,
    deleteIssue: (id) => deleteGithubIssue(id),
    createOnGithub: async (id) => (await createIssueViaClaude(id)) as GithubIssue
  })

  registrarContrato(handle, contratoGit, {
    details: (repoPath, branch, worktreePath) => branchDetails(repoPath, branch, worktreePath),
    scan: (opts) => scanGit(opts ?? {}),
    summary: () => cachedScan(10 * 60 * 1000),
    prune: (repoPath) => pruneWorktrees(repoPath),
    fetch: (repoPath) => fetchRepo(repoPath),
    deleteBranch: (repoPath, branch) => deleteMergedBranch(repoPath, branch),
    createPr: (repoPath, branch) => createPullRequest(repoPath, branch),
    openPath: (target, app) => openPath(target, app)
  })
}
