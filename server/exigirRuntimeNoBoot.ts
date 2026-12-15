/**
 * Importado PRIMEIRO pelos pontos de entrada (server/main.ts): os imports são avaliados em ordem, então nada do
 * servidor (nem o node:sqlite) é carregado com um Node fora da faixa suportada (server/runtime.ts).
 */
import { infoBuild } from './build'
import { exigirRuntime } from './runtime'

try {
  exigirRuntime(infoBuild())
} catch (e) {
  console.error(e instanceof Error ? e.message : e)
  process.exit(1)
}
