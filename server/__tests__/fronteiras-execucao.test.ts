// Fase 6B.0 · fronteiras de execução de agentes, contra um servidor REAL e isolado: pasta de dados, HOME e PATH
// temporários, `claude` e `codex` FALSOS (registram argumentos e variáveis, respondem como o CLI), um SHELL falso
// que denuncia qualquer uso. Nada de CLI real, rede ou dado real. "Remoto" = cabeçalho de proxy (o servidor trata
// como cliente de fora, igual a um celular), mesmo com credencial válida.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

const RAIZ = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-execucao-')))
const HOME = path.join(RAIZ, 'home')
const BIN = path.join(RAIZ, 'bin')
const LOG = path.join(HOME, 'cli-falso.log')
const SHELL_LOG = path.join(RAIZ, 'shell-usado.log')
fs.mkdirSync(BIN, { recursive: true })
fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true })
fs.mkdirSync(path.join(HOME, '.claude-conta-b'), { recursive: true })
process.env.HOME = HOME
process.env.RICKOS_DATA_DIR = path.join(RAIZ, 'dados')
process.env.PATH = `${BIN}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`
process.env.SHELL = path.join(BIN, 'shell-falso')
// variáveis que NÃO podem chegar ao agente, e uma de autenticação do fornecedor que pode
process.env.GITHUB_TOKEN = 'token-sintetico-que-nao-pode-vazar'
process.env.RICKOS_SEGREDO_FALSO = 'segredo-sintetico'
process.env.ANTHROPIC_API_KEY = 'chave-sintetica-do-fornecedor'
for (const k of ['RICKOS_TOKEN', 'RICKOS_ALLOWED_ORIGINS', 'RICKOS_ALLOWED_HOSTS', 'RICKOS_DEV_WEB']) delete process.env[k]

const escreverExecutavel = (f: string, c: string): void => {
  fs.writeFileSync(f, c, { mode: 0o755 })
  fs.chmodSync(f, 0o755)
}
// shell falso: se alguém usar `$SHELL -ilc`, fica registrado (o teste exige que nunca aconteça)
escreverExecutavel(process.env.SHELL, `#!/bin/sh\necho "$@" >> ${JSON.stringify(SHELL_LOG)}\nexit 127\n`)
/** CLI falso (Claude e Codex): registra argv, cwd e as variáveis; responde no formato pedido. */
const CLI = `#!${process.execPath}
const fs = require('fs'), path = require('path')
const args = process.argv.slice(2)
const nome = path.basename(process.argv[1])
fs.appendFileSync(path.join(process.env.HOME, 'cli-falso.log'), JSON.stringify({ nome, args, cwd: process.cwd(), env: process.env }) + '\\n')
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n')
if (nome.startsWith('codex')) {
  if (args[0] === '--version') { console.log('codex-falso 0.0.0'); process.exit(0) }
  let entrada = ''
  process.stdin.on('data', (d) => (entrada += d))
  process.stdin.on('end', () => {
    out({ type: 'thread.started', thread_id: 'th-1' })
    out({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'resposta-codex-falsa' } })
    out({ type: 'turn.completed', usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1, reasoning_output_tokens: 0 } })
  })
} else if (args.includes('--input-format')) {
  let buf = ''
  process.stdin.on('data', (d) => {
    buf += d
    if (!buf.includes('\\n')) return
    buf = ''
    out({ type: 'system', subtype: 'init', session_id: '11111111-2222-4333-8444-555555555555', model: 'falso' })
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'resposta-claude-falsa' }] } })
    out({ type: 'result', subtype: 'success', result: 'resposta-claude-falsa', session_id: '11111111-2222-4333-8444-555555555555', usage: { input_tokens: 1, output_tokens: 1 } })
  })
  process.stdin.on('end', () => process.exit(0))
} else if (args.includes('json')) {
  out({ type: 'result', result: 'resposta-claude-falsa', usage: { input_tokens: 1, output_tokens: 1 } })
} else if (args.includes('/usage')) {
  if (fs.existsSync(path.join(process.env.HOME, 'usage-codigo'))) { console.log('Current session: 7% used'); console.error('aviso-do-cli'); process.exit(2) }
  console.log('Current session: 1% used')
} else if (process.env.CLI_FALSO_DORME) {
  setTimeout(() => {}, 60000)
}
`
for (const n of ['claude', 'codex']) escreverExecutavel(path.join(BIN, n), CLI)

