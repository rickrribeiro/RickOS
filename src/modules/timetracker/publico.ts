import { useTagStore } from './store/tagStore'
import { useTaskStore } from './store/taskStore'

/**
 * API pública do Time Tracker no front: outros módulos reagem ao fim/troca de uma sessão do timer sem que o Time
 * Tracker os conheça (ex.: Projetos pede "onde parei" ao encerrar uma sessão de projeto).
 */
export { aoTrocarSessao, type AoTrocarSessao, type SessaoAnterior } from './store/taskStore'

/** Tags com a recarga (formulário de projeto). */
export function useTags(): { tags: ReturnType<typeof useTagStore.getState>['tags']; refreshTags: () => Promise<void> } {
  const tags = useTagStore((s) => s.tags)
  const refreshTags = useTagStore((s) => s.refreshTags)
  return { tags, refreshTags }
}

/** Sessão em andamento do timer, com a recarga (Home). */
export function useTimerAtivo(): { activeTask: ReturnType<typeof useTaskStore.getState>['activeTask']; refreshActive: () => Promise<void> } {
  const activeTask = useTaskStore((s) => s.activeTask)
  const refreshActive = useTaskStore((s) => s.refreshActive)
  return { activeTask, refreshActive }
}

/** Fora de componentes (store de Projetos): relê as tags e devolve a lista atual. */
export async function tagsAtualizadas(): Promise<ReturnType<typeof useTagStore.getState>['tags']> {
  await useTagStore.getState().refreshTags().catch(() => {
    // sem rede: usa o que já está carregado
  })
  return useTagStore.getState().tags
}

/** Fora de componentes: inicia uma sessão do timer (mesmo caminho do botão do Time Tracker). */
export function iniciarSessao(...args: Parameters<ReturnType<typeof useTaskStore.getState>['startTask']>): ReturnType<ReturnType<typeof useTaskStore.getState>['startTask']> {
  return useTaskStore.getState().startTask(...args)
}
