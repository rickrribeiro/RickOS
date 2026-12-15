/** API pública do Prompt Runner no front: o selo de atenção da sidebar e o observador global (usados pelo shell). */
export { RunnerNavBadge, RunnerWatcher } from './components/runner/RunnerAttention'

/** Abre uma conversa no Prompt Runner (ex.: a origem de uma pergunta na Central de Decisões). */
export async function abrirConversaNoRunner(id: string): Promise<void> {
  const [{ useConvStore }, { useUIStore }] = await Promise.all([import('./store/convStore'), import('../../store/uiStore')])
  useUIStore.getState().setPage('ai-runner')
  await useConvStore.getState().select(id)
}
