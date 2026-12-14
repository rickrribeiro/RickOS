// Contratos de Projetos: consultas não gravam (nem no banco nem nos arquivos), a fronteira aceita o que os clientes
// mandam e recusa o resto, e os metadados declaram os efeitos de risco. Tudo sintético: HOME e pasta de dados
// temporárias (o hook lê ~/.claude/settings.json e as sugestões leem ~/Projects: aqui apontam para o temporário),
// repositório git criado no teste. Nenhum gh, rede, IA ou hook real.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { CONTRATOS_DE_PROJETOS, RESPONSABILIDADE, contratoCycles, contratoGit, contratoProjectNotes, contratoProjects } from '../../../shared/projetosContrato'

const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-projetos-contrato-'))
process.env.RICKOS_DATA_DIR = path.join(raiz, 'dados')
process.env.HOME = path.join(raiz, 'home')
fs.mkdirSync(process.env.HOME, { recursive: true })

type Fn = (e: unknown, ...a: unknown[]) => unknown
const canais = CONTRATOS_DE_PROJETOS.flatMap((c) => Object.entries(c.canais).map(([k, d]) => [`${c.ns}:${k}`, d] as const))

/** Repositório git sintético com um commit e o ROADMAP do rickOS. */
function repositorio(dir: string): void {
  fs.mkdirSync(dir, { recursive: true })
  const git = (...a: string[]) =>
    execFileSync('git', a, { cwd: dir, env: { ...process.env, GIT_AUTHOR_NAME: 'Teste', GIT_AUTHOR_EMAIL: 'teste@example.com', GIT_COMMITTER_NAME: 'Teste', GIT_COMMITTER_EMAIL: 'teste@example.com', GIT_CONFIG_NOSYSTEM: '1' }, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(dir, 'ROADMAP_RICKOS.md'), '# Roadmap\n\n- [ ] #1 primeiro item sintético\n')
  fs.writeFileSync(path.join(dir, 'README.md'), 'Projeto sintético.\n')
  git('add', '.')
  git('commit', '-q', '-m', 'commit sintético')
}

/** Fotografia dos arquivos sob `dir` (caminho, tamanho e mtime), fora de .git. */
function fotoDosArquivos(dir: string): string {
  const out: string[] = []
  const andar = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'dados') continue
      const p = path.join(d, e.name)
      if (e.isDirectory()) andar(p)
      else out.push(`${p} ${fs.statSync(p).size} ${fs.statSync(p).mtimeMs}`)
    }
  }
  andar(dir)
  return out.sort().join('\n')
}

