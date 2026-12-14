import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'

/**
 * Coordenação de tarefas pesadas entre sessões (scripts/pesado.ts + scripts/tarefas/vagas.ts), com processos
 * reais e sintéticos: cada "tarefa" é um node que grava início/fim num arquivo e dorme.
 */
const ROOT = path.resolve(__dirname, '../..')
const PESADO = path.join(ROOT, 'scripts/pesado.ts')
const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-tarefas-'))
after(() => fs.rmSync(base, { recursive: true, force: true }))

let n = 0
function ambiente(extra: Record<string, string> = {}): { dir: string; env: NodeJS.ProcessEnv } {
  const dir = path.join(base, `t${n++}`)
  const env: NodeJS.ProcessEnv = { ...process.env, RICKOS_TAREFAS_DIR: dir, RICKOS_TAREFAS_LIMITE: '1', RICKOS_TAREFAS_TIMEOUT: '1', ...extra }
  delete env.RICKOS_TAREFA_VAGAS // a própria suíte pode estar rodando dentro de uma vaga
  delete env.RICKOS_TAREFAS
  return { dir, env }
}
/** comando sintético: registra "nome ini <t>" e "nome fim <t>" e dorme ms */
const tarefa = (log: string, nome: string, ms: number): string[] => [process.execPath, '-e', `const fs=require('fs');fs.appendFileSync(${JSON.stringify(log)},'${nome} ini '+Date.now()+'\\n');setTimeout(()=>fs.appendFileSync(${JSON.stringify(log)},'${nome} fim '+Date.now()+'\\n'),${ms})`]

function iniciar(env: NodeJS.ProcessEnv, opts: string[], cmd: string[]): { p: ReturnType<typeof spawn>; fim: Promise<{ codigo: number | null; err: string }> } {
  const p = spawn(process.execPath, ['--import', 'tsx', PESADO, ...opts, '--', ...cmd], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let err = ''
  p.stderr!.on('data', (d) => (err += d))
  return { p, fim: new Promise((res) => p.on('exit', (codigo) => res({ codigo, err }))) }
}
const eventos = (log: string): { nome: string; tipo: string; t: number }[] =>
  fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => {
    const [nome, tipo, t] = l.split(' ')
    return { nome, tipo, t: Number(t) }
  })
const sobrepoe = (ev: ReturnType<typeof eventos>, a: string, b: string): boolean => {
  const i = (n: string, t: string): number => ev.find((e) => e.nome === n && e.tipo === t)!.t
  return i(a, 'ini') < i(b, 'fim') && i(b, 'ini') < i(a, 'fim')
}

