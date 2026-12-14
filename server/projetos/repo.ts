import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'
import { tt } from '../i18n'
import { desvincularAgentesDoProjetoNaTransacao } from '../agentes/publico'
import {
  concluirTarefaNaTransacao,
  definirMarcoDaTarefaNaTransacao,
  inserirTarefaDeProjetoNaTransacao,
  reatribuirProjetoNaTransacao as reatribuirTarefasNaTransacao,
  vincularTarefaNaTransacao,
  type DbTodo
} from '../tarefas/publico'
import { getTasksForProject, reatribuirProjetoNaTransacao as reatribuirTempoNaTransacao, type DbTaskWithTag } from '../timetracker/publico'
import { reatribuirProjetoNaTransacao as reatribuirConversasNaTransacao } from '../aiconv/publico'
import { reatribuirProjetoDoUsoNaTransacao } from '../ia/uso'

/**
 * Persistência de Projetos (projetos, repositórios de workspace, marcos, situação/próxima ação, histórico, ciclos,
 * notas, vínculos, números e delegações; tabelas do módulo `projetos`). Movido de server/database/queries.ts sem
 * mudança de comportamento (Fase 5, Onda 4; diferencial em __tests__/diferencial.test.ts). Os bugs registrados
 * na Fase 5 foram corrigidos na Fase 5b, cada um com teste.
 */

function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

function lastInsertId(db: Conexao): number {
  return db.ultimoId
}

// ══════════════════════════════════════════════════════════════════════════════
// RickOS modules — reference CRUD (Inbox/TODO, Projects, Habits)
// ══════════════════════════════════════════════════════════════════════════════

export interface DbProject {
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
  status: string
  area: string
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
  nextActionSize: string | null
  nextActionTodoId: number | null
  workDays: string | null
  workStart: string | null
  workMinutes: number | null
  calendarEventId: string | null
  calendarAccount: string | null
  /** Tags do timer ao "Trabalhar nisso" (principal e secundária). */
  workTagId: number | null
  workTagId2: number | null
}
export interface DbProjectMilestone {
  id: number
  projectId: number
  title: string
  targetDate: string | null
  doneAt: string | null
  createdAt: string
  cycleId: number | null
  description: string | null
}

// ── Projects ────────────────────────────────────────────────────────────────

export async function getProjects(): Promise<DbProject[]> {
  const db = await conexao()
  return getAll<DbProject>(db, 'SELECT * FROM projects ORDER BY archived ASC, name ASC')
}

export async function createProject(
  name: string,
  description: string | null,
  githubRepoUrl: string | null,
  color: string,
  claudeCommand: string | null = null,
  localPath: string | null = null,
  stage = 'ideia',
  businessModel: string | null = null,
  pricing: string | null = null,
  audience: string | null = null
): Promise<DbProject> {
  const db = await conexao()
  run(
    db,
    'INSERT INTO projects (name, description, githubRepoUrl, color, claudeCommand, localPath, stage, businessModel, pricing, audience, status, createdAt, statusChangedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [name, description, githubRepoUrl, color, claudeCommand, localPath, stage, businessModel, pricing, audience, 'incubadora', new Date().toISOString(), new Date().toISOString()]
  )
  const id = lastInsertId(db)
  return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
}

export async function updateProject(
  id: number,
  name: string,
  description: string | null,
  githubRepoUrl: string | null,
  color: string,
  archived: number,
  claudeCommand: string | null = null,
  localPath: string | null = null,
  stage = 'ideia',
  businessModel: string | null = null,
  pricing: string | null = null,
  audience: string | null = null
): Promise<DbProject> {
  const db = await conexao()
  run(
    db,
    'UPDATE projects SET name = ?, description = ?, githubRepoUrl = ?, color = ?, archived = ?, claudeCommand = ?, localPath = ?, stage = ?, businessModel = ?, pricing = ?, audience = ? WHERE id = ?',
    [name, description, githubRepoUrl, color, archived, claudeCommand, localPath, stage, businessModel, pricing, audience, id]
  )
  return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
}

// ── Project repos (projeto workspace com vários repositórios) ──
export interface DbProjectRepo {
  id: number
  projectId: number
  name: string
  path: string
  githubRepoUrl: string | null
  sortOrder: number
}

export async function getProjectRepos(projectId?: number): Promise<DbProjectRepo[]> {
  const db = await conexao()
  return projectId == null
    ? getAll<DbProjectRepo>(db, 'SELECT * FROM project_repos ORDER BY projectId, sortOrder, id')
    : getAll<DbProjectRepo>(db, 'SELECT * FROM project_repos WHERE projectId = ? ORDER BY sortOrder, id', [projectId])
}

