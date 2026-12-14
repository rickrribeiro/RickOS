// Plataforma: leitura/escrita confinada a uma raiz (arquivosSeguros.ts) e execução de programas sem shell
// (processos.ts). Testes negativos: a recusa vem ANTES de qualquer efeito (nada lido, escrito ou executado fora).
// Tudo em pasta temporária, com programas sintéticos (scripts /bin/sh); nenhum arquivo real.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { CaminhoRecusado, absoluto, contidoEm, escreverArquivoContido, lerArquivoContido, lerPontasDoArquivoContido } from '../arquivosSeguros'
import { FalhaDePrograma, ambienteMinimo, executarPrograma, programasAtivos } from '../processos'

const POSIX = process.platform !== 'win32'
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-arquivos-')))
const raiz = path.join(base, 'raiz')
const fora = path.join(base, 'fora')
fs.mkdirSync(path.join(raiz, 'sub'), { recursive: true })
fs.mkdirSync(fora, { recursive: true })
const SEGREDO = 'SEGREDO-SINTETICO-QUE-NAO-PODE-SER-LIDO'
fs.writeFileSync(path.join(fora, 'segredo.txt'), SEGREDO)
fs.writeFileSync(path.join(raiz, 'ok.txt'), 'conteúdo permitido')

const motivo = (fn: () => unknown): string => {
  try {
    fn()
  } catch (e) {
    assert.ok(e instanceof CaminhoRecusado, `esperava CaminhoRecusado, veio ${String(e)}`)
    return e.motivo
  }
  assert.fail('não recusou')
}

describe('arquivos confinados a uma raiz', () => {
  it('contenção por caminho, não por prefixo de texto', () => {
    assert.equal(contidoEm('/a/proj', '/a/proj'), true)
    assert.equal(contidoEm('/a/proj', '/a/proj/x/y'), true)
    assert.equal(contidoEm('/a/proj', '/a/proj-outro'), false, 'irmão com o mesmo prefixo')
    assert.equal(contidoEm('/a/proj', '/a'), false)
    assert.equal(contidoEm('/a/proj', '/a/proj/..x'), true, "'..x' é um nome, não sobe")
    assert.equal(motivo(() => absoluto('relativo/x')), 'relativo')
    assert.equal(motivo(() => absoluto('/a\0b')), 'caractere nulo')
  })

  it('lê o que está dentro; recusa traversal, symlink no fim, pasta-symlink que sai da raiz', () => {
    assert.equal(lerArquivoContido(raiz, path.join(raiz, 'ok.txt'), 1024), 'conteúdo permitido')
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'sub', '..', '..', 'fora', 'segredo.txt'), 1024)), 'fora da raiz autorizada')
    if (!POSIX) return
    fs.symlinkSync(path.join(fora, 'segredo.txt'), path.join(raiz, 'link.txt'))
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'link.txt'), 1024)), 'link simbólico')
    fs.symlinkSync(fora, path.join(raiz, 'pasta-link'))
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'pasta-link', 'segredo.txt'), 1024)), 'fora da raiz autorizada')
  })

  it('arquivos especiais e truques no descritor: FIFO (sem travar), pasta, hardlink, tamanho', { skip: !POSIX }, () => {
    execFileSync('mkfifo', [path.join(raiz, 'fifo')])
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'fifo'), 1024)), 'não é arquivo regular')
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'sub'), 1024)), 'não é arquivo regular')
    fs.linkSync(path.join(fora, 'segredo.txt'), path.join(raiz, 'hardlink.txt'))
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'hardlink.txt'), 1024)), 'arquivo com mais de um link')
    fs.unlinkSync(path.join(raiz, 'hardlink.txt'))
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'ok.txt'), 3)), 'grande demais')
    assert.equal(motivo(() => lerArquivoContido(raiz, path.join(raiz, 'nao-existe.txt'), 1024)), 'inexistente')
  })

  it('pontas de um arquivo grande pelo mesmo descritor', () => {
    const f = path.join(raiz, 'grande.txt')
    fs.writeFileSync(f, 'A'.repeat(1000) + 'MEIO' + 'Z'.repeat(1000))
    const p = lerPontasDoArquivoContido(raiz, f, 10, 10, 1_000_000)
    assert.deepEqual(p, { cabeca: 'A'.repeat(10), cauda: 'Z'.repeat(10), inteiro: false })
    assert.equal(lerPontasDoArquivoContido(raiz, path.join(raiz, 'ok.txt'), 1000, 1000, 1000).inteiro, true)
  })

  it('escrita: não segue symlink (o alvo fora fica intacto); "so-novo" não sobrescreve; "nunca" exige o arquivo', { skip: !POSIX }, () => {
    assert.equal(motivo(() => escreverArquivoContido(raiz, path.join(raiz, 'link.txt'), 'sobrescrito', 'nunca')), 'link simbólico')
    assert.equal(fs.readFileSync(path.join(fora, 'segredo.txt'), 'utf8'), SEGREDO)
    assert.equal(motivo(() => escreverArquivoContido(raiz, path.join(raiz, 'ok.txt'), 'x', 'so-novo')), 'já existe')
    assert.equal(motivo(() => escreverArquivoContido(raiz, path.join(raiz, 'novo.txt'), 'x', 'nunca')), 'inexistente')
    assert.equal(motivo(() => escreverArquivoContido(raiz, path.join(fora, 'novo.txt'), 'x', 'so-novo')), 'fora da raiz autorizada')
    assert.equal(fs.existsSync(path.join(fora, 'novo.txt')), false)
    escreverArquivoContido(raiz, path.join(raiz, 'ok.txt'), 'novo conteúdo', 'nunca')
    assert.equal(fs.readFileSync(path.join(raiz, 'ok.txt'), 'utf8'), 'novo conteúdo')
  })
})

