#!/usr/bin/env node
// Mostra a chave de acesso LOCAL do rickOS (access.key no diretório de dados), para colar UMA vez na
// tela de login do navegador. Só imprime no terminal de quem pediu; não grava em log.
// Servidor exposto com RICKOS_TOKEN: a chave é o próprio RICKOS_TOKEN.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir =
  process.env.RICKOS_DATA_DIR ||
  (process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker') : process.platform === 'win32' ? path.join(process.env.APPDATA || os.homedir(), 'time-tracker') : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'time-tracker'))
const arq = path.join(dir, 'access.key')
if (process.env.RICKOS_TOKEN) {
  console.log('Este ambiente define RICKOS_TOKEN: use esse valor na tela de login.')
  process.exit(0)
}
try {
  console.log(fs.readFileSync(arq, 'utf8').trim())
} catch {
  console.error(`Nenhuma chave em ${arq}. Inicie o servidor uma vez (ele cria a chave) e rode de novo.`)
  process.exit(1)
}
