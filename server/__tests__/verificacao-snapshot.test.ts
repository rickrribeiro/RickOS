// Fase 6A.4 · verificação por snapshot (scripts/snapshot/snapshot.ts) num repositório git SINTÉTICO, com uma
// "verificação" sintética (script node que falha se algum .txt do snapshot contém ERRO) e um node_modules falso.
// Os seis cenários obrigatórios + hooks, arquivos ignorados e a origem intocada.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

const POSIX = process.platform !== 'win32'
const raiz = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-snapshot-teste-')))
process.env.RICKOS_SNAPSHOT_DIR = path.join(raiz, 'snapshots')
const REPO = path.join(raiz, 'repo')
const NM = path.join(raiz, 'node_modules-instalado')
const MARCA_HOOK = path.join(raiz, 'hook-rodou')
const MARCA_VERIFICOU = path.join(raiz, 'verificacao-rodou')
const SNAPSHOT_TS = path.resolve(import.meta.dirname, '../../scripts/snapshot/snapshot.ts')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let s: typeof import('../../scripts/snapshot/snapshot')

const git = (...a: string[]): string =>
  execFileSync('git', a, { cwd: REPO, encoding: 'utf8', env: { ...process.env, GIT_AUTHOR_NAME: 'Teste', GIT_AUTHOR_EMAIL: 'teste@example.com', GIT_COMMITTER_NAME: 'Teste', GIT_COMMITTER_EMAIL: 'teste@example.com', GIT_CONFIG_NOSYSTEM: '1' } }).trim()
const escrever = (rel: string, conteudo: string): void => {
  fs.mkdirSync(path.dirname(path.join(REPO, rel)), { recursive: true })
  fs.writeFileSync(path.join(REPO, rel), conteudo)
}
const lock = (versao: string): string =>
  JSON.stringify({ name: 'sintetico', lockfileVersion: 3, packages: { '': { name: 'sintetico', dependencies: { dep: '^1.0.0' } }, 'node_modules/dep': { version: versao, integrity: `sha512-${versao}` } } }, null, 2)

/** Verificação sintética: lista o que viu e falha se algum .txt do snapshot contém ERRO. */
const VERIFICA = `
import fs from 'node:fs'
fs.writeFileSync(${JSON.stringify(MARCA_VERIFICOU)}, 'x')
const txt = fs.readdirSync('.').filter((f) => f.endsWith('.txt')).sort()
console.log('vi: ' + txt.join(','))
if (process.env.ESPERA_MS) await new Promise((r) => setTimeout(r, Number(process.env.ESPERA_MS)))
for (const f of txt) if (fs.readFileSync(f, 'utf8').includes('ERRO')) { console.log('ERRO em ' + f); process.exit(1) }
`

const verificacoes = (env: NodeJS.ProcessEnv = {}) => () => [{ nome: 'sintetica', cmd: process.execPath, args: ['verifica.mjs'], env }]
const indexHash = (): string => crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, '.git', 'index'))).digest('hex')

before(async () => {
  s = await import('../../scripts/snapshot/snapshot')
  fs.mkdirSync(REPO, { recursive: true })
  git('init', '-q', '-b', 'main')
  escrever('.gitignore', '.env\nnode_modules/\n')
  escrever('verifica.mjs', VERIFICA)
  escrever('a.txt', 'ok\n')
  escrever('package.json', JSON.stringify({ name: 'sintetico', dependencies: { dep: '^1.0.0' } }, null, 2))
  escrever('package-lock.json', lock('1.0.0'))
  git('add', '.')
  git('commit', '-q', '-m', 'base sintética')
  escrever('.env', 'SEGREDO_SINTETICO=1\n') // ignorado: nunca vai para o snapshot
  fs.mkdirSync(path.join(NM, 'dep'), { recursive: true })
  fs.writeFileSync(path.join(NM, '.package-lock.json'), JSON.stringify({ name: 'sintetico', lockfileVersion: 3, packages: { 'node_modules/dep': { version: '1.0.0', integrity: 'sha512-1.0.0' } } }))
  // hook do repositório de origem: o harness não pode executá-lo
  fs.writeFileSync(path.join(REPO, '.git', 'hooks', 'post-checkout'), `#!/bin/sh\ntouch ${JSON.stringify(MARCA_HOOK)}\n`, { mode: 0o755 })
})

