import os from 'os'
import path from 'path'
import type { AiConversationPatch, AiImageInput, AiTurn, ConvEffort, ConvPermissionMode, TerminalSession } from '../../shared/aiConversations'
import { CONV_TURNS_PAGE_SIZE, IMAGE_MEDIA_TYPES, MAX_IMAGES_PER_MESSAGE } from '../../shared/aiConversations'
import { executarChamada } from '../ia/gateway'
import * as gitc from './git'
import { listClaudeSkills, readSkill, saveSkill, slashCommands } from './claudeSkills'
import { broadcast } from '../events'
import * as repo from './repo'
import * as runner from './runner'
import type { RunnerDeps } from './runner'
import { findTranscript, listTerminalSessions, parseTranscript } from './transcripts'
import { getUsageLimits } from './usageLimits'
import { tt } from '../i18n'
import { contratoClaudeSkills, contratoConv } from '../../shared/promptRunnerContrato'
import { confirmarLocal } from '../confirmacaoLocal'
import { registrarContrato, type Handle } from '../contratos'
import { pastaDeConfigDoClaude } from '../ia/cliDoAgente'
import { exigirChamadaLocal } from '../seguranca'

/**
 * Canais `conv:*` do Prompt Runner (conversas com o Claude CLI). Eventos ao vivo saem
 * pelo canal SSE `conv:update` ({ conversationId, turn? , conversation?, removed? }).
 */

export interface AiConvDeps extends RunnerDeps {
  /** Projetos com pasta local, para associar sessões do terminal ao projeto. */
  projectPaths: () => Promise<{ id: number; localPath: string; name: string; repos?: { name: string; dir: string }[] }[]>
}

interface CreateParams {
  title?: string
  projectId?: number | null
  agentId?: string | null
  skillIds?: string[]
  model?: string
  effort?: ConvEffort
  permissionMode?: ConvPermissionMode
  useWorktree?: boolean
}

const PERMISSION_MODES: ConvPermissionMode[] = ['default', 'acceptEdits', 'plan', 'bypassPermissions']
const EFFORTS: ConvEffort[] = ['', 'low', 'medium', 'high', 'xhigh', 'max']

function sanitizePatch(p: AiConversationPatch & CreateParams): AiConversationPatch {
  const out: AiConversationPatch = {}
  if (typeof p.title === 'string') out.title = p.title.slice(0, 200)
  if (p.projectId === null || typeof p.projectId === 'number') out.projectId = p.projectId
  if (p.agentId === null || typeof p.agentId === 'string') out.agentId = p.agentId || null
  if (Array.isArray(p.skillIds)) out.skillIds = p.skillIds.filter((x) => typeof x === 'string')
  if (typeof p.model === 'string') out.model = p.model.trim()
  if (typeof p.effort === 'string' && EFFORTS.includes(p.effort)) out.effort = p.effort
  if (typeof p.permissionMode === 'string' && PERMISSION_MODES.includes(p.permissionMode)) out.permissionMode = p.permissionMode
  if (typeof p.pinned === 'boolean') out.pinned = p.pinned
  if (typeof p.archived === 'boolean') out.archived = p.archived
  if (typeof p.claudeCommand === 'string' && /^[A-Za-z0-9_./-]*$/.test(p.claudeCommand.trim())) out.claudeCommand = p.claudeCommand
  if (typeof p.useWorktree === 'boolean') out.useWorktree = p.useWorktree
  return out
}

const MAX_IMAGE_B64 = 7 * 1024 * 1024 // ~5 MB de imagem
const MAX_THUMB = 80 * 1024

