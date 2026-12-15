import fs from 'fs'
import path from 'path'
import os from 'os'
import { getSetting, setSetting } from '../configuracoes'
import { getGithubIssues } from '../projetos/issues'
import { getProjects, getProject, getProjectRepos, getProjectNumbers, getProjectMilestones, getProjectCycles, patchProject, addProjectEvent, getProjectCycle, setCycleChangelog, DbProject, DbProjectCycle } from '../projetos/repo'
import { getTodos } from '../tarefas/publico'
import { upsertRecurringBlock, deleteRecurringBlock } from '../calendario/publico'
import { gitQuiet } from './gitscan'
import { notify } from './notifications'
import { repoTargets, repoTargetsFrom, localTargets, isWorkspace, RepoTarget } from './projectRepos'
import { numberRoadmap } from '../../shared/roadmap'
import { tt } from '../i18n'
import { executarChamada } from '../ia/gateway'
import { CaminhoRecusado, escreverArquivoContido, lerArquivoContido } from '../arquivosSeguros'
import { pastaDoProjeto, traduzirRecusa } from '../projetos/caminhos'
import { jaFeitoNoDia } from '../jobs'

/**
 * Central de Projetos — visão consolidada de cada projeto: horas (timer), TODOs,
 * issues, commits, marcos e ciclos → "sinal de vida" + radar de alertas.
 * Tudo calculado no servidor para valer igual no desktop e na web.
 */

export type Pulse = 'vivo' | 'morno' | 'frio' | 'parado'

export interface ProjectAlert {
  kind: string
  severity: 'alta' | 'media' | 'baixa'
  text: string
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
  progress: number // 0..100
  lastCommitAt: string | null
  commits7d: number
  lastActivityAt: string | null
  lastActivitySource: string | null
  idleDays: number | null
  pulse: Pulse
  activeCycle: DbProjectCycle | null
  hasRoadmap: boolean
  alerts: ProjectAlert[]
}

const DAY = 86400000
const ROADMAP_FILE = 'ROADMAP_RICKOS.md'

function expandHome(p: string): string {
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p
}

