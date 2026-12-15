// Central de Decisões · hooks na pasta de um projeto (Projetos → Código): junta sem apagar hooks do usuário, fica
// fora do git, recusa arquivo versionado ou inválido e remove só o que é da Central. Banco e pastas temporários.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

const RAIZ = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-dec-proj-')))
process.env.RICKOS_DATA_DIR = path.join(RAIZ, 'dados')

const git = (dir: string, ...a: string[]): string => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { encoding: 'utf8' })
const json = (f: string): { hooks?: Record<string, { hooks?: { command: string }[] }[]> } & Record<string, unknown> => JSON.parse(fs.readFileSync(f, 'utf8'))

async function projetoEm(nome: string): Promise<{ id: number; dir: string }> {
  const dir = path.join(RAIZ, nome)
  fs.mkdirSync(dir, { recursive: true })
  git(dir, 'init', '-q')
  const { createProject } = await import('../../projetos/repo')
  const p = await createProject(nome, null, null, '#888', null, dir)
  return { id: p.id, dir }
}

describe('hooks da Central no projeto', () => {
  it('junta aos hooks existentes, fica fora do git e remove só os seus', async () => {
    const { configurarProjeto, removerDoProjeto, hooksDoProjeto } = await import('../projeto')
    const { id, dir } = await projetoEm('simples')
    const claudeArq = path.join(dir, '.claude', 'settings.local.json')
    fs.mkdirSync(path.dirname(claudeArq))
    fs.writeFileSync(claudeArq, JSON.stringify({ permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo meu' }] }] } }))

    assert.deepEqual(await hooksDoProjeto(id), { pasta: dir, centralAtiva: false, claude: 'ausente', codex: 'ausente' })
    const st = await configurarProjeto(id)
    assert.equal(st.centralAtiva, true)
    assert.equal(st.claude, 'instalado')
    assert.equal(st.codex, 'instalado')

    const c = json(claudeArq)
    assert.deepEqual(c.permissions, { allow: ['Bash(ls)'] })
    assert.equal(c.hooks!.Stop.length, 2, 'o hook do usuário continua, o da Central entra ao lado')
    assert.ok(c.hooks!.SessionStart[0].hooks![0].command.includes('rickos-observacao.mjs'))
    assert.ok(fs.existsSync(path.join(dir, '.codex', 'hooks.json')))
    assert.equal(git(dir, 'status', '--porcelain', '--untracked-files=all').trim(), '', 'arquivos com caminhos locais ficam fora do git')

    await configurarProjeto(id) // repetir não duplica
    assert.equal(json(claudeArq).hooks!.Stop.length, 2)
    assert.equal(fs.readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8').match(/settings\.local\.json/g)!.length, 1)

    const r = await removerDoProjeto(id)
    assert.equal(r.claude, 'ausente')
    assert.deepEqual(json(claudeArq), { permissions: { allow: ['Bash(ls)'] }, hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo meu' }] }] } })
    assert.equal(fs.existsSync(path.join(dir, '.codex', 'hooks.json')), false, 'arquivo só da Central é apagado')
  })

  it('não toca em arquivo versionado nem em JSON inválido', async () => {
    const { configurarProjeto } = await import('../projeto')
    const { id, dir } = await projetoEm('versionado')
    fs.mkdirSync(path.join(dir, '.codex'))
    fs.writeFileSync(path.join(dir, '.codex', 'hooks.json'), '{"hooks":{}}\n')
    git(dir, 'add', '.')
    git(dir, 'commit', '-q', '-m', 'x')
    fs.mkdirSync(path.join(dir, '.claude'))
    fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), '{ quebrado')

    const st = await configurarProjeto(id)
    assert.equal(st.codex, 'versionado')
    assert.equal(st.claude, 'invalido')
    assert.equal(fs.readFileSync(path.join(dir, '.codex', 'hooks.json'), 'utf8'), '{"hooks":{}}\n')
    assert.equal(fs.readFileSync(path.join(dir, '.claude', 'settings.local.json'), 'utf8'), '{ quebrado')
  })
})