function sanitizeImages(raw: unknown): AiImageInput[] {
  if (!Array.isArray(raw)) return []
  if (raw.length > MAX_IMAGES_PER_MESSAGE) throw new Error(tt('aiconv.maximoDeImagensPorMensagem', { MAX_IMAGES_PER_MESSAGE }))
  return raw.map((x: Partial<AiImageInput>) => {
    if (!x || !IMAGE_MEDIA_TYPES.includes(x.mediaType as AiImageInput['mediaType'])) throw new Error(tt('aiconv.formatoDeImagemNaoSuportado'))
    if (typeof x.data !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(x.data) || x.data.length > MAX_IMAGE_B64) throw new Error(tt('aiconv.imagemInvalidaOuGrandeDemais'))
    const thumb = typeof x.thumb === 'string' && x.thumb.startsWith('data:image/') && x.thumb.length <= MAX_THUMB ? x.thumb : ''
    return { mediaType: x.mediaType as AiImageInput['mediaType'], data: x.data, thumb }
  })
}

function matchProject(cwd: string, projects: { id: number; localPath: string }[]): number | null {
  const norm = (s: string): string => path.resolve(s).replace(/\/+$/, '')
  const c = norm(cwd)
  let best: { id: number; len: number } | null = null
  for (const p of projects) {
    const lp = norm(p.localPath)
    if ((c === lp || c.startsWith(lp + '/')) && (!best || lp.length > best.len)) best = { id: p.id, len: lp.length }
  }
  return best?.id ?? null
}

