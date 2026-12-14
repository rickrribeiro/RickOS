// Fase 6A.2 · github:sync roda o gh sem shell (programa + argumentos, ambiente mínimo, pasta fixa). gh e shell falsos
// (scripts em pasta temporária); nenhuma chamada ao GitHub.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

const POSIX = process.platform !== 'win32'
const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-gh-')))
const HOME = path.join(raiz, 'home')
fs.mkdirSync(HOME, { recursive: true })
process.env.HOME = HOME
process.env.RICKOS_DATA_DIR = path.join(raiz, 'dados')

describe('github:sync · gh sem shell', { skip: !POSIX }, () => {
  it('roda o gh (falso) com argumentos estruturados, ambiente mínimo e pasta fixa; o shell do usuário nunca é chamado', async () => {
    const bin = path.join(raiz, 'bin-falso')
    fs.mkdirSync(bin, { recursive: true })
    const registro = path.join(raiz, 'gh-chamado.txt')
    const shellChamado = path.join(raiz, 'shell-chamado.txt')
    fs.writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\n{ pwd; for a in "$@"; do printf 'arg=%s\\n' "$a"; done; env; } > ${JSON.stringify(registro)}\necho '[]'\n`, { mode: 0o755 })
    fs.writeFileSync(path.join(bin, 'shell-falso'), `#!/bin/sh\ntouch ${JSON.stringify(shellChamado)}\n`, { mode: 0o755 })
    const { setSetting } = await import('../../configuracoes')
    await setSetting('github_auth_mode', 'ssh')
    const antes = { PATH: process.env.PATH, SHELL: process.env.SHELL }
    process.env.PATH = `${bin}:${process.env.PATH ?? ''}`
    process.env.SHELL = path.join(bin, 'shell-falso')
    process.env.SEGREDO_FALSO_DO_PROCESSO = 'nao-pode-chegar-ao-gh'
    try {
      const { syncGithubIssues } = await import('../../services/github')
      assert.equal(await syncGithubIssues(true), 0)
    } finally {
      process.env.PATH = antes.PATH
      process.env.SHELL = antes.SHELL
      delete process.env.SEGREDO_FALSO_DO_PROCESSO
    }
    const r = fs.readFileSync(registro, 'utf8')
    assert.equal(fs.realpathSync(r.split('\n')[0]), fs.realpathSync(HOME), 'pasta fixa (home), não a do servidor')
    assert.ok(r.includes('arg=api\n') && r.includes('arg=--paginate\n'))
    assert.ok(r.includes('GH_PROMPT_DISABLED=1'))
    assert.ok(!r.includes('nao-pode-chegar-ao-gh'), 'variável do processo não herdada')
    assert.equal(fs.existsSync(shellChamado), false, 'sem $SHELL -ilc')
  })
})
