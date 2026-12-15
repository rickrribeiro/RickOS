// Fase 6A.5 · integração serial do resultado de tarefas (scripts/snapshot/integracao.ts), só em repositório
// SINTÉTICO. Worktrees de tarefa criadas como o Claude Code faz (git worktree add em .claude/worktrees) e pelo
// gerenciador do Prompt Runner (server/aiconv/git.ts createWorktree), sem gerenciador novo. Verificação sintética:
// falha se algum .txt contém ERRO ou se a.txt e b.txt juntos contêm X (conflito "semântico" que só aparece integrado).
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-integracao-')))
process.env.RICKOS_SNAPSHOT_DIR = path.join(raiz, 'snapshots')
process.env.RICKOS_TAREFAS_DIR = path.join(raiz, 'vagas')
process.env.RICKOS_DATA_DIR = path.join(raiz, 'dados')
const REPO = path.join(raiz, 'repo')
const ID = { GIT_AUTHOR_NAME: 'Teste', GIT_AUTHOR_EMAIL: 'teste@example.com', GIT_COMMITTER_NAME: 'Teste', GIT_COMMITTER_EMAIL: 'teste@example.com' }
Object.assign(process.env, ID)

/* eslint-disable @typescript-eslint/consistent-type-imports */
let i: typeof import('../../scripts/snapshot/integracao')

const git = (cwd: string, ...a: string[]): string => execFileSync('git', a, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1' } }).trim()
const escrever = (dir: string, rel: string, c: string): void => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
  fs.writeFileSync(path.join(dir, rel), c)
}
const VERIFICA = `
import fs from 'node:fs'
const ler = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '')
if (process.env.ESPERA_MS) await new Promise((r) => setTimeout(r, Number(process.env.ESPERA_MS)))
if (process.env.REGISTRO) fs.appendFileSync(process.env.REGISTRO, Date.now() + ' ' + process.pid + '\\n')
for (const f of fs.readdirSync('.').filter((f) => f.endsWith('.txt'))) if (ler(f).includes('ERRO')) { console.log('ERRO em ' + f); process.exit(1) }
if (ler('a.txt').includes('X') && ler('b.txt').includes('X')) { console.log('X em a.txt e b.txt'); process.exit(1) }
`
const verificacoes = (env: NodeJS.ProcessEnv = {}) => () => [{ nome: 'sintetica', cmd: process.execPath, args: ['verifica.mjs'], env }]
const pedido = (tarefa: string, nome: string, o: Partial<Parameters<typeof i.integrarTarefa>[0]> = {}) => i.integrarTarefa({ repo: REPO, tarefa, nome, nodeModules: null, verificacoes: verificacoes(), ...o })

/** Worktree de tarefa no estilo nativo do Claude Code. */
function worktreeNativa(nome: string): string {
  const dir = path.join(REPO, '.claude', 'worktrees', nome)
  git(REPO, 'worktree', 'add', '-q', '-b', `worktree-${nome}`, dir, 'HEAD')
  return dir
}

before(async () => {
  i = await import('../../scripts/snapshot/integracao')
  fs.mkdirSync(REPO, { recursive: true })
  git(REPO, 'init', '-q', '-b', 'main')
  escrever(REPO, '.gitignore', '.claude/worktrees/\n.env\n')
  escrever(REPO, 'verifica.mjs', VERIFICA)
  escrever(REPO, 'a.txt', 'a\n')
  escrever(REPO, 'b.txt', 'b\n')
  escrever(REPO, 'modulo-x/x.txt', 'x\n')
  escrever(REPO, 'hub.txt', 'hub\n')
  git(REPO, 'add', '.')
  git(REPO, 'commit', '-q', '-m', 'base sintética')
})