const PORTA_P = new Promise<number>((res) => {
  const s = net.createServer().listen(0, '127.0.0.1', () => {
    const p = (s.address() as net.AddressInfo).port
    s.close(() => res(p))
  })
})

/* eslint-disable @typescript-eslint/consistent-type-imports */
let srv: import('../index').StartedServer
let porta = 0
let cli: typeof import('../ia/cliDoAgente')
let conf: typeof import('../confirmacaoLocal')
let cfg: typeof import('../configuracoes')

const REMOTO = { 'x-forwarded-for': '203.0.113.9' }
function rpc(canal: string, args: unknown[], extra: Record<string, string> = {}): Promise<{ status: number; corpo: { ok: boolean; result?: unknown; error?: string } }> {
  return new Promise((res, rej) => {
    const r = http.request(
      { host: '127.0.0.1', port: porta, method: 'POST', path: `/api/rpc/${canal}`, headers: { host: `127.0.0.1:${porta}`, 'content-type': 'application/json', authorization: `Bearer ${srv.chave}`, ...extra } },
      (resp) => {
        let b = ''
        resp.on('data', (c: Buffer) => (b += c.toString()))
        resp.on('end', () => res({ status: resp.statusCode ?? 0, corpo: JSON.parse(b || '{}') }))
      }
    )
    r.on('error', rej)
    r.end(JSON.stringify({ args }))
  })
}
const chamadasDoCli = (): { nome: string; args: string[]; cwd: string; env: Record<string, string> }[] =>
  fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
const limparLog = (): void => fs.rmSync(LOG, { force: true })
const esperar = async (f: () => boolean | Promise<boolean>, ms = 8000): Promise<void> => {
  const ate = Date.now() + ms
  while (!(await f())) {
    if (Date.now() > ate) throw new Error('tempo esgotado esperando condição')
    await new Promise((r) => setTimeout(r, 50))
  }
}

before(async () => {
  porta = await PORTA_P
  const { startServer } = await import('../index')
  srv = await startServer({ port: porta, host: '127.0.0.1', token: '', staticDir: null }, { semAgendador: true })
  cli = await import('../ia/cliDoAgente')
  conf = await import('../confirmacaoLocal')
  cfg = await import('../configuracoes')
})
after(async () => {
  await srv?.close()
  assert.equal(fs.existsSync(SHELL_LOG), false, `nenhum caminho usou o shell interativo: ${fs.existsSync(SHELL_LOG) ? fs.readFileSync(SHELL_LOG, 'utf8') : ''}`)
})

