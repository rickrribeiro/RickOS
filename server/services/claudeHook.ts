import fs from 'fs'
import os from 'os'
import path from 'path'
import { getConfig, dataDir } from '../config'
import { emitirTokenDoHook, revogarTokenDoHook, tokenDoHook } from '../seguranca'
import { canonico, contidoEm, lerArquivoContido, lerPontasDoArquivoContido } from '../arquivosSeguros'
import { mesmoCaminho, pastaDoProjeto } from '../projetos/caminhos'
import { localizarTranscript } from '../aiconv/publico'
import { getSetting, setSetting } from '../database/queries'
import { getProjects, getProject, patchProject, addProjectEvent, DbProject } from '../projetos/repo'
import { gitQuiet } from './gitscan'
import { broadcast } from '../events'
import { executarChamada } from '../ia/gateway'
import { emitirTelemetria } from '../ia/telemetria'

/**
 * "Onde parei" automático: um hook SessionEnd do Claude Code (global, em
 * ~/.claude/settings.json) avisa o servidor quando uma sessão termina. O servidor
 * descobre o projeto pelo cwd (inclusive worktrees), lê o transcript e pede a um
 * modelo barato um resumo de 2-4 frases → vira o "onde parei" do projeto.
 *
 * Sessões do próprio rickOS (runClaude define RICKOS_CLAUDE_RUN=1) são ignoradas.
 */

const HOOK_FILE = 'rickos-claude-hook.mjs'
const MARK = 'rickos-claude-hook'
const SETTINGS_FILE = path.join(os.homedir(), '.claude', 'settings.json')

export const AUTO_WHERE_KEY = 'projects_auto_where' // '0' desliga
export const HOOK_MODEL_KEY = 'projects_hook_model' // padrão: haiku
const HOOK_LAST_KEY = 'projects_hook_last' // JSON { at, project, status }

function hookScriptPath(): string {
  return path.join(dataDir(), 'hooks', HOOK_FILE)
}

function serverUrl(): string {
  const cfg = getConfig()
  const host = cfg.host === '0.0.0.0' || cfg.host === '::' ? '127.0.0.1' : cfg.host
  return `http://${host}:${cfg.port}`
}

/**
 * Credencial do hook num arquivo à parte (0600), lido em tempo de execução: o script não carrega segredo. É um token
 * PRÓPRIO (seguranca.ts: emitirTokenDoHook), que só abre o canal projects:claudeSession; não é a chave de acesso.
 */
const hookKeyPath = (): string => path.join(dataDir(), 'hooks', 'hook.key')

function hookScript(): string {
  return `#!/usr/bin/env node
// Gerado pelo rickOS — hook SessionEnd do Claude Code: avisa o rickOS que a sessão terminou
// para ele preencher o "onde parei" do projeto. Nunca bloqueia o Claude (sai sempre com 0).
import { readFileSync } from 'node:fs'
if (process.env.RICKOS_CLAUDE_RUN) process.exit(0)
const URL = ${JSON.stringify(serverUrl())}
let TOKEN = ''
try { TOKEN = readFileSync(${JSON.stringify(hookKeyPath())}, 'utf8').trim() } catch {}
let raw = ''
process.stdin.on('data', (d) => (raw += d))
process.stdin.on('end', async () => {
  try {
    const input = JSON.parse(raw || '{}')
    const ctrl = new AbortController()
    setTimeout(() => ctrl.abort(), 4000)
    await fetch(URL + '/api/rpc/projects:claudeSession', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(TOKEN ? { authorization: 'Bearer ' + TOKEN } : {}) },
      body: JSON.stringify({ args: [{ cwd: input.cwd, transcriptPath: input.transcript_path, sessionId: input.session_id, reason: input.reason || input.hook_event_name || null }] }),
      signal: ctrl.signal
    })
  } catch {}
  process.exit(0)
})
`
}

interface HookEntry {
  matcher?: string
  hooks?: { type: string; command: string; timeout?: number }[]
}
type ClaudeSettings = { hooks?: Record<string, HookEntry[]> } & Record<string, unknown>

