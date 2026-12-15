import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { after, beforeEach, describe, it } from 'node:test'
import { registroValido } from '../../../shared/erros/registro'
import { aplicarRetencao, ATIVO, LIMITES_DE_DISCO, listarLotes, pastaDeErros } from '../armazenamento'
import { configurarRegistroDeErros, registrarErro, registrarFalhaDoFront } from '../registro'
import { registrarFalhaDeRpc, registrarFalhaOperacional } from '../classificar'

/**
 * Gravador dos erros em runtime (Fase 7.1): linhas válidas, limites, rotação/retenção, escrita concorrente de vários
 * processos, linha incompleta deixada por interrupção, falha do próprio gravador e confinamento (arquivos-canário).
 */
const RAIZ = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-erros-'))
let dados = ''
let pasta = ''
const ctx = { origem: 'backend' as const, modulo: 'tarefas', operacao: 'todos:list', categoria: 'excecao' }

function linhas(nome = ATIVO): unknown[] {
  const p = path.join(pasta, nome)
  if (!fs.existsSync(p)) return []
  return fs
    .readFileSync(p, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l)
      } catch {
        return null
      }
    })
}

beforeEach(() => {
  dados = fs.mkdtempSync(path.join(RAIZ, 'dados-'))
  configurarRegistroDeErros({ dataDir: () => dados, agora: null })
  pasta = pastaDeErros(dados)
})
after(() => {
  configurarRegistroDeErros({ dataDir: null, agora: null })
  fs.rmSync(RAIZ, { recursive: true, force: true })
})