describe('6B.0 · programas dos agentes sem shell e com ambiente mínimo', () => {
  it('nome simples acha o executável no PATH; claude-<conta> vira claude + CLAUDE_CONFIG_DIR da pasta da conta; desconhecido é recusado', async () => {
    assert.equal((await cli.resolverCli('claude', 'claude')).programa, path.join(BIN, 'claude'))
    await assert.rejects(cli.resolverCli('claude', 'claude-conta-b'), /não foi confirmado/, 'valor diferente do padrão exige confirmação local')
    await conf.confirmarLocal('comando-de-agente', 'claude-conta-b')
    const conta = await cli.resolverCli('claude', 'claude-conta-b')
    assert.equal(conta.programa, path.join(BIN, 'claude'))
    assert.equal(conta.env.CLAUDE_CONFIG_DIR, path.join(HOME, '.claude-conta-b'))
    await conf.confirmarLocal('comando-de-agente', 'claude-inexistente')
    await assert.rejects(cli.resolverCli('claude', 'claude-inexistente'), /não encontrado/)
    await conf.confirmarLocal('comando-de-agente', 'claude; rm -rf x')
    await assert.rejects(cli.resolverCli('claude', 'claude; rm -rf x'), /recusado/)
  })

  it('caminho absoluto: executável do usuário fora da pasta de dados; gravável por outros ou dentro dos dados é recusado', async () => {
    const proprio = path.join(RAIZ, 'meu-claude')
    escreverExecutavel(proprio, CLI)
    await conf.confirmarLocal('comando-de-agente', proprio)
    assert.equal((await cli.resolverCli('claude', proprio)).programa, proprio)
    const aberto = path.join(RAIZ, 'claude-aberto')
    escreverExecutavel(aberto, CLI)
    fs.chmodSync(aberto, 0o777)
    await conf.confirmarLocal('comando-de-agente', aberto)
    await assert.rejects(cli.resolverCli('claude', aberto), /recusado/)
    const nosDados = path.join(process.env.RICKOS_DATA_DIR!, 'claude-nos-dados')
    escreverExecutavel(nosDados, CLI)
    await conf.confirmarLocal('comando-de-agente', nosDados)
    await assert.rejects(cli.resolverCli('claude', nosDados), /recusado/)
  })

  it('pasta de configuração do Claude: só ~/.claude ou ~/.claude-<nome> existentes', () => {
    assert.equal(cli.pastaDeConfigDoClaude('~/.claude-conta-b'), path.join(HOME, '.claude-conta-b'))
    assert.equal(cli.pastaDeConfigDoClaude(null), null)
    fs.mkdirSync(path.join(RAIZ, '.claude-fora'), { recursive: true })
    for (const ruim of [path.join(RAIZ, '.claude-fora'), path.join(HOME, 'outra'), path.join(HOME, '.claude-nao-existe'), '/etc']) assert.throws(() => cli.pastaDeConfigDoClaude(ruim), /recusada/, ruim)
  })

  it('runClaude: argumentos estruturados, ambiente sem segredos alheios, conta pela variável; o shell nunca é chamado', async () => {
    limparLog()
    const { runClaude } = await import('../services/claude')
    const out = await runClaude('pergunta "com aspas" e $(subshell)', 'claude-conta-b', { timeoutMs: 10_000 })
    assert.equal(out, 'resposta-claude-falsa')
    const [c] = chamadasDoCli()
    assert.equal(c.args.at(-1), 'pergunta "com aspas" e $(subshell)', 'prompt chega literal, como argumento')
    assert.equal(c.env.CLAUDE_CONFIG_DIR, path.join(HOME, '.claude-conta-b'))
    assert.equal(c.env.ANTHROPIC_API_KEY, 'chave-sintetica-do-fornecedor')
    assert.equal(c.env.GITHUB_TOKEN, undefined)
    assert.equal(c.env.RICKOS_SEGREDO_FALSO, undefined)
    assert.equal(c.env.RICKOS_DATA_DIR, undefined)
    assert.equal(c.env.RICKOS_CLAUDE_RUN, '1')
  })

  it('Codex (gateway): sem shell, ambiente do Codex, resposta do JSONL', async () => {
    limparLog()
    const { motorCodex } = await import('../ia/motores/codex')
    const r = await motorCodex.executar({ prompt: 'oi', timeoutMs: 10_000 } as never)
    assert.equal(r, 'resposta-codex-falsa')
    const [c] = chamadasDoCli()
    assert.equal(c.nome, 'codex')
    assert.equal(c.env.GITHUB_TOKEN, undefined)
    assert.equal(c.env.ANTHROPIC_API_KEY, undefined, 'credencial de outro fornecedor não vai')
  })

  it('agente agendado: o limite passa pelo gateway até o CLI; ao esgotar, o grupo (neto incluído) morre e o estado vira falha', async () => {
    const { executorPadrao, rodarAgendados } = await import('../automacoes/agendados')
    const repo = await import('../automacoes/repo')
    const pidArq = path.join(RAIZ, 'neto-agendado.pid')
    const cli = path.join(BIN, 'claude-agendado-preso')
    escreverExecutavel(cli, `#!/bin/sh\nsleep 30 &\necho $! > ${JSON.stringify(pidArq)}\nwait\n`)
    await conf.confirmarLocal('comando-de-agente', 'claude-agendado-preso')
    const job = await repo.createScheduledJob('Agendado preso (sintético)', 'p', 0)
    const inicio = Date.now()
    // o executor padrão de verdade (gateway → motor Claude → iniciarPrograma), com o limite curto no lugar dos 30 min
    await rodarAgendados({ branches: async () => [], comandoDoClaude: async () => 'claude-agendado-preso' }, (prompt, comando) => executorPadrao(prompt, comando, 1500), new Date(2026, 6, 1, 10, 0))
    assert.ok(Date.now() - inicio < 15_000, 'terminou pelo limite, não pelo sleep 30 do CLI')
    const neto = Number(fs.readFileSync(pidArq, 'utf8'))
    assert.ok(neto > 0)
    await esperar(() => {
      try {
        process.kill(neto, 0)
        return false
      } catch {
        return true
      }
    }, 3000)
    const j = (await repo.getScheduledJobs()).find((x) => x.id === job.id)!
    assert.equal(j.estado, 'falha')
    assert.match(j.ultimoErro ?? '', /^tempo esgotado/)
    await repo.deleteScheduledJob(job.id)
  })

  it('timeout e cancelamento encerram o grupo do agente; desligamento encerra quem sobrou', async () => {
    const { runClaude } = await import('../services/claude')
    process.env.CLI_FALSO_DORME = '1'
    const dorminhoco = path.join(BIN, 'claude-dorme')
    escreverExecutavel(dorminhoco, `#!/bin/sh\nsleep 30 &\necho $! > ${JSON.stringify(path.join(RAIZ, 'neto.pid'))}\nwait\n`)
    await conf.confirmarLocal('comando-de-agente', 'claude-dorme')
    await assert.rejects(runClaude('x', 'claude-dorme', { timeoutMs: 1500 }), /Tempo esgotado|tempo esgotado|esgotado/i)
    const neto = Number(fs.readFileSync(path.join(RAIZ, 'neto.pid'), 'utf8'))
    await esperar(() => {
      try {
        process.kill(neto, 0)
        return false
      } catch {
        return true
      }
    }, 3000)
    let matar: (() => void) | null = null
    const p = runClaude('x', 'claude-dorme', { timeoutMs: 0, registerChild: (k) => (matar = k) })
    await esperar(() => !!matar)
    matar!()
    await assert.rejects(p)
    const { iniciarPrograma, encerrarProgramasAtivos, programasAtivos } = await import('../processos')
    await iniciarPrograma(dorminhoco, [], { env: { PATH: process.env.PATH! }, stdin: 'ignore', timeoutMs: 0 })
    assert.ok(programasAtivos() >= 1)
    await encerrarProgramasAtivos(500)
    await esperar(() => programasAtivos() === 0, 3000)
    delete process.env.CLI_FALSO_DORME
  })

  it('delegações: tempo máximo configurável (padrão 120 min; 0 = sem limite, gravado neste computador)', async () => {
    const { tempoMaximoDaDelegacao } = await import('../services/delegation')
    assert.equal(await tempoMaximoDaDelegacao(), 120 * 60_000)
    await cfg.setSetting('projects_delegation_timeout_min', '15')
    assert.equal(await tempoMaximoDaDelegacao(), 15 * 60_000)
    // 6C.0: "sem limite" vale só gravado daqui (o legado sem confirmação está no bloco 6C.0 abaixo)
    assert.equal((await rpc('settings:set', ['projects_delegation_timeout_min', '0'])).status, 200)
    assert.equal(await tempoMaximoDaDelegacao(), 0)
    await cfg.setSetting('projects_delegation_timeout_min', 'lixo')
    assert.equal(await tempoMaximoDaDelegacao(), 120 * 60_000)
  })
})