function readSettings(): ClaudeSettings {
  if (!fs.existsSync(SETTINGS_FILE)) return {}
  const raw = fs.readFileSync(SETTINGS_FILE, 'utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw) as ClaudeSettings // JSON inválido → erro (não sobrescrevemos o arquivo do usuário)
}

const isOurs = (e: HookEntry): boolean => !!e.hooks?.some((h) => h.command.includes(MARK))

export interface ClaudeHookStatus {
  installed: boolean
  enabled: boolean
  settingsPath: string
  scriptPath: string
  model: string
  last: { at: string; project: string | null; status: string } | null
}

export async function claudeHookStatus(): Promise<ClaudeHookStatus> {
  let installed = false
  try {
    installed = !!readSettings().hooks?.SessionEnd?.some(isOurs) && fs.existsSync(hookScriptPath())
  } catch {
    installed = false
  }
  let last: ClaudeHookStatus['last'] = null
  try {
    last = JSON.parse((await getSetting(HOOK_LAST_KEY)) || 'null')
  } catch {
    last = null
  }
  return {
    installed,
    enabled: (await getSetting(AUTO_WHERE_KEY)) !== '0',
    settingsPath: SETTINGS_FILE,
    scriptPath: hookScriptPath(),
    model: (await getSetting(HOOK_MODEL_KEY)) || 'haiku',
    last
  }
}

/** Grava o script; `rotacionar` emite um token novo (instalação). Sem token válido, emite um. */
function escreverHook(rotacionar: boolean): void {
  const script = hookScriptPath()
  fs.mkdirSync(path.dirname(script), { recursive: true, mode: 0o700 })
  if (rotacionar || !tokenDoHook()) emitirTokenDoHook()
  fs.writeFileSync(script, hookScript(), { mode: 0o755 })
}

/**
 * No boot: hook instalado → script regravado e token próprio garantido (um `hook.key` antigo com a chave de acesso
 * geral é substituído por um token restrito; o script lê o arquivo a cada sessão, então segue funcionando). Hook não
 * instalado → um `hook.key` que tenha sobrado (desinstalações antigas não o apagavam) é removido.
 */
export function atualizarHookSeInstalado(): void {
  try {
    if (fs.existsSync(hookScriptPath())) escreverHook(false)
    else if (fs.existsSync(hookKeyPath())) revogarTokenDoHook()
  } catch {
    /* o hook nunca impede o servidor de subir */
  }
}

/** Escreve o script e registra o hook SessionEnd no ~/.claude/settings.json (preservando o resto). */
export async function installClaudeHook(): Promise<ClaudeHookStatus> {
  const script = hookScriptPath()
  escreverHook(true)
  const settings = readSettings()
  const hooks = settings.hooks ?? {}
  const list = (hooks.SessionEnd ?? []).filter((e) => !isOurs(e))
  list.push({ hooks: [{ type: 'command', command: `node ${JSON.stringify(script)}`, timeout: 10 }] })
  settings.hooks = { ...hooks, SessionEnd: list }
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true })
  if (fs.existsSync(SETTINGS_FILE)) fs.copyFileSync(SETTINGS_FILE, `${SETTINGS_FILE}.rickos-backup`)
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  await setSetting(AUTO_WHERE_KEY, '1')
  return claudeHookStatus()
}

export async function uninstallClaudeHook(): Promise<ClaudeHookStatus> {
  const settings = readSettings()
  if (settings.hooks?.SessionEnd) {
    const list = settings.hooks.SessionEnd.filter((e) => !isOurs(e))
    if (list.length) settings.hooks.SessionEnd = list
    else delete settings.hooks.SessionEnd
    if (!Object.keys(settings.hooks).length) delete settings.hooks
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2) + '\n')
  }
  try {
    fs.unlinkSync(hookScriptPath())
  } catch {
    // já removido
  }
  revogarTokenDoHook()
  return claudeHookStatus()
}

// ── Sessão terminou ──────────────────────────────────────────────────────────

/**
 * Repositório principal de um worktree, lendo o arquivo `.git` (`gitdir: <repo>/.git/worktrees/<nome>`) do próprio
 * diretório ou de um ancestral. Não roda git numa pasta qualquer só porque um evento a citou.
 */
function repoPrincipalDoWorktree(dir: string): string | null {
  for (let d = dir; ; d = path.dirname(d)) {
    const marca = path.join(d, '.git')
    try {
      const st = fs.lstatSync(marca)
      if (st.isDirectory()) return null // repositório comum: não é worktree
      if (st.isFile()) {
        const m = lerArquivoContido(d, marca, 4096).match(/^gitdir:\s*(.+)$/m)
        const alvo = m ? path.resolve(d, m[1].trim()) : ''
        const i = alvo.lastIndexOf(`${path.sep}.git${path.sep}worktrees${path.sep}`)
        return i > 0 ? alvo.slice(0, i) : null
      }
    } catch {
      /* sem .git aqui: sobe */
    }
    if (path.dirname(d) === d) return null
  }
}

