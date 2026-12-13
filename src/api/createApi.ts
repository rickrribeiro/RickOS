import { invoke, subscribe, downloadUrl, onReconnect } from './transport'
import { ExportFile, downloadText, pickFile, pickFolderFiles, pickJson, fileToBase64, saveFolder } from './files'
import type { BackupEstado, BackupTentativa, NextActionSize, ProjectPatch, ProjectRepoInput, ProjectStatus, ProjectStatusPayload, TodoListFilters } from '../types'
import { CHATS_METHODS, type ChatsApi } from '../modules/chats/api'
import { MEMORY_METHODS, type MemoryWindowApi } from '../modules/memory/api'
import { ENT_METHODS, type EntWindowApi } from '../modules/entretenimento/api'
import { LINKS_METHODS, type LinksWindowApi } from '../modules/links/api'
import { ESTUDOS_METHODS, type EstudosWindowApi } from '../modules/estudos/api'
import type { AiSuggestResult, ChatsStatus } from '../../shared/chats'
import type { NewsConfig, NewsDigest, NewsState } from '../../shared/news'
import type { EstadoChatgpt, MetaExecucaoChatgpt, ModeloChatgpt } from '../../shared/chatgpt'
import type { AiConversation, AiConversationPatch, AiConvUpdate, AiImageInput, AiPromptResponse, AiTurn, ClaudeSkillInfo, ClaudeUsageSnapshot, ConvChanges, ConvFileDiff, ConvListPage, ConvListQuery, ConvTurnsPage, SlashCommandInfo, TerminalSession } from '../../shared/aiConversations'
import { t } from '../i18n'
import { podeAbrir } from '../../shared/links/url'
import type { IdChamadaIa, MotorIa, ParamsDe } from '../../shared/prompts/catalogo'

/** `window.api.chats`: cada método vira o canal `chats:<método>` + assinaturas de eventos SSE. */
function chatsApi(): ChatsApi & {
  onUpdated: (cb: (p: { chatIds: number[] }) => void) => () => void
  onStatus: (cb: (s: ChatsStatus) => void) => () => void
  onAi: (cb: (r: AiSuggestResult) => void) => () => void
} {
  const out: Record<string, unknown> = {}
  for (const m of CHATS_METHODS) out[m] = (...args: unknown[]) => invoke(`chats:${m}`, ...args)
  out.onUpdated = (cb: (p: { chatIds: number[] }) => void) => subscribe('chats:updated', (p) => cb(p as { chatIds: number[] }))
  out.onStatus = (cb: (s: ChatsStatus) => void) => subscribe('chats:status', (p) => cb(p as ChatsStatus))
  out.onAi = (cb: (r: AiSuggestResult) => void) => subscribe('chats:ai', (p) => cb(p as AiSuggestResult))
  return out as unknown as ReturnType<typeof chatsApi>
}

/** `window.api.estudos`: canais `estudos:<método>` + evento `estudos:updated`. */
function estudosApi(): EstudosWindowApi {
  const out: Record<string, unknown> = {}
  for (const m of ESTUDOS_METHODS) out[m] = (...args: unknown[]) => invoke(`estudos:${m}`, ...args)
  out.onUpdated = (cb: (p: { kind: string; topicId: number | null }) => void) => subscribe('estudos:updated', (p) => cb(p as { kind: string; topicId: number | null }))
  out.onSync = (cb: Parameters<EstudosWindowApi['onSync']>[0]) => subscribe('estudos:sync', (p) => cb(p as Parameters<typeof cb>[0]))
  out.onIa = (cb: Parameters<EstudosWindowApi['onIa']>[0]) => subscribe('estudos:ia', (p) => cb(p as Parameters<typeof cb>[0]))
  out.onV2Ia = (cb: Parameters<EstudosWindowApi['onV2Ia']>[0]) => subscribe('estudos:v2ia', (p) => cb(p as Parameters<typeof cb>[0]))
  return out as unknown as EstudosWindowApi
}

/** `window.api.memory`: canais `memory:<método>` + eventos `memory:updated` / `memory:job`. */
function memoryApi(): MemoryWindowApi {
  const out: Record<string, unknown> = {}
  for (const m of MEMORY_METHODS) out[m] = (...args: unknown[]) => invoke(`memory:${m}`, ...args)
  out.onUpdated = (cb: (p: { kind: string }) => void) => subscribe('memory:updated', (p) => cb(p as { kind: string }))
  out.onJob = (cb: (p: unknown) => void) => subscribe('memory:job', (p) => cb(p))
  return out as unknown as MemoryWindowApi
}

/** `window.api.ent`: canais `ent:<método>` + evento `ent:updated` (Entretenimento). */
function entApi(): EntWindowApi {
  const out: Record<string, unknown> = {}
  for (const m of ENT_METHODS) out[m] = (...args: unknown[]) => invoke(`ent:${m}`, ...args)
  out.onUpdated = (cb: (p: { kind: string; obraId: number | null }) => void) => subscribe('ent:updated', (p) => cb(p as { kind: string; obraId: number | null }))
  return out as unknown as EntWindowApi
}

/** `window.api.links`: canais `links:<método>` + evento `links:changed` (Links V2). */
function linksApi(): LinksWindowApi {
  const out: Record<string, unknown> = {}
  for (const m of LINKS_METHODS) out[m] = (...args: unknown[]) => invoke(`links:${m}`, ...args)
  out.onChanged = (cb: () => void) => subscribe('links:changed', () => cb())
  out.onIa = (cb: (j: unknown) => void) => subscribe('links:ia', (p) => cb(p))
  return out as unknown as LinksWindowApi
}

/**
 * Abre uma URL fora do app: navegador do sistema no desktop, nova aba na web. Só esquema explícito
 * http/https/mailto (o processo principal do Electron aplica a mesma regra); `javascript:`, `data:` etc. nunca.
 * Devolve `false` quando o pedido não pôde ser feito de forma detectável (URL recusada, pop-up bloqueado).
 */