describe('6C.0 · leitura de limites (/usage) com código de saída ≠ 0', () => {
  it('stdout, stderr e código chegam separados; o stdout não se perde', async () => {
    const { runUsage, parseUsageOutput } = await import('../aiconv/usageLimits')
    const marca = path.join(HOME, 'usage-codigo')
    fs.writeFileSync(marca, '1')
    try {
      const l = await runUsage(path.join(HOME, '.claude'))
      assert.equal(l.codigo, 2)
      assert.equal(l.stdout.trim(), 'Current session: 7% used')
      assert.equal(l.stderr.trim(), 'aviso-do-cli')
      assert.equal(parseUsageOutput(l.stdout)[0]?.percent, 7)
    } finally {
      fs.rmSync(marca, { force: true })
    }
    const ok = await runUsage(path.join(HOME, '.claude'))
    assert.deepEqual([ok.codigo, ok.stdout.trim()], [0, 'Current session: 1% used'])
  })
})

describe('6B.0 · configuração remota não prepara execução local', () => {
  it('sequência completa: remoto tenta gravar claude_command → 403; valor antigo gravado de fora é recusado na execução; gravado daqui é usado', async () => {
    const r = await rpc('settings:set', ['claude_command', 'claude-conta-b-remoto'], REMOTO)
    assert.equal(r.status, 403)
    assert.equal(await cfg.getSetting('claude_command'), null, 'nada gravado')
    // legado: o banco já tem um valor que nunca foi confirmado aqui (ex.: gravado de fora antes desta regra)
    escreverExecutavel(path.join(BIN, 'claude-legado'), CLI)
    await cfg.setSetting('claude_command', 'claude-legado')
    limparLog()
    const { runClaude } = await import('../services/claude')
    const { comandoGlobalDoClaude: comandoDoClaude } = await import('../ia/comando')
    await assert.rejects(runClaude('x', await comandoDoClaude()), /não foi confirmado/)
    assert.equal(chamadasDoCli().length, 0, 'o programa do valor legado nunca rodou')
    // deste computador: grava e confirma; a execução usa
    assert.equal((await rpc('settings:set', ['claude_command', 'claude-legado'])).status, 200)
    assert.equal(await runClaude('x', await comandoDoClaude()), 'resposta-claude-falsa')
    assert.equal(chamadasDoCli()[0].nome, 'claude-legado')
    // a lista de confirmações é interna: nem lida nem gravada por settings:*
    assert.equal((await rpc('settings:get', ['local_confirmado.comando-de-agente'])).corpo.result, null)
    assert.equal((await rpc('settings:set', ['local_confirmado.comando-de-agente', '[]'])).status, 500)
    const todas = (await rpc('settings:getAll', [])).corpo.result as Record<string, string>
    assert.ok(!Object.keys(todas).some((k) => k.startsWith('local_confirmado.')))
    await cfg.setSetting('claude_command', '')
  })

  it('codex_command, git_scan_roots, claude_allowed_tools e pasta de config: remoto → 403; antigos não confirmados não valem', async () => {
    for (const [k, v] of [['codex_command', '/tmp/x'], ['git_scan_roots', path.join(HOME, 'repos')], ['claude_allowed_tools', 'Bash'], ['flights_chrome_config_dir', '/tmp']]) {
      assert.equal((await rpc('settings:set', [k, v], REMOTO)).status, 403, k)
    }
    // configuração comum continua remota
    const comum = await rpc('settings:set', ['git_stale_days', '5'], REMOTO)
    assert.equal(comum.status, 200, comum.corpo.error)
    const repos = path.join(HOME, 'repos')
    fs.mkdirSync(repos, { recursive: true })
    const { getScanRoots } = await import('../services/gitscan')
    await cfg.setSetting('git_scan_roots', `${repos}\n${HOME}`)
    assert.deepEqual(await getScanRoots(), [], 'raízes antigas não confirmadas ficam de fora')
    const local = await rpc('settings:set', ['git_scan_roots', `${repos}\n${HOME}`])
    assert.equal(local.status, 200, local.corpo.error)
    assert.deepEqual(await getScanRoots(), [repos], 'confirmada e válida entra; a pasta pessoal continua recusada')
  })
})