const validar = (o: Partial<Parameters<typeof s.validarSnapshot>[0]> = {}) =>
  s.validarSnapshot({ repo: REPO, alvo: { tipo: 'index' }, nodeModules: NM, verificacoes: verificacoes(), ...o })

describe('verificação por snapshot', () => {
  it('1. staged válido + alteração unstaged inválida → aprovado (só o staged entra); origem intocada', async () => {
    escrever('b.txt', 'novo válido\n')
    git('add', 'b.txt')
    escrever('a.txt', 'ERRO não staged\n')
    escrever('rascunho.txt', 'ERRO rascunho de outro agente, não rastreado\n')
    const status = git('status', '--porcelain')
    const idx = indexHash()
    let viu = ''
    const r = await validar({ aoMaterializar: (snap) => void (viu = fs.readdirSync(snap.dir).sort().join(',')) })
    assert.equal(r.ok, true, JSON.stringify(r.resultados))
    assert.match(r.resultados[0].saida, /vi: a\.txt,b\.txt\n/)
    assert.ok(!viu.includes('.env') && !viu.includes('rascunho.txt'), `ignorados/não rastreados fora: ${viu}`)
    assert.equal(git('status', '--porcelain'), status, 'worktree e index da origem iguais')
    assert.equal(indexHash(), idx, 'o arquivo de index real nem foi regravado')
    assert.equal(fs.existsSync(MARCA_HOOK), false, 'nenhum hook do repositório rodou')
    assert.ok(s.aprovacaoDe(REPO, r.base, r.arvore))
    assert.deepEqual(fs.readdirSync(process.env.RICKOS_SNAPSHOT_DIR!).flatMap((d) => fs.readdirSync(path.join(process.env.RICKOS_SNAPSHOT_DIR!, d))), [], 'temporários limpos')
  })

  it('2. staged inválido + alteração unstaged que mascararia o erro → falha, sem aprovação', async () => {
    escrever('a.txt', 'ERRO staged\n')
    git('add', 'a.txt')
    escrever('a.txt', 'consertado só na worktree\n')
    const r = await validar()
    assert.equal(r.ok, false)
    assert.match(r.resultados[0].saida, /ERRO em a\.txt/)
    assert.equal(s.aprovacaoDe(REPO, r.base, r.arvore), null)
    git('add', 'a.txt') // conserta de verdade
  })

  it('3. outro agente altera a worktree durante a validação → o resultado é do snapshot; nada do agente é tocado', async () => {
    const r = await validar({
      verificacoes: verificacoes({ ESPERA_MS: '300' }),
      aoMaterializar: () => {
        escrever('a.txt', 'ERRO escrito pelo outro agente no meio\n')
        escrever('c.txt', 'ERRO novo arquivo do outro agente\n')
      }
    })
    assert.equal(r.ok, true, JSON.stringify(r.resultados))
    assert.equal(r.indexMudou, false, 'o agente não mexeu no index')
    assert.equal(fs.readFileSync(path.join(REPO, 'a.txt'), 'utf8'), 'ERRO escrito pelo outro agente no meio\n')
    assert.ok(fs.existsSync(path.join(REPO, 'c.txt')))
    fs.rmSync(path.join(REPO, 'c.txt'))
  })

  it('4. lockfile staged diferente do instalado → recusado antes de rodar qualquer verificação', async () => {
    escrever('package-lock.json', lock('2.0.0'))
    git('add', 'package-lock.json')
    fs.rmSync(MARCA_VERIFICOU, { force: true })
    const r = await validar()
    assert.equal(r.ok, false)
    assert.match(r.recusa ?? '', /lockfile do snapshot difere do instalado em node_modules\/dep/)
    assert.equal(fs.existsSync(MARCA_VERIFICOU), false, 'nenhuma verificação rodou')
    // package.json que não bate com o lockfile também é recusado
    escrever('package-lock.json', lock('1.0.0'))
    escrever('package.json', JSON.stringify({ name: 'sintetico', dependencies: { dep: '^9.0.0' } }))
    git('add', 'package-lock.json', 'package.json')
    assert.match((await validar()).recusa ?? '', /package\.json \(dependencies\) não bate/)
    git('checkout', 'HEAD', '--', 'package.json', 'package-lock.json')
  })

  it('5. index muda depois da aprovação → a aprovação não vale para o novo conteúdo; mudança DURANTE a validação é detectada', async () => {
    const r = await validar()
    assert.equal(r.ok, true)
    assert.ok(s.aprovacaoDe(REPO, r.base, r.arvore))
    escrever('d.txt', 'mais uma mudança\n')
    git('add', 'd.txt')
    const novo = s.arvoreDoIndex(REPO)
    assert.notEqual(novo, r.arvore)
    assert.equal(s.aprovacaoDe(REPO, r.base, novo), null, 'conteúdo novo = sem aprovação')
    const durante = await validar({
      verificacoes: verificacoes({ ESPERA_MS: '200' }),
      aoMaterializar: () => {
        escrever('e.txt', 'staged no meio da validação\n')
        git('add', 'e.txt')
      }
    })
    assert.equal(durante.ok, true)
    assert.equal(durante.indexMudou, true, 'avisa que o index atual não é o validado')
    assert.equal(s.aprovacaoDe(REPO, durante.base, s.arvoreDoIndex(REPO)), null, 'o index atual segue sem aprovação')
  })

  it('6. interrupção: SIGTERM limpa os temporários e não aprova; restos de SIGKILL são removidos na próxima execução', { skip: !POSIX }, async () => {
    escrever('f.txt', 'para interromper\n')
    git('add', 'f.txt')
    const runner = path.join(raiz, 'runner.mts')
    fs.writeFileSync(
      runner,
      `import { validarSnapshot } from ${JSON.stringify(SNAPSHOT_TS)}
await validarSnapshot({ repo: ${JSON.stringify(REPO)}, alvo: { tipo: 'index' }, nodeModules: ${JSON.stringify(NM)},
  verificacoes: () => [{ nome: 'lenta', cmd: process.execPath, args: ['verifica.mjs'], env: { ESPERA_MS: '30000' } }],
  aoMaterializar: () => console.log('PRONTO') })
`
    )
    const mae = s.pastaDosSnapshots()
    const rodar = (sinal: NodeJS.Signals): Promise<number | null> =>
      new Promise((resolve) => {
        const c = spawn(process.execPath, ['--import', 'tsx', runner], { cwd: path.resolve(import.meta.dirname, '../..'), env: { ...process.env }, stdio: ['ignore', 'pipe', 'inherit'] })
        c.stdout.on('data', (d: Buffer) => {
          if (d.toString().includes('PRONTO')) setTimeout(() => c.kill(sinal), 300)
        })
        c.on('close', (code) => resolve(code))
      })
    const arvore = s.arvoreDoIndex(REPO)
    const base = git('rev-parse', 'HEAD')
    assert.equal(await rodar('SIGTERM'), 143)
    assert.deepEqual(fs.readdirSync(mae), [], 'SIGTERM: temporários apagados')
    assert.equal(s.aprovacaoDe(REPO, base, arvore), null, 'interrompido não aprova')
    await rodar('SIGKILL')
    assert.equal(fs.readdirSync(mae).length, 1, 'SIGKILL deixa a pasta')
    assert.ok(s.limparOrfaos().length === 1)
    assert.deepEqual(fs.readdirSync(mae), [], 'a próxima execução remove a pasta do processo morto')
    assert.equal(s.aprovacaoDe(REPO, base, arvore), null)
  })

  it('commit como alvo: valida a árvore do commit contra o pai, independentemente do index', async () => {
    git('commit', '-q', '-m', 'commit sintético')
    escrever('a.txt', 'ERRO só na worktree\n')
    const r = await validar({ alvo: { tipo: 'commit', rev: 'HEAD' } })
    assert.equal(r.ok, true)
    assert.equal(r.arvore, git('rev-parse', 'HEAD^{tree}'))
    assert.equal(r.base, git('rev-parse', 'HEAD^'))
  })
})
