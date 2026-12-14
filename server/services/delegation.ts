import fs from 'fs'
import path from 'path'
import { getSetting } from '../configuracoes'
import { getProject, getDelegation, getDelegations, createDelegation, updateDelegation, addProjectEvent, DbProjectDelegation } from '../projetos/repo'
import { gitQuiet, scanGit, createPullRequest } from './gitscan'
import { notify } from './notifications'
import { broadcast } from '../events'
import { repoTargets, localTargets, isWorkspace } from './projectRepos'
import { createWorkspaceWorktree, readWorkspaceManifest, removeWorkspaceWorktree } from '../aiconv/publico'
import { tt } from '../i18n'
import { valorPrivilegiadoAutorizado } from '../confirmacaoLocal'
import { CaminhoRecusado, comCaminhoTraduzido, pastaDoProjeto, traduzirRecusa } from '../projetos/caminhos'
import { executarChamada, resolverExecucao } from '../ia/gateway'
import { emitirTelemetria } from '../ia/telemetria'

/** Telemetria da delegação (Central de Decisões): sessão gerenciada `delegacao-<id>`; só tipo, projeto, tarefa. */
async function observarDelegacao(d: { id: number; projectId: number; action: string; worktreePath: string }, tipos: string[]): Promise<void> {
  try {
    const { motor: m } = await resolverExecucao('projetos.delegacao')
    const motor = m === 'claude-code' ? 'claude' : m === 'codex' ? 'codex' : null
    if (!motor) return
    for (const tipo of tipos) emitirTelemetria({ fonte: 'delegacao', motor, sessao: `delegacao-${d.id}`, tipo, origem: 'gerenciada', delegacaoId: d.id, projeto: d.projectId, workspace: d.worktreePath, tarefa: d.action.slice(0, 200) })
  } catch {
    // observar nunca atrapalha a delegação
  }
}

/**
 * "🤖 Delegar": a próxima ação do projeto é executada pelo Claude num worktree
 * isolado (branch claude/rickos-…, pasta irmã .worktrees/), com edição liberada
 * só ali. Ao terminar, volta como "pronta para revisão": diff, PR ou descartar.
 */

const kills = new Map<number, () => void>()

function slugify(s: string): string {
  return (
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'tarefa'
  )
}