/** Aspas simples seguras para um comando de shell copiado pelo usuário. */
function sq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`
}

/**
 * Inicialização (com o banco aberto): turnos que ficaram "rodando" quando o servidor
 * parou de repente viram "interrompidos" — nenhum processo os acompanha mais.
 */
export async function recoverConversations(): Promise<void> {
  await repo.markStaleTurnsInterrupted()
}

export function registerAiConvRpc(handle: Handle, deps: AiConvDeps): void {
  runner.initRunner(deps)

  const emitConv = async (id: string): Promise<void> => {
    const c = await repo.getConversation(id)
    if (c) broadcast('conv:update', { conversationId: id, conversation: runner.withLive(c) })
  }

  /**
   * Política por campo (6B.0): de fora, uma conversa não passa a rodar sem perguntar nem troca o programa do agente.
   * Gravado deste computador, o comando fica confirmado (pode ser usado depois, inclusive de fora).
   */
  const politicaDoPatch = async (p: AiConversationPatch, antes: { permissionMode: string; claudeCommand: string | null } | null): Promise<void> => {
    if (p.permissionMode === 'bypassPermissions' && antes?.permissionMode !== 'bypassPermissions') exigirChamadaLocal('modo bypassPermissions')
    if (p.claudeCommand !== undefined && (p.claudeCommand ?? '').trim() !== (antes?.claudeCommand ?? '').trim()) {
      exigirChamadaLocal('comando do Claude da conversa')
      if (p.claudeCommand.trim()) await confirmarLocal('comando-de-agente', p.claudeCommand.trim())
    }
  }

  /** Pasta git da operação: a da conversa ou, em workspace, o repo filho `repoRel` (conferido). */
  const convDir = async (id: string, repoRel?: string | null): Promise<{ dir: string; baseRef: string | null }> => {
    const c = await repo.getConversation(id)
    if (!c) throw new Error(tt('aiconv.conversaNaoEncontrada'))
    const root = c.cwd || (await deps.resolveProjectCwd(c.projectId))
    if (!root) throw new Error(tt('aiconv.estaConversaNaoTemPasta'))
    if (!repoRel) return { dir: root, baseRef: c.baseRef }
    const rel = String(repoRel)
    return { dir: gitc.resolveRepoDir(root, rel), baseRef: gitc.workspaceBaseRef(root, rel) }
  }

  registrarContrato(handle, contratoConv, {
    list: async (query) => {
      const page = await repo.listConversations(query ?? {})
      return { ...page, items: page.items.map(runner.withLive) }
    },

    /** Conversa + os turnos mais recentes (ou todos a partir de `sinceId`, para recarregar a tela). */
    get: async (id, opts) => {
      const c = await repo.getConversation(id)
      if (!c) return null
      const page = await repo.listTurnsPage(id, { limit: opts?.limit ?? CONV_TURNS_PAGE_SIZE, sinceId: opts?.sinceId ?? null })
      const turns: AiTurn[] = page.turns
      const lt = runner.liveTurn(id)
      if (lt) {
        const i = turns.findIndex((t) => t.id === lt.id)
        if (i >= 0) turns[i] = lt
        else if (!turns.length || lt.id > turns[turns.length - 1].id) turns.push(lt)
      }
      return { conversation: runner.withLive(c), turns, hasMoreTurns: page.hasMore }
    },

    /** Turnos anteriores a `beforeId` ("carregar mensagens anteriores"). */
    olderTurns: (id, beforeId, limit) => repo.listTurnsPage(id, { limit: limit ?? CONV_TURNS_PAGE_SIZE, beforeId }),

    create: async (params = {}) => {
      const p = sanitizePatch(params)
      await politicaDoPatch(p, null)
      const c = await repo.createConversation({
        title: p.title,
        projectId: p.projectId ?? null,
        agentId: p.agentId ?? null,
        skillIds: p.skillIds ?? [],
        model: p.model ?? '',
        effort: p.effort ?? '',
        permissionMode: p.permissionMode ?? 'default',
        useWorktree: !!p.useWorktree
      })
      await emitConv(c.id)
      return runner.withLive(c)
    },

    update: async (id, patch) => {
      const before = await repo.getConversation(id)
      if (!before) return null
      const p = sanitizePatch(patch ?? {})
      await politicaDoPatch(p, before)
      // projeto e worktree só mudam antes do primeiro turno (o --resume depende do diretório)
      if (before.cwd) {
        delete p.projectId
        delete p.useWorktree
      }
      const c = await repo.updateConversation(id, p)
      await emitConv(id)
      return c ? runner.withLive(c) : null
    },

    delete: async (id, removeWorktree) => {
      if (removeWorktree) exigirChamadaLocal('remover o worktree da conversa')
      const c = await repo.getConversation(id)
      await runner.cancel(id)
      if (removeWorktree && c?.useWorktree && c.repoPath && c.cwd) {
        // espera o processo sair antes de apagar a pasta
        for (let i = 0; i < 20 && runner.isRunning(id); i++) await new Promise((r) => setTimeout(r, 250))
        await gitc.removeWorktree(c.repoPath, c.cwd, c.worktreeBranch)
      }
      await repo.deleteConversation(id)
      broadcast('conv:update', { conversationId: id, removed: true })
      return true
    },

    send: async (id, text, images) => {
      const imgs = sanitizeImages(images)
      if (!text.trim() && !imgs.length) return false
      await runner.sendMessage(id, text, imgs)
      return true
    },

    /** Ramifica: conversa nova com o mesmo histórico, que continua numa sessão separada. */
    fork: async (id) => {
      const c = await repo.getConversation(id)
      if (!c?.sessionId) throw new Error(tt('aiconv.aConversaAindaNaoTem'))
      if (runner.isRunning(id)) throw new Error(tt('aiconv.espereAExecucaoTerminarPara'))
      const turns = await repo.listTurns(id)
      const f = await repo.createConversation({
        title: `↳ ${c.title}`.slice(0, 200),
        projectId: c.projectId,
        agentId: c.agentId,
        skillIds: c.skillIds,
        model: c.model,
        effort: c.effort,
        permissionMode: c.permissionMode,
        cwd: c.cwd,
        configDir: c.configDir,
        claudeCommand: c.claudeCommand,
        forkFrom: c.sessionId,
        useWorktree: c.useWorktree,
        repoPath: c.repoPath,
        worktreeBranch: c.worktreeBranch,
        baseRef: c.baseRef,
        contextTokens: c.contextTokens,
        contextWindow: c.contextWindow,
        origin: c.origin
      })
      await repo.replaceTurns(f.id, turns.map(({ id: _id, conversationId: _c, ...t }) => t))
      await emitConv(f.id)
      return runner.withLive((await repo.getConversation(f.id))!)
    },

    // ── Mudanças no repositório da conversa ──
    changes: async (id) => {
      const c = await repo.getConversation(id)
      const dir = c?.cwd || (c ? await deps.resolveProjectCwd(c.projectId) : undefined)
      if (!c || !dir) return { isRepo: false, branch: null, baseRef: null, files: [], unpushed: 0, hasRemote: false }
      return gitc.getChanges(dir, c.baseRef)
    },
    fileDiff: async (id, filePath, repoRel) => {
      const { dir } = await convDir(id, repoRel)
      return gitc.fileDiff(dir, filePath)
    },
    commit: async (id, message, paths, repoRel) => {
      const { dir } = await convDir(id, repoRel)
      return gitc.commit(dir, message ?? '', paths ?? null)
    },
    discard: async (id, filePath, repoRel) => {
      if (runner.isRunning(id)) throw new Error(tt('aiconv.espereAExecucaoTerminar'))
      const { dir } = await convDir(id, repoRel)
      await gitc.discard(dir, filePath)
      return true
    },
    pr: async (id, repoRel) => {
      const { dir, baseRef } = await convDir(id, repoRel)
      return gitc.openPullRequest(dir, baseRef)
    },
    suggestCommit: async (id, repoRel) => {
      const c = await repo.getConversation(id)
      const { dir } = await convDir(id, repoRel)
      const ctx = await gitc.commitContext(dir)
      if (!ctx.trim()) throw new Error(tt('aiconv.nadaParaDescrever'))
      const out = await executarChamada('promptRunner.mensagemCommit', { contexto: ctx }, {
        claudeCommand: c ? await deps.resolveCommand(c) : 'claude',
        timeoutMs: 90_000,
        usage: { source: 'prompt-runner', projectId: c?.projectId ?? null }
      })
      return out.replace(/^```\w*\n?|```$/g, '').trim()
    },
    /** Apaga o worktree e a branch de uma conversa (e arquiva a conversa). */
    removeWorktree: async (id) => {
      const c = await repo.getConversation(id)
      if (!c?.useWorktree || !c.repoPath || !c.cwd) throw new Error(tt('aiconv.estaConversaNaoTemWorktree'))
      if (runner.isRunning(id)) throw new Error(tt('aiconv.espereAExecucaoTerminar'))
      await gitc.removeWorktree(c.repoPath, c.cwd, c.worktreeBranch)
      await repo.updateConversation(id, { archived: true })
      await emitConv(id)
      return true
    },

    cancel: (id) => runner.cancel(id),

    // ── Skills / comandos do Claude Code ──
    /** Comandos `/` para o autocompletar (conversa aberta ou rascunho de um projeto). */
    slashCommands: async (id, projectId) => {
      const projects = await deps.projectPaths()
      const c = id ? await repo.getConversation(id) : null
      return slashCommands(c ? runner.knownSlashNames(c) : null, projects, {
        projectId: c ? c.projectId : projectId ?? null,
        configDir: c?.configDir ?? null
      })
    },

    markSeen: async (id) => {
      if (await repo.markSeen(id)) await emitConv(id)
      return true
    },

    respond: (id, requestId, response) => runner.respond(id, requestId, response),

    pendingQuestions: async () =>
      Promise.all(
        runner.perguntasPendentes().map(async (q) => {
          const c = await repo.getConversation(q.conversationId)
          return { conversationId: q.conversationId, requestId: q.requestId, title: c?.title ?? '', projectId: c?.projectId ?? null, questions: q.questions, since: new Date(q.desde).toISOString() }
        })
      ),

    removeQueued: (id, index) => runner.removeQueued(id, index),

    // ── Limites de uso (/usage) ──
    usageLimits: (refresh) => getUsageLimits(!!refresh),

    // ── Sessões do terminal ──
    terminalSessions: async (): Promise<TerminalSession[]> => {
      const [sessions, inUse, projects] = await Promise.all([Promise.resolve(listTerminalSessions(60)), repo.sessionIdsInUse(), deps.projectPaths()])
      return sessions.map((s) => ({ ...s, projectId: matchProject(s.cwd, projects), conversationId: inUse.get(s.sessionId) ?? null }))
    },

    /** Importa (ou re-sincroniza) uma sessão do terminal como conversa. A pasta de configuração é conferida. */
    importTerminal: async (sessionId, configDir) => {
      const found = findTranscript(sessionId, configDir ? pastaDeConfigDoClaude(configDir) : null)
      if (!found) throw new Error(tt('aiconv.transcriptDaSessaoNaoEncontrado'))
      const parsed = parseTranscript(found.file)
      const existing = await repo.findConversationBySession(sessionId)
      if (existing) {
        if (runner.isRunning(existing.id)) return runner.withLive(existing)
        await repo.replaceTurns(existing.id, parsed.turns)
        await repo.setConversationRuntime(existing.id, { contextTokens: parsed.contextTokens })
        await emitConv(existing.id)
        return runner.withLive((await repo.getConversation(existing.id))!)
      }
      const projects = await deps.projectPaths()
      const c = await repo.createConversation({
        title: parsed.title,
        sessionId,
        cwd: parsed.cwd,
        configDir: found.configDir,
        projectId: parsed.cwd ? matchProject(parsed.cwd, projects) : null,
        origin: 'terminal',
        contextTokens: parsed.contextTokens,
        createdAt: parsed.createdAt,
        updatedAt: parsed.updatedAt
      })
      await repo.replaceTurns(c.id, parsed.turns)
      await emitConv(c.id)
      return runner.withLive((await repo.getConversation(c.id))!)
    },

    /** Recarrega os turnos a partir do transcript (ex.: depois de continuar no terminal). */
    resync: async (id) => {
      const c = await repo.getConversation(id)
      if (!c?.sessionId) throw new Error(tt('aiconv.estaConversaAindaNaoTem'))
      if (runner.isRunning(id)) throw new Error(tt('aiconv.aConversaEstaExecutando'))
      const found = findTranscript(c.sessionId, c.configDir)
      if (!found) throw new Error(tt('aiconv.transcriptDaSessaoNaoEncontrado'))
      const parsed = parseTranscript(found.file)
      // Os turnos do rickOS têm custo/duração; os do transcript não. Só substitui se o
      // transcript tiver mais turnos (ou seja, a conversa continuou fora daqui).
      const current = await repo.listTurns(id)
      if (parsed.turns.length <= current.length) return { updated: false }
      await repo.replaceTurns(id, parsed.turns)
      await repo.setConversationRuntime(id, { contextTokens: parsed.contextTokens })
      await emitConv(id)
      return { updated: true }
    },

    /** Comando para continuar a conversa no terminal. */
    terminalCommand: async (id) => {
      const c = await repo.getConversation(id)
      if (!c?.sessionId) return null
      const command = await deps.resolveCommand(c)
      const home = os.homedir()
      const envPart = c.configDir && path.resolve(c.configDir) !== path.join(home, '.claude') ? `CLAUDE_CONFIG_DIR=${sq(c.configDir)} ` : ''
      const cdPart = c.cwd ? `cd ${sq(c.cwd)} && ` : ''
      return `${cdPart}${envPart}${command} --resume ${c.sessionId}`
    }
  })

  registrarContrato(handle, contratoClaudeSkills, {
    list: async (fresh) => listClaudeSkills(await deps.projectPaths(), !!fresh),
    read: async (id) => readSkill(id, await deps.projectPaths()),
    save: async (id, content) => saveSkill(id, content, await deps.projectPaths())
  })
}
