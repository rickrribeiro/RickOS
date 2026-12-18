import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { listClaudeSkills } from '../claudeSkills'

function criarSkill(raiz: string, nome: string): void {
  const dir = path.join(raiz, '.claude', 'skills', nome)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${nome}\ndescription: exemplo\n---\n`)
}

test('skills compartilhadas por symlink aparecem uma vez; as próprias do repositório continuam', (t) => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-skills-'))
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }))
  criarSkill(raiz, 'compartilhada')

  const ligado = path.join(raiz, 'repo-ligado')
  fs.mkdirSync(path.join(ligado, '.claude'), { recursive: true })
  fs.symlinkSync(path.join(raiz, '.claude', 'skills'), path.join(ligado, '.claude', 'skills'))

  const proprio = path.join(raiz, 'repo-proprio')
  // mesmo nome, arquivo diferente: não é duplicata
  criarSkill(proprio, 'compartilhada')
  criarSkill(proprio, 'exclusiva')

  const skills = listClaudeSkills(
    [
      {
        id: 1,
        name: 'Exemplo',
        localPath: raiz,
        repos: [
          { name: 'repo-ligado', dir: ligado },
          { name: 'repo-proprio', dir: proprio }
        ]
      }
    ],
    true
  ).filter((s) => s.scope === 'project')

  assert.deepEqual(
    skills.map((s) => `${s.source}/${s.name}`),
    ['Exemplo/compartilhada', 'Exemplo · repo-proprio/compartilhada', 'Exemplo · repo-proprio/exclusiva']
  )
})