function stamp(): string {
  const d = new Date()
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`
}

const changed = (projectId: number): void => {
  broadcast('projects:updated', { id: projectId })
  broadcast('delegations:updated', { projectId })
}

/**
 * Tempo máximo de uma delegação (setting `projects_delegation_timeout_min`, minutos; padrão 120; 0 = sem limite, só se
 * gravado neste computador). Esgotado, o
 * grupo de processos do agente é morto (`iniciarPrograma`) e a delegação vira erro; o worktree fica para revisão.
 * No desligamento do servidor, `encerrarProgramasAtivos` encerra o grupo e a próxima inicialização marca o erro.
 */
export const TIMEOUT_PADRAO_DELEGACAO_MIN = 120
export async function tempoMaximoDaDelegacao(): Promise<number> {
  const bruto = (await getSetting('projects_delegation_timeout_min'))?.trim()
  // "sem limite" (0) só vale se foi gravado neste computador (6C.0); valor antigo vindo de fora usa o padrão
  if (bruto && !(await valorPrivilegiadoAutorizado('projects_delegation_timeout_min', bruto))) {
    console.warn('[delegação] "sem limite" não foi confirmado neste computador: usando o tempo padrão')
    return TIMEOUT_PADRAO_DELEGACAO_MIN * 60_000
  }
  const v = bruto ? Number(bruto) : NaN
  const min = Number.isFinite(v) && v >= 0 ? v : TIMEOUT_PADRAO_DELEGACAO_MIN
  return Math.round(Math.min(min, 24 * 60) * 60_000)
}

/** Ao subir o servidor: execuções interrompidas não voltam sozinhas. */
export async function recoverDelegations(): Promise<void> {
  for (const d of await getDelegations(null)) {
    if (d.status === 'rodando') {
      await updateDelegation(d.id, { status: 'erro', error: 'O servidor reiniciou durante a execução.', finishedAt: new Date().toISOString() })
      await observarDelegacao(d, ['turno.interrompido', 'sessao.fim'])
    }
  }
}

export async function delegateNextAction(projectId: number, action: string | null, instructions: string | null): Promise<DbProjectDelegation> {
  const p = await getProject(projectId)
  if (!p) throw new Error(tt('services.projetoNaoEncontrado'))
  const task = (action ?? p.nextAction ?? '').trim()
  if (!task) throw new Error(tt('services.definaAProximaAcaoAntes'))
  if (!p.localPath) throw new Error(tt('services.definaOCaminhoLocalDo'))
  // pasta resolvida de novo (canônica) e conferida antes de qualquer git ou worktree (projetos/caminhos.ts)
  const repo = comCaminhoTraduzido(() => pastaDoProjeto(p.localPath))
  const targets = await repoTargets(p)
  const workspace = isWorkspace(targets)

  let top: string
  let base: string
  let branch: string
  let wtDir: string
  if (workspace) {
    // projeto com vários repos: pasta-espelho com um worktree de cada repo (mesma branch)
    const repos = localTargets(targets).map((t) => ({ name: t.name, rel: t.rel, dir: t.dir }))
    if (!repos.length) throw new Error(tt('services.nenhumRepositorioDoProjetoFoi'))
    const ws = await createWorkspaceWorktree(repo, repos, task)
    top = ws.repoPath
    base = 'HEAD'
    branch = ws.branch
    wtDir = ws.cwd
  } else {
    const t = (await gitQuiet(repo, ['rev-parse', '--show-toplevel']))?.trim()
    if (!t) throw new Error(tt('services.oCaminhoLocalNaoE'))
    top = t
    base = (await gitQuiet(top, ['rev-parse', '--abbrev-ref', 'HEAD']))?.trim() || 'HEAD'
    const name = `rickos-${slugify(task)}-${stamp()}`
    branch = `claude/${name}`
    wtDir = path.join(path.dirname(top), '.worktrees', `${path.basename(top)}-${name}`)
    fs.mkdirSync(path.dirname(wtDir), { recursive: true })
    const added = await gitQuiet(top, ['worktree', 'add', '-b', branch, wtDir, 'HEAD'])
    if (added == null || !fs.existsSync(wtDir)) throw new Error(tt('services.naoConseguiCriarOWorktree'))
  }
  const wsRepos = workspace ? (readWorkspaceManifest(wtDir)?.repos ?? []) : []

  const d = await createDelegation({ projectId, action: task, instructions: instructions?.trim() || null, repoPath: top, branch, worktreePath: wtDir, baseRef: workspace ? null : base })
  await addProjectEvent(projectId, 'delegacao', `🤖 Delegada ao Claude: ${task} (${branch})`)
  changed(projectId)
  await observarDelegacao(d, ['sessao.inicio', 'turno.inicio'])

  const params = {
    projeto: p,
    tarefa: task,
    instrucoes: instructions,
    branch,
    base,
    reposWorkspace: workspace ? wsRepos : null
  }

  const command = p.claudeCommand?.trim() || (await getSetting('claude_command')) || 'claude'
  const allowed = ['Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(npm run:*)', 'Bash(npx tsc:*)', 'Bash(ls:*)', 'Bash(cat:*)', 'Bash(grep:*)', 'Bash(rg:*)', 'Bash(find:*)', ...(workspace ? ['Bash(cd:*)'] : [])]

  executarChamada('projetos.delegacao', params, {
    claudeCommand: command,
    cwd: wtDir,
    ferramentas: 'agentic',
    permissionMode: 'acceptEdits',
    claudeArgs: ['--allowedTools', allowed.join(',')],
    timeoutMs: await tempoMaximoDaDelegacao(),
    usage: { source: 'delegacao', projectId },
    registerChild: (kill) => kills.set(d.id, kill)
  })
    .then(async (out) => {
      kills.delete(d.id)
      const cur = await getDelegation(d.id)
      if (cur?.status === 'cancelada') return void (await observarDelegacao(d, ['turno.interrompido', 'sessao.fim']))
      await observarDelegacao(d, ['turno.fim', 'sessao.fim'])
      await updateDelegation(d.id, { status: 'pronta', output: out, finishedAt: new Date().toISOString() })
      await addProjectEvent(projectId, 'delegacao', `🤖 Delegação pronta para revisão: ${task}`)
      void notify({ title: tt('services.delegacaoPronta', { name: p.name }), body: task, source: 'ia', page: 'projects' })
      changed(projectId)
    })
    .catch(async (e) => {
      kills.delete(d.id)
      const cur = await getDelegation(d.id)
      if (cur?.status === 'cancelada') return void (await observarDelegacao(d, ['turno.interrompido', 'sessao.fim']))
      await observarDelegacao(d, ['turno.falhou', 'sessao.fim'])
      await updateDelegation(d.id, { status: 'erro', error: e instanceof Error ? e.message : String(e), finishedAt: new Date().toISOString() })
      void notify({ title: tt('services.delegacaoFalhou', { name: p.name }), body: task, source: 'ia', page: 'projects' })
      changed(projectId)
    })

  return d
}

/**
 * "📝 Montar prompt": o Claude analisa a tarefa e o repositório (só leitura) e escreve o
 * prompt para outro agente executá-la. Nada é executado: o prompt vai para o Prompt
 * Runner, onde você revisa, edita e envia.
 */
export async function draftDelegationPrompt(projectId: number, action: string | null, instructions: string | null): Promise<string> {
  const p = await getProject(projectId)
  if (!p) throw new Error('Projeto não encontrado')
  const task = (action ?? p.nextAction ?? '').trim()
  if (!task) throw new Error('Defina a tarefa antes de montar o prompt.')
  let cwd: string | undefined
  try {
    cwd = p.localPath ? pastaDoProjeto(p.localPath) : undefined
  } catch (e) {
    // pasta que não existe mais: monta o prompt sem pasta (como antes); pasta recusada: erro
    if (!(e instanceof CaminhoRecusado && e.motivo === 'inexistente')) throw traduzirRecusa(e)
  }

  const params = { projeto: p, tarefa: task, instrucoes: instructions, pasta: cwd ?? null }

  const command = p.claudeCommand?.trim() || (await getSetting('claude_command')) || 'claude'
  const readOnly = ['Read', 'Glob', 'Grep', 'Bash(git log:*)', 'Bash(git status:*)', 'Bash(git diff:*)', 'Bash(ls:*)']
  const out = await executarChamada('projetos.montarDelegacao', params, {
    claudeCommand: command,
    cwd,
    claudeArgs: ['--allowedTools', readOnly.join(',')],
    timeoutMs: 5 * 60 * 1000,
    usage: { source: 'delegacao', projectId }
  })
  return out.replace(/^```(?:markdown|md)?\n([\s\S]*?)\n```\s*$/, '$1').trim()
}

export async function cancelDelegation(id: number): Promise<void> {
  const d = await getDelegation(id)
  if (!d) return
  await updateDelegation(id, { status: 'cancelada', finishedAt: new Date().toISOString() })
  kills.get(id)?.()
  kills.delete(id)
  changed(d.projectId)
}

export interface DelegationReview {
  commits: { hash: string; subject: string }[]
  diffStat: string
  uncommitted: string[]
  worktreeExists: boolean
}

export async function reviewDelegation(id: number): Promise<DelegationReview> {
  const d = await getDelegation(id)
  if (!d) throw new Error(tt('services.delegacaoNaoEncontrada'))
  const ws = readWorkspaceManifest(d.worktreePath)
  if (ws) {
    // workspace: junta commits/diff/pendências de cada repo, com o nome do repo na frente
    const out: DelegationReview = { commits: [], diffStat: '', uncommitted: [], worktreeExists: true }
    const stats: string[] = []
    for (const r of ws.repos) {
      const range = r.baseRef && r.baseRef !== 'HEAD' ? `${r.baseRef}..${d.branch}` : `${d.branch}~20..${d.branch}`
      const log = (await gitQuiet(r.repoPath, ['log', '--format=%h%x1f%s', range])) ?? ''
      for (const l of log.split('\n').filter(Boolean)) {
        const [hash, subject] = l.split('\x1f')
        out.commits.push({ hash, subject: `[${r.name}] ${subject}` })
      }
      if (r.baseRef && r.baseRef !== 'HEAD') {
        const stat = ((await gitQuiet(r.repoPath, ['diff', '--stat', `${r.baseRef}...${d.branch}`])) ?? '').trim()
        if (stat) stats.push(`## ${r.name}\n${stat}`)
      }
      const wt = path.join(d.worktreePath, r.rel)
      const st = fs.existsSync(wt) ? ((await gitQuiet(wt, ['status', '--short'])) ?? '') : ''
      out.uncommitted.push(...st.split('\n').filter(Boolean).map((x) => `${r.name}: ${x}`))
    }
    out.diffStat = stats.join('\n\n')
    return out
  }
  const exists = fs.existsSync(d.worktreePath)
  const base = d.baseRef && d.baseRef !== 'HEAD' ? d.baseRef : null
  const range = base ? `${base}..${d.branch}` : `${d.branch}~20..${d.branch}`
  const log = (await gitQuiet(d.repoPath, ['log', '--format=%h%x1f%s', range])) ?? ''
  const stat = base ? (await gitQuiet(d.repoPath, ['diff', '--stat', `${base}...${d.branch}`])) ?? '' : ''
  const st = exists ? ((await gitQuiet(d.worktreePath, ['status', '--short'])) ?? '') : ''
  return {
    commits: log.split('\n').filter(Boolean).map((l) => {
      const [hash, subject] = l.split('\x1f')
      return { hash, subject }
    }),
    diffStat: stat.trim(),
    uncommitted: st.split('\n').filter(Boolean),
    worktreeExists: exists
  }
}

