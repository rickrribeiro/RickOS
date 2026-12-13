/**
 * Permissões da pasta de dados: só o dono lê. Roda na abertura do banco (com a trava já adquirida) e só
 * APERTA permissões (nunca afrouxa, nunca lê nem altera conteúdo): pasta e subpastas sensíveis 700,
 * arquivos sensíveis 600. Links simbólicos não são seguidos. Em caso de erro (outro dono, volume sem
 * suporte), registra e segue — permissão frouxa não pode impedir o app de abrir.
 */
import fs from 'node:fs'
import path from 'node:path'

const ARQUIVOS = [/^timetracker\.db(-wal|-shm)?$/, /^secret\.key$/, /^access\.key$/, /^sessions\.json$/, /^\.rickos-ambiente\.json$/, /^(pre-migracao-|pre-substituicao-|pre-importacao-|pre-conversao-nativo-|timetracker\.backup-).*\.db$/, /^timetracker\.db\.pre-orfaos-.*\.db$/]
const PASTAS = ['snapshots', 'hooks', 'logs', 'backup', 'chatgpt', 'substituicao']

function apertar(p: string, modo: number): boolean {
  const st = fs.lstatSync(p, { throwIfNoEntry: false })
  if (!st || st.isSymbolicLink()) return false
  const atual = st.mode & 0o777
  if ((atual & ~modo) === 0) return false
  fs.chmodSync(p, atual & modo)
  return true
}

function apertarArvore(dir: string): number {
  let n = 0
  if (apertar(dir, 0o700)) n++
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isDirectory()) n += apertarArvore(p)
    else if (e.isFile() && apertar(p, 0o600)) n++
  }
  return n
}

/** Devolve quantos caminhos tiveram a permissão apertada. */
export function endurecerPermissoes(dir: string): number {
  let n = 0
  try {
    if (apertar(dir, 0o700)) n++
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isFile() && ARQUIVOS.some((r) => r.test(e.name)) && apertar(p, 0o600)) n++
      else if (e.isDirectory() && PASTAS.includes(e.name)) n += apertarArvore(p)
    }
  } catch (e) {
    console.warn(`[rickOS] não foi possível apertar as permissões da pasta de dados: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`)
  }
  return n
}
