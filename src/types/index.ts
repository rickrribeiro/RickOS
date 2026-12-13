import type { LinksWindowApi } from '../modules/links/api'
import type { AbaSafari, JanelaSafari, MotivoMantida, PedidoFechar, ResultadoSafari } from '../../shared/links/safari'
import type { FlightMonApi } from '../modules/flights/api'
import type { ChatsApi } from '../modules/chats/api'
import type { AiSuggestResult, ChatsStatus } from '../../shared/chats'
import type { IdChamadaIa, MotorIa, ParamsDe } from '../../shared/prompts/catalogo'
import type { FinanceRule, FinanceRuleSuggestion, TransactionKind, InvestmentGroupDef } from '../../shared/finance'
export type { FinanceRule, FinanceRuleSuggestion, InvestmentGroupDef } from '../../shared/finance'
import type { AiConversation, AiConversationPatch, AiConvUpdate, AiImageInput, AiPromptResponse, AiTurn, ClaudeSkillInfo, ClaudeUsageSnapshot, ConvChanges, ConvFileDiff, ConvListPage, ConvListQuery, ConvTurnsPage, SlashCommandInfo, TerminalSession } from '../../shared/aiConversations'
import type { StayFavorite, StayWatch, StayPricePoint, StaySearchHistory } from '../modules/travel-stays/types'

export interface Tag {
  id: number
  name: string
  color: string
  isProductive: number // 1 = true, 0 = false, 2 = semi-productive, 3 = productive-eros
  projectId?: number | null // tarefas com este tag contam horas para o projeto
}

export interface Task {
  id: number
  title: string
  tagId: number | null
  secondaryTagId: number | null
  startTime: string
  endTime: string | null
  studyNodeId: number | null
  projectId?: number | null
}

export interface TaskWithTag extends Task {
  projectName?: string | null
  projectColor?: string | null
  tagName: string | null
  tagColor: string | null
  tagIsProductive: number | null
  secondaryTagName: string | null
  secondaryTagColor: string | null
  studyNodeTitle: string | null
  studyTopicId: number | null
  studyTopicName: string | null
  studyTopicColor: string | null
}

export interface StudyTopicHours {
  topicId: number
  topicName: string
  minutes: number
}

export interface DailyStats {
  date: string
  totalMinutes: number
  productiveMinutes: number
  semiProductiveMinutes: number
  productiveErosMinutes: number
  isWorkDay: number
}

export interface TagStats {
  tagId: number | null
  tagName: string | null
  tagColor: string | null
  isProductive: number | null
  totalMinutes: number
}

export interface Todo {
  id: number
  title: string
  notes: string | null
  status: string // inbox | todo | doing | done
  priority: number
  dueDate: string | null
  projectId: number | null
  source: string // manual | quick-capture | github
  aiGenerated: number // 0 | 1 — created by AI
  recurrence: string | null // JSON: { type, n?, day? } | null
  type: string // projeto | compra | urgente | lembrete
  createdAt: string
  milestoneId?: number | null
  doneAt?: string | null
}

/** Filtros da página TODO, aplicados no servidor (`todos:list`). */
export interface TodoListFilters {
  search?: string
  /** 'all' | 'todo' | 'doing' | 'done' */
  status?: string
  projectId?: number | null
  type?: string
  /** 'all' | 'yes' (só recorrentes) | 'no' (sem recorrência) */
  recurring?: string
  /** Mostra as recorrentes em aberto cuja data ainda não chegou (padrão: esconde). */
  showUpcomingRecurring?: boolean
  /** Data local do cliente (YYYY-MM-DD), referência para "ainda não chegou". */
  today?: string
  /** Quantas concluídas devolver (paginação "ver mais"). */
  doneLimit?: number
}

export interface TodoListResult {
  open: Todo[]
  done: Todo[]
  /** Total de concluídas que batem com os filtros (para o "ver mais"). */
  doneTotal: number
  /** Quantas das concluídas são recorrentes (vêm primeiro em `done`). */
  doneRecurring: number
  /** Recorrentes em aberto com data futura que ficaram fora de `open`. */
  upcomingRecurring: number
}

/** Uma execução do Claude CLI com o uso de tokens reportado pelo próprio CLI. */
/** Item da central de notificações (sino da sidebar). */
export interface AppNotification {
  id: number
  createdAt: string
  title: string
  body: string
  /** Origem: automacao | agendador | ia | sistema | … */
  source: string
  /** Página aberta ao clicar (opcional). */
  page: Page | null
  readAt: string | null
}

/** Aba do sino: 'claude' = avisos do Prompt Runner; 'other' = o resto. */
export type NotificationScope = 'claude' | 'other'

export interface AppNotificationInput {
  title: string
  body?: string
  source?: string
  page?: Page | null
}

/** Configuração salva de uma chamada de IA (null = padrão). */
export interface AiChamadaConfig {
  id: string
  template: string | null
  sistema: string | null
  /** Motor escolhido (null = padrão da chamada). */
  motor: MotorIa | null
  /** Modelo/effort escolhidos para o motor em uso (null = padrão). */
  modelo: string | null
  effort: string | null
  updatedAt: string
}

export interface AiUsage {
  id: number
  createdAt: string
  source: string
  projectId: number | null
  projectName: string | null
  projectColor: string | null
  model: string | null
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheCreationTokens: number
  costUsd: number
  durationMs: number | null
  numTurns: number | null
  isError: number
}

/** Pasta da pasta de projetos do computador que parece um projeto e ainda não foi cadastrada. */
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

export interface Habit {
  id: number
  name: string
  frequency: string
  target: number
  active: number
}