describe('programas sem shell', { skip: !POSIX }, () => {
  const bin = path.join(base, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  const script = (nome: string, corpo: string): string => {
    const f = path.join(bin, nome)
    fs.writeFileSync(f, `#!/bin/sh\n${corpo}\n`, { mode: 0o755 })
    return f
  }
  const eco = script('eco', 'for a in "$@"; do printf "%s\\n" "$a"; done; env')
  const env = ambienteMinimo({ PATH: `${bin}:/usr/bin:/bin` })

  it('argumentos chegam literais: nada de expansão, ; ou $(...)', async () => {
    const marca = path.join(base, 'injetado')
    const { stdout } = await executarPrograma(eco, [`$(touch ${marca})`, `; touch ${marca}`, '*'], { cwd: base, timeoutMs: 10_000, env })
    assert.ok(stdout.includes(`$(touch ${marca})`))
    assert.ok(stdout.split('\n').includes('*'))
    assert.equal(fs.existsSync(marca), false)
  })

  it('ambiente mínimo: credencial do processo não é herdada sem pedir pelo nome', async () => {
    process.env.SEGREDO_FALSO_DO_TESTE = 'nao-pode-vazar'
    try {
      const { stdout } = await executarPrograma(eco, [], { cwd: base, timeoutMs: 10_000, env: ambienteMinimo({ PATH: '/usr/bin:/bin' }) })
      assert.ok(!stdout.includes('nao-pode-vazar'))
      const com = await executarPrograma(eco, [], { cwd: base, timeoutMs: 10_000, env: ambienteMinimo({ PATH: '/usr/bin:/bin' }, ['SEGREDO_FALSO_DO_TESTE']) })
      assert.ok(com.stdout.includes('nao-pode-vazar'))
    } finally {
      delete process.env.SEGREDO_FALSO_DO_TESTE
    }
  })

  it('timeout mata o grupo inteiro (neto incluído)', async () => {
    const pidArq = path.join(base, 'neto.pid')
    // 3 s de folga: com a suíte inteira em paralelo, 500 ms não bastavam para o filho chegar a criar o neto
    const lento = script('lento', `sleep 30 & echo $! > ${JSON.stringify(pidArq)}; wait`)
    await assert.rejects(executarPrograma(lento, [], { cwd: base, timeoutMs: 3000, env }), (e: unknown) => e instanceof FalhaDePrograma && e.tipo === 'timeout')
    const neto = Number(fs.readFileSync(pidArq, 'utf8'))
    assert.ok(neto > 0)
    await new Promise((r) => setTimeout(r, 200))
    assert.throws(() => process.kill(neto, 0), /ESRCH/, 'o neto morreu junto')
    assert.equal(programasAtivos(), 0)
  })

  it('programa inexistente, timeout ausente e saída grande são recusados', async () => {
    await assert.rejects(executarPrograma('programa-que-nao-existe-rickos', [], { cwd: base, timeoutMs: 5000, env }), (e: unknown) => e instanceof FalhaDePrograma && e.tipo === 'nao-encontrado')
    await assert.rejects(executarPrograma(eco, [], { cwd: base, timeoutMs: 0, env }), /timeout obrigatório/)
    const tagarela = script('tagarela', 'yes rickos')
    await assert.rejects(executarPrograma(tagarela, [], { cwd: base, timeoutMs: 10_000, env, maxSaida: 64 * 1024 }), (e: unknown) => e instanceof FalhaDePrograma && e.tipo === 'saida-grande')
  })
})