/** Remove o worktree e apaga a branch (só delegações que não estão rodando). */
export async function discardDelegation(id: number): Promise<void> {
  const d = await getDelegation(id)
  if (!d) return
  if (d.status === 'rodando') throw new Error(tt('services.canceleAExecucaoAntesDe'))
  if (readWorkspaceManifest(d.worktreePath)) await removeWorkspaceWorktree(d.worktreePath)
  else if (fs.existsSync(d.worktreePath)) await gitQuiet(d.repoPath, ['worktree', 'remove', '--force', d.worktreePath])
  await gitQuiet(d.repoPath, ['worktree', 'prune'])
  await gitQuiet(d.repoPath, ['branch', '-D', d.branch])
  await updateDelegation(id, { status: 'descartada' })
  await addProjectEvent(d.projectId, 'delegacao', `🗑 Delegação descartada: ${d.action}`)
  changed(d.projectId)
}

export async function acceptDelegation(id: number): Promise<void> {
  const d = await getDelegation(id)
  if (!d) return
  await updateDelegation(id, { status: 'aceita' })
  await addProjectEvent(d.projectId, 'delegacao', `✅ Delegação aceita: ${d.action}`)
  changed(d.projectId)
}

/** Push da branch + PR via gh (reaproveita o fluxo da tela de Worktrees). */
export async function prDelegation(id: number): Promise<{ url: string }> {
  const d = await getDelegation(id)
  if (!d) throw new Error(tt('services.delegacaoNaoEncontrada'))
  await scanGit({}) // o PR exige que a branch esteja no último scan
  const ws = readWorkspaceManifest(d.worktreePath)
  if (ws) {
    // workspace: um PR por repositório que tem commits na branch
    const urls: string[] = []
    for (const r of ws.repos) {
      const ahead = r.baseRef && r.baseRef !== 'HEAD' ? Number((await gitQuiet(r.repoPath, ['rev-list', '--count', `${r.baseRef}..${d.branch}`]))?.trim() ?? 0) : 1
      if (!ahead) continue
      const pr = await createPullRequest(r.repoPath, d.branch)
      urls.push(pr.url)
      await addProjectEvent(d.projectId, 'delegacao', `🔀 PR aberto (${r.name}): ${pr.url}`)
    }
    if (!urls.length) throw new Error(tt('services.nenhumRepositorioTemCommitsNesta'))
    await updateDelegation(id, { prUrl: urls[0] })
    changed(d.projectId)
    return { url: urls[0] }
  }
  const r = await createPullRequest(d.repoPath, d.branch)
  await updateDelegation(id, { prUrl: r.url })
  await addProjectEvent(d.projectId, 'delegacao', `🔀 PR aberto: ${r.url}`)
  changed(d.projectId)
  return r
}
