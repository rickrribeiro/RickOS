#!/usr/bin/env node
// Mostra a chave de acesso LOCAL do rickOS (access.key no diretório de dados), para colar UMA vez na
// tela de login do navegador. Só imprime no terminal de quem pediu; não grava em log.
// Servidor exposto com RICKOS_TOKEN: a chave é o próprio RICKOS_TOKEN.
//
// A pasta segue a mesma regra do servidor (server/ambiente.ts), sem nunca cair na pasta real antiga:
//   RICKOS_ENV=stable        → exige RICKOS_DATA_DIR (a pasta do Stable)
//   development (padrão)     → RICKOS_DATA_DIR, ou <diretório atual>/.rickos-dev/dados
import fs from 'node:fs'
import path from 'node:path'

if (process.env.RICKOS_TOKEN) {
  console.log('Este ambiente define RICKOS_TOKEN: use esse valor na tela de login.')
  process.exit(0)
}
const ambiente = (process.env.RICKOS_ENV || 'development').trim()
const explicito = (process.env.RICKOS_DATA_DIR || '').trim()
if (ambiente === 'stable' && !explicito) {
  console.error('RICKOS_ENV=stable exige RICKOS_DATA_DIR (a pasta de dados do Stable).')
  process.exit(2)
}
const dir = explicito ? path.resolve(explicito) : path.join(process.cwd(), '.rickos-dev', 'dados')
const arq = path.join(dir, 'access.key')
try {
  console.log(fs.readFileSync(arq, 'utf8').trim())
} catch {
  console.error(`Nenhuma chave em ${arq}. Inicie o servidor uma vez (ele cria a chave) e rode de novo.`)
  process.exit(1)
}