describe('projetos · contrato', () => {
  let handlers: Map<string, Fn>
  before(async () => {
    const { registerProjetosRpc } = await import('../rpc')
    handlers = new Map()
    registerProjetosRpc((c, fn) => handlers.set(c, fn as Fn))
  })

  it('o módulo registra todos os canais do contrato, e cada um tem uma responsabilidade', () => {
    assert.deepEqual([...handlers.keys()].sort(), canais.map(([k]) => k).sort())
    assert.deepEqual(Object.keys(RESPONSABILIDADE).sort(), canais.map(([k]) => k).sort())
    assert.equal(canais.length, 76)
  })

  it('política 6A.3: todo canal com efeito no host (arquivo, processo, git, hooks, delegações) é só local', () => {
    const hospedeiro = new Set(['git', 'hooks', 'processos', 'delegacoes'])
    const devemSerLocais = canais
      // comando com efeito fora do banco (só marcar no banco, como delegations:accept, continua remoto)
      .filter(([k, d]) => (d.tipo === 'comando' && d.agente.efeitos.some((e: string) => e !== 'banco') && (hospedeiro.has(RESPONSABILIDADE[k as keyof typeof RESPONSABILIDADE]) || d.agente.efeitos.some((e: string) => e === 'arquivo' || e === 'processo'))) || k === 'projects:detectRepos' || k === 'delegations:draftPrompt')
      .map(([k]) => k)
    const locais: string[] = canais.filter(([, d]) => d.visibilidade === 'local').map(([k]) => k)
    assert.deepEqual(locais.sort(), devemSerLocais.sort())
    assert.equal(locais.length, 22)
    // consultas (inclusive leituras de git dos repositórios cadastrados) e IA de texto continuam remotas
    for (const k of ['projects:getAll', 'projects:roadmap', 'projects:commits', 'projects:hookStatus', 'git:details', 'cycles:changelog', 'github:getIssues']) assert.ok(!locais.includes(k), k)
  })

  it('os de risco pedem aprovação humana (declarativo)', () => {
    const risco = canais.filter(([, d]) => d.agente.efeitos.some((e: string) => e === 'ia' || e === 'arquivo' || (e === 'processo' && d.agente.reversivel === 'nao'))).map(([k, d]) => [k, d.agente.aprovacaoHumana])
    // delegations:cancel só interrompe um agente que já roda: parar não pede confirmação
    const semAprovacao = risco.filter(([k, a]) => !a && !String(k).startsWith('projects:roadmap') && k !== 'delegations:cancel')
    assert.deepEqual(semAprovacao, [], 'IA, arquivo fora do banco (exceto o ROADMAP do próprio projeto) ou processo irreversível sem aprovação humana')
    for (const k of ['projects:delete', 'projects:absorb', 'projects:hookInstall', 'projects:hookUninstall', 'delegations:start', 'delegations:discard', 'delegations:pr', 'git:deleteBranch', 'git:createPr', 'git:prune', 'github:createOnGithub']) {
      assert.equal(canais.find(([c]) => c === k)![1].agente.aprovacaoHumana, true, k)
    }
    // conteúdo que vem do git/GitHub/IA é marcado como não confiável
    for (const k of ['projects:commits', 'projects:roadmap', 'cycles:commits', 'cycles:changelog', 'delegations:getAll', 'delegations:review', 'github:getIssues', 'git:details', 'git:scan']) {
      assert.equal(canais.find(([c]) => c === k)![1].agente.conteudo, 'externo', k)
    }
  })

  it('consultas não gravam: nem o banco nem os arquivos do repositório', async () => {
    const repo = await import('../repo')
    const sql = await import('../../database/sql')
    const { setSetting } = await import('../../configuracoes')
    const dirRepo = path.join(raiz, 'home', 'Projects', 'sintetico')
    repositorio(dirRepo)
    repositorio(path.join(raiz, 'home', 'Projects', 'outro'))
    await setSetting('projects_root', path.join(raiz, 'home', 'Projects'))
    const p = await repo.createProject('Projeto sintético', 'descrição', null, '#123456', null, dirRepo)
    await repo.createProjectMilestone(p.id, 'Marco', null)
    const ciclo = await repo.createProjectCycle(p.id, 'Ciclo', null, '2026-01-01', null)
    await repo.saveProjectNote({ projectId: p.id, kind: 'nota', title: 'Nota', body: null, url: null })
    await repo.addProjectEvent(p.id, 'nota', 'evento', null, null)
    const delegacao = await sql.tx((c) =>
      c.run("INSERT INTO project_delegations (projectId, action, repoPath, branch, worktreePath, status, createdAt) VALUES (?, 'ação', ?, 'main', ?, 'pronta', '2026-01-01T00:00:00.000Z')", [p.id, dirRepo, dirRepo]).lastInsertRowid
    )
    const exemplos: Record<string, unknown[]> = {
      'projects:get': [p.id],
      'projects:workspaceDuplicates': [p.id],
      'projects:tasks': [p.id, 10],
      'projects:hours': ['2026-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'],
      'projects:commits': [p.id, 5],
      'projects:roadmap': [p.id],
      'projects:detectRepos': [path.join(raiz, 'home', 'Projects')],
      'projectNotes:getAll': [p.id],
      'cycles:commits': [ciclo.id],
      'delegations:review': [delegacao]
    }
    // git:details exige o repositório no último scan, e o scan consulta PRs no GitHub (gh): fica fora daqui; a
    // checagem do caminho é do domínio (assertKnownRepo em services/gitscan.ts).
    const fora = new Set(['git:details'])
    const consultas = canais.filter(([k, d]) => d.tipo === 'consulta' && !fora.has(k))
    assert.deepEqual(consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k), [], 'consulta nova com argumento obrigatório: dê um exemplo aqui')
    const foto = () =>
      sql.ler((c) => {
        const tabelas = c.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
        return JSON.stringify(tabelas.map((t) => [t.name, c.all(`SELECT * FROM "${t.name}" ORDER BY rowid`)]))
      })
    const antes = [await foto(), fotoDosArquivos(raiz)]
    for (const [k] of consultas) await handlers.get(k)!(null, ...(exemplos[k] ?? []))
    assert.deepEqual([await foto(), fotoDosArquivos(raiz)], antes)
    // e as leituras viram o que foi plantado
    assert.equal(((await handlers.get('projects:roadmap')!(null, p.id)) as { exists: boolean }).exists, true)
    assert.equal(((await handlers.get('projects:commits')!(null, p.id, 5)) as { subject: string }[])[0]?.subject, 'commit sintético')
    assert.ok(((await handlers.get('projects:suggestions')!(null)) as { items: { name: string }[] }).items.some((i) => i.name === 'outro'))
  })

  it('fronteira: argumentos dos clientes passam; enums que vão para arquivo ou que o domínio já exige são fechados', () => {
    const { create, update, setStatus, completeNextAction, setStage, roadmapSet, roadmapSetMany, setRepos, claudeSession, setSchedule } = contratoProjects.canais
    // formas que o front e o hook mandam hoje
    assert.equal(validarArgs(create, ['P', null, null, '#fff', null, null, 'ideia', null, null, null]).ok, true)
    assert.equal(validarArgs(create, ['P', null, null, '#fff', null]).ok, true, 'opcionais omitidos')
    assert.equal(validarArgs(update, [1, 'P', null, null, '#fff', 0, null, '/caminho/sintetico', 'ideia']).ok, true)
    assert.equal(validarArgs(completeNextAction, [1, 'próximo', null, null]).ok, true)
    assert.equal(validarArgs(setStatus, [1, 'pausado', { reason: 'r', resumeAt: null }]).ok, true)
    assert.equal(validarArgs(setRepos, [1, [{ name: 'front', path: 'front', githubRepoUrl: null }, { path: 'back' }]]).ok, true)
    assert.equal(validarArgs(claudeSession, [{ cwd: '/x', transcriptPath: '/x/t.jsonl', sessionId: 's', reason: null }]).ok, true)
    assert.equal(validarArgs(claudeSession, [{}]).ok, true, 'o domínio responde "sem cwd"')
    assert.equal(validarArgs(setSchedule, [1, [1, 3], '09:00', 60, false]).ok, true)
    assert.equal(validarArgs(contratoGit.canais.scan, [{ prs: true, refreshPrs: false }]).ok && validarArgs(contratoGit.canais.scan, []).ok, true)
    // legado continua editável: estágio, tipo de nota e de evento são texto livre
    assert.equal(validarArgs(setStage, [1, 'estagio-antigo']).ok, true)
    assert.equal(validarArgs(contratoProjectNotes.canais.save, [{ id: 3, projectId: 1, kind: 'tipo-antigo', title: 'T', body: null, url: null, pinned: 0 }]).ok, true)
    // fechados
    assert.equal(validarArgs(setStatus, [1, 'arquivado']).ok, false, 'o domínio já recusava')
    assert.equal(validarArgs(completeNextAction, [1, 'x', 'media']).ok, false)
    assert.equal(validarArgs(roadmapSet, [1, 2, 'item', 'y']).ok, false, 'a marca vai para o ROADMAP do repositório')
    assert.equal(validarArgs(roadmapSetMany, [1, [{ line: 2, expected: 'i' }], '~']).ok, true)
    assert.equal(validarArgs(roadmapSetMany, [1, [{ line: -1, expected: 'i' }], '~']).ok, false)
    assert.equal(validarArgs(contratoCycles.canais.close, [1, 'outro', null]).ok, false)
    assert.equal(validarArgs(contratoGit.canais.openPath, ['/x', 'xcode']).ok, false)
    assert.equal(validarArgs(setSchedule, [1, [7], null, null, false]).ok, false, 'dia da semana 0–6')
    assert.equal(validarArgs(contratoProjectNotes.canais.save, [{ kind: 'nota', title: 'T', body: null, url: null }]).ok, false, 'nota sem projeto')
    assert.equal(validarArgs(contratoProjects.canais.hookConfig, ['sim', null]).ok, false)
  })
})