/** Substitui a lista de repositórios do projeto (lista vazia = projeto de 1 repo). */
export async function setProjectRepos(
  projectId: number,
  repos: { name: string; path: string; githubRepoUrl: string | null }[]
): Promise<DbProjectRepo[]> {
  await tx((db) => {
    run(db, 'DELETE FROM project_repos WHERE projectId = ?', [projectId])
    repos.forEach((r, i) => {
      run(db, 'INSERT INTO project_repos (projectId, name, path, githubRepoUrl, sortOrder) VALUES (?, ?, ?, ?, ?)', [
        projectId,
        r.name,
        r.path,
        r.githubRepoUrl,
        i
      ])
    })
  })
  return getProjectRepos(projectId)
}

/** Tabelas de Projetos com `projectId` (a fusão move direto). */
const PROJECT_OWN_REF_TABLES = ['project_milestones', 'project_cycles', 'project_events', 'project_notes', 'project_delegations'] as const

/** Tabelas com `projectId` (tudo o que pertence a um projeto), para a contagem mostrada antes de incorporar. */
const PROJECT_REF_TABLES = ['todos', 'tasks', 'tags', ...PROJECT_OWN_REF_TABLES, 'ai_conversations', 'ai_usage'] as const

/**
 * Tabelas de outros donos que apontam para o projeto: cada dono move as suas, na transação da fusão (tarefas: todos;
 * timetracker: tasks e tags; promptRunner: ai_conversations; plataforma:ia: ai_usage).
 */
const REATRIBUIR_EM_OUTROS_DONOS = [reatribuirTarefasNaTransacao, reatribuirTempoNaTransacao, reatribuirConversasNaTransacao, reatribuirProjetoDoUsoNaTransacao] as const