describe('6C.0 · configurações e prompts remotos não preparam execução privilegiada', () => {
  it('settings:set não troca credenciais só do servidor (nem daqui, nem de fora): elas têm canal próprio', async () => {
    await cfg.setSetting('chats_agent_key', 'chave-sintetica-original')
    for (const k of ['chats_beeper_token', 'chats_agent_key', 'gemini_api_key']) {
      assert.equal((await rpc('settings:set', [k, 'trocada'], REMOTO)).status, 500, `${k} remoto`)
      assert.equal((await rpc('settings:set', [k, 'trocada'])).status, 500, `${k} local`)
    }
    assert.equal(await cfg.getSetting('chats_agent_key'), 'chave-sintetica-original')
    assert.equal(await cfg.getSetting('gemini_api_key'), null)
  })

  it('valor privilegiado: Chrome assistido ligado só daqui; ligado de fora (ou legado) conta como desligado', async () => {
    const { chromeAssistidoLigado } = await import('../flights/assisted')
    assert.equal((await rpc('settings:set', ['flights_chrome_assisted', '1'], REMOTO)).status, 403)
    assert.equal(await cfg.getSetting('flights_chrome_assisted'), null)
    assert.equal((await rpc('settings:set', ['flights_chrome_assisted', '0'], REMOTO)).status, 200, 'desligar continua remoto')
    await cfg.setSetting('flights_chrome_assisted', '1') // legado: gravado antes da regra, procedência desconhecida
    assert.equal(await chromeAssistidoLigado(cfg.getSetting), false)
    assert.equal((await rpc('settings:set', ['flights_chrome_assisted', '1'])).status, 200)
    assert.equal(await chromeAssistidoLigado(cfg.getSetting), true)
    await cfg.setSetting('flights_chrome_assisted', '0')
  })

  it('valor privilegiado: delegação sem limite (0) só daqui; minutos comuns continuam remotos; legado 0 usa o padrão', async () => {
    const { tempoMaximoDaDelegacao, TIMEOUT_PADRAO_DELEGACAO_MIN } = await import('../services/delegation')
    // a confirmação é do VALOR (hash de chave=valor): parte sem nenhuma, como um banco anterior à regra
    await cfg.setSetting('local_confirmado.valor-privilegiado', '[]')
    assert.equal((await rpc('settings:set', ['projects_delegation_timeout_min', '0'], REMOTO)).status, 403)
    assert.equal((await rpc('settings:set', ['projects_delegation_timeout_min', '30'], REMOTO)).status, 200)
    assert.equal(await tempoMaximoDaDelegacao(), 30 * 60_000)
    await cfg.setSetting('projects_delegation_timeout_min', '0')
    assert.equal(await tempoMaximoDaDelegacao(), TIMEOUT_PADRAO_DELEGACAO_MIN * 60_000, 'legado não confirmado')
    assert.equal((await rpc('settings:set', ['projects_delegation_timeout_min', '0'])).status, 200)
    assert.equal(await tempoMaximoDaDelegacao(), 0)
    await cfg.setSetting('projects_delegation_timeout_min', '')
  })

  it('prompt sobrescrito: gravar de fora → 403; legado não confirmado é ignorado e marcado; gravado daqui vale; voltar ao padrão é livre', async () => {
    const { montarChamada } = await import('../ia/gateway')
    const q = await import('../database/queries')
    const ID = 'inbox.ocr'
    const MARCA = 'PROMPT-SINTETICO-VINDO-DE-FORA {{arquivo}}'
    const r = await rpc('iaChamadas:salvarPrompt', [ID, MARCA, null], REMOTO)
    assert.equal(r.status, 403)
    assert.equal((await q.getAiChamada(ID))?.template ?? null, null, 'nada gravado')
    // legado: sobrescrita já no banco, gravada antes da regra
    await q.setAiChamadaPrompt(ID, MARCA, null)
    assert.ok(!(await montarChamada(ID, { arquivo: 'a.png' } as never)).prompt.includes('PROMPT-SINTETICO'), 'o agente recebe o padrão')
    const lista = (await rpc('iaChamadas:listar', [])).corpo.result as { id: string; promptConfirmado: boolean }[]
    assert.equal(lista.find((x) => x.id === ID)?.promptConfirmado, false)
    // daqui: grava, confirma e passa a valer
    const local = await rpc('iaChamadas:salvarPrompt', [ID, MARCA, null])
    assert.equal(local.status, 200, local.corpo.error)
    assert.equal((local.corpo.result as { promptConfirmado: boolean }).promptConfirmado, true)
    assert.ok((await montarChamada(ID, { arquivo: 'a.png' } as never)).prompt.includes('PROMPT-SINTETICO-VINDO-DE-FORA a.png'))
    // voltar ao padrão não prepara nada: vale de fora
    assert.equal((await rpc('iaChamadas:salvarPrompt', [ID, null, null], REMOTO)).status, 200)
    assert.equal((await q.getAiChamada(ID))?.template ?? null, null)
    assert.equal((await rpc('iaChamadas:reverterPrompt', [ID], REMOTO)).status, 200)
  })
})