export function openExternal(url: string): boolean {
  if (!podeAbrir(url, ['mailto'])) return false
  if (window.desktop) {
    window.desktop.openExternal(url)
    return true
  }
  if (/^mailto:/i.test(url)) {
    window.location.href = url
    return true
  }
  // 'noopener' faria window.open devolver sempre null (bloqueio indetectável): abre em branco, corta o
  // opener antes de navegar e então carrega a URL.
  const w = window.open('about:blank', '_blank')
  if (!w) return false
  try {
    w.opener = null
    w.location.replace(url)
    return true
  } catch {
    w.close()
    return false
  }
}

async function exportFile(channel: string, id: string | number): Promise<boolean> {
  const f = await invoke<ExportFile | null>(channel, id)
  if (!f) return false
  downloadText(f)
  return true
}

/** Google OAuth: the server prepares the URL, we open it, then wait for the callback. */
async function connectGoogle(): Promise<boolean> {
  const { authUrl } = await invoke<{ authUrl: string }>('google:beginConnect')
  openExternal(authUrl)
  return invoke<boolean>('google:awaitConnect')
}

type ExportResult = { ok: boolean; target?: 'local' | 'drive'; message?: string; error?: string; link?: string | null }

/** Backup no dispositivo: diálogo "Salvar como" (escolhe pasta/nome) quando o navegador suporta, senão download comum. */
async function exportDbToDevice(): Promise<ExportResult> {
  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  const name = `timetracker_snapshot_${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.sqlite`
  const picker = (window as unknown as { showSaveFilePicker?: (o?: unknown) => Promise<SaveHandle> }).showSaveFilePicker
  if (picker) {
    // O diálogo precisa abrir ainda dentro do clique (gesto do usuário): só depois busca o arquivo.
    let handle: SaveHandle
    try {
      handle = await picker({
        suggestedName: name,
        types: [{ description: t('api.bancoSqlite'), accept: { 'application/x-sqlite3': ['.sqlite'] } }]
      })
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return { ok: false } // cancelado
      throw e
    }
    try {
      const res = await fetch(downloadUrl('/api/export/db'))
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const w = await handle.createWritable()
      await w.write(await res.blob())
      await w.close()
      return { ok: true, target: 'local', message: t('api.backupSalvoEm', { name: handle.name }) }
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) }
    }
  }
  const a = document.createElement('a')
  a.href = downloadUrl('/api/export/db')
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  return { ok: true, target: 'local', message: t('api.downloadIniciado') }
}

interface SaveHandle {
  name: string
  createWritable: () => Promise<{ write: (data: Blob) => Promise<void>; close: () => Promise<void> }>
}

/**
 * Builds `window.api` — same shape the Electron preload used to expose, so stores
 * and pages are unchanged. Every call goes to the server via HTTP RPC.
 */