/** Quantas linhas de cada tabela apontam para o projeto (para mostrar antes de incorporar). */
export async function projectRefCounts(projectId: number): Promise<Record<string, number>> {
  const db = await conexao()
  const out: Record<string, number> = {}
  for (const t of PROJECT_REF_TABLES) {
    try {
      out[t] = getOne<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t} WHERE projectId = ?`, [projectId])?.n ?? 0
    } catch {
      out[t] = 0 // tabela ausente em banco antigo
    }
  }
  return out
}

/** Campos de texto do projeto que viram nota ao incorporar (nada se perde). */
const ABSORB_TEXT_FIELDS: [keyof DbProject, string][] = [
  ['description', 'Descrição'],
  ['nextAction', 'Próxima ação'],
  ['whereLeftOff', 'Onde parei'],
  ['finishLine', 'Linha de chegada'],
  ['scope', 'Escopo'],
  ['futureIdeas', 'Ideias futuras'],
  ['blocker', 'Bloqueio'],
  ['blockerNeed', 'Para destravar'],
  ['pauseReason', 'Motivo da pausa'],
  ['resumeCondition', 'Retomar quando'],
  ['closeReason', 'Motivo do encerramento'],
  ['retrospective', 'Retrospectiva'],
  ['businessModel', 'Modelo de receita'],
  ['pricing', 'Preço'],
  ['audience', 'Público-alvo']
]

/**
 * Incorpora o projeto `sourceId` em `targetId` (ex.: repo que virou parte de um workspace):
 * move tarefas, horas, tags, marcos, ciclos, histórico, notas, delegações, conversas e uso
 * de IA; os textos do antigo viram uma nota; depois apaga o antigo. Tudo numa transação.
 */
export async function absorbProject(targetId: number, sourceId: number): Promise<void> {
  const db = await conexao()
  if (targetId === sourceId) throw new Error(tt('db.naoDaParaIncorporarUm'))
  const target = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [targetId])
  const source = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [sourceId])
  if (!target || !source) throw new Error(tt('db.projetoNaoEncontrado'))
  const now = new Date().toISOString()
  const texts = ABSORB_TEXT_FIELDS.map(([k, label]) => [label, source[k]] as const).filter(([, v]) => typeof v === 'string' && v.trim())
  await tx((c) => {
    const exec = (sql: string, params: (string | number | null)[]): void => void c.run(sql, params)
    // Todas essas tabelas nascem em schema.ts, que roda no boot antes das migrações: não existe mais "tabela
    // ausente". Qualquer erro aqui é falha real e desfaz a fusão inteira (antes um try/catch o engolia e o projeto
    // antigo era apagado deixando linhas órfãs).
    for (const t of PROJECT_OWN_REF_TABLES) exec(`UPDATE ${t} SET projectId = ? WHERE projectId = ?`, [targetId, sourceId])
    for (const reatribuir of REATRIBUIR_EM_OUTROS_DONOS) reatribuir(c, sourceId, targetId)
    // configurações que o destino ainda não tem
    if (!target.claudeCommand && source.claudeCommand) exec('UPDATE projects SET claudeCommand = ? WHERE id = ?', [source.claudeCommand, targetId])
    if (target.workTagId == null && source.workTagId != null)
      exec('UPDATE projects SET workTagId = ?, workTagId2 = ? WHERE id = ?', [source.workTagId, source.workTagId2 ?? null, targetId])
    if (texts.length) {
      exec('INSERT INTO project_notes (projectId, kind, title, body, url, pinned, createdAt) VALUES (?, ?, ?, ?, ?, 0, ?)', [
        targetId,
        'nota',
        `Incorporado de ${source.name}`,
        texts.map(([label, v]) => `**${label}:** ${String(v).trim()}`).join('\n\n'),
        source.githubRepoUrl,
        now
      ])
    }
    exec('INSERT INTO project_events (projectId, kind, fromStatus, toStatus, text, createdAt) VALUES (?, ?, NULL, NULL, ?, ?)', [
      targetId,
      'decisao',
      `📦 Incorporou o projeto "${source.name}" (era ${source.status}${source.localPath ? `, ${source.localPath}` : ''})`,
      now
    ])
    exec('DELETE FROM project_repos WHERE projectId = ?', [sourceId])
    exec('DELETE FROM projects WHERE id = ?', [sourceId])
  })
}

/** Move a project between pipeline stages (drag-and-drop). */
export async function setProjectStage(id: number, stage: string): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE projects SET stage = ? WHERE id = ?', [stage, id])
}

// ── Project milestones ──
export async function getProjectMilestones(): Promise<DbProjectMilestone[]> {
  const db = await conexao()
  return getAll<DbProjectMilestone>(db, 'SELECT * FROM project_milestones ORDER BY doneAt IS NOT NULL, targetDate IS NULL, targetDate ASC, id ASC')
}
export async function createProjectMilestone(projectId: number, title: string, targetDate: string | null): Promise<DbProjectMilestone> {
  const db = await conexao()
  run(db, 'INSERT INTO project_milestones (projectId, title, targetDate, createdAt) VALUES (?, ?, ?, ?)', [projectId, title, targetDate, new Date().toISOString()])
  return getOne<DbProjectMilestone>(db, 'SELECT * FROM project_milestones WHERE id = ?', [lastInsertId(db)])!
}
export async function toggleProjectMilestone(id: number, done: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_milestones SET doneAt = ? WHERE id = ?', [done ? new Date().toISOString() : null, id])
}
export async function deleteProjectMilestone(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM project_milestones WHERE id = ?', [id])
}

export async function deleteProject(id: number): Promise<void> {
  return tx((db) => {
    // o export do sql.js desliga o PRAGMA foreign_keys: o CASCADE não é confiável
    run(db, 'DELETE FROM project_repos WHERE projectId = ?', [id])
    desvincularAgentesDoProjetoNaTransacao(db, id) // agente do projeto vira genérico
    run(db, 'DELETE FROM projects WHERE id = ?', [id])
  })
}

// ══════════════════════════════════════════════════════════════════════════════
// Central de Projetos — situação, próxima ação, ciclos, histórico, base de conhecimento
// ══════════════════════════════════════════════════════════════════════════════

export const PROJECT_STATUSES = ['incubadora', 'fila', 'baixa', 'foco', 'pausado', 'concluido', 'encerrado'] as const

export async function getProject(id: number): Promise<DbProject | null> {
  const db = await conexao()
  return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
}

export interface DbProjectEvent {
  id: number
  projectId: number
  kind: string
  fromStatus: string | null
  toStatus: string | null
  text: string | null
  createdAt: string
}

export async function addProjectEvent(projectId: number, kind: string, text: string | null, fromStatus: string | null = null, toStatus: string | null = null): Promise<void> {
  const db = await conexao()
  run(db, 'INSERT INTO project_events (projectId, kind, fromStatus, toStatus, text, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
    projectId, kind, fromStatus, toStatus, text, new Date().toISOString()
  ])
}

export async function getProjectEvents(projectId?: number | null, limit = 200): Promise<DbProjectEvent[]> {
  const db = await conexao()
  if (projectId != null) {
    return getAll<DbProjectEvent>(db, 'SELECT * FROM project_events WHERE projectId = ? ORDER BY createdAt DESC LIMIT ?', [projectId, limit])
  }
  return getAll<DbProjectEvent>(db, 'SELECT * FROM project_events ORDER BY createdAt DESC LIMIT ?', [limit])
}

/** Campos editáveis livremente pelo cliente (situação passa por setProjectStatus). */
const PROJECT_PATCHABLE = new Set([
  'name', 'description', 'githubRepoUrl', 'color', 'claudeCommand', 'localPath', 'stage', 'businessModel', 'pricing', 'audience',
  'area', 'priority', 'finishLine', 'scope', 'futureIdeas', 'nextAction', 'whereLeftOff', 'blocker', 'blockerNeed',
  'pauseReason', 'resumeAt', 'resumeCondition', 'closeReason', 'retrospective', 'continuous', 'triagedAt', 'lastReviewedAt',
  'nextActionSize', 'workDays', 'workStart', 'workMinutes', 'calendarEventId', 'calendarAccount', 'workTagId', 'workTagId2'
])

/** Atualiza só os campos enviados. Mudanças em próxima ação / onde parei / bloqueio entram no histórico. */
export async function patchProject(
  id: number,
  fields: Record<string, string | number | null>,
  opts: { linkTodo?: boolean } = {}
): Promise<DbProject> {
  // Tudo numa transação síncrona: tarefa da próxima ação (pelo dono, tarefas), projeto e histórico ficam juntos ou
  // não ficam (antes eram autocommits separados).
  return tx((db) => {
    const prev = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
    if (!prev) throw new Error(tt('db.projetoNaoEncontrado2'))
    const cols: string[] = []
    const params: (string | number | null)[] = []
    const now = new Date().toISOString()
    for (const [k, v] of Object.entries(fields)) {
      if (!PROJECT_PATCHABLE.has(k)) continue
      cols.push(`${k} = ?`)
      params.push(typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v)
    }
    if ('nextAction' in fields) {
      cols.push(`nextActionAt = '${now}'`)
      // Vindo do usuário, a próxima ação vira (ou aponta para) uma tarefa do projeto.
      const text = typeof fields.nextAction === 'string' ? fields.nextAction.trim() : ''
      if (!text) cols.push('nextActionTodoId = NULL')
      else if (opts.linkTodo) {
        const wanted = typeof fields.nextActionTodoId === 'number' ? fields.nextActionTodoId : null
        cols.push('nextActionTodoId = ?')
        params.push(ensureNextActionTodo(db, id, text, wanted))
      } else if (text !== prev.nextAction) cols.push('nextActionTodoId = NULL') // texto novo sem vínculo: não aponta para a tarefa antiga
    }
    if ('whereLeftOff' in fields) cols.push(`whereLeftOffAt = '${now}'`)
    if (!cols.length) return prev
    params.push(id)
    run(db, `UPDATE projects SET ${cols.join(', ')} WHERE id = ?`, params)
    const next = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
    const log = (kind: string, text: string | null): void =>
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, kind, text, now])
    if ('nextAction' in fields && next.nextAction !== prev.nextAction && next.nextAction) log('proxima_acao', next.nextAction)
    if ('whereLeftOff' in fields && next.whereLeftOff !== prev.whereLeftOff && next.whereLeftOff) log('onde_parei', next.whereLeftOff)
    if ('blocker' in fields && next.blocker !== prev.blocker) log('bloqueio', next.blocker ? `Bloqueado: ${next.blocker}${next.blockerNeed ? ` — precisa: ${next.blockerNeed}` : ''}` : 'Bloqueio resolvido')
    if ('finishLine' in fields && next.finishLine !== prev.finishLine && next.finishLine) log('decisao', `Linha de chegada: ${next.finishLine}`)
    return next
  })
}

export interface ProjectStatusPayload {
  reason?: string | null
  resumeAt?: string | null
  resumeCondition?: string | null
  nextAction?: string | null
  retrospective?: string | null
  note?: string | null
}

/** Muda a situação registrando a decisão no histórico (motivo de pausa/encerramento, retomada, etc.). */
export async function setProjectStatus(id: number, status: string, payload: ProjectStatusPayload = {}): Promise<DbProject> {
  if (!(PROJECT_STATUSES as readonly string[]).includes(status)) throw new Error(tt('db.situacaoInvalida', { status }))
  return tx((db) => {
    const prev = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
    if (!prev) throw new Error(tt('db.projetoNaoEncontrado2'))
    const now = new Date().toISOString()
    const closed = status === 'concluido' || status === 'encerrado'
    const sets: string[] = ['status = ?', 'statusChangedAt = ?', 'archived = ?', 'triagedAt = COALESCE(triagedAt, ?)']
    const params: (string | number | null)[] = [status, now, closed ? 1 : 0, now]
    if (status === 'pausado') {
      sets.push('pauseReason = ?', 'resumeAt = ?', 'resumeCondition = ?')
      params.push(payload.reason ?? null, payload.resumeAt ?? null, payload.resumeCondition ?? null)
    } else {
      sets.push('pauseReason = NULL', 'resumeAt = NULL', 'resumeCondition = NULL')
    }
    if (closed) {
      sets.push('closedAt = ?', 'closeReason = ?')
      params.push(now, payload.reason ?? null)
      if (payload.retrospective !== undefined) {
        sets.push('retrospective = ?')
        params.push(payload.retrospective)
      }
    } else {
      sets.push('closedAt = NULL')
    }
    if (payload.nextAction) {
      sets.push('nextAction = ?', 'nextActionAt = ?', 'nextActionTodoId = ?')
      params.push(payload.nextAction, now, ensureNextActionTodo(db, id, payload.nextAction, null))
    }
    params.push(id)
    run(db, `UPDATE projects SET ${sets.join(', ')} WHERE id = ?`, params)
    const parts = [payload.reason, payload.resumeAt ? `retomar em ${payload.resumeAt}` : null, payload.resumeCondition ? `retomar quando: ${payload.resumeCondition}` : null, payload.note]
      .filter(Boolean)
      .join(' · ')
    run(db, 'INSERT INTO project_events (projectId, kind, fromStatus, toStatus, text, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [
      id, 'status', prev.status, status, parts || null, now
    ])
    if (payload.nextAction && payload.nextAction !== prev.nextAction) {
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, 'proxima_acao', payload.nextAction, now])
    }
    return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
  })
}

type Db = Conexao

/** Tarefa aberta do projeto que corresponde à próxima ação: a vinculada ou, sem vínculo, a de mesmo título. */
function findNextActionTodo(db: Db, projectId: number, text: string, todoId: number | null): number | null {
  if (todoId != null) {
    const t = getOne<DbTodo>(db, "SELECT * FROM todos WHERE id = ? AND status != 'done'", [todoId])
    if (t) return t.id
  }
  const byTitle = getOne<DbTodo>(
    db,
    "SELECT * FROM todos WHERE projectId = ? AND status != 'done' AND lower(trim(title)) = lower(?) ORDER BY id LIMIT 1",
    [projectId, text.trim()]
  )
  return byTitle?.id ?? null
}

/** Garante uma tarefa aberta para a próxima ação: usa a escolhida, uma de mesmo título ou cria uma nova no projeto. */
function ensureNextActionTodo(db: Db, projectId: number, text: string, todoId: number | null): number {
  const found = findNextActionTodo(db, projectId, text, todoId)
  if (found != null) return found
  return inserirTarefaDeProjetoNaTransacao(db, text.trim(), projectId)
}

/** Conclui a próxima ação (fica no histórico) e já define a seguinte, se informada. */
export async function completeNextAction(
  id: number,
  next: string | null,
  size: string | null = null,
  nextTodoId: number | null = null
): Promise<DbProject> {
  return tx((db) => {
    const prev = getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])
    if (!prev) throw new Error(tt('db.projetoNaoEncontrado2'))
    const now = new Date().toISOString()
    if (prev.nextAction) {
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, 'acao_concluida', prev.nextAction, now])
      // A tarefa da ação concluída também fecha.
      const doneId = findNextActionTodo(db, id, prev.nextAction, prev.nextActionTodoId)
      if (doneId != null) {
        concluirTarefaNaTransacao(db, doneId, now)
      }
    }
    const n = next && next.trim() ? next.trim() : null
    const todoId = n ? ensureNextActionTodo(db, id, n, nextTodoId) : null
    run(db, 'UPDATE projects SET nextAction = ?, nextActionAt = ?, nextActionSize = ?, nextActionTodoId = ? WHERE id = ?', [
      n, now, n ? size : null, todoId, id
    ])
    if (n) run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [id, 'proxima_acao', n, now])
    return getOne<DbProject>(db, 'SELECT * FROM projects WHERE id = ?', [id])!
  })
}

// ── Milestones (edição) ──
export async function updateProjectMilestone(id: number, title: string, targetDate: string | null, cycleId: number | null, description: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_milestones SET title = ?, targetDate = ?, cycleId = ?, description = ? WHERE id = ?', [title, targetDate, cycleId, description, id])
}

// ── Ciclos / versões ──
export interface DbProjectCycle {
  id: number
  projectId: number
  name: string
  goal: string | null
  startDate: string
  dueDate: string | null
  originalDueDate: string | null
  extensions: number
  status: string
  closedAt: string | null
  retrospective: string | null
  createdAt: string
  changelog: string | null
}

export async function setCycleChangelog(id: number, changelog: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_cycles SET changelog = ? WHERE id = ?', [changelog, id])
}

export async function getProjectCycle(id: number): Promise<DbProjectCycle | null> {
  const db = await conexao()
  return getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])
}

export async function getProjectCycles(projectId?: number | null): Promise<DbProjectCycle[]> {
  const db = await conexao()
  if (projectId != null) return getAll<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE projectId = ? ORDER BY startDate DESC, id DESC', [projectId])
  return getAll<DbProjectCycle>(db, 'SELECT * FROM project_cycles ORDER BY startDate DESC, id DESC')
}

export async function createProjectCycle(projectId: number, name: string, goal: string | null, startDate: string, dueDate: string | null): Promise<DbProjectCycle> {
  return tx((db) => {
    const now = new Date().toISOString()
    run(db, 'INSERT INTO project_cycles (projectId, name, goal, startDate, dueDate, originalDueDate, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      projectId, name, goal, startDate, dueDate, dueDate, now
    ])
    const id = lastInsertId(db)
    run(db, 'UPDATE projects SET continuous = 1 WHERE id = ?', [projectId])
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [projectId, 'ciclo', `Ciclo "${name}" iniciado${dueDate ? ` (prazo ${dueDate})` : ''}`, now])
    return getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])!
  })
}

export async function updateProjectCycle(id: number, name: string, goal: string | null, dueDate: string | null): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE project_cycles SET name = ?, goal = ?, dueDate = ?, originalDueDate = COALESCE(originalDueDate, ?) WHERE id = ?', [name, goal, dueDate, dueDate, id])
}

/** Estende o prazo do ciclo (conta extensões e registra o motivo). */
export async function extendProjectCycle(id: number, newDueDate: string, reason: string | null): Promise<void> {
  return tx((db) => {
    const c = getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])
    if (!c) return
    run(db, 'UPDATE project_cycles SET dueDate = ?, extensions = extensions + 1, originalDueDate = COALESCE(originalDueDate, ?) WHERE id = ?', [newDueDate, c.dueDate, id])
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [
      c.projectId, 'ciclo', `Prazo de "${c.name}" estendido ${c.dueDate ?? '—'} → ${newDueDate} (extensão nº ${c.extensions + 1})${reason ? `: ${reason}` : ''}`, new Date().toISOString()
    ])
  })
}

export async function closeProjectCycle(id: number, status: 'concluido' | 'cancelado', retrospective: string | null): Promise<void> {
  return tx((db) => {
    const c = getOne<DbProjectCycle>(db, 'SELECT * FROM project_cycles WHERE id = ?', [id])
    if (!c) return
    const now = new Date().toISOString()
    run(db, 'UPDATE project_cycles SET status = ?, closedAt = ?, retrospective = ? WHERE id = ?', [status, now, retrospective, id])
    run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [
      c.projectId, 'ciclo', `Ciclo "${c.name}" ${status === 'concluido' ? 'concluído 🎉' : 'cancelado'}`, now
    ])
  })
}

export async function deleteProjectCycle(id: number): Promise<void> {
  return tx((db) => {
    run(db, 'UPDATE project_milestones SET cycleId = NULL WHERE cycleId = ?', [id])
    run(db, 'DELETE FROM project_cycles WHERE id = ?', [id])
  })
}

// ── Base de conhecimento ──
export interface DbProjectNote {
  id: number
  projectId: number
  kind: string
  title: string
  body: string | null
  url: string | null
  pinned: number
  createdAt: string
}

export async function getProjectNotes(projectId: number): Promise<DbProjectNote[]> {
  const db = await conexao()
  return getAll<DbProjectNote>(db, 'SELECT * FROM project_notes WHERE projectId = ? ORDER BY pinned DESC, createdAt DESC', [projectId])
}

export async function saveProjectNote(note: { id?: number | null; projectId: number; kind: string; title: string; body: string | null; url: string | null; pinned?: number }): Promise<DbProjectNote> {
  return tx((db) => {
    if (note.id) {
      run(db, 'UPDATE project_notes SET kind = ?, title = ?, body = ?, url = ?, pinned = ? WHERE id = ?', [note.kind, note.title, note.body, note.url, note.pinned ?? 0, note.id])
      return getOne<DbProjectNote>(db, 'SELECT * FROM project_notes WHERE id = ?', [note.id])!
    }
    const now = new Date().toISOString()
    run(db, 'INSERT INTO project_notes (projectId, kind, title, body, url, pinned, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?)', [
      note.projectId, note.kind, note.title, note.body, note.url, note.pinned ?? 0, now
    ])
    // o id da nota é lido antes do evento: depois dele, o último id inserido seria o do evento (bug até a Fase 5b)
    const id = lastInsertId(db)
    if (note.kind === 'decisao') {
      run(db, 'INSERT INTO project_events (projectId, kind, text, createdAt) VALUES (?, ?, ?, ?)', [note.projectId, 'decisao', note.title, now])
    }
    return getOne<DbProjectNote>(db, 'SELECT * FROM project_notes WHERE id = ?', [id])!
  })
}

export async function deleteProjectNote(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM project_notes WHERE id = ?', [id])
}

// ── Vínculos (TODOs, tags, tarefas do timer) ──
export async function linkTodosToProject(todoIds: number[], projectId: number | null, milestoneId: number | null = null): Promise<void> {
  return tx((db) => {
    for (const id of todoIds) {
      vincularTarefaNaTransacao(db, id, projectId, milestoneId)
    }
  })
}

export async function setTodoMilestone(todoId: number, milestoneId: number | null): Promise<void> {
  const db = await conexao()
  definirMarcoDaTarefaNaTransacao(db, todoId, milestoneId)
}

// ── Números por projeto (horas, tarefas, atividade) ──
export interface ProjectNumbers {
  projectId: number
  minutesTotal: number
  minutes7d: number
  minutes30d: number
  lastTaskAt: string | null
  openTodos: number
  doneTodos: number
  lastTodoAt: string | null
  lastEventAt: string | null
}

const TASK_MINUTES = "(julianday(COALESCE(t.endTime, strftime('%Y-%m-%dT%H:%M:%fZ','now'))) - julianday(t.startTime)) * 24 * 60"

export async function getProjectNumbers(): Promise<ProjectNumbers[]> {
  const db = await conexao()
  const since7 = new Date(Date.now() - 7 * 86400000).toISOString()
  const since30 = new Date(Date.now() - 30 * 86400000).toISOString()
  const hours = getAll<{ projectId: number; total: number; m7: number; m30: number; lastAt: string | null }>(
    db,
    `SELECT COALESCE(t.projectId, tg.projectId) as projectId,
            SUM(${TASK_MINUTES}) as total,
            SUM(CASE WHEN t.startTime >= ? THEN ${TASK_MINUTES} ELSE 0 END) as m7,
            SUM(CASE WHEN t.startTime >= ? THEN ${TASK_MINUTES} ELSE 0 END) as m30,
            MAX(COALESCE(t.endTime, t.startTime)) as lastAt
       FROM tasks t LEFT JOIN tags tg ON tg.id = t.tagId
      WHERE COALESCE(t.projectId, tg.projectId) IS NOT NULL
      GROUP BY COALESCE(t.projectId, tg.projectId)`,
    [since7, since30]
  )
  const todos = getAll<{ projectId: number; open: number; done: number; lastAt: string | null }>(
    db,
    `SELECT projectId, SUM(status <> 'done') as open, SUM(status = 'done') as done,
            MAX(COALESCE(doneAt, createdAt)) as lastAt
       FROM todos WHERE projectId IS NOT NULL GROUP BY projectId`
  )
  const events = getAll<{ projectId: number; lastAt: string }>(db, 'SELECT projectId, MAX(createdAt) as lastAt FROM project_events GROUP BY projectId')
  const ids = new Set<number>([...hours.map((h) => h.projectId), ...todos.map((t) => t.projectId), ...events.map((e) => e.projectId)])
  return [...ids].map((id) => {
    const h = hours.find((x) => x.projectId === id)
    const t = todos.find((x) => x.projectId === id)
    const e = events.find((x) => x.projectId === id)
    return {
      projectId: id,
      minutesTotal: Math.round(h?.total ?? 0),
      minutes7d: Math.round(h?.m7 ?? 0),
      minutes30d: Math.round(h?.m30 ?? 0),
      lastTaskAt: h?.lastAt ?? null,
      openTodos: t?.open ?? 0,
      doneTodos: t?.done ?? 0,
      lastTodoAt: t?.lastAt ?? null,
      lastEventAt: e?.lastAt ?? null
    }
  })
}

/** Tarefas do timer de um projeto (mais recentes primeiro). */
export async function getProjectTasks(projectId: number, limit = 100): Promise<DbTaskWithTag[]> {
  return getTasksForProject(projectId, limit)
}

/** Horas por projeto num intervalo (para métricas). */
export async function getProjectHours(from: string, to: string): Promise<{ projectId: number; minutes: number }[]> {
  const db = await conexao()
  return getAll<{ projectId: number; minutes: number }>(
    db,
    `SELECT COALESCE(t.projectId, tg.projectId) as projectId, CAST(ROUND(SUM(${TASK_MINUTES})) AS INTEGER) as minutes
       FROM tasks t LEFT JOIN tags tg ON tg.id = t.tagId
      WHERE t.startTime >= ? AND t.startTime < ? AND COALESCE(t.projectId, tg.projectId) IS NOT NULL
      GROUP BY COALESCE(t.projectId, tg.projectId) ORDER BY minutes DESC`,
    [from, to]
  )
}

/** Tags sem projeto com horas nos últimos 90 dias (para sugerir vínculos). */
export async function getUnlinkedTagHours(): Promise<{ tagId: number; tagName: string; tagColor: string; minutes: number }[]> {
  const db = await conexao()
  const since = new Date(Date.now() - 90 * 86400000).toISOString()
  return getAll(
    db,
    `SELECT tg.id as tagId, tg.name as tagName, tg.color as tagColor, CAST(ROUND(SUM(${TASK_MINUTES})) AS INTEGER) as minutes
       FROM tasks t JOIN tags tg ON tg.id = t.tagId
      WHERE tg.projectId IS NULL AND t.projectId IS NULL AND t.startTime >= ? AND tg.id NOT IN (1, 3)
      GROUP BY tg.id ORDER BY minutes DESC`,
    [since]
  )
}

// ── Delegações (próxima ação executada pelo Claude num worktree) ──
export interface DbProjectDelegation {
  id: number
  projectId: number
  action: string
  instructions: string | null
  repoPath: string
  branch: string
  worktreePath: string
  baseRef: string | null
  status: string
  output: string | null
  error: string | null
  prUrl: string | null
  createdAt: string
  finishedAt: string | null
}

export async function createDelegation(d: { projectId: number; action: string; instructions: string | null; repoPath: string; branch: string; worktreePath: string; baseRef: string | null }): Promise<DbProjectDelegation> {
  const db = await conexao()
  run(db, 'INSERT INTO project_delegations (projectId, action, instructions, repoPath, branch, worktreePath, baseRef, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', [
    d.projectId, d.action, d.instructions, d.repoPath, d.branch, d.worktreePath, d.baseRef, new Date().toISOString()
  ])
  return getOne<DbProjectDelegation>(db, 'SELECT * FROM project_delegations WHERE id = ?', [lastInsertId(db)])!
}

export async function updateDelegation(id: number, fields: Partial<Pick<DbProjectDelegation, 'status' | 'output' | 'error' | 'prUrl' | 'finishedAt'>>): Promise<void> {
  const db = await conexao()
  const keys = Object.keys(fields) as (keyof typeof fields)[]
  if (!keys.length) return
  run(db, `UPDATE project_delegations SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...keys.map((k) => fields[k] ?? null), id])
}

export async function getDelegation(id: number): Promise<DbProjectDelegation | null> {
  const db = await conexao()
  return getOne<DbProjectDelegation>(db, 'SELECT * FROM project_delegations WHERE id = ?', [id])
}

export async function getDelegations(projectId?: number | null): Promise<DbProjectDelegation[]> {
  const db = await conexao()
  if (projectId != null) return getAll<DbProjectDelegation>(db, 'SELECT * FROM project_delegations WHERE projectId = ? ORDER BY createdAt DESC', [projectId])
  return getAll<DbProjectDelegation>(db, 'SELECT * FROM project_delegations ORDER BY createdAt DESC LIMIT 100')
}
