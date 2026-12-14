// Fase 6A.2 · caminhos de Projetos (cadastro e uso posterior). Testes NEGATIVOS: a operação não
// autorizada é recusada antes de qualquer efeito (nada gravado no banco, nada lido ou escrito fora, nenhuma IA).
// Tudo sintético: HOME, pasta de dados, repositórios git, transcripts e "segredos" criados no teste; motor de IA falso.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

const POSIX = process.platform !== 'win32'
const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-caminhos-')))
const HOME = path.join(raiz, 'home')
const DADOS = path.join(raiz, 'dados')
process.env.HOME = HOME
process.env.RICKOS_DATA_DIR = DADOS
delete process.env.CLAUDE_CONFIG_DIR
const PROJETOS = path.join(HOME, 'Projects')
const ALFA = path.join(PROJETOS, 'alfa')
const FORA = path.join(raiz, 'fora')
const SEGREDO = 'SEGREDO-SINTETICO-6A2'
const SESSAO = '0f1e2d3c-4b5a-4697-8877-665544332211'

function repositorio(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  const git = (...a: string[]) =>
    execFileSync('git', a, { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 'Teste', GIT_AUTHOR_EMAIL: 'teste@example.com', GIT_COMMITTER_NAME: 'Teste', GIT_COMMITTER_EMAIL: 'teste@example.com', GIT_CONFIG_NOSYSTEM: '1' }, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(dir, 'ROADMAP_RICKOS.md'), '# Roadmap\n\n- [ ] #1 item sintético\n')
  git('add', '.')
  git('commit', '-q', '-m', 'commit sintético')
}

const transcript = (cwd: string, pedido: string): string =>
  [
    { type: 'user', timestamp: '2026-12-01T10:00:00.000Z', cwd, gitBranch: 'main', message: { role: 'user', content: pedido } },
    { type: 'assistant', timestamp: '2026-12-01T10:01:00.000Z', cwd, message: { role: 'assistant', content: [{ type: 'text', text: 'Resposta sintética.' }] } }
  ]
    .map((l) => JSON.stringify(l))
    .join('\n') + '\n'

fs.mkdirSync(path.join(HOME, '.ssh'), { recursive: true })
fs.writeFileSync(path.join(HOME, '.ssh', 'id_sintetico'), SEGREDO)
fs.mkdirSync(FORA, { recursive: true })
fs.writeFileSync(path.join(FORA, 'segredo.txt'), SEGREDO)
repositorio(ALFA)
repositorio(path.join(raiz, 'outro-repo'))
const TRANSCRIPTS = path.join(HOME, '.claude', 'projects', '-sintetico-alfa')
fs.mkdirSync(TRANSCRIPTS, { recursive: true })
fs.writeFileSync(path.join(TRANSCRIPTS, `${SESSAO}.jsonl`), transcript(ALFA, 'Implementar a tela sintética'))

type Fn = (e: unknown, ...a: unknown[]) => unknown
const canais = new Map<string, Fn>()
const chamar = async (canal: string, ...args: unknown[]): Promise<unknown> => canais.get(canal)!(null, ...args)

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let projectRepos: typeof import('../../services/projectRepos')
let gitscan: typeof import('../../services/gitscan')
const prompts: string[] = []
let alfaId = 0

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      prompts.push(req.prompt)
      return JSON.stringify({ whereLeftOff: 'Parou na tela sintética.', nextStep: null })
    }
  }))
  repo = await import('../repo')
  projectRepos = await import('../../services/projectRepos')
  gitscan = await import('../../services/gitscan')
  const { registerProjetosRpc } = await import('../rpc')
  registerProjetosRpc((canal: string, fn: Fn) => void canais.set(canal, fn))
  alfaId = (await repo.createProject('Alfa', null, null, '#123456', null, ALFA)).id
})
after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})

const recusa = (motivo: RegExp | string) => (e: unknown) => {
  assert.ok(e instanceof Error)
  assert.equal((e as { name?: string }).name, 'CaminhoRecusado', String(e))
  if (motivo) assert.match((e as unknown as { motivo: string }).motivo, typeof motivo === 'string' ? new RegExp(motivo) : motivo)
  return true
}

