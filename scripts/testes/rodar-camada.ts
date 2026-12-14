/**
 * npm run test:rapida | test:lenta (scripts/testes/camadas.ts). A suíte completa continua sendo `npm test`.
 * Sempre por `node --import tsx scripts/pesado.ts` no package.json: a camada usa vaga de tarefa pesada.
 */
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { camadaLenta, camadaRapida } from './camadas'

const raiz = path.resolve(import.meta.dirname, '..', '..')
const qual = process.argv[2]
if (qual !== 'rapida' && qual !== 'lenta') {
  console.error('uso: rodar-camada.ts rapida|lenta')
  process.exit(2)
}
const arquivos = qual === 'rapida' ? camadaRapida(raiz) : camadaLenta(raiz)
const r = spawnSync('tsx', ['--test', '--import', './server/__tests__/isolamento.ts', ...arquivos], { cwd: raiz, stdio: 'inherit' })
process.exit(r.status ?? 1)
