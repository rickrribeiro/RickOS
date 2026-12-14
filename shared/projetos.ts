/**
 * Tipos de Projetos (Central de Projetos, marcos, ciclos, notas, delegações, hook do Claude Code, repositórios de
 * workspace), das issues do GitHub e do painel de git (worktrees e branches). Compartilhados entre o servidor, o
 * contrato (shared/projetosContrato.ts) e o front, que os reexporta em src/types. Movidos de src/types/index.ts sem
 * mudança (Fase 5b).
 */
export interface ProjectSuggestion {
  name: string
  path: string
  displayPath: string
  description: string | null
  githubRepoUrl: string | null
  tags: string[]
  lastActivity: string | null
  group: string | null
}

export interface ProjectSuggestionsResult {
  /** Pasta lida (setting `projects_root`, padrão ~/Projects). */
  root: string
  rootExists: boolean
  items: ProjectSuggestion[]
  ignoredCount: number
}

export interface Project {
  id: number
  name: string
  description: string | null
  githubRepoUrl: string | null
  color: string
  archived: number
  claudeCommand: string | null
  localPath: string | null
  stage: string
  businessModel: string | null
  pricing: string | null
  audience: string | null
  status: ProjectStatus
  area: ProjectArea
  priority: number
  finishLine: string | null
  scope: string | null
  futureIdeas: string | null
  nextAction: string | null
  nextActionAt: string | null
  whereLeftOff: string | null
  whereLeftOffAt: string | null
  blocker: string | null
  blockerNeed: string | null
  pauseReason: string | null
  resumeAt: string | null
  resumeCondition: string | null
  closeReason: string | null
  retrospective: string | null
  closedAt: string | null
  statusChangedAt: string | null
  continuous: number
  triagedAt: string | null
  lastReviewedAt: string | null
  createdAt: string | null
  nextActionSize: NextActionSize | null
  nextActionTodoId: number | null
  workDays: string | null // JSON [2,4] (0=dom … 6=sáb)
  workStart: string | null // HH:MM
  workMinutes: number | null
  calendarEventId: string | null
  calendarAccount: string | null
  /** Tags do timer ao "Trabalhar nisso" (principal e secundária); vazio = automático. */
  workTagId?: number | null
  workTagId2?: number | null
}
export type NextActionSize = 'rapida' | 'longa'
export interface ProjectDelegation {
  id: number
  projectId: number
  action: string
  instructions: string | null
  repoPath: string
  branch: string
  worktreePath: string
  baseRef: string | null
  status: 'rodando' | 'pronta' | 'erro' | 'cancelada' | 'aceita' | 'descartada'
  output: string | null
  error: string | null
  prUrl: string | null
  createdAt: string
  finishedAt: string | null
}
export interface DelegationReview {
  commits: { hash: string; subject: string }[]
  diffStat: string
  uncommitted: string[]
  worktreeExists: boolean
}
export interface ClaudeHookStatus {
  installed: boolean
  enabled: boolean
  settingsPath: string
  scriptPath: string
  model: string
  last: { at: string; project: string | null; status: string } | null
}
export type ProjectStatus = 'incubadora' | 'fila' | 'baixa' | 'foco' | 'pausado' | 'concluido' | 'encerrado'
export type ProjectArea = 'pessoal' | 'profissional'
export type ProjectPatch = Partial<
  Pick<
    Project,
    | 'name' | 'description' | 'githubRepoUrl' | 'color' | 'claudeCommand' | 'localPath' | 'stage' | 'businessModel' | 'pricing' | 'audience'
    | 'area' | 'priority' | 'finishLine' | 'scope' | 'futureIdeas' | 'nextAction' | 'whereLeftOff' | 'blocker' | 'blockerNeed'
    | 'pauseReason' | 'resumeAt' | 'resumeCondition' | 'closeReason' | 'retrospective' | 'continuous' | 'triagedAt' | 'lastReviewedAt'
    | 'nextActionSize' | 'workTagId' | 'workTagId2' | 'nextActionTodoId'
  >