describe('erros · gravador', () => {
  it('grava uma linha válida, sem os segredos, com permissão só do usuário', () => {
    const chave = ['sk', 'teste', '0123456789abcdefghijklmnop'].join('-')
    registrarErro(ctx, Object.assign(new TypeError(`Cannot read properties of undefined (reading 'id') senha=${['hunter2', 'ficticia'].join('-')}`), { segredo: chave }))
    const [r] = linhas()
    assert.ok(registroValido(r))
    assert.equal(r.classe, 'TypeError')
    const bruto = fs.readFileSync(path.join(pasta, ATIVO), 'utf8')
    assert.ok(!bruto.includes('hunter2') && !bruto.includes('sk-teste'))
    if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(pasta, ATIVO)).mode & 0o077, 0)
  })

  it('limita 20 linhas por fingerprint a cada 10 min e conta as suprimidas na próxima janela', () => {
    let agora = Date.parse('2026-12-01T10:00:00Z')
    configurarRegistroDeErros({ agora: () => agora })
    for (let i = 0; i < 50; i++) registrarErro(ctx, new TypeError('x is not a function'))
    assert.equal(linhas().length, 20)
    agora += 11 * 60_000
    registrarErro(ctx, new TypeError('x is not a function'))
    const ultima = linhas().at(-1) as { suprimidas?: number }
    assert.equal(ultima.suprimidas, 30)
  })

  it('linha incompleta deixada por um processo interrompido não estraga a próxima', () => {
    fs.writeFileSync(path.join(pasta, ATIVO), `{"v":1,"em":"${new Date().toISOString()}","orig`)
    configurarRegistroDeErros({})
    registrarErro(ctx, new RangeError('Invalid array length'))
    const ls = linhas()
    assert.equal(ls.length, 2)
    assert.equal(ls[0], null)
    assert.ok(registroValido(ls[1]))
  })

  it('falha do próprio gravador não lança, não reentra e avisa no máximo uma vez', () => {
    const arquivo = path.join(RAIZ, 'nao-e-pasta')
    fs.writeFileSync(arquivo, 'x')
    configurarRegistroDeErros({ dataDir: () => arquivo })
    const original = console.error
    let avisos = 0
    console.error = () => {
      avisos++
    }
    try {
      for (let i = 0; i < 5; i++) assert.doesNotThrow(() => registrarErro(ctx, new TypeError(`falha ${i}`)))
    } finally {
      console.error = original
    }
    assert.ok(avisos <= 1)
    // erro cujo getter registra outro erro: a chamada aninhada é ignorada (sem laço)
    configurarRegistroDeErros({ dataDir: () => dados })
    const e = new TypeError('externo')
    let aninhadas = 0
    Object.defineProperty(e, 'stack', {
      get() {
        aninhadas++
        registrarErro(ctx, new TypeError('aninhado'))
        return 'TypeError: externo\n    at f (server/x.ts:1:1)'
      }
    })
    registrarErro(ctx, e)
    assert.equal(aninhadas, 1)
    assert.equal(linhas().length, 1)
  })

  it('falha do front: formato fechado, mensagem e pilha reduzidas no servidor, total limitado', () => {
    registrarFalhaDoFront({ operacao: 'segundo-plano', pagina: 'todo', classe: 'TypeError', mensagem: 'falhou para fulano.ficticio@example.com', pilha: 'TypeError: x\n    at f (http://127.0.0.1:4318/assets/index-abc12345.js:1:10)' })
    registrarFalhaDoFront({ operacao: 'erro-global', pagina: '../../etc', classe: '<script>', mensagem: 'x', pilha: '' })
    const [a, b] = linhas() as Array<{ modulo: string; classe: string; mensagem: string; pilha: string[]; origem: string }>
    assert.equal(a.origem, 'frontend')
    assert.equal(a.mensagem, 'falhou para <email>')
    assert.deepEqual(a.pilha, ['f @ assets/index-abc12345.js:1:10'])
    assert.equal(b.modulo, 'desconhecida')
    assert.equal(b.classe, 'Error')
    for (let i = 0; i < 100; i++) registrarFalhaDoFront({ operacao: 'erro-global', classe: 'Error', mensagem: `m${i}`, pilha: `Error\n    at f${i} (src/a.ts:1:1)` })
    assert.ok(linhas().length <= 60)
  })

  it('escrita concorrente de vários processos: nenhuma linha misturada ou perdida', async () => {
    const script = path.join(RAIZ, `filho-${process.pid}.ts`)
    const modulo = path.resolve(import.meta.dirname, '..', 'registro.ts')
    fs.writeFileSync(
      script,
      `import { configurarRegistroDeErros, registrarErro } from ${JSON.stringify(modulo)}\n` +
        `configurarRegistroDeErros({ dataDir: () => ${JSON.stringify(dados)} })\n` +
        `for (let i = 0; i < 150; i++) registrarErro({ origem: 'job', modulo: 'teste', operacao: 'op' + process.argv[2] + '-' + i, categoria: 'falha-de-job' }, new TypeError('falha ' + 'x'.repeat(500)))\n`
    )
    const filhos = [1, 2, 3, 4].map(
      (n) =>
        new Promise<number>((resolve) => {
          const p = spawn(process.execPath, ['--import', 'tsx', script, String(n)], { stdio: 'ignore', env: { ...process.env } })
          p.on('exit', (c) => resolve(c ?? 1))
        })
    )
    assert.deepEqual(await Promise.all(filhos), [0, 0, 0, 0])
    const ls = linhas()
    assert.equal(ls.length, 600)
    assert.ok(ls.every(registroValido))
  })
})

