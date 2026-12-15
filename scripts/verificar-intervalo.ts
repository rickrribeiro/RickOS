/**
 * Typecheck de CADA commit de um intervalo, em cópias descartáveis (git archive), sem trocar a branch da
 * worktree, e o ratchet das baselines contra a base do intervalo. Para rodar antes do push: garante que nenhum
 * commit intermediário quebra o bisect e que nenhuma baseline de arquitetura cresceu.
 *
 *   npx tsx scripts/verificar-intervalo.ts [<base>..<topo>]   (padrão: @{upstream}..HEAD; sem upstream, origin/<branch>..HEAD)
 *
 * A cópia fica no diretório temporário do sistema (ou em RICKOS_SCRATCH) e é apagada no fim; node_modules
 * entra por link simbólico (só leitura de fato: tsc --noEmit não grava nada).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const raiz = path.resolve(import.meta.dirname, '..')
const git = (...a: string[]): string => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' }).trim()
let intervalo = process.argv[2]
if (!intervalo) {
  let base: string
  try {
    base = git('rev-parse', '--abbrev-ref', '@{upstream}')
  } catch {
    const b = git('branch', '--show-current')
    base = git('ls-remote', '--heads', 'origin', b) ? `origin/${b}` : 'origin/fase1/durabilidade'
  }
  intervalo = `${base}..HEAD`
}
const commits = git('rev-list', '--reverse', intervalo).split('\n').filter(Boolean)
if (!commits.length) {
  console.log(`nada a verificar em ${intervalo}`)
  process.exit(0)
}
const tmp = fs.mkdtempSync(path.join(process.env.RICKOS_SCRATCH ?? os.tmpdir(), 'rickos-intervalo-'))
let falhas = 0
try {
  for (const c of commits) {
    const dir = path.join(tmp, c.slice(0, 8))
    fs.mkdirSync(dir)
    execFileSync('/bin/sh', ['-c', `git archive ${c} | tar -x -C "${dir}"`], { cwd: raiz })
    fs.symlinkSync(path.join(raiz, 'node_modules'), path.join(dir, 'node_modules'))
    const tsc = path.join(raiz, 'node_modules/.bin/tsc')
    const res = ['tsconfig.node.json', 'tsconfig.web.json'].map((p) => spawnSync(tsc, ['-p', p, '--noEmit', '--incremental', 'false', '--composite', 'false'], { cwd: dir, encoding: 'utf8' }))
    const ok = res.every((r) => r.status === 0)
    if (!ok) falhas++
    console.log(`${ok ? 'ok   ' : 'FALHA'} ${git('log', '-1', '--format=%h %s', c).slice(0, 110)}`)
    if (!ok) for (const r of res) if (r.status !== 0) console.log((r.stdout + r.stderr).split('\n').slice(0, 8).join('\n'))
    fs.rmSync(dir, { recursive: true, force: true })
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}
const ratchet = spawnSync(path.join(raiz, 'node_modules/.bin/tsx'), ['scripts/arquitetura/ratchet.ts', intervalo.split('..')[0]], { cwd: raiz, encoding: 'utf8' })
process.stdout.write(ratchet.stdout + ratchet.stderr)
if (ratchet.status !== 0) falhas++
console.log(falhas ? `${falhas} falha(s) em ${intervalo}` : `${commits.length} commit(s) ok em ${intervalo}`)
process.exit(falhas ? 1 : 0)