describe('tarefas pesadas · vagas entre sessões', { timeout: 120_000 }, () => {
  it('limite 1: a segunda espera a primeira terminar e avisa quem ocupa', async () => {
    const { dir, env } = ambiente()
    const log = path.join(base, `a${n}.log`)
    const a = iniciar(env, ['--descricao', 'suite A'], tarefa(log, 'A', 1500))
    await new Promise((r) => setTimeout(r, 600))
    const b = iniciar({ ...env }, ['--descricao', 'suite B'], tarefa(log, 'B', 100))
    const [ra, rb] = await Promise.all([a.fim, b.fim])
    assert.equal(ra.codigo, 0)
    assert.equal(rb.codigo, 0)
    assert.ok(!sobrepoe(eventos(log), 'A', 'B'), 'não rodaram juntas')
    assert.match(rb.err, /aguardando vaga para "suite B"[\s\S]*suite A/, 'mensagem de espera identifica o dono')
    // 6C.1: espera e execução separadas (a de B esperou A; a de A não esperou)
    const espera = (err: string, d: string): number => Number(err.match(new RegExp(`"${d}": espera pela vaga ([\\d.]+) s · execução ([\\d.]+) s`))?.[1] ?? NaN)
    assert.ok(espera(rb.err, 'suite B') >= 0.3, rb.err)
    assert.ok(espera(ra.err, 'suite A') < 0.5, ra.err)
    const hist = fs.readFileSync(path.join(dir, 'historico.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { descricao: string; esperaMs: number })
    assert.deepEqual(hist.map((h) => h.descricao).sort(), ['suite A', 'suite B'])
    assert.deepEqual(fs.readdirSync(dir).filter((f) => !f.endsWith('.retomada') && !f.startsWith('historico.jsonl')), [], 'vagas liberadas')
  })

  it('limite 2: duas comuns rodam juntas; a exclusiva espera as duas e roda sozinha', async () => {
    const { env } = ambiente({ RICKOS_TAREFAS_LIMITE: '2' })
    const log = path.join(base, `b${n}.log`)
    const a = iniciar(env, [], tarefa(log, 'A', 1500))
    const b = iniciar(env, [], tarefa(log, 'B', 1500))
    await new Promise((r) => setTimeout(r, 600))
    const x = iniciar(env, ['--exclusiva'], tarefa(log, 'X', 200))
    await Promise.all([a.fim, b.fim, x.fim])
    const ev = eventos(log)
    assert.ok(sobrepoe(ev, 'A', 'B'), 'as duas comuns rodaram em paralelo')
    assert.ok(!sobrepoe(ev, 'A', 'X') && !sobrepoe(ev, 'B', 'X'), 'a exclusiva não sobrepôs nenhuma')
  })

  it('espera esgotada: sai com 75 e diz quem ocupa; nada fica preso', async () => {
    const { dir, env } = ambiente({ RICKOS_TAREFAS_TIMEOUT: '0.02' }) // 1,2 s
    const log = path.join(base, `c${n}.log`)
    const a = iniciar(env, ['--descricao', 'longa'], tarefa(log, 'A', 4000))
    await new Promise((r) => setTimeout(r, 600))
    const b = iniciar(env, [], tarefa(log, 'B', 10))
    const rb = await b.fim
    assert.equal(rb.codigo, 75)
    assert.match(rb.err, /desisti: sem vaga[\s\S]*longa/)
    await a.fim
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('vaga-')), [])
  })

  it('trava órfã (dono morto com SIGKILL) é retomada pela próxima', async () => {
    const { dir, env } = ambiente()
    const log = path.join(base, `d${n}.log`)
    const pidFilho = path.join(base, `d${n}.pid`)
    const a = iniciar(env, [], [process.execPath, '-e', `require('fs').writeFileSync(${JSON.stringify(pidFilho)},String(process.pid));setTimeout(()=>{},60000)`])
    for (let i = 0; i < 100 && !fs.existsSync(pidFilho); i++) await new Promise((r) => setTimeout(r, 50))
    a.p.kill('SIGKILL') // o embrulho morre sem liberar; o filho fica órfão
    await a.fim
    const b = iniciar(env, [], tarefa(log, 'B', 10))
    const rb = await b.fim
    assert.equal(rb.codigo, 0)
    assert.match(rb.err, /trava órfã retomada/)
    // o filho órfão da tarefa A: mata só o pid que ele mesmo gravou
    try {
      process.kill(Number(fs.readFileSync(pidFilho, 'utf8')), 'SIGTERM')
    } catch {
      /* já saiu */
    }
  })

  it('interrupção (SIGTERM no embrulho) chega ao comando e a vaga é liberada', async () => {
    const { dir, env } = ambiente()
    const log = path.join(base, `e${n}.log`)
    const a = iniciar(env, [], [process.execPath, '-e', `process.on('SIGTERM',()=>{require('fs').appendFileSync(${JSON.stringify(log)},'recebeu\\n');process.exit(0)});setInterval(()=>{},1000)`])
    for (let i = 0; i < 100 && !fs.existsSync(path.join(dir, 'vaga-0.lock')); i++) await new Promise((r) => setTimeout(r, 50))
    await new Promise((r) => setTimeout(r, 300))
    a.p.kill('SIGTERM')
    await a.fim
    assert.match(fs.readFileSync(log, 'utf8'), /recebeu/)
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.startsWith('vaga-')), [])
  })

  it('subprocesso de uma tarefa com vaga não pede outra (reentrância sem deadlock)', async () => {
    const { env } = ambiente()
    const log = path.join(base, `f${n}.log`)
    const interno = [process.execPath, '--import', 'tsx', PESADO, '--', ...tarefa(log, 'interna', 10)]
    const r = await iniciar(env, [], interno).fim
    assert.equal(r.codigo, 0)
    assert.match(fs.readFileSync(log, 'utf8'), /interna fim/)
  })

  it('pasta sem escrita: avisa e roda sem coordenação; com RICKOS_TAREFAS_ESTRITO=1, recusa', async () => {
    const ro = path.join(base, 'somente-leitura')
    fs.mkdirSync(ro)
    fs.chmodSync(ro, 0o500)
    try {
      const { env } = ambiente({ RICKOS_TAREFAS_DIR: path.join(ro, 'vagas') })
      const log = path.join(base, `g${n}.log`)
      const r = await iniciar(env, [], tarefa(log, 'A', 10)).fim
      assert.equal(r.codigo, 0)
      assert.match(r.err, /SEM coordenação/)
      const r2 = await iniciar({ ...env, RICKOS_TAREFAS_ESTRITO: '1' }, [], tarefa(log, 'B', 10)).fim
      assert.equal(r2.codigo, 1)
      assert.match(r2.err, /não rodo sem coordenação/)
    } finally {
      fs.chmodSync(ro, 0o700)
    }
  })

  it('pasta padrão: comum às worktrees (hash do .git comum), em /tmp, do usuário e com modo 700; link simbólico é recusado', async () => {
    const { pastaPadrao, exigirPastaPropria } = await import('../../scripts/tarefas/vagas')
    const antes = process.env.RICKOS_TAREFAS_DIR
    delete process.env.RICKOS_TAREFAS_DIR
    try {
      const p = pastaPadrao(ROOT)
      assert.match(p, process.platform === 'win32' ? /rickos-tarefas-/ : /^\/tmp\/rickos-tarefas-[^/]+\/[0-9a-f]{16}$/)
      assert.equal(pastaPadrao(path.join(ROOT, 'server')), p, 'mesmo repositório, mesmo lugar')
      // comando rodando noutra pasta (snapshot de verificação): RICKOS_TAREFAS_REPO aponta a origem → mesmas vagas
      process.env.RICKOS_TAREFAS_REPO = ROOT
      try {
        assert.equal(pastaPadrao(), p)
      } finally {
        delete process.env.RICKOS_TAREFAS_REPO
      }
      const { pastaDaFila } = await import('../../scripts/tarefas/vagas')
      assert.equal(pastaDaFila('integracao', ROOT), path.join(p, 'fila-integracao'), 'fila nomeada ao lado das vagas, separada delas')
    } finally {
      if (antes !== undefined) process.env.RICKOS_TAREFAS_DIR = antes
    }
    const alvo = path.join(base, 'alvo')
    fs.mkdirSync(alvo)
    const link = path.join(base, 'link-vagas')
    fs.symlinkSync(alvo, link)
    assert.throws(() => exigirPastaPropria(path.join(link, 'x')), /link simbólico|não é um diretório comum/)
    const ok = path.join(base, 'propria', 'x')
    exigirPastaPropria(ok)
    if (process.platform !== 'win32') assert.equal(fs.statSync(ok).mode & 0o777, 0o700)
  })

  it('as vagas nunca usam a trava do banco', () => {
    const src = fs.readFileSync(path.join(ROOT, 'scripts/tarefas/vagas.ts'), 'utf8')
    assert.doesNotMatch(src, /timetracker\.db|dataDir\(|caminhoDaTrava\(/)
  })
})