>
export interface ProjectStatusPayload {
  reason?: string | null
  resumeAt?: string | null
  resumeCondition?: string | null
  nextAction?: string | null
  retrospective?: string | null
  note?: string | null
}
export interface ProjectAlert {
  kind: string
  severity: 'alta' | 'media' | 'baixa'
  text: string
}
export interface ProjectCycle {
  id: number
  projectId: number
  name: string
  goal: string | null
  startDate: string
  dueDate: string | null
  originalDueDate: string | null
  extensions: number
  status: 'ativo' | 'concluido' | 'cancelado'
  closedAt: string | null
  retrospective: string | null
  createdAt: string
  changelog: string | null
}
export interface ProjectOverview {
  projectId: number
  minutesTotal: number
  minutes7d: number
  minutes30d: number
  openTodos: number
  doneTodos: number
  openIssues: number
  milestonesTotal: number
  milestonesDone: number
  progress: number
  lastCommitAt: string | null
  commits7d: number
  lastActivityAt: string | null
  lastActivitySource: string | null
  idleDays: number | null
  pulse: 'vivo' | 'morno' | 'frio' | 'parado'
  activeCycle: ProjectCycle | null
  hasRoadmap: boolean
  alerts: ProjectAlert[]
}
export interface ProjectEvent {
  id: number
  projectId: number
  kind: string
  fromStatus: string | null
  toStatus: string | null
  text: string | null
  createdAt: string
}
export interface ProjectNote {
  id: number
  projectId: number
  kind: 'nota' | 'link' | 'decisao'
  title: string
  body: string | null
  url: string | null
  pinned: number
  createdAt: string
}
export interface ProjectCommit {
  hash: string
  subject: string
  author: string
  date: string
  refs: string
  /** Repositório de origem (só em projeto com vários repos). */
  repo: string | null
}
/** Repositório de um projeto workspace (pasta raiz com vários repos). */
export interface ProjectRepo {
  id: number
  projectId: number
  name: string
  /** Relativo ao caminho local do projeto (ex.: "front"). */
  path: string
  githubRepoUrl: string | null
  sortOrder: number
}
/** Projeto cadastrado à parte que é um dos repositórios de um workspace (pode ser incorporado). */
export interface WorkspaceDuplicate {
  repoName: string
  projectId: number
  projectName: string
  status: string
  /** Linhas vinculadas ao projeto antigo, por tabela. */
  counts: Record<string, number>
}
export interface ProjectRepoInput {
  name: string
  path: string
  githubRepoUrl: string | null
}
export interface ProjectMilestone {
  id: number
  projectId: number
  title: string
  targetDate: string | null
  doneAt: string | null
  createdAt: string
  cycleId: number | null
  description: string | null
}



export interface GithubIssue {
  id: number
  number: number
  title: string
  state: string // open | closed
  repo: string // owner/name
  url: string | null
  labels: string | null // JSON array of label names
  milestone: string | null
  updatedAt: string | null
  local: number // 1 = criada no app (ainda pode não estar no GitHub)
  body: string | null
}

// ── Git: worktrees & branches (server/services/gitscan.ts) ───────────────────
export type GitBranchStatus = 'orphan' | 'risk' | 'forgotten' | 'active' | 'merged' | 'base'
export interface GitPullRequest {
  number: number
  state: 'OPEN' | 'MERGED' | 'CLOSED'
  url: string
  title: string
}
export interface GitBranch {
  id: string
  repoPath: string
  repoName: string
  projectId: number | null
  projectName: string | null
  branch: string | null
  isBase: boolean
  worktreePath: string | null
  worktreeMissing: boolean
  lastCommitAt: string | null
  lastCommitSubject: string | null
  lastCommitAuthor: string | null
  ahead: number
  behind: number
  upstream: string | null
  upstreamGone: boolean
  localOnly: number | null
  dirty: number | null
  untracked: number | null
  merged: boolean
  agent: boolean
  pr: GitPullRequest | null
  idleDays: number | null
  status: GitBranchStatus
}
export interface GitRepo {
  path: string
  name: string
  projectId: number | null
  projectName: string | null
  base: string
  remoteUrl: string | null
  hasRemote: boolean
  ghAvailable: boolean
  error: string | null
}
export interface GitScan {
  scannedAt: string
  staleDays: number
  repos: GitRepo[]
  branches: GitBranch[]
}
export interface GitBranchDetails {
  commits: { hash: string; subject: string; author: string; date: string }[]
  files: { status: string; path: string }[]
  diffStat: string
}