export function createApi() {
  const api = {
    // Tags
    tags: {
      getAll: () => invoke('tags:getAll'),
      create: (name: string, color: string, isProductive: number) =>
        invoke('tags:create', name, color, isProductive),
      update: (id: number, name: string, color: string, isProductive: number) =>
        invoke('tags:update', id, name, color, isProductive),
      delete: (id: number) => invoke('tags:delete', id)
    },
    // Tasks
    tasks: {
      getAll: () => invoke('tasks:getAll'),
      getForRange: (startDate: string, endDate: string) =>
        invoke('tasks:getForRange', startDate, endDate),
      getActive: () => invoke('tasks:getActive'),
      start: (title: string, tagId: number | null, secondaryTagId: number | null, startTime?: string, studyNodeId?: number | null, projectId?: number | null) =>
        invoke('tasks:start', title, tagId, secondaryTagId, startTime || new Date().toISOString(), studyNodeId ?? null, projectId ?? null),
      setProject: (taskId: number, projectId: number | null) => invoke('tasks:setProject', taskId, projectId),
      stop: (id: number, endTime?: string) =>
        invoke('tasks:stop', id, endTime),
      update: (
        id: number,
        title: string,
        tagId: number | null,
        secondaryTagId: number | null,
        startTime: string,
        endTime: string | null
      ) => invoke('tasks:update', id, title, tagId, secondaryTagId, startTime, endTime),
      delete: (id: number) => invoke('tasks:delete', id),
      add: (title: string, tagId: number | null, secondaryTagId: number | null, startTime: string, endTime: string | null, studyNodeId?: number | null) =>
        invoke('tasks:add', title, tagId, secondaryTagId, startTime, endTime, studyNodeId ?? null),
      stopAll: (endTime: string) => invoke('tasks:stopAll', endTime),
      studyHours: () => invoke('tasks:studyHours')
    },
    stats: {
      daily: (startDate: string, endDate: string) =>
        invoke('stats:daily', startDate, endDate),
      byTag: (startDate: string, endDate: string) =>
        invoke('stats:byTag', startDate, endDate)
    },
    dayConfig: {
      update: (date: string, isWorkDay: number) =>
        invoke('dayConfig:update', date, isWorkDay)
    },
    // Todos (Inbox + TODO)
    inbox: {
      ocr: (base64: string, ext: string) => invoke('inbox:ocr', base64, ext)
    },
    stays: {
      favorites: () => invoke('stays:favorites'),
      addFavorite: (f: unknown) => invoke('stays:addFavorite', f),
      removeFavorite: (id: string) => invoke('stays:removeFavorite', id),
      watches: () => invoke('stays:watches'),
      addWatch: (w: unknown) => invoke('stays:addWatch', w),
      updateWatchPrice: (id: string, current: number, best: number, at: string) => invoke('stays:updateWatchPrice', id, current, best, at),
      removeWatch: (id: string) => invoke('stays:removeWatch', id),
      priceHistory: (watchId: string) => invoke('stays:priceHistory', watchId),
      addPricePoint: (p: unknown) => invoke('stays:addPricePoint', p),
      searchHistory: () => invoke('stays:searchHistory'),
      addSearchHistory: (filters: string) => invoke('stays:addSearchHistory', filters)
    },
    contacts: {
      getAll: () => invoke('contacts:getAll'),
      create: (name: string, location: string | null, country: string | null, state: string | null, birthday: string | null, interests: string | null, context: string | null, nextFollowUp: string | null) =>
        invoke('contacts:create', name, location, country, state, birthday, interests, context, nextFollowUp),
      update: (id: number, name: string, location: string | null, country: string | null, state: string | null, birthday: string | null, interests: string | null, context: string | null, lastContactAt: string | null, nextFollowUp: string | null) =>
        invoke('contacts:update', id, name, location, country, state, birthday, interests, context, lastContactAt, nextFollowUp),
      log: (id: number) => invoke('contacts:log', id),
      delete: (id: number) => invoke('contacts:delete', id)
    },
    notifications: {
      list: (limit?: number) => invoke('notifications:list', limit),
      unreadCount: () => invoke('notifications:unreadCount'),
      create: (n: { title: string; body?: string; source?: string; page?: string | null }) => invoke('notifications:create', n),
      markRead: (id: number, read?: boolean) => invoke('notifications:markRead', id, read),
      markAllRead: (scope?: 'claude' | 'other') => invoke('notifications:markAllRead', scope),
      delete: (id: number) => invoke('notifications:delete', id),
      clear: (onlyRead?: boolean, scope?: 'claude' | 'other') => invoke('notifications:clear', onlyRead, scope)
    },
    rules: {
      getAll: () => invoke('rules:getAll'),
      create: (type: string, params: string) => invoke('rules:create', type, params),
      update: (id: number, enabled: number, params: string) => invoke('rules:update', id, enabled, params),
      delete: (id: number) => invoke('rules:delete', id)
    },
    jobs: {
      getAll: () => invoke('jobs:getAll'),
      create: (name: string, prompt: string, hour: number) => invoke('jobs:create', name, prompt, hour),
      update: (id: number, name: string, prompt: string, hour: number, enabled: number) => invoke('jobs:update', id, name, prompt, hour, enabled),
      delete: (id: number) => invoke('jobs:delete', id)
    },
    goals: {
      getForMonth: (month: string) => invoke('goals:getForMonth', month),
      create: (month: string, title: string, kind: string, refId: number | null, target: number, unit: string | null) =>
        invoke('goals:create', month, title, kind, refId, target, unit),
      update: (id: number, title: string, target: number, current: number, unit: string | null, done: number) =>
        invoke('goals:update', id, title, target, current, unit, done),
      delete: (id: number) => invoke('goals:delete', id)
    },
    todos: {
      getAll: (status?: string) => invoke('todos:getAll', status),
      list: (filters: TodoListFilters) => invoke('todos:list', filters),
      create: (
        title: string,
        notes: string | null,
        status: string,
        source: string,
        priority = 0,
        dueDate: string | null = null,
        projectId: number | null = null,
        aiGenerated = 0,
        recurrence: string | null = null,
        type = 'projeto'
      ) => invoke('todos:create', title, notes, status, source, priority, dueDate, projectId, aiGenerated, recurrence, type),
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
      ) => invoke('todos:update', id, title, notes, status, priority, dueDate, projectId, recurrence, type),
      delete: (id: number) => invoke('todos:delete', id)
    },
    // Projects
    projects: {
      getAll: () => invoke('projects:getAll'),
      suggestions: () => invoke('projects:suggestions'),
      ignoreSuggestion: (path: string) => invoke('projects:ignoreSuggestion', path),
      restoreSuggestions: () => invoke('projects:restoreSuggestions'),
      repos: (projectId?: number) => invoke('projects:repos', projectId),
      setRepos: (projectId: number, repos: ProjectRepoInput[]) => invoke('projects:setRepos', projectId, repos),
      detectRepos: (localPath: string) => invoke('projects:detectRepos', localPath),
      workspaceDuplicates: (projectId: number) => invoke('projects:workspaceDuplicates', projectId),
      absorb: (targetId: number, sourceId: number) => invoke('projects:absorb', targetId, sourceId),
      create: (name: string, description: string | null, githubRepoUrl: string | null, color: string, claudeCommand: string | null, localPath?: string | null, stage?: string, businessModel?: string | null, pricing?: string | null, audience?: string | null) =>
        invoke('projects:create', name, description, githubRepoUrl, color, claudeCommand, localPath, stage, businessModel, pricing, audience),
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
      ) => invoke('projects:update', id, name, description, githubRepoUrl, color, archived, claudeCommand, localPath, stage, businessModel, pricing, audience),
      setStage: (id: number, stage: string) => invoke('projects:setStage', id, stage),
      delete: (id: number) => invoke('projects:delete', id),
      get: (id: number) => invoke('projects:get', id),
      patch: (id: number, fields: ProjectPatch) => invoke('projects:patch', id, fields),
      setStatus: (id: number, status: ProjectStatus, payload?: ProjectStatusPayload) => invoke('projects:setStatus', id, status, payload ?? {}),
      completeNextAction: (id: number, next: string | null, size?: NextActionSize | null, todoId?: number | null) =>
        invoke('projects:completeNextAction', id, next, size ?? null, todoId ?? null),
      setSchedule: (projectId: number, days: number[], start: string | null, minutes: number | null, syncCalendar: boolean) =>
        invoke('projects:setSchedule', projectId, days, start, minutes, syncCalendar),
      hookStatus: () => invoke('projects:hookStatus'),
      hookInstall: () => invoke('projects:hookInstall'),
      hookUninstall: () => invoke('projects:hookUninstall'),
      hookConfig: (enabled: boolean, model: string | null) => invoke('projects:hookConfig', enabled, model),
      overview: () => invoke('projects:overview'),
      events: (projectId?: number | null, limit?: number) => invoke('projects:events', projectId ?? null, limit),
      addEvent: (projectId: number, kind: string, text: string | null) => invoke('projects:addEvent', projectId, kind, text),
      commits: (projectId: number, limit?: number) => invoke('projects:commits', projectId, limit),
      tasks: (projectId: number, limit?: number) => invoke('projects:tasks', projectId, limit),
      hours: (from: string, to: string) => invoke('projects:hours', from, to),
      unlinkedTags: () => invoke('projects:unlinkedTags'),
      linkTodos: (todoIds: number[], projectId: number | null, milestoneId?: number | null) => invoke('projects:linkTodos', todoIds, projectId, milestoneId ?? null),
      setTodoMilestone: (todoId: number, milestoneId: number | null) => invoke('projects:setTodoMilestone', todoId, milestoneId),
      linkTag: (tagId: number, projectId: number | null) => invoke('projects:linkTag', tagId, projectId),
      roadmap: (projectId: number) => invoke('projects:roadmap', projectId),
      roadmapSet: (projectId: number, line: number, expected: string, mark: ' ' | 'x' | '~' | '-') => invoke('projects:roadmapSet', projectId, line, expected, mark),
      roadmapCreate: (projectId: number) => invoke('projects:roadmapCreate', projectId),
      roadmapSetMany: (projectId: number, items: { line: number; expected: string }[], mark: ' ' | 'x' | '~' | '-') => invoke('projects:roadmapSetMany', projectId, items, mark),
      roadmapNumber: (projectId: number) => invoke('projects:roadmapNumber', projectId),
      radarCheck: () => invoke('projects:radarCheck'),
      onChanged: (cb: () => void) => subscribe('projects:updated', () => cb())
    },
    milestones: {
      getAll: () => invoke('milestones:getAll'),
      create: (projectId: number, title: string, targetDate: string | null) => invoke('milestones:create', projectId, title, targetDate),
      toggle: (id: number, done: number) => invoke('milestones:toggle', id, done),
      delete: (id: number) => invoke('milestones:delete', id),
      update: (id: number, title: string, targetDate: string | null, cycleId: number | null, description: string | null) =>
        invoke('milestones:update', id, title, targetDate, cycleId, description)
    },
    cycles: {
      getAll: (projectId?: number | null) => invoke('cycles:getAll', projectId ?? null),
      create: (projectId: number, name: string, goal: string | null, startDate: string, dueDate: string | null) => invoke('cycles:create', projectId, name, goal, startDate, dueDate),
      update: (id: number, name: string, goal: string | null, dueDate: string | null) => invoke('cycles:update', id, name, goal, dueDate),
      extend: (id: number, newDueDate: string, reason: string | null) => invoke('cycles:extend', id, newDueDate, reason),
      close: (id: number, status: 'concluido' | 'cancelado', retrospective: string | null) => invoke('cycles:close', id, status, retrospective),
      delete: (id: number) => invoke('cycles:delete', id),
      changelog: (id: number, useAi: boolean) => invoke('cycles:changelog', id, useAi),
      commits: (id: number) => invoke('cycles:commits', id)
    },
    delegations: {
      getAll: (projectId?: number | null) => invoke('delegations:getAll', projectId ?? null),
      start: (projectId: number, action: string | null, instructions: string | null) => invoke('delegations:start', projectId, action, instructions),
      draftPrompt: (projectId: number, action: string | null, instructions: string | null) => invoke<string>('delegations:draftPrompt', projectId, action, instructions),
      cancel: (id: number) => invoke('delegations:cancel', id),
      review: (id: number) => invoke('delegations:review', id),
      discard: (id: number) => invoke('delegations:discard', id),
      accept: (id: number) => invoke('delegations:accept', id),
      pr: (id: number) => invoke('delegations:pr', id)
    },
    projectNotes: {
      getAll: (projectId: number) => invoke('projectNotes:getAll', projectId),
      save: (note: { id?: number | null; projectId: number; kind: string; title: string; body: string | null; url: string | null; pinned?: number }) => invoke('projectNotes:save', note),
      delete: (id: number) => invoke('projectNotes:delete', id)
    },
    // Habits
    habits: {
      getAll: () => invoke('habits:getAll'),
      create: (name: string, frequency: string, target: number) =>
        invoke('habits:create', name, frequency, target),
      update: (id: number, name: string, frequency: string, target: number, active: number) =>
        invoke('habits:update', id, name, frequency, target, active),
      delete: (id: number) => invoke('habits:delete', id),
      getEntries: (date: string) => invoke('habits:getEntries', date),
      getEntriesRange: (startDate: string, endDate: string) =>
        invoke('habits:getEntriesRange', startDate, endDate),
      toggleEntry: (habitId: number, date: string, completed: number) =>
        invoke('habits:toggleEntry', habitId, date, completed),
      completionsForDate: (date: string) => invoke('habits:completionsForDate', date)
    },
    // Settings (key-value)
    settings: {
      get: (key: string) => invoke('settings:get', key),
      set: (key: string, value: string) => invoke('settings:set', key, value),
      getAll: () => invoke('settings:getAll')
    },
    // GitHub
    github: {
      getIssues: () => invoke('github:getIssues'),
      sync: () => invoke('github:sync'),
      createLocal: (repo: string, title: string, body: string | null) =>
        invoke('github:createLocal', repo, title, body),
      deleteIssue: (id: number) => invoke('github:deleteIssue', id),
      createOnGithub: (id: number) => invoke('github:createOnGithub', id)
    },
    // Git: worktrees & branches of local repos (runs on the server machine)
    git: {
      scan: (opts?: { prs?: boolean; refreshPrs?: boolean }) => invoke('git:scan', opts),
      summary: () => invoke('git:summary'),
      details: (repoPath: string, branch: string | null, worktreePath: string | null) =>
        invoke('git:details', repoPath, branch, worktreePath),
      prune: (repoPath: string) => invoke('git:prune', repoPath),
      fetch: (repoPath: string) => invoke('git:fetch', repoPath),
      deleteBranch: (repoPath: string, branch: string) => invoke('git:deleteBranch', repoPath, branch),
      createPr: (repoPath: string, branch: string) => invoke('git:createPr', repoPath, branch),
      openPath: (target: string, app: 'vscode' | 'finder' | 'terminal') => invoke('git:openPath', target, app)
    },
    // Calendar
    calendar: {
      upcoming: (fromISO: string, limit: number) => invoke('calendar:upcoming', fromISO, limit),
      range: (startISO: string, endISO: string) => invoke('calendar:range', startISO, endISO),
      create: (title: string, startTime: string, endTime: string | null, location: string | null) =>
        invoke('calendar:create', title, startTime, endTime, location),
      delete: (id: number) => invoke('calendar:delete', id)
    },
    // Google Calendar (OAuth)
    google: {
      connect: () => connectGoogle(),
      status: () => invoke('google:status'),
      accounts: () => invoke('google:accounts'),
      disconnect: () => invoke('google:disconnect'),
      disconnectAccount: (email: string) => invoke('google:disconnectAccount', email),
      sync: () => invoke('google:sync')
    },
    // Finance
    accounts: {
      getAll: () => invoke('accounts:getAll'),
      create: (name: string, currency: string, balance: number) => invoke('accounts:create', name, currency, balance),
      update: (id: number, name: string, currency: string, balance: number) => invoke('accounts:update', id, name, currency, balance),
      delete: (id: number) => invoke('accounts:delete', id)
    },
    accountsHistory: {
      balances: () => invoke('accounts:balanceHistory'),
      reserved: () => invoke('accounts:reservedHistory'),
      setReserved: (accountId: number, month: string, amount: number) => invoke('accounts:setReserved', accountId, month, amount)
    },
    financeRules: {
      getAll: () => invoke('financeRules:getAll'),
      create: (categoryId: number, keywords: string) => invoke('financeRules:create', categoryId, keywords),
      update: (id: number, categoryId: number, keywords: string, active: boolean) =>
        invoke('financeRules:update', id, categoryId, keywords, active),
      delete: (id: number) => invoke('financeRules:delete', id),
      move: (id: number, dir: -1 | 1) => invoke('financeRules:move', id, dir),
      preview: (month?: string) => invoke('financeRules:preview', month),
      apply: (changes: { id: number; categoryId: number }[]) => invoke('financeRules:apply', changes),
      suggestions: () => invoke('financeRules:suggestions'),
      analyzing: () => invoke('financeRules:analyzing'),
      suggest: (month?: string) => invoke('financeRules:suggest', month),
      approveSuggestion: (id: number, categoryId: number, keywords: string) => invoke('financeRules:approveSuggestion', id, categoryId, keywords),
      rejectSuggestion: (id: number) => invoke('financeRules:rejectSuggestion', id)
    },
    categories: {
      getAll: () => invoke('categories:getAll'),
      create: (name: string, type: string, color: string) => invoke('categories:create', name, type, color),
      update: (id: number, name: string, color: string) => invoke('categories:update', id, name, color),
      setFixedIncome: (id: number, fixed: boolean) => invoke('categories:setFixedIncome', id, fixed),
      delete: (id: number) => invoke('categories:delete', id)
    },
    transactions: {
      getAll: (month?: string) => invoke('transactions:getAll', month),
      create: (accountId: number | null, categoryId: number | null, amount: number, currency: string, type: string, description: string | null, date: string) =>
        invoke('transactions:create', accountId, categoryId, amount, currency, type, description, date),
      update: (id: number, accountId: number | null, categoryId: number | null, amount: number, currency: string, type: string, description: string | null, date: string) =>
        invoke('transactions:update', id, accountId, categoryId, amount, currency, type, description, date),
      delete: (id: number) => invoke('transactions:delete', id),
      setIgnored: (id: number, reason: string | null) => invoke('transactions:setIgnored', id, reason),
      setKind: (id: number, kind: 'normal' | 'investment' | 'transfer') => invoke('transactions:setKind', id, kind),
      setPaymentMethod: (id: number, method: string | null) => invoke('transactions:setPaymentMethod', id, method),
      recurringOverrides: () => invoke('transactions:recurringOverrides'),
      setRecurring: (key: string, recurring: boolean | null) => invoke('transactions:setRecurring', key, recurring),
      recurringSuggestions: () => invoke('transactions:recurringSuggestions'),
      bulk: (rows: unknown[]) => invoke('transactions:bulk', rows)
    },
    budgets: {
      getForMonth: (month: string) => invoke('budgets:getForMonth', month),
      set: (categoryId: number, month: string, amount: number) => invoke('budgets:set', categoryId, month, amount)
    },
    investments: {
      getAll: () => invoke('investments:getAll'),
      history: () => invoke('investments:history'),
      create: (name: string, type: string | null, amount: number, currency: string, month?: string, groupKey?: string | null) =>
        invoke('investments:create', name, type, amount, currency, month, groupKey),
      setGroup: (id: number, groupKey: string | null) => invoke('investments:setGroup', id, groupKey),
      setValue: (investmentId: number, month: string, amount: number) => invoke('investments:setValue', investmentId, month, amount),
      delete: (id: number) => invoke('investments:delete', id),
      close: (id: number, month: string) => invoke('investments:close', id, month),
      rename: (id: number, name: string) => invoke('investments:rename', id, name),
      movements: () => invoke('investments:movements')
    },
    investmentGroups: {
      getAll: () => invoke('investmentGroups:getAll'),
      create: (label: string, icon: string) => invoke('investmentGroups:create', label, icon),
      update: (key: string, label: string, icon: string) => invoke('investmentGroups:update', key, label, icon),
      delete: (key: string) => invoke('investmentGroups:delete', key),
      move: (key: string, dir: -1 | 1) => invoke('investmentGroups:move', key, dir)
    },
    pluggy: {
      sync: (month?: string) => invoke('pluggy:sync', month),
      syncInvestments: () => invoke('pluggy:syncInvestments'),
      status: () => invoke('pluggy:status'),
      connectToken: () => invoke('pluggy:connectToken')
    },
    trips: {
      getAll: () => invoke('trips:getAll'),
      create: (origin: string | null, destination: string, startDate: string | null, endDate: string | null, budget: number | null, currency: string, status: string) =>
        invoke('trips:create', origin, destination, startDate, endDate, budget, currency, status),
      update: (id: number, origin: string | null, destination: string, startDate: string | null, endDate: string | null, budget: number | null, currency: string, status: string) =>
        invoke('trips:update', id, origin, destination, startDate, endDate, budget, currency, status),
      delete: (id: number) => invoke('trips:delete', id)
    },
    // Central de Mensagens (server/chats/rpc.ts)
    chats: chatsApi(),
    memory: memoryApi(),
    ent: entApi(),
    // Monitoramento de passagens (server/flights/rpc.ts)
    flightMon: {
      list: () => invoke('flightMon:list'),
      get: (id: number) => invoke('flightMon:get', id),
      validate: (config: unknown) => invoke('flightMon:validate', config),
      create: (input: unknown) => invoke('flightMon:create', input),
      update: (id: number, input: unknown) => invoke('flightMon:update', id, input),
      setStatus: (id: number, status: string) => invoke('flightMon:setStatus', id, status),
      duplicate: (id: number) => invoke('flightMon:duplicate', id),
      delete: (id: number) => invoke('flightMon:delete', id),
      run: (id: number, opts?: { more?: number }) => invoke('flightMon:run', id, opts),
      cancel: (runId: number) => invoke('flightMon:cancel', runId),
      retryFailed: (id: number) => invoke('flightMon:retryFailed', id),
      offers: (id: number, q: unknown) => invoke('flightMon:offers', id, q),
      favorite: (offerId: number, fav: boolean) => invoke('flightMon:favorite', offerId, fav),
      calendar: (id: number) => invoke('flightMon:calendar', id),
      history: (id: number, days?: number) => invoke('flightMon:history', id, days),
      plan: (id: number) => invoke('flightMon:plan', id),
      alerts: (id: number) => invoke('flightMon:alerts', id),
      checkAlerts: (id: number) => invoke('flightMon:checkAlerts', id),
      places: (q: string) => invoke('flightMon:places', q),
      airport: (iata: string) => invoke('flightMon:airport', iata),
      nearby: (ref: unknown, radiusKm: number, withGround: boolean) => invoke('flightMon:nearby', ref, radiusKm, withGround),
      ground: (iata: string, to: unknown) => invoke('flightMon:ground', iata, to),
      aiDraft: (text: string, currency?: string) => invoke('flightMon:aiDraft', text, currency),
      insights: (id: number) => invoke('flightMon:insights', id),
      skyscanner: (id: number, picks: unknown[]) => invoke('flightMon:skyscanner', id, picks),
      skyscannerPreview: (id: number) => invoke('flightMon:skyscannerPreview', id),
      chromeStatus: () => invoke('flightMon:chromeStatus'),
      tracked: (id: number, days?: number) => invoke('flightMon:tracked', id, days),
      track: (id: number, picks: unknown[]) => invoke('flightMon:track', id, picks),
      untrack: (id: number, pick: unknown) => invoke('flightMon:untrack', id, pick),
      promos: (id: number, force?: boolean) => invoke('flightMon:promos', id, force),
      importPreview: (id: number, text: string, mode: 'structured' | 'ai', source?: string, observedAt?: string, assisted?: boolean) =>
        invoke('flightMon:importPreview', id, text, mode, source, observedAt, assisted),
      importCommit: (id: number, text: string, mode: 'structured' | 'ai', source?: string, observedAt?: string, assisted?: boolean) =>
        invoke('flightMon:importCommit', id, text, mode, source, observedAt, assisted),
      providers: () => invoke('flightMon:providers'),
      testProvider: (id: string) => invoke('flightMon:testProvider', id),
      onChanged: (cb: (p: { monitorId: number | null; runId: number | null }) => void) =>
        subscribe('flights:updated', (p) => cb(p as { monitorId: number | null; runId: number | null }))
    },
    tripDocs: {
      get: (tripId: number) => invoke('tripDocs:get', tripId),
      set: (tripId: number, item: string, checked: number) => invoke('tripDocs:set', tripId, item, checked)
    },
    // IA library
    skills: {
      getAll: () => invoke('skills:getAll'),
      create: (name: string, description: string | null, category: string | null, tags: string, content: string) =>
        invoke('skills:create', name, description, category, tags, content),
      update: (id: string, name: string, description: string | null, category: string | null, tags: string, content: string) =>
        invoke('skills:update', id, name, description, category, tags, content),
      delete: (id: string) => invoke('skills:delete', id),
      toggleFavorite: (id: string) => invoke('skills:toggleFavorite', id),
      export: (id: string) => exportFile('skills:exportFile', id),
      import: async () => {
        const obj = await pickJson<unknown>()
        return obj ? invoke('skills:importData', obj) : null
      }
    },
    agents: {
      getAll: () => invoke('agents:getAll'),
      create: (name: string, description: string | null, role: string | null, systemPrompt: string, defaultSkillIds: string, tags: string, projectId: number | null) =>
        invoke('agents:create', name, description, role, systemPrompt, defaultSkillIds, tags, projectId),
      update: (id: string, name: string, description: string | null, role: string | null, systemPrompt: string, defaultSkillIds: string, tags: string, projectId: number | null) =>
        invoke('agents:update', id, name, description, role, systemPrompt, defaultSkillIds, tags, projectId),
      delete: (id: string) => invoke('agents:delete', id),
      toggleFavorite: (id: string) => invoke('agents:toggleFavorite', id),
      export: (id: string) => exportFile('agents:exportFile', id),
      import: async () => {
        const obj = await pickJson<unknown>()
        return obj ? invoke('agents:importData', obj) : null
      }
    },
    executions: {
      getAll: () => invoke('executions:getAll'),
      create: (agentId: string | null, skillIds: string, userPrompt: string, finalPrompt: string, response: string | null) =>
        invoke('executions:create', agentId, skillIds, userPrompt, finalPrompt, response),
      delete: (id: string) => invoke('executions:delete', id)
    },
    links: linksApi(),
    estudos: estudosApi(),
    study: {
      topics: () => invoke('study:topics'),
      createTopic: (name: string, category: string | null, status: string, targetDate: string | null, priority: number, color: string) =>
        invoke('study:createTopic', name, category, status, targetDate, priority, color),
      updateTopic: (id: number, name: string, category: string | null, status: string, targetDate: string | null, priority: number, color: string) =>
        invoke('study:updateTopic', id, name, category, status, targetDate, priority, color),
      deleteTopic: (id: number) => invoke('study:deleteTopic', id),
      nodes: (topicId: number) => invoke('study:nodes', topicId),
      allNodes: () => invoke('study:allNodes'),
      allNotes: () => invoke('study:allNotes'),
      createNode: (topicId: number, parentId: number | null, title: string, description: string | null, estimatedHours: number | null) =>
        invoke('study:createNode', topicId, parentId, title, description, estimatedHours),
      updateNode: (id: number, title: string, description: string | null, status: string, estimatedHours: number | null) =>
        invoke('study:updateNode', id, title, description, status, estimatedHours),
      deleteNode: (id: number) => invoke('study:deleteNode', id),
      moveNode: (id: number, dir: 'up' | 'down') => invoke('study:moveNode', id, dir),
      reorderNode: (id: number, newParentId: number | null, newIndex: number) => invoke('study:reorderNode', id, newParentId, newIndex),
      getNote: (topicId: number, nodeId: number | null) => invoke('study:getNote', topicId, nodeId),
      saveNote: (topicId: number, nodeId: number | null, content: string) => invoke('study:saveNote', topicId, nodeId, content),
      flashcards: (topicId?: number) => invoke('study:flashcards', topicId),
      due: (nowISO: string) => invoke('study:due', nowISO),
      createFlashcard: (topicId: number, nodeId: number | null, front: string, back: string) =>
        invoke('study:createFlashcard', topicId, nodeId, front, back),
      updateFlashcard: (id: number, front: string, back: string) => invoke('study:updateFlashcard', id, front, back),
      deleteFlashcard: (id: number) => invoke('study:deleteFlashcard', id),
      reviewFlashcard: (id: number, easeFactor: number, intervalDays: number, repetitions: number, nextReviewAt: string, lastReviewedAt: string, rating?: string | null) =>
        invoke('study:reviewFlashcard', id, easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, rating),
      reviewCountsByDay: (startISO: string, endISO: string) => invoke('study:reviewCountsByDay', startISO, endISO),
      quizAttempts: (topicId: number) => invoke('study:quizAttempts', topicId),
      saveQuizAttempt: (topicId: number, score: number, total: number, durationMs: number | null) =>
        invoke('study:saveQuizAttempt', topicId, score, total, durationMs),
      exportMarkdown: async (topicId: number) => {
        const f = await invoke<ExportFile | null>('study:exportMarkdown', topicId)
        if (!f) return { ok: false }
        downloadText(f)
        return { ok: true, message: t('api.cadernoBaixado', { name: f.name }) }
      },
      exportJson: (topicId: number) => exportFile('study:exportJson', topicId),
      importJson: async () => {
        try {
          const bundle = await pickJson<unknown>()
          if (!bundle) return { ok: false }
          return invoke('study:importBundle', bundle)
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) }
        }
      },
      exportFolder: async (topicId: number) => {
        const r = await invoke<{ folder: string; files: ExportFile[] } | null>('study:exportFolderFiles', topicId)
        if (!r) return { ok: false }
        const message = await saveFolder(r.folder, r.files)
        return message ? { ok: true, message } : { ok: false }
      },
      importFolder: async () => {
        const files = await pickFolderFiles()
        if (!files.length) return { ok: false }
        const roadmap = files.find((f) => f.name === 'roadmap.json')
        if (!roadmap) return { ok: false, error: t('api.roadmapNaoEncontrado') }
        try {
          return invoke('study:importBundle', JSON.parse(await roadmap.text()))
        } catch (e) {
          return { ok: false, error: e instanceof Error ? e.message : String(e) }
        }
      }
    },
    // Catálogo de chamadas de IA (prompt sobrescrito)
    iaChamadas: {
      listar: () => invoke('iaChamadas:listar'),
      salvarPrompt: (id: IdChamadaIa, template: string | null, sistema: string | null) => invoke('iaChamadas:salvarPrompt', id, template, sistema),
      reverterPrompt: (id: IdChamadaIa) => invoke<boolean>('iaChamadas:reverterPrompt', id),
      salvarMotor: (id: IdChamadaIa, motor: MotorIa | null) => invoke('iaChamadas:salvarMotor', id, motor),
      salvarModelo: (id: IdChamadaIa, modelo: string | null, effort: string | null) => invoke('iaChamadas:salvarModelo', id, modelo, effort),
      padroesMotores: () => invoke('iaChamadas:padroesMotores'),
      montar: <K extends IdChamadaIa>(id: K, params: ParamsDe<K>) => invoke<string>('iaChamadas:montar', id, params)
    },
    // AI (Claude CLI)
    ai: {
      executar: <K extends IdChamadaIa>(chamada: K, params: ParamsDe<K>, opts?: { projectId?: number | null; source?: string }) =>
        invoke<string>('ai:executar', chamada, params, opts),
      usage: (from: string, to: string) => invoke('ai:usage', from, to),
      start: <K extends IdChamadaIa>(params: {
        chamada: K
        params: ParamsDe<K>
        save?: boolean
        projectId?: number | null
        agentId?: string | null
        skillIds?: string
        userPrompt?: string
        permission?: 'allowlist' | 'execute'
        source?: string
      }) => invoke<string>('ai:start', params),
      getRun: (runId: string) => invoke('ai:getRun', runId),
      cancel: (runId: string) => invoke('ai:cancel', runId),
      onChunk: (cb: (runId: string | undefined, text: string) => void) =>
        subscribe('ai:chunk', (p) => {
          const payload = p as { runId?: string; text: string }
          cb(payload.runId, payload.text)
        }),
      onDone: (cb: (payload: { runId: string; ok: boolean; output: string; error: string | null }) => void) =>
        subscribe('ai:done', (p) => cb(p as { runId: string; ok: boolean; output: string; error: string | null }))
    },
    // Skills/comandos do Claude Code criados por você (~/.claude*, <projeto>/.claude)
    claudeSkills: {
      list: (fresh?: boolean) => invoke<ClaudeSkillInfo[]>('claudeSkills:list', !!fresh),
      read: (id: string) => invoke<{ info: ClaudeSkillInfo; content: string }>('claudeSkills:read', id),
      save: (id: string, content: string) => invoke<ClaudeSkillInfo>('claudeSkills:save', id, content)
    },
    // Prompt Runner: conversas com o Claude CLI (server/aiconv)
    conv: {
      list: (query?: ConvListQuery) => invoke<ConvListPage>('conv:list', query ?? {}),
      get: (id: string, opts?: { limit?: number; sinceId?: number | null }) =>
        invoke<{ conversation: AiConversation; turns: AiTurn[]; hasMoreTurns: boolean } | null>('conv:get', id, opts ?? {}),
      olderTurns: (id: string, beforeId: number, limit?: number) => invoke<ConvTurnsPage>('conv:olderTurns', id, beforeId, limit),
      create: (params: AiConversationPatch) => invoke<AiConversation>('conv:create', params),
      update: (id: string, patch: AiConversationPatch) => invoke<AiConversation | null>('conv:update', id, patch),
      delete: (id: string, removeWorktree?: boolean) => invoke<boolean>('conv:delete', id, !!removeWorktree),
      send: (id: string, text: string, images?: AiImageInput[]) => invoke<boolean>('conv:send', id, text, images ?? []),
      fork: (id: string) => invoke<AiConversation>('conv:fork', id),
      changes: (id: string) => invoke<ConvChanges>('conv:changes', id),
      fileDiff: (id: string, path: string, repo?: string | null) => invoke<ConvFileDiff>('conv:fileDiff', id, path, repo ?? null),
      commit: (id: string, message: string, paths?: string[] | null, repo?: string | null) => invoke<string>('conv:commit', id, message, paths ?? null, repo ?? null),
      discard: (id: string, path: string, repo?: string | null) => invoke<boolean>('conv:discard', id, path, repo ?? null),
      pr: (id: string, repo?: string | null) => invoke<string>('conv:pr', id, repo ?? null),
      suggestCommit: (id: string, repo?: string | null) => invoke<string>('conv:suggestCommit', id, repo ?? null),
      removeWorktree: (id: string) => invoke<boolean>('conv:removeWorktree', id),
      cancel: (id: string) => invoke<boolean>('conv:cancel', id),
      markSeen: (id: string) => invoke<boolean>('conv:markSeen', id),
      slashCommands: (id: string | null, projectId?: number | null) => invoke<SlashCommandInfo[]>('conv:slashCommands', id, projectId ?? null),
      respond: (id: string, requestId: string, response: AiPromptResponse) => invoke<boolean>('conv:respond', id, requestId, response),
      removeQueued: (id: string, index: number) => invoke<void>('conv:removeQueued', id, index),
      usageLimits: (refresh?: boolean) => invoke<ClaudeUsageSnapshot>('conv:usageLimits', !!refresh),
      terminalSessions: () => invoke<TerminalSession[]>('conv:terminalSessions'),
      importTerminal: (sessionId: string, configDir?: string | null) => invoke<AiConversation>('conv:importTerminal', sessionId, configDir ?? null),
      resync: (id: string) => invoke<{ updated: boolean }>('conv:resync', id),
      terminalCommand: (id: string) => invoke<string | null>('conv:terminalCommand', id),
      onUpdate: (cb: (u: AiConvUpdate) => void) => subscribe('conv:update', (p) => cb(p as AiConvUpdate)),
      /** A conexão de eventos voltou (ex.: servidor reiniciou): hora de recarregar. */
      onReconnect: (cb: () => void) => onReconnect(cb)
    },
    // Resumo de Notícias (Google News RSS + Gemini)
    news: {
      state: () => invoke<NewsState>('news:state'),
      setCategories: (list: string[]) => invoke<string[]>('news:setCategories', list),
      setGeminiKey: (value: string) => invoke<NewsConfig>('news:setGeminiKey', value),
      generate: (targetDate: string, tzOffsetMin: number, only?: string[]) => invoke<NewsDigest>('news:generate', targetDate, tzOffsetMin, only),
      markRead: (url: string) => invoke<number>('news:markRead', url),
      onUpdated: (cb: () => void) => subscribe('news:updated', () => cb())
    },
    // Sign in with ChatGPT (uso do plano; tokens só no servidor — nada aqui recebe token)
    chatgpt: {
      estado: () => invoke<EstadoChatgpt>('chatgpt:estado'),
      conectar: () => invoke<{ url: string }>('chatgpt:conectar'),
      cancelarConexao: () => invoke<void>('chatgpt:cancelarConexao'),
      desconectar: () => invoke<{ revogado: boolean }>('chatgpt:desconectar'),
      modelos: () => invoke<ModeloChatgpt[]>('chatgpt:modelos'),
      testar: (input: { modelo: string; effort: string | null; prompt: string; verbosity?: 'low' | 'medium' | 'high' | null }) => invoke<{ runId: string }>('chatgpt:testar', input),
      cancelar: (runId: string) => invoke<void>('chatgpt:cancelar', runId),
      execucoes: () => invoke<(MetaExecucaoChatgpt & { texto: string })[]>('chatgpt:execucoes'),
      onEstado: (cb: (e: EstadoChatgpt) => void) => subscribe('chatgpt:estado', (p) => cb(p as EstadoChatgpt)),
      onRun: (cb: (r: MetaExecucaoChatgpt & { texto: string }) => void) => subscribe('chatgpt:run', (p) => cb(p as MetaExecucaoChatgpt & { texto: string })),
      onDelta: (cb: (d: { runId: string; texto: string }) => void) => subscribe('chatgpt:delta', (p) => cb(p as { runId: string; texto: string }))
    },
    // Events (main → renderer)
    on: {
      // Desktop: global shortcut (Cmd/Ctrl+Shift+Space) from the main process.
      // Web: the same keys inside the page (see QuickCapture).
      quickCapture: (cb: () => void) => window.desktop?.onQuickCapture(cb) ?? (() => {}),
      calendarUpdated: (cb: () => void) => subscribe('calendar:updated', () => cb())
    },
    backup: {
      estado: () => invoke<BackupEstado>('backup:estado'),
      executar: () => invoke<BackupTentativa>('backup:executar')
    },
    app: {
      exportDbToDevice: () => exportDbToDevice(),
      exportDbToDrive: (email: string): Promise<ExportResult> =>
        invoke<ExportResult>('app:exportDbToDrive', email).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) })),
      importDb: async () => {
        const f = await pickFile('.sqlite,.db,application/x-sqlite3')
        if (!f) return false
        const r = await invoke<{ ok: boolean; error?: string }>('app:importDbData', await fileToBase64(f))
        if (!r.ok) {
          alert(t('api.falhaAoImportar', { error: r.error || t('api.erroDesconhecido') }))
          return false
        }
        window.location.reload()
        return true
      },
      dbSize: () => invoke<number>('app:dbSize'),
      snapshots: () => invoke('app:snapshots'),
      restoreSnapshot: async (snapPath: string) => {
        try {
          const ok = await invoke<boolean>('app:restoreSnapshot', snapPath)
          if (ok) window.location.reload()
          return ok
        } catch (e) {
          alert(t('api.falhaAoRestaurar', { error: e instanceof Error ? e.message : String(e) }))
          return false
        }
      },
      openExternal: async (url: string): Promise<boolean> => openExternal(url)
    }
  }
  return api
}

export type RickApi = ReturnType<typeof createApi>