describe('projetos · cadastro da pasta', () => {
  it('recusa raiz, pasta pessoal e ancestrais, pastas protegidas, dados do rickOS e caminho relativo; nada é gravado', async () => {
    const antes = (await repo.getProjects()).length
    const casos: [string, RegExp][] = [
      ['/', /raiz do disco|pasta pessoal/],
      [HOME, /pasta pessoal/],
      ['~', /pasta pessoal/],
      [path.dirname(HOME), /pasta pessoal/],
      [path.join(HOME, '.ssh'), /protegida/],
      [path.join(HOME, '.claude', 'projects'), /protegida/],
      [DADOS, /dados do rickOS/],
      [path.join(DADOS, 'sub'), /dados do rickOS/],
      ['Projects/alfa', /relativo/],
      [`${ALFA}/../../.ssh`, /protegida/]
    ]
    for (const [p, m] of casos) {
      await assert.rejects(chamar('projects:create', 'X', null, null, '#000000', null, p), recusa(m), p)
      await assert.rejects(chamar('projects:patch', alfaId, { localPath: p }), recusa(m), `patch ${p}`)
    }
    assert.equal((await repo.getProjects()).length, antes)
    assert.equal((await repo.getProject(alfaId))!.localPath, ALFA, 'patch recusado não mudou a pasta')
  })

  it('symlink dentro de casa que aponta para pasta protegida também é recusado', { skip: !POSIX }, async () => {
    fs.symlinkSync(path.join(HOME, '.ssh'), path.join(PROJETOS, 'atalho'))
    await assert.rejects(chamar('projects:create', 'X', null, null, '#000000', null, path.join(PROJETOS, 'atalho')), recusa(/protegida/))
  })

  it('aceita pasta de projeto comum, inclusive ainda inexistente e com ~', async () => {
    const p = (await chamar('projects:create', 'Beta', null, null, '#000000', null, '~/Projects/beta-ainda-nao-clonado')) as { id: number; localPath: string }
    assert.equal(p.localPath, '~/Projects/beta-ainda-nao-clonado')
    await repo.deleteProject(p.id)
  })

  it('repositórios de workspace: relativos e dentro da pasta; ../ e absoluto fora são recusados antes de gravar', async () => {
    await assert.rejects(chamar('projects:setRepos', alfaId, [{ name: 'ok', path: 'front' }, { name: 'mau', path: '../../.ssh' }]), recusa(/fora da pasta/))
    await assert.rejects(chamar('projects:setRepos', alfaId, [{ name: 'mau', path: FORA }]), recusa(/fora da pasta/))
    assert.deepEqual(await repo.getProjectRepos(alfaId), [], 'nenhuma linha gravada')
  })

  it('linha legada que sai da pasta do projeto não vira alvo local (uso posterior)', async () => {
    const p = await repo.createProject('Gama', null, null, '#000000', null, ALFA)
    await repo.setProjectRepos(p.id, [{ name: 'fuga', path: '../../../fora', githubRepoUrl: null }, { name: 'raiz', path: '.', githubRepoUrl: null }])
    const alvos = await projectRepos.repoTargets((await repo.getProject(p.id))!)
    assert.deepEqual(alvos.map((a) => a.name), ['raiz'])
    await repo.deleteProject(p.id)
  })

  it('detectRepos: só lista pasta de projeto permitida', async () => {
    await assert.rejects(chamar('projects:detectRepos', HOME), recusa(/pasta pessoal/))
    await assert.rejects(chamar('projects:detectRepos', '/'), recusa(/raiz do disco|pasta pessoal/))
    await assert.rejects(chamar('projects:detectRepos', path.join(HOME, '.ssh')), recusa(/protegida/))
    const r = (await chamar('projects:detectRepos', PROJETOS)) as { repos: { name: string }[] }
    assert.ok(r.repos.some((x) => x.name === 'alfa'))
  })
})

describe('projetos · uso posterior dos caminhos', () => {
  it('roadmap que é symlink para fora: leitura e escrita recusadas, alvo intacto', { skip: !POSIX }, async () => {
    const dir = path.join(PROJETOS, 'delta')
    fs.mkdirSync(dir, { recursive: true })
    fs.symlinkSync(path.join(FORA, 'segredo.txt'), path.join(dir, 'ROADMAP_RICKOS.md'))
    const p = await repo.createProject('Delta', null, null, '#000000', null, dir)
    await assert.rejects(chamar('projects:roadmap', p.id), recusa(/link simbólico/))
    await assert.rejects(chamar('projects:roadmapSet', p.id, 0, SEGREDO, 'x'), recusa(/link simbólico/))
    await assert.rejects(chamar('projects:roadmapCreate', p.id), recusa(/link simbólico/))
    assert.equal(fs.readFileSync(path.join(FORA, 'segredo.txt'), 'utf8'), SEGREDO)
    await repo.deleteProject(p.id)
  })

  it('pasta cadastrada que depois vira symlink para pasta protegida: uso recusado', { skip: !POSIX }, async () => {
    const dir = path.join(PROJETOS, 'epsilon')
    const p = await repo.createProject('Epsilon', null, null, '#000000', null, dir)
    fs.symlinkSync(path.join(HOME, '.ssh'), dir)
    await assert.rejects(chamar('projects:roadmap', p.id), recusa(/protegida/))
    await assert.rejects(chamar('delegations:draftPrompt', p.id, 'tarefa', null), recusa(/protegida/))
    assert.equal(prompts.length, 0, 'nenhuma IA chamada')
    fs.unlinkSync(dir)
    await repo.deleteProject(p.id)
  })

  it('roadmap legítimo continua funcionando (lê e grava pelo descritor)', async () => {
    const r = (await chamar('projects:roadmap', alfaId)) as { exists: boolean; content: string }
    assert.equal(r.exists, true)
    await chamar('projects:roadmapSet', alfaId, 2, 'item sintético', 'x')
    assert.match(fs.readFileSync(path.join(ALFA, 'ROADMAP_RICKOS.md'), 'utf8'), /- \[x\] #1 item sintético/)
  })

  it('git: repositório por caminho equivalente vale; desconhecido e worktree alheia são recusados antes de rodar git', async () => {
    await gitscan.scanGit({ prs: false })
    const viaPonto = `${ALFA}/./`
    assert.ok(await gitscan.branchDetails(viaPonto, null, null))
    await assert.rejects(gitscan.branchDetails(path.join(raiz, 'outro-repo'), null, null), /desconhecid/i)
    await assert.rejects(gitscan.branchDetails(ALFA, null, path.join(raiz, 'outro-repo')), /desconhecid/i)
    await assert.rejects(gitscan.branchDetails(ALFA, null, FORA), /desconhecid/i)
    await assert.rejects(gitscan.openPath(FORA, 'finder'), /desconhecid/i)
    await assert.rejects(gitscan.fetchRepo(HOME), /desconhecid/i)
  })
})