describe('6B.0 · Prompt Runner (conv:*) com contrato e política por origem', () => {
  it('contrato: argumento fora do formato → 400; commit, descartar, PR, remover worktree e gravar skill → 403 de fora', async () => {
    assert.equal((await rpc('conv:importTerminal', ['nao-e-uuid'])).status, 400)
    assert.equal((await rpc('conv:respond', ['x', 'r', { kind: 'approvePlan', mode: 'bypassPermissions' }])).status, 400, 'aprovar plano nunca leva a bypass')
    for (const [canal, args] of [['conv:commit', ['x', 'm']], ['conv:discard', ['x', 'a']], ['conv:pr', ['x']], ['conv:removeWorktree', ['x']], ['claudeSkills:save', ['x', 'y']]] as const) {
      assert.equal((await rpc(canal, [...args], REMOTO)).status, 403, canal)
    }
    assert.equal((await rpc('conv:delete', ['x', true], REMOTO)).status, 403, 'apagar levando o worktree é só local')
  })

  it('de fora: não cria nem muda para bypassPermissions, não troca o comando; daqui pode', async () => {
    assert.equal((await rpc('conv:create', [{ title: 't', permissionMode: 'bypassPermissions' }], REMOTO)).status, 403)
    const c = (await rpc('conv:create', [{ title: 'sintética' }], REMOTO)).corpo.result as { id: string }
    assert.equal((await rpc('conv:update', [c.id, { permissionMode: 'bypassPermissions' }], REMOTO)).status, 403)
    assert.equal((await rpc('conv:update', [c.id, { claudeCommand: 'claude-conta-b' }], REMOTO)).status, 403)
    assert.equal((await rpc('conv:update', [c.id, { title: 'renomeada', permissionMode: 'acceptEdits' }], REMOTO)).status, 200)
    assert.equal((await rpc('conv:update', [c.id, { permissionMode: 'bypassPermissions' }])).status, 200)
  })

  it('conversa antiga em bypassPermissions: mensagem de fora não roda (a origem vai com a mensagem, também para a fila); daqui roda, sem shell', async () => {
    const c = (await rpc('conv:create', [{ title: 'bypass legado' }])).corpo.result as { id: string }
    assert.equal((await rpc('conv:update', [c.id, { permissionMode: 'bypassPermissions' }])).status, 200)
    limparLog()
    assert.equal((await rpc('conv:send', [c.id, 'faça algo'], REMOTO)).status, 200)
    const turnos = async (): Promise<{ status: string; error: string | null }[]> => ((await rpc('conv:get', [c.id])).corpo.result as { turns: { status: string; error: string | null }[] }).turns
    await esperar(async () => (await turnos()).some((t) => t.status !== 'running'))
    assert.match((await turnos())[0].error ?? '', /bypassPermissions/)
    assert.equal(chamadasDoCli().length, 0, 'o agente não rodou')
    assert.equal((await rpc('conv:send', [c.id, 'faça algo'])).status, 200)
    await esperar(async () => (await turnos()).length === 2 && (await turnos())[1].status !== 'running')
    const [chamada] = chamadasDoCli()
    assert.ok(chamada.args.includes('--permission-mode') && chamada.args.includes('bypassPermissions'))
    assert.equal(chamada.env.GITHUB_TOKEN, undefined)
  })

  it('importar sessão: pasta de configuração fora de ~/.claude* é recusada', async () => {
    const r = await rpc('conv:importTerminal', ['11111111-2222-4333-8444-555555555555', path.join(RAIZ, '.claude-fora')])
    assert.equal(r.status, 500)
    assert.match(r.corpo.error ?? '', /recusada/)
  })
})

