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
import { spawn } from 'node:child_process'
import { FalhaDePrograma, ambienteMinimo, encerrarProgramasAtivos, executarPrograma, iniciarPrograma, programasAtivos } from '../processos'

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

// 6C.0 · subprocessos que sobrevivem ao processo principal. "Morto" = some (ESRCH) em até 5 s: o neto morto vira
// zumbi até o launchd/init coletá-lo, por isso a espera é por condição, não fixa.
describe('6C.0 · sobreviventes do grupo, cancelamento e encerramento', { skip: !POSIX }, () => {
  const bin = path.join(base, 'bin6c')
  fs.mkdirSync(bin, { recursive: true })
  const script = (nome: string, corpo: string): string => {
    const f = path.join(bin, nome)
    fs.writeFileSync(f, `#!/bin/sh\n${corpo}\n`, { mode: 0o755 })
    return f
  }
  const env = ambienteMinimo({ PATH: `${bin}:/usr/bin:/bin` })
  const vivo = (pid: number): boolean => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const morre = async (pid: number, ms = 5000): Promise<boolean> => {
    const ate = Date.now() + ms
    while (vivo(pid)) {
      if (Date.now() > ate) return false
      await new Promise((r) => setTimeout(r, 25))
    }
    return true
  }
  const lerPid = async (arq: string): Promise<number> => {
    const ate = Date.now() + 5000
    while (!fs.existsSync(arq) || !fs.readFileSync(arq, 'utf8').trim()) {
      if (Date.now() > ate) throw new Error(`sem pid em ${arq}`)
      await new Promise((r) => setTimeout(r, 20))
    }
    return Number(fs.readFileSync(arq, 'utf8'))
  }
  let n = 0
  const arqPid = (): string => path.join(base, `pid-${++n}`)

  it('executarPrograma: neto que fica com o stdout aberto não prende a chamada e morre quando o principal sai', async () => {
    const arq = arqPid()
    const s = script('deixa-neto', `sleep 30 & echo $! > ${JSON.stringify(arq)}; echo pronto; exit 0`)
    const t0 = Date.now()
    const { stdout } = await executarPrograma(s, [], { cwd: base, timeoutMs: 20_000, env })
    assert.equal(stdout.trim(), 'pronto')
    assert.ok(Date.now() - t0 < 10_000, 'não esperou o neto nem o timeout')
    assert.ok(await morre(await lerPid(arq)), 'o neto do grupo morreu')
    assert.equal(programasAtivos(), 0)
  })

  it('executarPrograma: código ≠ 0 preserva stdout, stderr e código separados', async () => {
    const s = script('falha-com-saida', 'echo "linha do stdout"; echo "linha do stderr" >&2; exit 3')
    await assert.rejects(executarPrograma(s, [], { cwd: base, timeoutMs: 10_000, env }), (e: unknown) => {
      assert.ok(e instanceof FalhaDePrograma)
      assert.equal(e.tipo, 'codigo')
      assert.equal(e.codigo, 3)
      assert.equal(e.stdout, 'linha do stdout\n')
      assert.equal(e.stderr, 'linha do stderr\n')
      return true
    })
  })

  it('iniciarPrograma: sobrevivente sem pipe (stdout em /dev/null) morre quando o principal sai; processo alheio fica', async () => {
    // processo alheio à execução, em grupo próprio: não pode ser atingido
    const alheio = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' })
    try {
      const arq = arqPid()
      const s = script('deixa-sobrevivente', `sleep 30 >/dev/null 2>&1 & echo $! > ${JSON.stringify(arq)}; exit 0`)
      const p = await iniciarPrograma(s, [], { cwd: base, env, stdin: 'ignore', timeoutMs: 20_000 })
      const fim = await p.terminou
      assert.equal(fim.codigo, 0)
      assert.equal(fim.sobreviventes, true, 'havia sobrevivente e ele foi morto')
      assert.ok(await morre(await lerPid(arq)))
      assert.ok(vivo(alheio.pid!), 'processo de outro grupo continua vivo')
    } finally {
      alheio.kill('SIGKILL')
    }
  })

  it('iniciarPrograma: sem sobrevivente, nada é sinalizado', async () => {
    const p = await iniciarPrograma(script('limpo', 'exit 0'), [], { cwd: base, env, stdin: 'ignore', timeoutMs: 10_000 })
    assert.equal((await p.terminou).sobreviventes, false)
  })

  it('iniciarPrograma: timeout, cancelamento e encerramento do servidor atingem principal e netos', async () => {
    const casos: { nome: string; agir: (p: Awaited<ReturnType<typeof iniciarPrograma>>) => Promise<void>; timeoutMs: number }[] = [
      { nome: 'timeout', timeoutMs: 1500, agir: async () => {} },
      { nome: 'cancelar', timeoutMs: 20_000, agir: async (p) => p.encerrar() },
      { nome: 'servidor', timeoutMs: 20_000, agir: async () => encerrarProgramasAtivos(500) }
    ]
    for (const c of casos) {
      const arq = arqPid()
      const s = script(`espera-${c.nome}`, `sleep 30 & echo $! > ${JSON.stringify(arq)}; wait`)
      const p = await iniciarPrograma(s, [], { cwd: base, env, stdin: 'ignore', timeoutMs: c.timeoutMs, gracaMs: 500 })
      const neto = await lerPid(arq)
      await c.agir(p)
      const fim = await p.terminou
      assert.ok(fim.sinal || fim.codigo !== 0, `${c.nome}: o principal foi encerrado`)
      if (c.nome === 'timeout') assert.equal(p.esgotou(), true)
      assert.ok(await morre(neto), `${c.nome}: o neto morreu`)
    }
    assert.equal(programasAtivos(), 0)
  })

  it('limitação documentada: processo que sai do grupo de propósito (setsid) não é alcançado', async () => {
    const fugitivoArq = arqPid()
    // o filho cria um neto com sessão e grupo próprios (detached = setsid), anota o pid dele e sai
    const js = `const c=require('child_process').spawn('sleep',['30'],{detached:true,stdio:'ignore'});require('fs').writeFileSync(${JSON.stringify(fugitivoArq)},String(c.pid));c.unref()`
    const s = script('foge', `${JSON.stringify(process.execPath)} -e ${JSON.stringify(js)}`)
    const p = await iniciarPrograma(s, [], { cwd: base, env, stdin: 'ignore', timeoutMs: 20_000 })
    await p.terminou
    const fugitivo = await lerPid(fugitivoArq)
    try {
      await new Promise((r) => setTimeout(r, 200))
      assert.ok(vivo(fugitivo), 'fora do grupo: continua vivo (limitação, ver processos.ts)')
    } finally {
      process.kill(fugitivo, 'SIGKILL') // é deste teste: foi criado acima
    }
  })
})

