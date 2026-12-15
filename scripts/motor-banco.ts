/**
 * Conversão do banco para o motor nativo e reversão para o sql.js (rollback de motor), com verificação.
 * Lógica em server/database/conversao.ts. Saída: só passos, contagens e hashes (nenhum conteúdo).
 *
 *   npx tsx scripts/motor-banco.ts converter --dados <pasta>
 *   npx tsx scripts/motor-banco.ts reverter  --dados <pasta> --schema-maximo <N>
 *   npx tsx scripts/motor-banco.ts verificar --dados <pasta>          # só lê: impressão e journal mode
 *
 * - O rickOS tem de estar ENCERRADO (a trava de escrita é conferida).
 * - Pasta de dados real (a padrão do usuário): exige `--autorizo-banco-real <caminho canônico da pasta>`. Ensaie
 *   antes numa cópia restaurada de backup (docs/operacao/ativacao-motor-nativo.md).
 * - `reverter` não troca o release: depois dele, volte o Stable com scripts/stable/rollback.mjs.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const arg = (n: string): string | null => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? null) : null
}
const falhar = (m: string, codigo = 2): never => {
  console.error(`[motor-banco] ${m}`)
  process.exit(codigo)
}

const acao = process.argv[2]
if (!['converter', 'reverter', 'verificar'].includes(acao ?? '')) falhar('uso: motor-banco.ts converter|reverter|verificar --dados <pasta> [--schema-maximo N] [--autorizo-banco-real <pasta>]')
const dadosArg = arg('--dados') ?? falhar('informe --dados <pasta>')
if (!fs.existsSync(dadosArg)) falhar(`${dadosArg} não existe`)
const dados = fs.realpathSync(dadosArg)
const padrao = process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'time-tracker')
const real = fs.existsSync(padrao) && fs.realpathSync(padrao) === dados
if (real && acao !== 'verificar' && arg('--autorizo-banco-real') !== dados) falhar(`pasta de dados real: ${acao} exige --autorizo-banco-real "${dados}" (ensaie antes numa cópia restaurada)`)

const main = async (): Promise<void> => {
  process.env.RICKOS_DATA_DIR = dados
  const c = await import('../server/database/conversao')
  try {
    if (acao === 'verificar') {
      const i = c.impressaoDoArquivo(path.join(dados, 'timetracker.db'))
      const wal = path.join(dados, 'timetracker.db-wal')
      console.log(JSON.stringify({ versao: i.versao, integridade: i.integridade, tabelas: Object.keys(i.tabelas).length, linhas: Object.values(i.tabelas).reduce((s, t) => s + t.linhas, 0), walPendente: fs.existsSync(wal) ? fs.statSync(wal).size : 0 }, null, 2))
    } else if (acao === 'converter') {
      const r = await c.converterParaNativo(dados)
      console.log(JSON.stringify({ resultado: 'convertido e verificado', passos: r.passos, copiaDeSeguranca: path.basename(r.copiaDeSeguranca), pragmas: r.pragmas, versao: r.depois.versao, tabelas: Object.keys(r.depois.tabelas).length }, null, 2))
    } else {
      const max = Number(arg('--schema-maximo') ?? falhar('reverter exige --schema-maximo <N> (o maior schema que o release de destino abre)'))
      if (!Number.isInteger(max) || max <= 0) falhar('--schema-maximo inválido')
      const r = await c.reverterParaSqlJs(dados, { schemaMaximo: max })
      console.log(JSON.stringify({ resultado: 'pronto para o release sql.js', passos: r.passos, verificacao: r.verificacao, versao: r.antes.versao }, null, 2))
    }
  } catch (e) {
    if (e instanceof c.ErroDeConversao) {
      console.error(JSON.stringify({ passos: e.passos }, null, 2))
      falhar(e.message.replace(/^\[rickOS\] /, ''))
    }
    throw e
  }
}
void main()