describe('6B.0 · pasta e comando do projeto', () => {
  it('de fora não muda pasta nem comando (reenviar o mesmo valor pode); pasta só vira execução remota se confirmada aqui', async () => {
    const pasta = path.join(HOME, 'projetos', 'sintetico')
    fs.mkdirSync(pasta, { recursive: true })
    execFileSync('git', ['init', '-q'], { cwd: pasta })
    const criar = ['Projeto sintético', '', null, '#888888', null, pasta, 'ideia', null, null, null]
    assert.equal((await rpc('projects:create', criar, REMOTO)).status, 403)
    // legado: projeto com pasta gravada sem confirmação (antes da regra)
    const repo = await import('../projetos/repo')
    const p = await repo.createProject('Legado sintético', '', null, '#888888', null, pasta, 'ideia', null, null, null)
    const editar = [p.id, 'Legado renomeado', '', null, '#888888', 0, null, pasta, 'ideia', null, null, null]
    assert.equal((await rpc('projects:update', editar, REMOTO)).status, 200, 'mesmo valor de pasta: editar de fora funciona')
    assert.equal((await rpc('projects:update', [...editar.slice(0, 7), path.join(HOME, 'projetos'), ...editar.slice(8)], REMOTO)).status, 403)
    assert.equal((await rpc('projects:patch', [p.id, { claudeCommand: 'claude-conta-b' }], REMOTO)).status, 403)
    // execução pedida de fora numa pasta não confirmada: recusada antes de rodar
    const c = (await rpc('conv:create', [{ title: 'no projeto', projectId: p.id }], REMOTO)).corpo.result as { id: string }
    limparLog()
    await rpc('conv:send', [c.id, 'oi'], REMOTO)
    const turnos = async (): Promise<{ status: string; error: string | null }[]> => ((await rpc('conv:get', [c.id])).corpo.result as { turns: { status: string; error: string | null }[] }).turns
    await esperar(async () => (await turnos()).some((t) => t.status !== 'running'))
    assert.match((await turnos())[0].error ?? '', /não foi confirmada/)
    assert.equal(chamadasDoCli().length, 0)
    // salvar daqui confirma; agora a mesma conversa roda de fora
    assert.equal((await rpc('projects:update', editar)).status, 200)
    const c2 = (await rpc('conv:create', [{ title: 'no projeto 2', projectId: p.id }], REMOTO)).corpo.result as { id: string }
    await rpc('conv:send', [c2.id, 'oi'], REMOTO)
    await esperar(() => chamadasDoCli().length === 1)
    assert.equal(fs.realpathSync(chamadasDoCli()[0].cwd), fs.realpathSync(pasta))
  })
})