describe('integração serial de tarefas', () => {
  it('tarefa com commit + alteração não commitada: resultado materializado e preservado, worktree da tarefa intocada, branch alvo inalterada sem --aplicar', async () => {
    const wt = worktreeNativa('t1')
    escrever(wt, 'modulo-x/x.txt', 'x alterado\n')
    git(wt, 'commit', '-qam', 'tarefa t1')
    escrever(wt, 'modulo-x/novo.txt', 'novo, não commitado\n')
    escrever(wt, '.env', 'SEGREDO_SINTETICO=1\n') // ignorado: não entra
    const status = git(wt, 'status', '--porcelain')
    const head = git(REPO, 'rev-parse', 'HEAD')
    const r = await pedido(wt, 't1')
    assert.equal(r.estado, 'integravel', JSON.stringify(r))
    assert.deepEqual(r.arquivos.sort(), ['modulo-x/novo.txt', 'modulo-x/x.txt'])
    assert.equal(git(wt, 'status', '--porcelain'), status, 'worktree da tarefa intocada')
    assert.equal(git(REPO, 'rev-parse', 'HEAD'), head, 'sem --aplicar a branch não anda')
    assert.equal(git(REPO, 'rev-parse', r.refResultado), r.resultado, 'resultado preservado em ref')
    assert.equal(git(REPO, 'show', `${r.integrado}:modulo-x/novo.txt`), 'novo, não commitado')
    assert.match(r.comoAplicar ?? '', /merge --ff-only/)
    const ap = await pedido(wt, 't1', { aplicar: true })
    assert.equal(ap.estado, 'aplicado')
    assert.equal(git(REPO, 'rev-parse', 'HEAD^{tree}'), git(REPO, 'rev-parse', `${ap.integrado}^{tree}`))
  })

  it('alvo andou depois da base (outra tarefa integrada): integra em memória sobre o alvo e valida a árvore integrada', async () => {
    const wt = worktreeNativa('t2')
    escrever(wt, 'b.txt', 'b da tarefa t2\n')
    git(wt, 'commit', '-qam', 't2')
    escrever(REPO, 'a.txt', 'a mudou no alvo\n') // integração anterior, direto no alvo
    git(REPO, 'commit', '-qam', 'alvo andou')
    const r = await pedido(wt, 't2', { aplicar: true })
    assert.equal(r.estado, 'aplicado', JSON.stringify(r))
    assert.equal(fs.readFileSync(path.join(REPO, 'a.txt'), 'utf8'), 'a mudou no alvo\n')
    assert.equal(fs.readFileSync(path.join(REPO, 'b.txt'), 'utf8'), 'b da tarefa t2\n')
  })

  it('conflito textual: recusado com a lista, nada aplicado, resultado preservado', async () => {
    const wt = worktreeNativa('t3')
    escrever(wt, 'hub.txt', 'hub pela tarefa t3\n')
    git(wt, 'commit', '-qam', 't3')
    escrever(REPO, 'hub.txt', 'hub por outra tarefa\n')
    git(REPO, 'commit', '-qam', 'outra tarefa mexeu no hub')
    const head = git(REPO, 'rev-parse', 'HEAD')
    const r = await pedido(wt, 't3', { aplicar: true })
    assert.equal(r.estado, 'conflito')
    assert.deepEqual(r.conflitos, ['hub.txt'])
    assert.equal(git(REPO, 'rev-parse', 'HEAD'), head)
    assert.equal(git(REPO, 'show', `${r.refResultado}:hub.txt`), 'hub pela tarefa t3')
  })

  it('fora do escopo: recusado antes de integrar e validar', async () => {
    const wt = worktreeNativa('t4')
    escrever(wt, 'modulo-x/x.txt', 'ok\n')
    escrever(wt, 'hub.txt', 'hub mexido por tarefa do módulo x\n')
    git(wt, 'commit', '-qam', 't4')
    const r = await pedido(wt, 't4', { aplicar: true, foraDoPermitido: (arqs) => arqs.filter((a) => !a.startsWith('modulo-x/')) })
    assert.equal(r.estado, 'fora-do-escopo')
    assert.deepEqual(r.fora, ['hub.txt'])
    assert.equal(r.integrado, undefined)
  })

  it('cada tarefa passa sozinha, mas a árvore integrada falha: recusada, branch intacta, resultado preservado', async () => {
    const a = worktreeNativa('t5a')
    const b = worktreeNativa('t5b')
    escrever(a, 'a.txt', 'X\n')
    git(a, 'commit', '-qam', 't5a')
    escrever(b, 'b.txt', 'X\n')
    git(b, 'commit', '-qam', 't5b')
    assert.equal((await pedido(a, 't5a', { aplicar: true })).estado, 'aplicado')
    const head = git(REPO, 'rev-parse', 'HEAD')
    const r = await pedido(b, 't5b', { aplicar: true })
    assert.equal(r.estado, 'falhou-validacao')
    assert.match(r.relatorio!.resultados[0].saida, /X em a\.txt e b\.txt/)
    assert.equal(git(REPO, 'rev-parse', 'HEAD'), head)
    assert.equal(git(REPO, 'show', `${r.refResultado}:b.txt`), 'X')
  })

  it('alvo muda durante a validação: não aplica (o validado não é mais o alvo)', async () => {
    const wt = worktreeNativa('t6')
    escrever(wt, 'modulo-x/x.txt', 't6\n')
    git(wt, 'commit', '-qam', 't6')
    const r = await pedido(wt, 't6', {
      aplicar: true,
      aoValidar: () => {
        escrever(REPO, 'c.txt', 'commit no alvo durante a validação\n')
        git(REPO, 'add', 'c.txt')
        git(REPO, 'commit', '-qm', 'concorrente')
      }
    })
    assert.equal(r.estado, 'alvo-mudou')
    assert.notEqual(git(REPO, 'rev-parse', 'HEAD'), r.integrado)
  })

  it('duas integrações ao mesmo tempo rodam em série (fila de uma vaga)', async () => {
    const registro = path.join(raiz, 'registro.txt')
    const t = [worktreeNativa('t7a'), worktreeNativa('t7b')]
    escrever(t[0], 'modulo-x/a7.txt', 'a\n')
    escrever(t[1], 'modulo-x/b7.txt', 'b\n')
    const inicio = Date.now()
    const rs = await Promise.all(t.map((wt, k) => pedido(wt, `t7${k}`, { verificacoes: verificacoes({ ESPERA_MS: '400', REGISTRO: registro }) })))
    assert.deepEqual(rs.map((r) => r.estado), ['integravel', 'integravel'])
    const fins = fs.readFileSync(registro, 'utf8').trim().split('\n').map((l) => Number(l.split(' ')[0]))
    assert.ok(Math.abs(fins[1] - fins[0]) >= 350, `em série: ${fins.join(', ')}`)
    assert.ok(Date.now() - inicio >= 800)
  })

  it('reaproveita o gerenciador de worktrees do Prompt Runner (createWorktree) como origem da tarefa', async () => {
    const { createWorktree } = await import('../aiconv/git')
    const w = await createWorktree(REPO, 'tarefa do prompt runner')
    escrever(w.cwd, 'modulo-x/pr.txt', 'feito numa conversa\n')
    const r = await pedido(w.cwd, 'prompt-runner')
    assert.equal(r.estado, 'integravel', JSON.stringify(r))
    assert.deepEqual(r.arquivos, ['modulo-x/pr.txt'])
  })
})
