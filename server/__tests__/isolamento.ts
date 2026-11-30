/**
 * Pré-carregado pelo `npm test` (`--import`) em CADA processo de teste, antes de qualquer arquivo de teste:
 * dá ao processo uma pasta de dados temporária e nova. Sobrescreve um RICKOS_DATA_DIR herdado do shell, então
 * nem `RICKOS_DATA_DIR=<pasta real> npm test` alcança dados reais. Testes que criam a própria pasta (mkdtemp)
 * continuam funcionando; quem esquecer cai aqui, não no banco real. A segunda barreira é
 * `exigirIsolamentoEmTeste` em server/config.ts (vale também fora do `npm test`, ex.: `npx tsx --test arquivo`).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-teste-'))
process.env.RICKOS_DATA_DIR = dir
process.on('exit', () => {
  try {
    fs.rmSync(dir, { recursive: true, force: true })
  } catch {
    /* pasta temporária: o sistema limpa depois */
  }
})
