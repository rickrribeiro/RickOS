/**
 * `npm run chave` (bin/rickos-chave.mjs) nunca lê a pasta real antiga: sem RICKOS_DATA_DIR, usa a pasta
 * Development (<cwd>/.rickos-dev/dados); com RICKOS_ENV=stable, exige a pasta explícita.
 * HOME aponta para uma pasta temporária com uma "pasta legada" falsa, para provar que ela é ignorada.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'

const SCRIPT = path.resolve(__dirname, '../../bin/rickos-chave.mjs')

function cenario() {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-chave-'))
  const home = path.join(raiz, 'home')
  const legado = path.join(home, 'Library', 'Application Support', 'time-tracker')
  const cwd = path.join(raiz, 'checkout')
  const dev = path.join(cwd, '.rickos-dev', 'dados')
  for (const d of [legado, dev]) fs.mkdirSync(d, { recursive: true })
  fs.writeFileSync(path.join(legado, 'access.key'), 'chave-legada-nao-deve-aparecer\n')
  fs.writeFileSync(path.join(dev, 'access.key'), 'chave-development\n')
  return { raiz, home, cwd }
}

function rodar(c: ReturnType<typeof cenario>, extra: Record<string, string> = {}) {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH, HOME: c.home, ...extra }
  return spawnSync(process.execPath, [SCRIPT], { cwd: c.cwd, env, encoding: 'utf8' })
}

test('sem variáveis: lê a chave Development do checkout, nunca a pasta legada', () => {
  const c = cenario()
  const r = rodar(c)
  assert.equal(r.status, 0)
  assert.equal(r.stdout.trim(), 'chave-development')
  assert.doesNotMatch(r.stdout + r.stderr, /legada/)
  fs.rmSync(c.raiz, { recursive: true, force: true })
})

test('RICKOS_ENV=stable sem RICKOS_DATA_DIR: recusa', () => {
  const c = cenario()
  const r = rodar(c, { RICKOS_ENV: 'stable' })
  assert.equal(r.status, 2)
  assert.equal(r.stdout, '')
  fs.rmSync(c.raiz, { recursive: true, force: true })
})

test('RICKOS_DATA_DIR explícito: lê dessa pasta', () => {
  const c = cenario()
  const outra = path.join(c.raiz, 'outra')
  fs.mkdirSync(outra)
  fs.writeFileSync(path.join(outra, 'access.key'), 'chave-explicita\n')
  const r = rodar(c, { RICKOS_ENV: 'stable', RICKOS_DATA_DIR: outra })
  assert.equal(r.status, 0)
  assert.equal(r.stdout.trim(), 'chave-explicita')
  fs.rmSync(c.raiz, { recursive: true, force: true })
})
