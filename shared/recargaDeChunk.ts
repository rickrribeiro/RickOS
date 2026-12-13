/**
 * Recarga controlada quando um chunk some (build trocado com a página aberta). Puro (sem React), testado em
 * server/__tests__/recarga-de-chunk.test.ts; usado por src/components/PaginaPreguicosa.tsx. Fica em shared/ só para
 * o teste (o tsconfig do servidor não enxerga src/); não toca DOM diretamente.
 */
export const CHAVE_RECARGA = 'rickos:recarga-por-chunk'
export const JANELA_MS = 60_000

/** Falha ao baixar um chunk (servidor trocou o build, rede caiu) × erro de código da página. */
export function ehErroDeChunk(e: unknown): boolean {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e)
  return /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Unable to preload CSS|ChunkLoadError|Loading chunk .* failed/i.test(m)
}

/** O pedaço de `Storage` que a recarga usa. */
export interface Armazenamento {
  getItem(chave: string): string | null
  setItem(chave: string, valor: string): void
}

/** Recarrega se não recarregou por isso há pouco. Devolve se recarregou (false = já tentou: mostre o erro). */
export function recarregarUmaVez(agora = Date.now(), armazenamento: Armazenamento = (globalThis as unknown as { sessionStorage: Armazenamento }).sessionStorage, recarregar = () => (globalThis as unknown as { location: { reload(): void } }).location.reload()): boolean {
  let ultima = 0
  try {
    ultima = Number(armazenamento.getItem(CHAVE_RECARGA) || 0)
  } catch {
    /* sem sessionStorage: trata como primeira vez, mas grava nada */
  }
  if (agora - ultima < JANELA_MS) return false
  try {
    armazenamento.setItem(CHAVE_RECARGA, String(agora))
  } catch {
    return false // sem como lembrar que já recarregou: não arrisca um laço
  }
  recarregar()
  return true
}
