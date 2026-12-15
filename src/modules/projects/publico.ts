import { useGithubStore } from './store/githubStore'
import { useProjectStore } from './store/projectStore'

/**
 * API pública de Projetos no front: blocos da Home, o resumo para standup/revisão semanal, as issues do GitHub e
 * a sincronização (Configurações), e a recarga da lista de projetos (Brain Dump).
 */
export { LostWorkCard } from './components/LostWorkCard'
export { ProjectHomeBlocks } from './components/ProjectHomeBlocks'
export { projectsDigest } from './components/ProjectsReviewPanel'
export { LAST_REVIEW_KEY } from './lib/constants'

type Github = ReturnType<typeof useGithubStore.getState>

export function useIssuesDoGithub(): { issues: Github['issues']; refresh: Github['refresh'] } {
  const issues = useGithubStore((s) => s.issues)
  const refresh = useGithubStore((s) => s.refresh)
  return { issues, refresh }
}

export function useSyncDoGithub(): { sync: Github['sync']; syncing: Github['syncing']; error: Github['error']; lastCount: Github['lastCount'] } {
  const sync = useGithubStore((s) => s.sync)
  const syncing = useGithubStore((s) => s.syncing)
  const error = useGithubStore((s) => s.error)
  const lastCount = useGithubStore((s) => s.lastCount)
  return { sync, syncing, error, lastCount }
}

export function useRecarregarProjetos(): () => Promise<void> {
  return useProjectStore((s) => s.refresh)
}