export interface HabitEntry {
  habitId: number
  date: string
  completed: number
  completedAt?: string | null
}
export interface HabitCompletion {
  habitId: number
  name: string
  completedAt: string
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

export interface CalendarEvent {
  id: number
  title: string
  startTime: string
  endTime: string | null
  location: string | null
  source: string // manual | google
}

export interface Account {
  id: number
  name: string
  currency: string
  balance: number
  externalId?: string | null // conta do Open Finance (Pluggy)
  syncedAt?: string | null // última atualização do saldo pelo Open Finance
}

/** Saldo separado da conta num mês (manual; o Open Finance não manda). */
export interface AccountReserved {
  accountId: number
  month: string
  amount: number
  updatedAt: string
}

export interface Category {
  id: number
  name: string
  type: string // income | expense
  color: string
  fixedIncome?: number // receita: 1 = fixa (salário), 0 = extra
}

export interface Transaction {
  id: number
  accountId: number | null
  categoryId: number | null
  amount: number
  currency: string
  type: string // income | expense
  description: string | null
  date: string // YYYY-MM-DD
  ignoredReason?: string | null // não nulo = fora de todos os cálculos e gráficos
  externalId?: string | null // id no Pluggy (importada do Open Finance)
  pending?: number // 1 = pendente no banco; valor/descrição ainda podem mudar
  investment?: number // 1 = aplicação (saída) / resgate (entrada) de investimento: fora de receitas/gastos
  transfer?: number // 1 = transferência entre contas próprias: fora de receitas/gastos
  paymentMethod?: string | null // credito | debito | pix | ted | boleto | transferencia | saque | deposito (null = não identificada)
  recurring?: number // 1 = recorrente (detecção automática ou exceção do usuário por estabelecimento)
  installmentNumber?: number | null // parcela n (Open Finance)
  installmentTotal?: number | null // de N
  refundOf?: number | null // estorno: id da compra estornada; -1 = não parear
}

export interface RulePreviewItem {
  id: number
  date: string
  description: string | null
  amount: number
  currency: string
  type: string
  toCategoryId: number
  ruleId: number
}

export interface RecurringSuggestion {
  key: string // recurringKey do estabelecimento
  label: string // descrição mais recente
  type: string
  count: number
  avgAmount: number
  currency: string
  lastDate: string
}

export interface PluggySyncResult {
  imported: number
  updated: number
  skipped: number
  /** pendentes que estavam no app mas o banco não devolve mais (canceladas/substituídas) */
  vanishedPending: { id: number; date: string; description: string | null; amount: number; currency: string }[]
}

export interface Budget {
  id: number
  categoryId: number | null
  month: string // YYYY-MM
  amount: number
}

export interface Investment {
  id: number
  name: string
  type: string | null
  amount: number
  currency: string
  externalId?: string | null // id no Pluggy (sincronizado do Open Finance)
  externalName?: string | null // nome como o banco mandou
  details?: string | null // JSON InvestmentDetails
  groupKey?: string | null // grupo escolhido (null = inferido pelo tipo)
}

export interface InvestmentMovement {
  externalId: string
  externalInvestmentId: string
  investmentName: string | null // ticker ou nome
  investmentKind: string | null // Ação, FII, BDR, CDB…
  date: string // YYYY-MM-DD
  type: string // BUY | SELL | INTEREST | TAX | TRANSFER | AMORTIZATION
  movementType: string | null
  amount: number
  netAmount: number | null
  quantity: number | null
}

export interface PluggyInvestmentSyncResult {
  created: number
  updated: number
  closed: number
  movements?: number
  vanished: { id: number; name: string }[]
}
export interface InvestmentHistory {
  id: number
  investmentId: number
  month: string // YYYY-MM
  amount: number
  closed?: number // 1 = encerrado a partir deste mês
}

/** Tentativa de backup (server/backup/servico.ts), sem caminhos nem segredos. */
export interface BackupTentativa {
  quando: string
  motivo: string
  ok: boolean
  duracaoMs: number
  bloqueioMs?: number
  snapshot?: string
  arquivos?: number
  erro?: string
  avisos?: string[]
}
export interface BackupEstado {
  configurado: boolean
  ativo: boolean
  intervaloHoras: number
  ultimaTentativa: BackupTentativa | null
  ultimoSucesso: BackupTentativa | null
}

export interface ExportDbResult {
  ok: boolean
  target?: 'local' | 'drive'
  message?: string
  error?: string
  link?: string | null
}

export interface Trip {
  id: number
  origin: string | null
  destination: string
  startDate: string | null
  endDate: string | null
  budget: number | null
  currency: string
  status: string
}

export interface TripDocument {
  tripId: number
  item: string
  checked: number
}

export interface Skill {
  id: string
  name: string
  description: string | null
  category: string | null
  tags: string // JSON array
  content: string
  isFavorite: number
  usageCount: number
  createdAt: string
  updatedAt: string
}

export interface Agent {
  id: string
  name: string
  description: string | null
  role: string | null
  systemPrompt: string
  defaultSkillIds: string // JSON array
  tags: string // JSON array
  isFavorite: number
  /** Projeto do agente; null = genérico. */
  projectId: number | null
  createdAt: string
  updatedAt: string
}

export interface PromptExecution {
  id: string
  createdAt: string
  agentId: string | null
  skillIds: string // JSON array
  userPrompt: string
  finalPrompt: string
  response: string | null
}

export interface StudyTopic {
  id: number
  name: string
  category: string | null
  status: string // studying | planned | paused | completed
  targetDate: string | null
  priority: number
  color: string
  createdAt: string
}
export interface StudyNode {
  id: number
  topicId: number
  parentId: number | null
  title: string
  description: string | null
  status: string // todo | doing | done
  orderIndex: number
  estimatedHours: number | null
  completedAt: string | null
  createdAt: string
}
export interface StudyNote {
  id: number
  topicId: number
  nodeId: number | null
  content: string
  updatedAt: string
}
export interface StudyFlashcard {
  id: number
  topicId: number
  nodeId: number | null
  front: string
  back: string
  easeFactor: number
  intervalDays: number
  repetitions: number
  nextReviewAt: string | null
  lastReviewedAt: string | null
  createdAt: string
}
export interface StudyBundle {
  topic: StudyTopic
  nodes: StudyNode[]
  notes: StudyNote[]
  flashcards: StudyFlashcard[]
}
export interface StudyQuizAttempt {
  id: number
  topicId: number
  score: number
  total: number
  durationMs: number | null
  createdAt: string
}
export interface Contact {
  id: number
  name: string
  location: string | null
  country: string | null
  state: string | null
  birthday: string | null
  interests: string | null
  context: string | null
  lastContactAt: string | null
  nextFollowUp: string | null
  createdAt: string
  /** Central de Mensagens: prioridade do relacionamento e VIP. */
  priority?: 'alta' | 'normal' | 'baixa' | null
  vip?: number | null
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

export interface Rule {
  id: number
  type: string
  enabled: number
  params: string
  lastFiredAt: string | null
  createdAt: string
}
export interface ScheduledJob {
  id: number
  name: string
  prompt: string
  hour: number
  enabled: number
  lastRunAt: string | null
  createdAt: string
}
export interface Goal {
  id: number
  month: string // YYYY-MM
  title: string
  kind: string // free | project | study
  refId: number | null
  target: number
  current: number
  unit: string | null
  done: number
  createdAt: string
}
export type StudyIoResult = { ok: boolean; topicId?: number; message?: string; error?: string }

/** Páginas ainda registradas à mão (App.tsx `PAGINAS_LEGADAS`); as de módulos com manifesto vêm de src/modulos. */
export type PaginaLegada =
  // Time Tracker (existente)
  | 'timeline'
  | 'calendar'
  | 'tags'
  | 'dashboard'
  | 'tasks'
  // Dashboard central
  | 'home'
  // Organização
  | 'inbox'
  | 'todo'
  | 'braindump'
  | 'habits'
  | 'goals'
  | 'automations'
  // Pessoal
  | 'memory'
  // Social
  | 'crm'
  | 'chats'
  // Estudos (Learning OS)
  | 'estudos'
  | 'estudos-topic'
  | 'estudos-review'
  | 'estudos-test'
  // Projetos
  | 'projects'
  | 'project'
  | 'issues'
  | 'worktrees'
  // Finanças
  | 'finance-dashboard'
  | 'transactions'
  | 'budget'
  | 'finance-rules'
  | 'investments'
  | 'reports'
  // Viagens
  | 'stays'
  | 'trip-monitoring'
  | 'flight-monitor'
  | 'destinations'
  | 'itinerary'
  // Jarvis
  | 'jarvis'
  // IA
  | 'ai-skills'
  | 'ai-agents'
  | 'ai-runner'
  | 'ai-history'
  // Configurações
  | 'settings'
  | 'links'

export type Page = PaginaLegada | import('../modulos').PaginaDeModulos

/**
 * Native bridge — only present inside the Electron app (see electron/preload).
 * Every feature must also work without it (web/phone): always use `window.desktop?.`.
 */
export interface DesktopBridge {
  /** Base URL of the rickOS server the app talks to (embedded or remote). */
  serverUrl: string
  /** Global shortcut Cmd/Ctrl+Shift+Space → open quick capture. Returns unsubscribe. */
  onQuickCapture: (cb: () => void) => () => void
  /** Native OS notification. */
  notify: (title: string, body: string) => void
  /** Open a URL in the system browser. */
  openExternal: (url: string) => void
  /** Captura de abas do Safari (Links, LK-308): só no app desktop do macOS. */
  safari?: {
    estado: () => Promise<ResultadoSafari<{ rodando: boolean; janelas: JanelaSafari[] }>>
    ler: (ids: number[]) => Promise<ResultadoSafari<{ abas: AbaSafari[]; faltando: number[] }>>
    mostrar: (id: number) => Promise<ResultadoSafari<null>>
    fechar: (pedidos: PedidoFechar[]) => Promise<ResultadoSafari<{ fechadas: PedidoFechar[]; mantidas: Array<{ pedido: PedidoFechar; motivo: MotivoMantida }> }>>
  }
}

declare global {
  interface Window {
    desktop?: DesktopBridge
    /** Namespaces legados (declarados aqui) + os dos manifestos de módulo (`ApiDosModulos`, src/modulos). */
    api: import('../modulos').ApiDosModulos & {
      tags: {
        getAll: () => Promise<Tag[]>
        create: (name: string, color: string, isProductive: number) => Promise<Tag>
        update: (id: number, name: string, color: string, isProductive: number) => Promise<Tag>
        delete: (id: number) => Promise<void>
      }
      tasks: {
        getAll: () => Promise<TaskWithTag[]>
        getForRange: (startDate: string, endDate: string) => Promise<TaskWithTag[]>
        getActive: () => Promise<TaskWithTag | null>
        start: (title: string, tagId: number | null, secondaryTagId: number | null, startTime?: string, studyNodeId?: number | null, projectId?: number | null) => Promise<Task>
        setProject: (taskId: number, projectId: number | null) => Promise<void>
        stop: (id: number, endTime?: string) => Promise<Task>
        update: (
          id: number,
          title: string,
          tagId: number | null,
          secondaryTagId: number | null,
          startTime: string,
          endTime: string | null
        ) => Promise<Task>
        delete: (id: number) => Promise<void>
        add: (
          title: string,
          tagId: number | null,
          secondaryTagId: number | null,
          startTime: string,
          endTime: string | null,
          studyNodeId?: number | null
        ) => Promise<Task>
        stopAll: (endTime: string) => Promise<void>
        studyHours: () => Promise<StudyTopicHours[]>
      }
      stats: {
        daily: (startDate: string, endDate: string) => Promise<DailyStats[]>
        byTag: (startDate: string, endDate: string) => Promise<TagStats[]>
      }
      dayConfig: {
        update: (date: string, isWorkDay: number) => Promise<void>
      }
      inbox: {
        ocr: (base64: string, ext: string) => Promise<{ ok: boolean; output?: string; error?: string }>
      }
      stays: {
        favorites: () => Promise<StayFavorite[]>
        addFavorite: (f: StayFavorite) => Promise<void>
        removeFavorite: (id: string) => Promise<void>
        watches: () => Promise<StayWatch[]>
        addWatch: (w: StayWatch) => Promise<void>
        updateWatchPrice: (id: string, current: number, best: number, at: string) => Promise<void>
        removeWatch: (id: string) => Promise<void>
        priceHistory: (watchId: string) => Promise<StayPricePoint[]>
        addPricePoint: (p: StayPricePoint) => Promise<void>
        searchHistory: () => Promise<StaySearchHistory[]>
        addSearchHistory: (filters: string) => Promise<void>
      }
      contacts: {
        getAll: () => Promise<Contact[]>
        create: (name: string, location: string | null, country: string | null, state: string | null, birthday: string | null, interests: string | null, context: string | null, nextFollowUp: string | null) => Promise<Contact>
        update: (id: number, name: string, location: string | null, country: string | null, state: string | null, birthday: string | null, interests: string | null, context: string | null, lastContactAt: string | null, nextFollowUp: string | null) => Promise<Contact>
        log: (id: number) => Promise<Contact>
        delete: (id: number) => Promise<void>
      }
      notifications: {
        list: (limit?: number) => Promise<AppNotification[]>
        unreadCount: () => Promise<number>
        create: (n: AppNotificationInput) => Promise<AppNotification | null>
        markRead: (id: number, read?: boolean) => Promise<void>
        markAllRead: (scope?: NotificationScope) => Promise<void>
        delete: (id: number) => Promise<void>
        clear: (onlyRead?: boolean, scope?: NotificationScope) => Promise<void>
      }
      rules: {
        getAll: () => Promise<Rule[]>
        create: (type: string, params: string) => Promise<Rule>
        update: (id: number, enabled: number, params: string) => Promise<void>
        delete: (id: number) => Promise<void>
      }
      jobs: {
        getAll: () => Promise<ScheduledJob[]>
        create: (name: string, prompt: string, hour: number) => Promise<ScheduledJob>
        update: (id: number, name: string, prompt: string, hour: number, enabled: number) => Promise<void>
        delete: (id: number) => Promise<void>
      }
      goals: {
        getForMonth: (month: string) => Promise<Goal[]>
        create: (month: string, title: string, kind: string, refId: number | null, target: number, unit: string | null) => Promise<Goal>
        update: (id: number, title: string, target: number, current: number, unit: string | null, done: number) => Promise<Goal>
        delete: (id: number) => Promise<void>
      }
      todos: {
        getAll: (status?: string) => Promise<Todo[]>
        list: (filters: TodoListFilters) => Promise<TodoListResult>
        create: (
          title: string,
          notes: string | null,
          status: string,
          source: string,
          priority?: number,
          dueDate?: string | null,
          projectId?: number | null,
          aiGenerated?: number,
          recurrence?: string | null,
          type?: string
        ) => Promise<Todo>
        update: (
          id: number,
          title: string,
          notes: string | null,
          status: string,
          priority: number,
          dueDate: string | null,
          projectId: number | null,
          recurrence?: string | null,
          type?: string
        ) => Promise<Todo>
        delete: (id: number) => Promise<void>
      }
      projects: {
        getAll: () => Promise<Project[]>
        create: (
          name: string,
          description: string | null,
          githubRepoUrl: string | null,
          color: string,
          claudeCommand: string | null,
          localPath?: string | null,
          stage?: string,
          businessModel?: string | null,
          pricing?: string | null,
          audience?: string | null
        ) => Promise<Project>
        update: (
          id: number,
          name: string,
          description: string | null,
          githubRepoUrl: string | null,
          color: string,
          archived: number,
          claudeCommand: string | null,
          localPath?: string | null,
          stage?: string,
          businessModel?: string | null,
          pricing?: string | null,
          audience?: string | null
        ) => Promise<Project>
        setStage: (id: number, stage: string) => Promise<void>
        delete: (id: number) => Promise<void>
        suggestions: () => Promise<ProjectSuggestionsResult>
        ignoreSuggestion: (path: string) => Promise<void>
        restoreSuggestions: () => Promise<void>
        repos: (projectId?: number) => Promise<ProjectRepo[]>
        setRepos: (projectId: number, repos: ProjectRepoInput[]) => Promise<ProjectRepo[]>
        detectRepos: (localPath: string) => Promise<{ rootIsRepo: boolean; repos: ProjectRepoInput[] }>
        workspaceDuplicates: (projectId: number) => Promise<WorkspaceDuplicate[]>
        absorb: (targetId: number, sourceId: number) => Promise<boolean>
        get: (id: number) => Promise<Project | null>
        patch: (id: number, fields: ProjectPatch) => Promise<Project>
        setStatus: (id: number, status: ProjectStatus, payload?: ProjectStatusPayload) => Promise<Project>
        completeNextAction: (id: number, next: string | null, size?: NextActionSize | null, todoId?: number | null) => Promise<Project>
        setSchedule: (projectId: number, days: number[], start: string | null, minutes: number | null, syncCalendar: boolean) => Promise<{ eventLink: string | null }>
        hookStatus: () => Promise<ClaudeHookStatus>
        hookInstall: () => Promise<ClaudeHookStatus>
        hookUninstall: () => Promise<ClaudeHookStatus>
        hookConfig: (enabled: boolean, model: string | null) => Promise<ClaudeHookStatus>
        overview: () => Promise<ProjectOverview[]>
        events: (projectId?: number | null, limit?: number) => Promise<ProjectEvent[]>
        addEvent: (projectId: number, kind: string, text: string | null) => Promise<void>
        commits: (projectId: number, limit?: number) => Promise<ProjectCommit[]>
        tasks: (projectId: number, limit?: number) => Promise<TaskWithTag[]>
        hours: (from: string, to: string) => Promise<{ projectId: number; minutes: number }[]>
        unlinkedTags: () => Promise<{ tagId: number; tagName: string; tagColor: string; minutes: number }[]>
        linkTodos: (todoIds: number[], projectId: number | null, milestoneId?: number | null) => Promise<void>
        setTodoMilestone: (todoId: number, milestoneId: number | null) => Promise<void>
        linkTag: (tagId: number, projectId: number | null) => Promise<void>
        roadmap: (projectId: number) => Promise<{ path: string | null; exists: boolean; content: string }>
        roadmapSet: (projectId: number, line: number, expected: string, mark: ' ' | 'x' | '~' | '-') => Promise<{ content: string }>
        roadmapCreate: (projectId: number) => Promise<{ content: string }>
        roadmapSetMany: (projectId: number, items: { line: number; expected: string }[], mark: ' ' | 'x' | '~' | '-') => Promise<{ content: string }>
        roadmapNumber: (projectId: number) => Promise<{ content: string; added: number }>
        radarCheck: () => Promise<number>
        onChanged: (cb: () => void) => () => void
      }
      milestones: {
        getAll: () => Promise<ProjectMilestone[]>
        create: (projectId: number, title: string, targetDate: string | null) => Promise<ProjectMilestone>
        toggle: (id: number, done: number) => Promise<void>
        delete: (id: number) => Promise<void>
        update: (id: number, title: string, targetDate: string | null, cycleId: number | null, description: string | null) => Promise<void>
      }
      cycles: {
        getAll: (projectId?: number | null) => Promise<ProjectCycle[]>
        create: (projectId: number, name: string, goal: string | null, startDate: string, dueDate: string | null) => Promise<ProjectCycle>
        update: (id: number, name: string, goal: string | null, dueDate: string | null) => Promise<void>
        extend: (id: number, newDueDate: string, reason: string | null) => Promise<void>
        close: (id: number, status: 'concluido' | 'cancelado', retrospective: string | null) => Promise<void>
        delete: (id: number) => Promise<void>
        changelog: (id: number, useAi: boolean) => Promise<string>
        commits: (id: number) => Promise<{ hash: string; subject: string; date: string }[]>
      }
      delegations: {
        getAll: (projectId?: number | null) => Promise<ProjectDelegation[]>
        start: (projectId: number, action: string | null, instructions: string | null) => Promise<ProjectDelegation>
        /** O Claude analisa a tarefa e devolve um prompt (nada é executado). */
        draftPrompt: (projectId: number, action: string | null, instructions: string | null) => Promise<string>
        cancel: (id: number) => Promise<void>
        review: (id: number) => Promise<DelegationReview>
        discard: (id: number) => Promise<void>
        accept: (id: number) => Promise<void>
        pr: (id: number) => Promise<{ url: string }>
      }
      projectNotes: {
        getAll: (projectId: number) => Promise<ProjectNote[]>
        save: (note: { id?: number | null; projectId: number; kind: string; title: string; body: string | null; url: string | null; pinned?: number }) => Promise<ProjectNote>
        delete: (id: number) => Promise<void>
      }
      habits: {
        getAll: () => Promise<Habit[]>
        create: (name: string, frequency: string, target: number) => Promise<Habit>
        update: (id: number, name: string, frequency: string, target: number, active: number) => Promise<Habit>
        delete: (id: number) => Promise<void>
        getEntries: (date: string) => Promise<HabitEntry[]>
        getEntriesRange: (startDate: string, endDate: string) => Promise<HabitEntry[]>
        toggleEntry: (habitId: number, date: string, completed: number) => Promise<void>
        completionsForDate: (date: string) => Promise<HabitCompletion[]>
      }
      settings: {
        get: (key: string) => Promise<string | null>
        set: (key: string, value: string) => Promise<void>
        getAll: () => Promise<Record<string, string>>
      }
      github: {
        getIssues: () => Promise<GithubIssue[]>
        sync: () => Promise<number>
        createLocal: (repo: string, title: string, body: string | null) => Promise<GithubIssue>
        deleteIssue: (id: number) => Promise<void>
        createOnGithub: (id: number) => Promise<GithubIssue>
      }
      git: {
        scan: (opts?: { prs?: boolean; refreshPrs?: boolean }) => Promise<GitScan>
        summary: () => Promise<GitScan>
        details: (repoPath: string, branch: string | null, worktreePath: string | null) => Promise<GitBranchDetails>
        prune: (repoPath: string) => Promise<string>
        fetch: (repoPath: string) => Promise<string>
        deleteBranch: (repoPath: string, branch: string) => Promise<string>
        createPr: (repoPath: string, branch: string) => Promise<{ url: string }>
        openPath: (target: string, app: 'vscode' | 'finder' | 'terminal') => Promise<void>
      }
      calendar: {
        upcoming: (fromISO: string, limit: number) => Promise<CalendarEvent[]>
        range: (startISO: string, endISO: string) => Promise<CalendarEvent[]>
        create: (title: string, startTime: string, endTime: string | null, location: string | null) => Promise<CalendarEvent>
        delete: (id: number) => Promise<void>
      }
      google: {
        connect: () => Promise<boolean>
        status: () => Promise<boolean>
        accounts: () => Promise<string[]>
        disconnect: () => Promise<void>
        disconnectAccount: (email: string) => Promise<void>
        sync: () => Promise<number>
      }
      accounts: {
        getAll: () => Promise<Account[]>
        create: (name: string, currency: string, balance: number) => Promise<Account>
        update: (id: number, name: string, currency: string, balance: number) => Promise<void>
        delete: (id: number) => Promise<void>
      }
      accountsHistory: {
        balances: () => Promise<{ accountId: number; month: string; balance: number; syncedAt: string }[]>
        reserved: () => Promise<AccountReserved[]>
        setReserved: (accountId: number, month: string, amount: number) => Promise<void>
      }
      financeRules: {
        getAll: () => Promise<FinanceRule[]>
        create: (categoryId: number, keywords: string) => Promise<void>
        update: (id: number, categoryId: number, keywords: string, active: boolean) => Promise<void>
        delete: (id: number) => Promise<void>
        move: (id: number, dir: -1 | 1) => Promise<void>
        preview: (month?: string) => Promise<RulePreviewItem[]>
        apply: (changes: { id: number; categoryId: number }[]) => Promise<void>
        /** Sugestões da IA pendentes de aprovação. */
        suggestions: () => Promise<FinanceRuleSuggestion[]>
        /** true enquanto uma análise está rodando no servidor. */
        analyzing: () => Promise<boolean>
        /** Roda a IA em `month` (ou todos os meses) e devolve as pendentes. */
        suggest: (month?: string) => Promise<FinanceRuleSuggestion[]>
        approveSuggestion: (id: number, categoryId: number, keywords: string) => Promise<void>
        rejectSuggestion: (id: number) => Promise<void>
      }
      categories: {
        getAll: () => Promise<Category[]>
        create: (name: string, type: string, color: string) => Promise<Category>
        update: (id: number, name: string, color: string) => Promise<void>
        setFixedIncome: (id: number, fixed: boolean) => Promise<void>
        delete: (id: number) => Promise<void>
      }
      transactions: {
        getAll: (month?: string) => Promise<Transaction[]>
        create: (accountId: number | null, categoryId: number | null, amount: number, currency: string, type: string, description: string | null, date: string) => Promise<Transaction>
        update: (id: number, accountId: number | null, categoryId: number | null, amount: number, currency: string, type: string, description: string | null, date: string) => Promise<void>
        delete: (id: number) => Promise<void>
        setIgnored: (id: number, reason: string | null) => Promise<void>
        setKind: (id: number, kind: TransactionKind) => Promise<void>
        setPaymentMethod: (id: number, method: string | null) => Promise<void>
        recurringOverrides: () => Promise<{ key: string; recurring: number }[]>
        setRecurring: (key: string, recurring: boolean | null) => Promise<number>
        recurringSuggestions: () => Promise<RecurringSuggestion[]>
        bulk: (rows: Omit<Transaction, 'id'>[]) => Promise<number>
      }
      budgets: {
        getForMonth: (month: string) => Promise<Budget[]>
        set: (categoryId: number, month: string, amount: number) => Promise<void>
      }
      investments: {
        getAll: () => Promise<Investment[]>
        history: () => Promise<InvestmentHistory[]>
        create: (name: string, type: string | null, amount: number, currency: string, month?: string, groupKey?: string | null) => Promise<Investment>
        setGroup: (id: number, groupKey: string | null) => Promise<void>
        setValue: (investmentId: number, month: string, amount: number) => Promise<void>
        delete: (id: number) => Promise<void>
        close: (id: number, month: string) => Promise<void>
        rename: (id: number, name: string) => Promise<void>
        movements: () => Promise<InvestmentMovement[]>
      }
      investmentGroups: {
        getAll: () => Promise<InvestmentGroupDef[]>
        create: (label: string, icon: string) => Promise<InvestmentGroupDef>
        update: (key: string, label: string, icon: string) => Promise<void>
        delete: (key: string) => Promise<void>
        move: (key: string, dir: -1 | 1) => Promise<void>
      }
      pluggy: {
        syncInvestments: () => Promise<PluggyInvestmentSyncResult>
        sync: (month?: string) => Promise<PluggySyncResult>
        status: () => Promise<boolean>
        connectToken: () => Promise<string>
      }
      trips: {
        getAll: () => Promise<Trip[]>
        create: (origin: string | null, destination: string, startDate: string | null, endDate: string | null, budget: number | null, currency: string, status: string) => Promise<Trip>
        update: (id: number, origin: string | null, destination: string, startDate: string | null, endDate: string | null, budget: number | null, currency: string, status: string) => Promise<void>
        delete: (id: number) => Promise<void>
      }
      flightMon: FlightMonApi
      chats: ChatsApi & {
        onUpdated: (cb: (p: { chatIds: number[] }) => void) => () => void
        onStatus: (cb: (s: ChatsStatus) => void) => () => void
        onAi: (cb: (r: AiSuggestResult) => void) => () => void
      }
      memory: import('../modules/memory/api').MemoryWindowApi
      estudos: import('../modules/estudos/api').EstudosWindowApi
      news: {
        state: () => Promise<import('../../shared/news').NewsState>
        setCategories: (list: string[]) => Promise<string[]>
        setGeminiKey: (value: string) => Promise<import('../../shared/news').NewsConfig>
        /** `only`: refaz só essas categorias (mantém o resto do resumo salvo). */
        generate: (targetDate: string, tzOffsetMin: number, only?: string[]) => Promise<import('../../shared/news').NewsDigest>
        markRead: (url: string) => Promise<number>
        onUpdated: (cb: () => void) => () => void
      }
      chatgpt: {
        estado: () => Promise<import('../../shared/chatgpt').EstadoChatgpt>
        conectar: () => Promise<{ url: string }>
        cancelarConexao: () => Promise<void>
        desconectar: () => Promise<{ revogado: boolean }>
        modelos: () => Promise<import('../../shared/chatgpt').ModeloChatgpt[]>
        testar: (input: { modelo: string; effort: string | null; prompt: string; verbosity?: 'low' | 'medium' | 'high' | null }) => Promise<{ runId: string }>
        cancelar: (runId: string) => Promise<void>
        execucoes: () => Promise<(import('../../shared/chatgpt').MetaExecucaoChatgpt & { texto: string })[]>
        onEstado: (cb: (e: import('../../shared/chatgpt').EstadoChatgpt) => void) => () => void
        onRun: (cb: (r: import('../../shared/chatgpt').MetaExecucaoChatgpt & { texto: string }) => void) => () => void
        onDelta: (cb: (d: { runId: string; texto: string }) => void) => () => void
      }
      tripDocs: {
        get: (tripId: number) => Promise<TripDocument[]>
        set: (tripId: number, item: string, checked: number) => Promise<void>
      }
      ai: {
        /** Execução única de uma chamada do catálogo (o servidor monta o prompt e escolhe o motor). */
        executar: <K extends IdChamadaIa>(chamada: K, params: ParamsDe<K>, opts?: { projectId?: number | null; source?: string }) => Promise<string>
        usage: (from: string, to: string) => Promise<AiUsage[]>
        start: <K extends IdChamadaIa>(params: {
          /** Chamada do catálogo de IA + dados: o servidor monta o prompt e escolhe motor/modelo/effort. */
          chamada: K
          params: ParamsDe<K>
          projectId?: number | null
          agentId?: string | null
          skillIds?: string
          userPrompt?: string
          save?: boolean
          permission?: 'allowlist' | 'execute'
          /** Módulo de origem (contabilidade de tokens). */
          source?: string
        }) => Promise<string>
        getRun: (runId: string) => Promise<{ status: 'running' | 'done' | 'error' | 'cancelled'; output: string; error: string | null } | null>
        cancel: (runId: string) => Promise<boolean>
        onChunk: (cb: (runId: string | undefined, text: string) => void) => () => void
        onDone: (cb: (payload: { runId: string; ok: boolean; output: string; error: string | null }) => void) => () => void
      }
      /** Catálogo de chamadas de IA: prompt sobrescrito pelo usuário (Configurações → IA). */
      iaChamadas: {
        listar: () => Promise<AiChamadaConfig[]>
        salvarPrompt: (id: IdChamadaIa, template: string | null, sistema: string | null) => Promise<AiChamadaConfig | null>
        reverterPrompt: (id: IdChamadaIa) => Promise<boolean>
        /** null = voltar ao motor padrão da chamada. */
        salvarMotor: (id: IdChamadaIa, motor: MotorIa | null) => Promise<AiChamadaConfig | null>
        /** Modelo/effort para o motor em uso (null = padrão). */
        salvarModelo: (id: IdChamadaIa, modelo: string | null, effort: string | null) => Promise<AiChamadaConfig | null>
        /** Padrões que não vêm do app (Codex: ~/.codex/config.toml). */
        padroesMotores: () => Promise<{ codex: { modelo: string | null; effort: string | null } }>
        /** Só monta o texto (chamadas do tipo 'texto'), já com o prompt sobrescrito, se houver. */
        montar: <K extends IdChamadaIa>(id: K, params: ParamsDe<K>) => Promise<string>
      }
      claudeSkills: {
        list: (fresh?: boolean) => Promise<ClaudeSkillInfo[]>
        read: (id: string) => Promise<{ info: ClaudeSkillInfo; content: string }>
        save: (id: string, content: string) => Promise<ClaudeSkillInfo>
      }
      conv: {
        list: (query?: ConvListQuery) => Promise<ConvListPage>
        get: (id: string, opts?: { limit?: number; sinceId?: number | null }) => Promise<{ conversation: AiConversation; turns: AiTurn[]; hasMoreTurns: boolean } | null>
        olderTurns: (id: string, beforeId: number, limit?: number) => Promise<ConvTurnsPage>
        create: (params: AiConversationPatch) => Promise<AiConversation>
        update: (id: string, patch: AiConversationPatch) => Promise<AiConversation | null>
        delete: (id: string, removeWorktree?: boolean) => Promise<boolean>
        send: (id: string, text: string, images?: AiImageInput[]) => Promise<boolean>
        fork: (id: string) => Promise<AiConversation>
        changes: (id: string) => Promise<ConvChanges>
        fileDiff: (id: string, path: string, repo?: string | null) => Promise<ConvFileDiff>
        commit: (id: string, message: string, paths?: string[] | null, repo?: string | null) => Promise<string>
        discard: (id: string, path: string, repo?: string | null) => Promise<boolean>
        pr: (id: string, repo?: string | null) => Promise<string>
        suggestCommit: (id: string, repo?: string | null) => Promise<string>
        removeWorktree: (id: string) => Promise<boolean>
        cancel: (id: string) => Promise<boolean>
        markSeen: (id: string) => Promise<boolean>
        slashCommands: (id: string | null, projectId?: number | null) => Promise<SlashCommandInfo[]>
        respond: (id: string, requestId: string, response: AiPromptResponse) => Promise<boolean>
        removeQueued: (id: string, index: number) => Promise<void>
        usageLimits: (refresh?: boolean) => Promise<ClaudeUsageSnapshot>
        terminalSessions: () => Promise<TerminalSession[]>
        importTerminal: (sessionId: string, configDir?: string | null) => Promise<AiConversation>
        resync: (id: string) => Promise<{ updated: boolean }>
        terminalCommand: (id: string) => Promise<string | null>
        onUpdate: (cb: (u: AiConvUpdate) => void) => () => void
        onReconnect: (cb: () => void) => () => void
      }
      skills: {
        getAll: () => Promise<Skill[]>
        create: (name: string, description: string | null, category: string | null, tags: string, content: string) => Promise<Skill>
        update: (id: string, name: string, description: string | null, category: string | null, tags: string, content: string) => Promise<Skill>
        delete: (id: string) => Promise<void>
        toggleFavorite: (id: string) => Promise<void>
        export: (id: string) => Promise<boolean>
        import: () => Promise<Skill | null>
      }
      agents: {
        getAll: () => Promise<Agent[]>
        create: (name: string, description: string | null, role: string | null, systemPrompt: string, defaultSkillIds: string, tags: string, projectId: number | null) => Promise<Agent>
        update: (id: string, name: string, description: string | null, role: string | null, systemPrompt: string, defaultSkillIds: string, tags: string, projectId: number | null) => Promise<Agent>
        delete: (id: string) => Promise<void>
        toggleFavorite: (id: string) => Promise<void>
        export: (id: string) => Promise<boolean>
        import: () => Promise<Agent | null>
      }
      executions: {
        getAll: () => Promise<PromptExecution[]>
        create: (agentId: string | null, skillIds: string, userPrompt: string, finalPrompt: string, response: string | null) => Promise<PromptExecution>
        delete: (id: string) => Promise<void>
      }
      links: LinksWindowApi
      study: {
        topics: () => Promise<StudyTopic[]>
        createTopic: (name: string, category: string | null, status: string, targetDate: string | null, priority: number, color: string) => Promise<StudyTopic>
        updateTopic: (id: number, name: string, category: string | null, status: string, targetDate: string | null, priority: number, color: string) => Promise<StudyTopic>
        deleteTopic: (id: number) => Promise<void>
        nodes: (topicId: number) => Promise<StudyNode[]>
        allNodes: () => Promise<StudyNode[]>
        allNotes: () => Promise<StudyNote[]>
        createNode: (topicId: number, parentId: number | null, title: string, description: string | null, estimatedHours: number | null) => Promise<StudyNode>
        updateNode: (id: number, title: string, description: string | null, status: string, estimatedHours: number | null) => Promise<StudyNode>
        deleteNode: (id: number) => Promise<void>
        moveNode: (id: number, dir: 'up' | 'down') => Promise<void>
        reorderNode: (id: number, newParentId: number | null, newIndex: number) => Promise<void>
        getNote: (topicId: number, nodeId: number | null) => Promise<StudyNote | null>
        saveNote: (topicId: number, nodeId: number | null, content: string) => Promise<StudyNote>
        flashcards: (topicId?: number) => Promise<StudyFlashcard[]>
        due: (nowISO: string) => Promise<StudyFlashcard[]>
        createFlashcard: (topicId: number, nodeId: number | null, front: string, back: string) => Promise<StudyFlashcard>
        updateFlashcard: (id: number, front: string, back: string) => Promise<StudyFlashcard>
        deleteFlashcard: (id: number) => Promise<void>
        reviewFlashcard: (id: number, easeFactor: number, intervalDays: number, repetitions: number, nextReviewAt: string, lastReviewedAt: string, rating?: string | null) => Promise<StudyFlashcard>
        reviewCountsByDay: (startISO: string, endISO: string) => Promise<{ date: string; count: number }[]>
        quizAttempts: (topicId: number) => Promise<StudyQuizAttempt[]>
        saveQuizAttempt: (topicId: number, score: number, total: number, durationMs: number | null) => Promise<StudyQuizAttempt>
        exportMarkdown: (topicId: number) => Promise<StudyIoResult>
        exportJson: (topicId: number) => Promise<boolean>
        importJson: () => Promise<StudyIoResult>
        exportFolder: (topicId: number) => Promise<StudyIoResult>
        importFolder: () => Promise<StudyIoResult>
      }
      on: {
        quickCapture: (cb: () => void) => () => void
        calendarUpdated: (cb: () => void) => () => void
      }
      backup: {
        estado: () => Promise<BackupEstado>
        executar: () => Promise<BackupTentativa>
      }
      app: {
        exportDbToDevice: () => Promise<ExportDbResult>
        exportDbToDrive: (email: string) => Promise<ExportDbResult>
        dbSize: () => Promise<number>
        importDb: () => Promise<boolean>
        snapshots: () => Promise<{ name: string; path: string; date: string; size: number }[]>
        restoreSnapshot: (snapPath: string) => Promise<boolean>
        /** false = recusada ou bloqueada (pedido ao navegador não feito). */
        openExternal: (url: string) => Promise<boolean>
      }
    }
  }
}