export function repoFromUrl(url: string | null): string | null {
  if (!url) return null
  const m = url.match(/github\.com[/:]([^/]+\/[^/#?]+?)(?:\.git)?\/?$/i)
  return m ? m[1] : null
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// ── git (cache curto: o overview é aberto com frequência) ─────────────────────
const gitCache = new Map<string, { at: number; lastCommitAt: string | null; commits7d: number }>()

/** Pulso somado de todos os repositórios do projeto (workspace) ou do único repo. */
async function gitPulse(targets: RepoTarget[]): Promise<{ lastCommitAt: string | null; commits7d: number }> {
  const all = await Promise.all(localTargets(targets).map((t) => gitPulseDir(t.dir)))
  return all.reduce<{ lastCommitAt: string | null; commits7d: number }>(
    (acc, g) => ({
      lastCommitAt: g.lastCommitAt && (!acc.lastCommitAt || new Date(g.lastCommitAt) > new Date(acc.lastCommitAt)) ? g.lastCommitAt : acc.lastCommitAt,
      commits7d: acc.commits7d + g.commits7d
    }),
    { lastCommitAt: null, commits7d: 0 }
  )
}

async function gitPulseDir(dir: string): Promise<{ lastCommitAt: string | null; commits7d: number }> {
  const hit = gitCache.get(dir)
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit
  if (!fs.existsSync(path.join(dir, '.git')) && !fs.existsSync(dir)) return { lastCommitAt: null, commits7d: 0 }
  const [last, count] = await Promise.all([
    gitQuiet(dir, ['log', '--all', '-1', '--format=%aI']),
    gitQuiet(dir, ['rev-list', '--all', '--count', '--since=7.days'])
  ])
  const v = { at: Date.now(), lastCommitAt: last?.trim() || null, commits7d: Number(count?.trim() || 0) || 0 }
  gitCache.set(dir, v)
  return v
}

export interface ProjectCommit {
  hash: string
  subject: string
  author: string
  date: string
  refs: string
  /** Nome do repositório (só em projeto workspace com vários repos). */
  repo: string | null
}

/**
 * Commits recentes de todas as branches dos repositórios locais do projeto (mais novos primeiro).
 * Workspace: até `limit` POR repositório (um repo movimentado não esconde os outros).
 */
export async function projectCommits(projectId: number, limit = 30): Promise<ProjectCommit[]> {
  const p = await getProject(projectId)
  if (!p) return []
  const targets = await repoTargets(p)
  const multi = isWorkspace(targets)
  const lists = await Promise.all(
    localTargets(targets).map(async (t) => {
      const out = await gitQuiet(t.dir, ['log', '--all', `-${limit}`, '--format=%h%x1f%s%x1f%an%x1f%aI%x1f%D'])
      return (out ?? '')
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          const [hash, subject, author, date, refs] = line.split('\x1f')
          return { hash, subject, author, date, refs: refs ?? '', repo: multi ? t.name : null }
        })
    })
  )
  const all = lists.flat().sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
  return multi ? all : all.slice(0, limit)
}

// ── Roadmap (ROADMAP_RICKOS.md na raiz do projeto) ────────────────────────────
// A pasta é a do projeto cadastrado, resolvida de novo a cada uso (projetos/caminhos.ts); o arquivo é aberto uma
// vez, conferido no descritor (regular, sem symlink, dentro da pasta) e lido/escrito por ele (arquivosSeguros.ts).
const ROADMAP_MAX = 4 * 1024 * 1024

/** Para a visão geral: existe um ROADMAP regular na pasta permitida do projeto? Nunca lança. */
function temRoadmap(p: DbProject): boolean {
  try {
    const l = localDoRoadmap(p)
    return !!l && fs.lstatSync(l.file).isFile()
  } catch {
    return false
  }
}

interface LocalDoRoadmap {
  pasta: string
  file: string
}

/** null = projeto sem pasta ou pasta inexistente; pasta recusada lança (mensagem traduzida). */
function localDoRoadmap(p: DbProject): LocalDoRoadmap | null {
  if (!p.localPath?.trim()) return null
  try {
    const pasta = pastaDoProjeto(p.localPath)
    return { pasta, file: path.join(pasta, ROADMAP_FILE) }
  } catch (e) {
    if (e instanceof CaminhoRecusado && e.motivo === 'inexistente') return null
    throw traduzirRecusa(e)
  }
}

/** Conteúdo do roadmap, ou null se o arquivo não existe. */
function lerRoadmap(l: LocalDoRoadmap): string | null {
  try {
    return lerArquivoContido(l.pasta, l.file, ROADMAP_MAX)
  } catch (e) {
    if (e instanceof CaminhoRecusado && e.motivo === 'inexistente') return null
    throw traduzirRecusa(e)
  }
}

function gravarRoadmap(l: LocalDoRoadmap, content: string, criar: 'nunca' | 'so-novo'): void {
  try {
    escreverArquivoContido(l.pasta, l.file, content, criar, ROADMAP_MAX)
  } catch (e) {
    throw traduzirRecusa(e)
  }
}

/** Roadmap existente do projeto (pasta e conteúdo), ou erro "não encontrado". */
async function roadmapExistente(projectId: number): Promise<{ l: LocalDoRoadmap; content: string }> {
  const p = await getProject(projectId)
  const l = p ? localDoRoadmap(p) : null
  const content = l ? lerRoadmap(l) : null
  if (!l || content == null) throw new Error(tt('services.roadmapRickosMdNaoEncontrado'))
  return { l, content }
}

export async function readRoadmap(projectId: number): Promise<{ path: string | null; exists: boolean; content: string }> {
  const p = await getProject(projectId)
  const l = p ? localDoRoadmap(p) : null
  if (!l) return { path: p?.localPath ? path.join(expandHome(p.localPath), ROADMAP_FILE) : null, exists: false, content: '' }
  const content = lerRoadmap(l)
  return content == null ? { path: l.file, exists: false, content: '' } : { path: l.file, exists: true, content }
}

/** Troca o marcador de um item ([ ] [x] [~] [-]) na linha indicada — confere o texto antes de gravar. */
export async function setRoadmapItem(projectId: number, line: number, expected: string, mark: ' ' | 'x' | '~' | '-'): Promise<{ content: string }> {
  const { l, content: atual } = await roadmapExistente(projectId)
  const lines = atual.split('\n')
  const cur = lines[line]
  if (cur == null || !cur.includes(expected)) throw new Error(tt('services.oArquivoMudouRecarregueO'))
  lines[line] = cur.replace(/\[( |x|X|~|-)\]/, `[${mark}]`)
  const content = lines.join('\n')
  gravarRoadmap(l, content, 'nunca')
  return { content }
}

/** Grava `#N` nos itens sem número (maior número do arquivo + 1), sem renumerar os existentes. */
export async function numberRoadmapFile(projectId: number): Promise<{ content: string; added: number }> {
  const { l, content } = await roadmapExistente(projectId)
  const r = numberRoadmap(content)
  if (r.added) gravarRoadmap(l, r.content, 'nunca')
  return r
}

/** Troca o marcador de vários itens de uma vez (ex.: delegados → em andamento). Confere cada linha antes de gravar. */
export async function setRoadmapItems(projectId: number, items: { line: number; expected: string }[], mark: ' ' | 'x' | '~' | '-'): Promise<{ content: string }> {
  const { l, content: atual } = await roadmapExistente(projectId)
  const lines = atual.split('\n')
  for (const it of items) {
    const cur = lines[it.line]
    if (cur == null || !cur.includes(it.expected)) throw new Error(tt('services.oArquivoMudouRecarregueO'))
  }
  for (const it of items) lines[it.line] = lines[it.line].replace(/\[( |x|X|~|-)\]/, `[${mark}]`)
  const content = lines.join('\n')
  gravarRoadmap(l, content, 'nunca')
  return { content }
}

export async function createRoadmapTemplate(projectId: number): Promise<{ content: string }> {
  const p = await getProject(projectId)
  const l = p ? localDoRoadmap(p) : null
  if (!p || !l) throw new Error(tt('services.definaOCaminhoLocalDo2'))
  const existente = lerRoadmap(l)
  if (existente != null) return { content: existente }
  const content = `# Roadmap — ${p.name}

> Padrão RickOS. \`##\` = área/épico · \`###\` = funcionalidade · \`- [ ]\` = tarefa.
> Marcadores: \`[ ]\` a fazer · \`[~]\` em andamento · \`[x]\` feito · \`[-]\` descartado.
> Opcional no fim do item: \`@v1.2\` (versão/ciclo) · \`!alta\` / \`!media\` / \`!baixa\` (prioridade).
> Numeração: \`#N\` logo após o marcador é um ID estável. Item novo = maior número + 1; nunca renumere nem reaproveite.

## Agora (entrega atual)

### Funcionalidade principal
- [ ] #1 Primeira tarefa @v1 !alta
- [ ] #2 Segunda tarefa @v1

## Próximo

- [ ] #3 Melhoria planejada @v2

## Futuro / ideias

- [ ] #4 Ideia para depois
`
  gravarRoadmap(l, content, 'so-novo')
  return { content }
}

// ── Overview + radar ──────────────────────────────────────────────────────────
function pulseOf(idleDays: number | null): Pulse {
  if (idleDays == null) return 'parado'
  if (idleDays <= 3) return 'vivo'
  if (idleDays <= 14) return 'morno'
  if (idleDays <= 30) return 'frio'
  return 'parado'
}

export async function projectsOverview(): Promise<ProjectOverview[]> {
  const [projects, numbers, milestones, cycles, issues, todos, repoRows] = await Promise.all([
    getProjects(),
    getProjectNumbers(),
    getProjectMilestones(),
    getProjectCycles(null),
    getGithubIssues(),
    getTodos(),
    getProjectRepos()
  ])
  const targetsOf = new Map(projects.map((p) => [p.id, repoTargetsFrom(p, repoRows)]))
  const today = todayStr()
  const focusLimit = Number((await getSetting('projects_focus_limit')) || 3) || 3
  const inFocus = projects.filter((p) => p.status === 'foco').length

  const gits = await Promise.all(projects.map((p) => (p.status === 'concluido' || p.status === 'encerrado' ? Promise.resolve({ lastCommitAt: null, commits7d: 0 }) : gitPulse(targetsOf.get(p.id) ?? []))))

  return projects.map((p, i) => {
    const n = numbers.find((x) => x.projectId === p.id)
    const ms = milestones.filter((m) => m.projectId === p.id)
    const slugs = new Set((targetsOf.get(p.id) ?? []).map((t) => t.slug).filter(Boolean))
    const projIssues = slugs.size ? issues.filter((x) => slugs.has(x.repo.toLowerCase())) : []
    const openIssues = projIssues.filter((x) => x.state === 'open').length
    const lastIssueAt = projIssues.reduce<string | null>((max, x) => (x.updatedAt && (!max || x.updatedAt > max) ? x.updatedAt : max), null)
    const g = gits[i]

    // progresso: marcos (parciais pelos TODOs vinculados) → senão TODOs do projeto
    let progress = 0
    if (ms.length) {
      const parts = ms.map((m) => {
        if (m.doneAt) return 1
        const linked = todos.filter((t) => t.milestoneId === m.id)
        return linked.length ? linked.filter((t) => t.status === 'done').length / linked.length : 0
      })
      progress = Math.round((parts.reduce((a, b) => a + b, 0) / ms.length) * 100)
    } else if (n && n.openTodos + n.doneTodos > 0) {
      progress = Math.round((n.doneTodos / (n.openTodos + n.doneTodos)) * 100)
    }
    if (p.status === 'concluido') progress = 100

    const sources: [string, string | null][] = [
      ['commit', g.lastCommitAt],
      ['timer', n?.lastTaskAt ?? null],
      ['tarefa', n?.lastTodoAt ?? null],
      ['registro', n?.lastEventAt ?? null],
      ['issue', lastIssueAt]
    ]
    let lastActivityAt: string | null = null
    let lastActivitySource: string | null = null
    for (const [src, at] of sources) {
      if (at && (!lastActivityAt || new Date(at).getTime() > new Date(lastActivityAt).getTime())) {
        lastActivityAt = at
        lastActivitySource = src
      }
    }
    const idleDays = lastActivityAt ? Math.floor((Date.now() - new Date(lastActivityAt).getTime()) / DAY) : null
    const activeCycle = cycles.find((c) => c.projectId === p.id && c.status === 'ativo') ?? null

    const alerts: ProjectAlert[] = []
    const open = p.status !== 'concluido' && p.status !== 'encerrado'
    if (p.status === 'foco' && !p.nextAction) alerts.push({ kind: 'sem_proxima_acao', severity: 'alta', text: tt('services.alert.noNextAction') })
    if (open && p.blocker) alerts.push({ kind: 'travado', severity: 'alta', text: tt('services.alert.blocked', { blocker: p.blocker }) })
    if (p.status === 'pausado' && p.resumeAt && p.resumeAt <= today) alerts.push({ kind: 'pausa_vencida', severity: 'alta', text: tt('services.alert.pauseDue', { date: p.resumeAt }) })
    if (p.status === 'foco' && (idleDays == null || idleDays >= 7)) alerts.push({ kind: 'parado', severity: 'media', text: idleDays == null ? 'Em foco sem nenhuma atividade' : `Em foco, mas parado há ${idleDays} dias` })
    if ((p.status === 'fila' || p.status === 'incubadora') && idleDays != null && idleDays >= 45)
      alerts.push({ kind: 'esquecido', severity: 'baixa', text: tt('services.alert.forgotten', { days: idleDays }) })
    // baixa prioridade: andar devagar é o combinado — só avisa depois de 3 meses sem nada
    else if (p.status === 'baixa' && idleDays != null && idleDays >= 90)
      alerts.push({ kind: 'esquecido', severity: 'baixa', text: tt('services.alert.forgotten', { days: idleDays }) })
    if (activeCycle?.dueDate) {
      if (activeCycle.dueDate < today) alerts.push({ kind: 'ciclo_vencido', severity: 'alta', text: tt('services.alert.cycleOverdue', { name: activeCycle.name, date: activeCycle.dueDate }) })
      else if (new Date(`${activeCycle.dueDate}T12:00:00`).getTime() - Date.now() <= 3 * DAY)
        alerts.push({ kind: 'ciclo_vence', severity: 'media', text: tt('services.alert.cycleDue', { name: activeCycle.name, date: activeCycle.dueDate }) })
    }
    const lateMs = ms.filter((m) => !m.doneAt && m.targetDate && m.targetDate < today)
    if (open && lateMs.length) alerts.push({ kind: 'marco_vencido', severity: 'media', text: tt('services.alert.lateMilestones', { n: lateMs.length, title: lateMs[0].title }) })
    if (p.status === 'foco' && !p.finishLine) alerts.push({ kind: 'sem_linha_chegada', severity: 'baixa', text: tt('services.alert.noFinishLine') })
    if (p.status === 'foco' && inFocus > focusLimit) alerts.push({ kind: 'foco_excedido', severity: 'baixa', text: tt('services.alert.focusExceeded', { n: inFocus, limit: focusLimit }) })
    if (!p.triagedAt && open) alerts.push({ kind: 'sem_triagem', severity: 'baixa', text: tt('services.alert.notTriaged') })


    return {
      projectId: p.id,
      minutesTotal: n?.minutesTotal ?? 0,
      minutes7d: n?.minutes7d ?? 0,
      minutes30d: n?.minutes30d ?? 0,
      openTodos: n?.openTodos ?? 0,
      doneTodos: n?.doneTodos ?? 0,
      openIssues,
      milestonesTotal: ms.length,
      milestonesDone: ms.filter((m) => m.doneAt).length,
      progress,
      lastCommitAt: g.lastCommitAt,
      commits7d: g.commits7d,
      lastActivityAt,
      lastActivitySource,
      idleDays,
      pulse: open ? pulseOf(idleDays) : 'parado',
      activeCycle,
      hasRoadmap: temRoadmap(p),
      alerts
    }
  })
}

/**
 * Notificações automáticas (1x por dia): pausas vencidas, foco sem próxima ação,
 * projetos parados, ciclos vencendo e revisão semanal pendente.
 */
export async function checkProjectRadar(force = false): Promise<number> {
  const today = todayStr()
  if (!force && jaFeitoNoDia(await getSetting('projects_radar_last'), today)) return 0
  await setSetting('projects_radar_last', today)
  const [projects, overview] = await Promise.all([getProjects(), projectsOverview()])
  const name = (id: number): string => projects.find((p) => p.id === id)?.name ?? `#${id}`
  const important = overview.flatMap((o) =>
    o.alerts.filter((a) => a.severity !== 'baixa').map((a) => `• ${name(o.projectId)}: ${a.text}`)
  )
  let sent = 0
  if (important.length) {
    await notify({
      title: tt('services.alertaSNosProjetos', { count: important.length }),
      body: important.slice(0, 6).join('\n') + (important.length > 6 ? `\n… e mais ${important.length - 6}` : ''),
      source: 'projetos',
      page: 'projects'
    })
    sent++
  }
  // revisão de projetos: lembra se a última foi há mais de 7 dias (só aos domingos/segundas)
  const dow = new Date().getDay()
  const lastReview = await getSetting('projects_last_review')
  if ((dow === 0 || dow === 1) && (!lastReview || Date.now() - new Date(lastReview).getTime() > 7 * DAY)) {
    await notify({ title: tt('services.revisaoSemanalDosProjetos'), body: tt('services.gereARevisaoNoDashboard'), source: 'projetos', page: 'home' })
    sent++
  }
  return sent
}

// ── Changelog do ciclo (a partir dos commits) ────────────────────────────────
const GROUPS: { key: string; title: string; re: RegExp }[] = [
  { key: 'feat', title: '✨ Novidades', re: /^feat(\(.+?\))?!?:/i },
  { key: 'fix', title: '🐛 Correções', re: /^fix(\(.+?\))?!?:/i },
  { key: 'perf', title: '⚡ Melhorias', re: /^(perf|refactor|style|ux)(\(.+?\))?!?:/i },
  { key: 'docs', title: '📝 Documentação', re: /^docs(\(.+?\))?!?:/i },
  { key: 'chore', title: '🔧 Manutenção', re: /^(chore|build|ci|test)(\(.+?\))?!?:/i }
]

export interface CycleCommit {
  hash: string
  subject: string
  date: string
  /** Repositório de origem (só em projeto workspace). */
  repo?: string
}

export async function cycleCommits(cycleId: number): Promise<CycleCommit[]> {
  const c = await getProjectCycle(cycleId)
  if (!c) throw new Error(tt('services.cicloNaoEncontrado'))
  const p = await getProject(c.projectId)
  if (!p) return []
  const until = c.closedAt ?? new Date().toISOString()
  const targets = await repoTargets(p)
  const multi = isWorkspace(targets)
  const lists = await Promise.all(
    localTargets(targets).map(async (t) => {
      const out = await gitQuiet(t.dir, ['log', '--no-merges', `--since=${c.startDate}T00:00:00`, `--until=${until}`, '--format=%h%x1f%s%x1f%aI'])
      return (out ?? '')
        .split('\n')
        .filter(Boolean)
        .map((l) => {
          const [hash, subject, date] = l.split('\x1f')
          return multi ? { hash, subject, date, repo: t.name } : { hash, subject, date }
        })
    })
  )
  return lists.flat().sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
}

/** Versão mecânica: agrupa por prefixo convencional (feat/fix/…) — sem IA. */
export function groupedChangelog(name: string, commits: CycleCommit[]): string {
  if (!commits.length) return `## ${name}\n\n_Nenhum commit no período do ciclo._`
  const buckets = new Map<string, string[]>()
  for (const c of commits) {
    const g = GROUPS.find((x) => x.re.test(c.subject))
    const title = g?.title ?? '📦 Outros'
    const text = g ? c.subject.replace(g.re, '').trim() : c.subject
    if (!buckets.has(title)) buckets.set(title, [])
    buckets.get(title)!.push(`- ${text.charAt(0).toUpperCase()}${text.slice(1)} (${c.repo ? `${c.repo}@` : ''}${c.hash})`)
  }
  const order = [...GROUPS.map((g) => g.title), '📦 Outros']
  return [`## ${name}`, '', ...order.filter((t) => buckets.has(t)).flatMap((t) => [`### ${t}`, ...buckets.get(t)!, ''])].join('\n').trim()
}

export async function generateCycleChangelog(cycleId: number, useAi: boolean): Promise<string> {
  const c = await getProjectCycle(cycleId)
  if (!c) throw new Error(tt('services.cicloNaoEncontrado'))
  const p = await getProject(c.projectId)
  const commits = await cycleCommits(cycleId)
  let md = groupedChangelog(c.name, commits)
  if (useAi && commits.length) {
    try {
      const command = p?.claudeCommand?.trim() || (await getSetting('claude_command')) || 'claude'
      const out = await executarChamada(
        'projetos.changelog',
        {
          ciclo: c.name,
          projeto: p?.name ?? '',
          objetivo: c.goal || null,
          commits: commits.map((x) => `- ${x.date.slice(0, 10)} ${x.repo ? `[${x.repo}] ` : ''}${x.subject}`).join('\n'),
          totalCommits: commits.length
        },
        { claudeCommand: command, timeoutMs: 180000, usage: { source: 'changelog', projectId: c.projectId } }
      )
      if (out.trim()) md = out.trim()
    } catch {
      // mantém a versão agrupada
    }
  }
  await setCycleChangelog(cycleId, md)
  return md
}

// ── Dias da semana do projeto + bloco no Google Calendar ─────────────────────
export async function setProjectSchedule(
  projectId: number,
  days: number[],
  start: string | null,
  minutes: number | null,
  syncCalendar: boolean
): Promise<{ eventLink: string | null }> {
  const p = await getProject(projectId)
  if (!p) throw new Error(tt('services.projetoNaoEncontrado'))
  const clean = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort()
  await patchProject(projectId, { workDays: clean.length ? JSON.stringify(clean) : null, workStart: start, workMinutes: minutes })
  let eventLink: string | null = null
  if (syncCalendar) {
    if (clean.length && start && minutes) {
      const ev = await upsertRecurringBlock({
        summary: `🗂 ${p.name}`,
        description: `Bloco do projeto ${p.name} (rickOS).${p.nextAction ? `\nPróxima ação: ${p.nextAction}` : ''}${p.finishLine ? `\nPronto quando: ${p.finishLine}` : ''}`,
        days: clean,
        start,
        minutes,
        eventId: p.calendarEventId,
        email: p.calendarAccount
      })
      await patchProject(projectId, { calendarEventId: ev.eventId, calendarAccount: ev.account })
      eventLink = ev.link
      const names = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']
      await addProjectEvent(projectId, 'decisao', `Dias do projeto: ${clean.map((d) => names[d]).join(', ')} às ${start} (${minutes} min) — bloco no Google Calendar`)
    } else if (p.calendarEventId) {
      await deleteRecurringBlock(p.calendarEventId, p.calendarAccount)
      await patchProject(projectId, { calendarEventId: null, calendarAccount: null })
    }
  }
  return { eventLink }
}