describe('erros · rotação, retenção e confinamento', () => {
  const VELHO = Date.now() - LIMITES_DE_DISCO.retencaoMs - 86_400_000

  it('ativo grande ou velho vira lote; lotes velhos e excedentes somem; o ativo nunca é apagado', () => {
    registrarErro(ctx, new TypeError('a'))
    fs.truncateSync(path.join(pasta, ATIVO), LIMITES_DE_DISCO.arquivoBytes)
    const r1 = aplicarRetencao(pasta)
    assert.ok(r1.fechado)
    assert.equal(fs.existsSync(path.join(pasta, ATIVO)), false)
    // velho: some mesmo sem análise
    const velho = 'lote-20260101T000000Z-1-aaaaaa.jsonl'
    fs.writeFileSync(path.join(pasta, velho), '{}\n')
    fs.utimesSync(path.join(pasta, velho), VELHO / 1000, VELHO / 1000)
    // total acima de 50 MB: os mais antigos saem
    const grandes = ['lote-20261201T000000Z-1-bbbbbb.jsonl', 'lote-20261202T000000Z-1-cccccc.jsonl', 'lote-20261203T000000Z-1-dddddd.jsonl']
    for (const g of grandes) {
      fs.writeFileSync(path.join(pasta, g), '')
      fs.truncateSync(path.join(pasta, g), 20 * 1024 * 1024)
    }
    registrarErro(ctx, new TypeError('ativo novo'))
    const r2 = aplicarRetencao(pasta)
    assert.ok(r2.apagados.includes(velho))
    const restantes = listarLotes(pasta).map((l) => l.nome)
    assert.ok(!restantes.includes(grandes[0]) && restantes.includes(grandes[2]))
    const total = listarLotes(pasta).reduce((s, l) => s + l.bytes, 0) + fs.statSync(path.join(pasta, ATIVO)).size
    assert.ok(total <= LIMITES_DE_DISCO.totalBytes)
    assert.ok(fs.existsSync(path.join(pasta, ATIVO)))
  })

  it('arquivos-canário: nada fora dos formatos da pasta é apagado, symlink nunca é seguido', () => {
    const fora = fs.mkdtempSync(path.join(RAIZ, 'fora-'))
    const alvoFora = path.join(fora, 'importante.jsonl')
    fs.writeFileSync(alvoFora, 'dado fora da pasta\n')
    const canarios = ['timetracker.db', 'notas.txt', 'lote-malformado.jsonl', 'lote-20260101T000000Z-1-aaaaaa.jsonl.bak']
    for (const c of canarios) fs.writeFileSync(path.join(pasta, c), 'canario')
    fs.writeFileSync(path.join(dados, 'logs', 'passagens.log'), 'vizinho')
    const link = 'lote-20260101T000000Z-1-eeeeee.jsonl'
    fs.symlinkSync(alvoFora, path.join(pasta, link))
    const hard = 'lote-20260101T000000Z-1-ffffff.jsonl'
    fs.linkSync(alvoFora, path.join(pasta, hard))
    for (const c of [...canarios, hard]) fs.utimesSync(path.join(pasta, c), VELHO / 1000, VELHO / 1000)
    aplicarRetencao(pasta, Date.now() + 365 * 86_400_000)
    for (const c of canarios) assert.ok(fs.existsSync(path.join(pasta, c)), c)
    assert.ok(fs.lstatSync(path.join(pasta, link)).isSymbolicLink())
    assert.ok(fs.existsSync(path.join(pasta, hard)))
    assert.equal(fs.readFileSync(alvoFora, 'utf8'), 'dado fora da pasta\n')
    assert.ok(fs.existsSync(path.join(dados, 'logs', 'passagens.log')))
  })
})

describe('erros · o que vira registro', () => {
  it('cancelamento, rede, recusa de contrato e Error simples de RPC não são bugs', () => {
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' })
    const rede = new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo'), { code: 'ENOTFOUND' }) })
    class ErroDeContrato extends Error {}
    assert.equal(registrarFalhaOperacional(abort), false)
    assert.equal(registrarFalhaOperacional(rede), false)
    assert.equal(registrarFalhaDeRpc(new ErroDeContrato('arg')), false)
    assert.equal(registrarFalhaDeRpc(new Error('Título obrigatório')), false)
    assert.equal(registrarFalhaDeRpc(new TypeError('x is not a function')), true)
    assert.equal(registrarFalhaDeRpc(Object.assign(new Error('database is locked'), { code: 'SQLITE_BUSY' })), true)
    assert.equal(registrarFalhaOperacional(new Error('Pluggy respondeu 500')), true)
  })
})
