import type { GitBranch, GitBranchDetails, GitBranchStatus } from '../../../shared/projetos'
import { useUIStore } from '../../store/uiStore'
import { DRAFT_KEY } from '../../../shared/aiConversations'
import { t } from '../../i18n'

export interface StatusDef {
  id: GitBranchStatus
  emoji: string
  label: string
  color: string
  hint: string
}

/** Order = priority in the list (what needs attention first). */
export const STATUS_DEFS: StatusDef[] = [
  { id: 'risk', emoji: '🔴', label: t('projects.emRisco'), color: '#f87171', hint: t('projects.mudancasNaoCommitadasOuCommits') },
  { id: 'forgotten', emoji: '🟠', label: t('projects.esquecida'), color: '#fb923c', hint: t('projects.commitsAFrenteDaBase') },
  { id: 'orphan', emoji: '👻', label: t('projects.orfa'), color: '#a78bfa', hint: t('projects.aPastaDaWorktreeSumiu') },
  { id: 'active', emoji: '🟡', label: t('projects.emAndamento'), color: '#facc15', hint: t('projects.prAbertaOuMexidaRecentemente') },
  { id: 'merged', emoji: '🟢', label: t('projects.podeLimpar'), color: '#22c55e', hint: t('projects.jaEstaNaBaseMerge') },
  { id: 'base', emoji: '⚪', label: t('projects.base'), color: '#a1a1aa', hint: t('projects.branchPrincipalDoRepositorio') }
]
export const STATUS_BY_ID = Object.fromEntries(STATUS_DEFS.map((d) => [d.id, d])) as Record<GitBranchStatus, StatusDef>
export const STATUS_RANK = Object.fromEntries(STATUS_DEFS.map((d, i) => [d.id, i])) as Record<GitBranchStatus, number>

/** Pre-select a project when navigating here from the Projects page. */
export const WORKTREES_FILTER_KEY = 'rickos:worktreesProject'

export function timeAgo(iso: string | null): string {
  if (!iso) return '—'
  const ms = Date.now() - new Date(iso).getTime()
  const min = Math.floor(ms / 60000)
  if (min < 60) return `${Math.max(1, min)}min`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h}h`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d}d`
  const m = Math.floor(d / 30)
  if (m < 12) return t('projects.age.months', { count: m })
  const y = Math.floor(m / 12)
  return t('projects.age.years', { count: y })
}

export function shortPath(p: string | null): string {
  if (!p) return ''
  return p.replace(/^\/Users\/[^/]+/, '~')
}

/** Copy to clipboard (falls back to a prompt when the API isn't available, e.g. http on the phone). */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    window.prompt(t('projects.copie'), text)
    return false
  }
}

/** Prompt that hands the branch over to an agent to finish the work. */
/** Texto (template em shared/prompts/projetos/continuarBranch.ts, montado no servidor com o sobrescrito, se houver). */
export function buildContinuePrompt(b: GitBranch, d: GitBranchDetails | null, base: string): Promise<string> {
  return window.api.iaChamadas.montar('projetos.continuarBranch', { b, d, base, ultimaAtividade: timeAgo(b.lastCommitAt) })
}

/** Open a new Prompt Runner tab with the given prompt (uses the runner's draft hand-off). */
export function openInPromptRunner(prompt: string, projectId: number | null, title: string): void {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({ agentId: null, skillIds: [], userPrompt: prompt, projectId, title }))
  } catch {
    // storage unavailable — nothing to hand off
  }
  useUIStore.getState().setPage('ai-runner')
}
