#!/usr/bin/env node
// restic SIMULADO para os testes de contrato e de falha do backup (server/backup/restic.ts). Imita só o que o
// rickOS usa, com o mesmo formato de saída JSON e os mesmos códigos de saída (10 sem repositório, 12 senha
// errada). A integração de verdade roda com o binário real (RICKOS_TESTE_RESTIC) em backup-restic-real.test.ts.
// Falhas: arquivo `<repositorio>/.falha` com backup | resumo | contagem | lento | sumir | check (o rickOS passa ao
// restic um ambiente mínimo, então a injeção não pode vir de variável de ambiente)
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const sair = (codigo, msg) => {
  if (msg) process.stderr.write(msg + '\n')
  process.exit(codigo)
}
const [cmd, ...args] = process.argv.slice(2)
if (cmd === 'version') {
  process.stdout.write('restic 0.0.0-falso compiled for testes\n')
  process.exit(0)
}
if (process.env.RESTIC_PASSWORD !== undefined) sair(99, 'restic-falso: senha recebida por RESTIC_PASSWORD (proibido)')
if (process.argv.some((a) => /senha-|password=/i.test(a))) sair(98, 'restic-falso: senha nos argumentos (proibido)')
const repo = process.env.RESTIC_REPOSITORY
if (!repo) sair(1, 'Fatal: Please specify repository location (-r or --repository-file)')
let senha = ''
if (process.env.RESTIC_PASSWORD_FILE) senha = fs.readFileSync(process.env.RESTIC_PASSWORD_FILE, 'utf8').replace(/\n$/, '')
else if (process.env.RESTIC_PASSWORD_COMMAND) {
  const [bin, ...a] = process.env.RESTIC_PASSWORD_COMMAND.split(' ')
  senha = execFileSync(bin, a, { encoding: 'utf8' }).replace(/\n$/, '')
} else sair(1, 'Fatal: an empty password is not allowed by default')
const hash = crypto.createHash('sha256').update(senha).digest('hex')
const cfg = path.join(repo, 'config')
const falha = fs.existsSync(path.join(repo, '.falha')) ? fs.readFileSync(path.join(repo, '.falha'), 'utf8').trim() : ''

if (cmd === 'init') {
  if (fs.existsSync(cfg)) sair(1, `Fatal: create key in repository at ${repo} failed: repository master key and config already initialized`)
  fs.mkdirSync(path.join(repo, 'snapshots'), { recursive: true })
  fs.writeFileSync(cfg, JSON.stringify({ hash }))
  process.stdout.write(`created restic repository at ${repo}\n`)
  process.exit(0)
}
if (!fs.existsSync(cfg)) sair(10, `Fatal: repository does not exist: unable to open config file: stat ${repo}/config: no such file or directory\nIs there a repository at the following location?\n${repo}`)
if (JSON.parse(fs.readFileSync(cfg, 'utf8')).hash !== hash) sair(12, 'Fatal: wrong password or no key found')

const tags = []
for (let i = 0; i < args.length; i++) if (args[i] === '--tag') tags.push(args[++i])
const lerSnaps = () =>
  fs.readdirSync(path.join(repo, 'snapshots')).filter((id) => fs.existsSync(path.join(repo, 'snapshots', id, 'meta.json'))).map((id) => JSON.parse(fs.readFileSync(path.join(repo, 'snapshots', id, 'meta.json'), 'utf8')))
const copiar = (de, para) => {
  let n = 0
  let b = 0
  fs.mkdirSync(para, { recursive: true })
  for (const e of fs.readdirSync(de, { withFileTypes: true })) {
    const s = path.join(de, e.name)
    const d = path.join(para, e.name)
    if (e.isDirectory()) {
      const r = copiar(s, d)
      n += r.n
      b += r.b
    } else if (e.isFile()) {
      fs.copyFileSync(s, d)
      n++
      b += fs.statSync(s).size
    }
  }
  return { n, b }
}

if (cmd === 'backup') {
  if (falha === 'lento') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10_000)
  if (falha === 'backup') sair(1, `Fatal: unable to save snapshot: write ${repo}/data/xx: no space left on device`)
  const id = crypto.randomBytes(32).toString('hex')
  const dir = path.join(repo, 'snapshots', id)
  const r = copiar(process.cwd(), path.join(dir, 'data'))
  if (falha !== 'sumir') fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ id, short_id: id.slice(0, 8), time: new Date().toISOString(), tags, paths: [process.cwd()] }))
  process.stdout.write(JSON.stringify({ message_type: 'status', percent_done: 1 }) + '\n')
  if (falha !== 'resumo')
    process.stdout.write(JSON.stringify({ message_type: 'summary', snapshot_id: id, total_files_processed: falha === 'contagem' ? r.n - 1 : r.n, total_bytes_processed: r.b }) + '\n')
  process.exit(0)
}
if (cmd === 'snapshots') {
  process.stdout.write(JSON.stringify(lerSnaps().filter((s) => tags.every((t) => s.tags.includes(t)))))
  process.exit(0)
}
if (cmd === 'restore') {
  const alvo = args[args.indexOf('--target') + 1]
  const s = lerSnaps().find((x) => x.id.startsWith(args[0]) || (args[0] === 'latest' && true))
  if (!s) sair(1, `Fatal: no snapshot found`)
  if (fs.existsSync(alvo) && fs.readdirSync(alvo).length) sair(1, 'Fatal: target not empty (simulado)')
  copiar(path.join(repo, 'snapshots', s.id, 'data'), path.join(alvo, s.paths[0]))
  process.exit(0)
}
if (cmd === 'check') sair(falha === 'check' ? 1 : 0, falha === 'check' ? 'Fatal: repository contains errors' : '')
if (cmd === 'forget') {
  const keepTag = args[args.indexOf('--keep-tag') + 1]
  const keepLast = Number(args[args.indexOf('--keep-last') + 1])
  const todos = lerSnaps().filter((s) => tags.every((t) => s.tags.includes(t))).sort((a, b) => b.time.localeCompare(a.time))
  const manter = new Set([...todos.filter((s) => s.tags.includes(keepTag)).map((s) => s.id), ...todos.slice(0, keepLast).map((s) => s.id)])
  for (const s of todos) if (!manter.has(s.id)) fs.rmSync(path.join(repo, 'snapshots', s.id), { recursive: true })
  process.exit(0)
}
sair(1, `restic-falso: comando não suportado: ${cmd}`)