/** Projeto dono do diretório: pasta do projeto igual/ancestral (canônicas), ou o repo principal de um worktree. */
export async function projectForDir(cwd: string): Promise<DbProject | null> {
  let dir: string
  try {
    dir = canonico(cwd)
  } catch {
    return null
  }
  const pastas: { p: DbProject; raiz: string }[] = []
  for (const p of (await getProjects()).filter((x) => x.localPath)) {
    try {
      pastas.push({ p, raiz: pastaDoProjeto(p.localPath) })
    } catch {
      /* pasta inexistente ou recusada: não casa */
    }
  }
  const byPath = (d: string): DbProject | null => pastas.filter((x) => contidoEm(x.raiz, d)).sort((a, b) => b.raiz.length - a.raiz.length)[0]?.p ?? null
  const direct = byPath(dir)
  if (direct) return direct
  // worktree fora da pasta do projeto: o .git dele aponta para o repositório principal
  const principal = repoPrincipalDoWorktree(dir)
  if (!principal) return null
  try {
    return byPath(canonico(principal))
  } catch {
    return null
  }
}

interface Transcript {
  prompts: string[]
  replies: string[]
  startedAt: string | null
  branch: string | null
  cwd: string | null
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .filter((b) => b && typeof b === 'object' && (b as { type?: string }).type === 'text')
      .map((b) => (b as { text?: string }).text ?? '')
      .join('\n')
  }
  return ''
}

/** Trechos lidos do transcript: começo (data de início, cwd) e fim (pedidos e respostas recentes). */
const TRANSCRIPT_CABECA = 256 * 1024
const TRANSCRIPT_CAUDA = 2 * 1024 * 1024
const TRANSCRIPT_MAX = 512 * 1024 * 1024

/**
 * Lê o transcript já LOCALIZADO pelo servidor (raiz de transcripts + id da sessão), pelo descritor conferido.
 * O conteúdo é dado não confiável: vira só texto recortado para o resumo, nunca instrução.
 */
function readTranscript(raiz: string, file: string): Transcript {
  const t: Transcript = { prompts: [], replies: [], startedAt: null, branch: null, cwd: null }
  const pontas = lerPontasDoArquivoContido(raiz, file, TRANSCRIPT_CABECA, TRANSCRIPT_CAUDA, TRANSCRIPT_MAX)
  // linhas cortadas nas bordas dos trechos são descartadas pelo JSON.parse
  const linhas = pontas.inteiro ? pontas.cabeca.split('\n') : [...pontas.cabeca.split('\n'), ...pontas.cauda.split('\n')]
  for (const line of linhas) {
    if (!line.trim()) continue
    let row: { type?: string; isMeta?: boolean; timestamp?: string; gitBranch?: string; cwd?: string; message?: { role?: string; content?: unknown } }
    try {
      row = JSON.parse(line)
    } catch {
      continue
    }
    if (row.timestamp && !t.startedAt) t.startedAt = row.timestamp
    if (row.gitBranch) t.branch = row.gitBranch
    if (row.cwd && !t.cwd) t.cwd = row.cwd
    if (row.isMeta) continue
    if (row.type === 'user') {
      const txt = textOf(row.message?.content).trim()
      // ignora resultados de ferramentas, saídas de comandos locais e avisos do sistema
      if (!txt || /^<(command-|local-command|system-reminder)|^Caveat:/.test(txt)) continue
      t.prompts.push(txt)
    } else if (row.type === 'assistant') {
      const txt = textOf(row.message?.content).trim()
      if (txt) t.replies.push(txt)
    }
  }
  return t
}

const clip = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s)
const seen = new Map<string, number>()

export interface SessionPayload {
  cwd?: string
  transcriptPath?: string
  sessionId?: string
  reason?: string | null
}

/** Id de sessão do Claude Code (UUID). */
const SESSAO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Chamado pelo hook (token restrito a este canal). Responde na hora; o resumo roda em segundo plano.
 *
 * O caminho do transcript NÃO é autoridade: o servidor o localiza pelo id da sessão, dentro das raízes de
 * transcripts do Claude Code (`<config>/projects/*\/<id>.jsonl`). Um `transcriptPath` enviado pelo cliente só é
 * conferido: se não for o mesmo arquivo (canônico), o evento é recusado sem ler nada.
 */
export async function handleClaudeSession(payload: SessionPayload): Promise<{ accepted: boolean; project: string | null; reason?: string }> {
  if (!payload?.cwd) return { accepted: false, project: null, reason: 'sem cwd' }
  if (!payload.sessionId || !SESSAO.test(payload.sessionId)) return { accepted: false, project: null, reason: 'sessão inválida' }
  // o mesmo SessionEnd alimenta a Central de Decisões (fim de sessão observado), independente do "onde parei"
  emitirTelemetria({ fonte: 'hook', motor: 'claude', sessao: payload.sessionId, tipo: 'sessao.fim', origem: 'externa', workspace: payload.cwd, id: `sessionend-${payload.sessionId}-${Math.floor(Date.now() / 60_000)}`, meta: { reason: typeof payload.reason === 'string' ? payload.reason.slice(0, 40) : null, validado: false } })
  if ((await getSetting(AUTO_WHERE_KEY)) === '0') return { accepted: false, project: null, reason: 'desligado' }
  const project = await projectForDir(payload.cwd)
  if (!project) return { accepted: false, project: null, reason: 'pasta não pertence a nenhum projeto' }
  const achado = localizarTranscript(payload.sessionId)
  if (!achado) return { accepted: false, project: project.name, reason: 'transcript não encontrado' }
  if (payload.transcriptPath && !mesmoCaminho(payload.transcriptPath, achado.arquivo)) return { accepted: false, project: project.name, reason: 'transcript não confere' }
  const key = payload.sessionId
  if (seen.has(key) && Date.now() - seen.get(key)! < 10 * 60 * 1000) return { accepted: false, project: project.name, reason: 'repetido' }
  seen.set(key, Date.now())
  const cwd = canonico(payload.cwd)
  void summarize(project.id, cwd, achado).catch(async (e) => {
    await setSetting(HOOK_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), project: project.name, status: `erro: ${e instanceof Error ? e.message : String(e)}` }))
  })
  return { accepted: true, project: project.name }
}

async function summarize(projectId: number, cwd: string, transcript: { raiz: string; arquivo: string }): Promise<void> {
  const project = await getProject(projectId)
  if (!project) return
  const tr = readTranscript(transcript.raiz, transcript.arquivo)
  const markLast = (status: string): Promise<void> =>
    setSetting(HOOK_LAST_KEY, JSON.stringify({ at: new Date().toISOString(), project: project.name, status }))
  if (!tr.prompts.length || tr.prompts[0].includes('[rickos:')) return void (await markLast('ignorada (sessão vazia ou interna)'))
  // a sessão do transcript tem que ser deste projeto (o cwd gravado nele; dado não confiável, usado só para recusar)
  if (tr.cwd && (await projectForDir(tr.cwd))?.id !== projectId) return void (await markLast('ignorada (sessão de outro projeto)'))

  const since = tr.startedAt ?? new Date(Date.now() - 3 * 3600 * 1000).toISOString()
  const commits = ((await gitQuiet(cwd, ['log', `--since=${since}`, '--format=%h %s', '-20'])) ?? '').trim()
  const status = ((await gitQuiet(cwd, ['status', '--short'])) ?? '').trim().split('\n').filter(Boolean)

  const params = {
    projeto: project.name,
    branch: tr.branch ?? '?',
    pedidos: tr.prompts.slice(-10).map((p, i) => `${i + 1}. ${clip(p.replace(/\s+/g, ' '), 400)}`).join('\n'),
    respostas: tr.replies.slice(-4).map((r) => `- ${clip(r.replace(/\s+/g, ' '), 600)}`).join('\n'),
    commits,
    naoCommitados: status.slice(0, 15).join(', ')
  }

  const command = project.claudeCommand?.trim() || (await getSetting('claude_command')) || 'claude'
  let where = ''
  let next: string | null = null
  try {
    const out = await executarChamada('projetos.ondePareiSessao', params, { claudeCommand: command, timeoutMs: 120000, usage: { source: 'onde-parei', projectId } })
    const m = out.match(/\{[\s\S]*\}/)
    const j = m ? (JSON.parse(m[0]) as { whereLeftOff?: string; nextStep?: string | null }) : null
    where = (j?.whereLeftOff ?? '').trim()
    next = j?.nextStep?.trim() || null
  } catch {
    // sem IA: resumo mecânico com o último pedido e os commits
    where = `Última sessão (${tr.branch ?? 'branch ?'}): ${clip(tr.prompts[tr.prompts.length - 1].replace(/\s+/g, ' '), 220)}${commits ? ` · commits: ${commits.split('\n').slice(0, 3).join('; ')}` : ''}${status.length ? ` · ${status.length} arquivo(s) sem commit` : ''}`
  }
  if (!where) return void (await markLast('resumo vazio'))

  const fields: Record<string, string | null> = { whereLeftOff: where }
  if (!project.nextAction && next) fields.nextAction = next
  await patchProject(projectId, fields)
  await addProjectEvent(projectId, 'sessao_claude', `Sessão do Claude Code (${tr.prompts.length} pedido(s)${tr.branch ? `, ${tr.branch}` : ''})${next && project.nextAction ? ` · sugestão de próximo passo: ${next}` : ''}`)
  await markLast('ok')
  broadcast('projects:updated', { id: projectId })
}
