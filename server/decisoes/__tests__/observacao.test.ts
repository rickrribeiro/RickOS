// Central de Decisões · observação de sessões contra um servidor REAL e isolado: pasta de dados, HOME e PATH
// temporários; Claude e Codex FALSOS; o hook de observação de verdade (scripts/decisoes/rickos-observacao.mjs) com
// payloads DERIVADOS DA DOCUMENTAÇÃO (não validados). Nada real.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'

const RAIZ = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-dec-obs-')))
const HOME = path.join(RAIZ, 'home')
const BIN = path.join(RAIZ, 'bin')
fs.mkdirSync(BIN, { recursive: true })
fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true })
process.env.HOME = HOME
process.env.RICKOS_DATA_DIR = path.join(RAIZ, 'dados')
process.env.PATH = `${BIN}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`
for (const k of ['RICKOS_TOKEN', 'RICKOS_ALLOWED_ORIGINS', 'RICKOS_ALLOWED_HOSTS', 'RICKOS_DEV_WEB', 'RICKOS_CLAUDE_RUN']) delete process.env[k]

const SESSAO_PR = '22222222-3333-4444-8555-666666666666'
const CLI = `#!${process.execPath}
const path = require('path')
const args = process.argv.slice(2)
const nome = path.basename(process.argv[1])
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n')
if (nome === 'codex') {
  let e = ''
  process.stdin.on('data', (d) => (e += d))
  process.stdin.on('end', () => {
    out({ type: 'thread.started', thread_id: 'th-gerenciada-1' })
    out({ type: 'turn.started' })
    out({ type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'resposta' } })
    out({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 1 } })
  })
} else {
  let buf = ''
  process.stdin.on('data', (d) => {
    buf += d
    if (!buf.includes('\\n')) return
    buf = ''
    out({ type: 'system', subtype: 'init', session_id: '${SESSAO_PR}', model: 'falso' })
    out({ type: 'assistant', message: { content: [{ type: 'text', text: 'ok' }] } })
    out({ type: 'result', subtype: 'success', result: 'ok', session_id: '${SESSAO_PR}', usage: { input_tokens: 1, output_tokens: 1 } })
  })
  process.stdin.on('end', () => process.exit(0))
}
`
for (const n of ['claude', 'codex']) fs.writeFileSync(path.join(BIN, n), CLI, { mode: 0o755 })

/* eslint-disable @typescript-eslint/consistent-type-imports */
let srv: import('../../index').StartedServer
let porta = 0
let cfgCentral: { url: string; instancia: string; token: string; tokenAgente: string }
let arqCentral = ''
const REMOTO = { 'x-forwarded-for': '203.0.113.9' }

function rpc<T = unknown>(canal: string, args: unknown[], extra: Record<string, string> = {}): Promise<{ status: number; ok: boolean; result: T; error?: string }> {
  return new Promise((res, rej) => {
    const r = http.request(
      { host: '127.0.0.1', port: porta, method: 'POST', path: `/api/rpc/${canal}`, headers: { host: `127.0.0.1:${porta}`, 'content-type': 'application/json', authorization: `Bearer ${srv.chave}`, ...extra } },
      (resp) => {
        let b = ''
        resp.on('data', (c: Buffer) => (b += c.toString()))
        resp.on('end', () => {
          const j = JSON.parse(b || '{}')
          res({ status: resp.statusCode ?? 0, ok: j.ok, result: j.result, error: j.error })
        })
      }
    )
    r.on('error', rej)
    r.end(JSON.stringify({ args }))
  })
}
type Sessao = import('../../../shared/decisoes/contrato').SessaoObservada
const sessoes = async (extra: Record<string, string> = {}): Promise<Sessao[]> => (await rpc<Sessao[]>('decisoes:sessoes', [], extra)).result
const sessao = async (motor: string, id: string): Promise<Sessao | undefined> => (await sessoes()).find((s) => s.motor === motor && s.sessao === id)
const esperar = async (f: () => Promise<boolean>, ms = 8000): Promise<void> => {
  const ate = Date.now() + ms
  while (!(await f())) {
    if (Date.now() > ate) throw new Error('tempo esgotado esperando condição')
    await new Promise((r) => setTimeout(r, 40))
  }
}
/**
 * O hook DE VERDADE, como o agente o chamaria. Assíncrono de propósito: o servidor roda neste mesmo processo, e um
 * spawnSync bloquearia o loop de eventos: o hook só terminava pelo próprio timeout de 1,5 s, sem resposta, e o evento
 * era processado depois (custava ~1,5 s por chamada e escondia se o servidor respondia).
 */
function hook(motor: 'claude' | 'codex', payload: Record<string, unknown>): Promise<void> {
  return new Promise((res, rej) => {
    const c = spawn(process.execPath, [path.join(process.env.RICKOS_DATA_DIR!, 'hooks', 'rickos-observacao.mjs'), '--motor', motor, '--config', arqCentral], { stdio: ['pipe', 'pipe', 'ignore'] })
    let out = ''
    c.stdout!.on('data', (d) => (out += d))
    c.on('close', (code) => {
      try {
        assert.equal(code, 0)
        assert.equal(out, '', 'o hook nunca escreve no stdout')
        res()
      } catch (e) {
        rej(e)
      }
    })
    c.stdin!.end(JSON.stringify(payload))
  })
}
/** Duas invocações simultâneas (o mesmo hook registrado em dois lugares). */
function hookAsync(motor: 'claude' | 'codex', payload: Record<string, unknown>): Promise<void> {
  return new Promise((res, rej) => {
    const c = spawn(process.execPath, [path.join(process.env.RICKOS_DATA_DIR!, 'hooks', 'rickos-observacao.mjs'), '--motor', motor, '--config', arqCentral], { stdio: ['pipe', 'ignore', 'ignore'] })
    c.on('close', (code) => (code === 0 ? res() : rej(new Error(`hook saiu com ${code}`))))
    c.stdin.end(JSON.stringify(payload))
  })
}
const envelope = (o: Record<string, unknown>): Record<string, unknown> => ({ v: 1, instancia: cfgCentral.instancia, fonte: 'hook', motor: 'claude', sessao: 'sess-envelope', id: 'ev-1', tipo: 'turno.inicio', em: '2026-01-01T10:00:00.000Z', ...o })

const PROJETO_DIR = path.join(HOME, 'projetos', 'alfa-sintetico')

before(async () => {
  porta = await new Promise<number>((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => res(p))
    })
  })
  const { startServer } = await import('../../index')
  srv = await startServer({ port: porta, host: '127.0.0.1', token: '', staticDir: null }, { semAgendador: true })
  fs.mkdirSync(PROJETO_DIR, { recursive: true })
  const repo = await import('../../projetos/repo')
  await repo.createProject('Alfa Sintético', '', null, '#888888', null, PROJETO_DIR, 'ideia', null, null, null)
})
after(async () => {
  await srv?.close()
})

describe('credenciais da Central', () => {
  it('só deste computador; emite tokens 0600, central.json e trechos de hooks de PROJETO (sem WorktreeCreate/Remove)', async () => {
    assert.equal((await rpc('decisoes:ativarCredenciais', [], REMOTO)).status, 403)
    const r = await rpc<import('../../../shared/decisoes/contrato').ConfiguracaoDaCentral>('decisoes:ativarCredenciais', [])
    assert.equal(r.status, 200, r.error)
    arqCentral = r.result.config
    cfgCentral = JSON.parse(fs.readFileSync(arqCentral, 'utf8'))
    assert.equal(cfgCentral.url, `http://127.0.0.1:${porta}`)
    assert.match(cfgCentral.instancia, /^inst-[a-f0-9]{16}$/)
    for (const f of [arqCentral, cfgCentral.token, cfgCentral.tokenAgente]) assert.equal(fs.statSync(f).mode & 0o077, 0, `${path.basename(f)} só do dono`)
    for (const t of [r.result.trechoClaude, r.result.trechoCodex]) {
      const hooks = Object.keys(JSON.parse(t).hooks)
      assert.ok(hooks.includes('SessionStart') && hooks.includes('Stop'))
      assert.ok(!hooks.some((h) => /^Worktree/.test(h)), 'nunca WorktreeCreate/WorktreeRemove')
    }
    assert.ok(!fs.existsSync(path.join(HOME, '.claude', 'settings.json')), 'nada instalado na configuração global')
    assert.equal((await rpc<{ ativas: boolean }>('decisoes:credenciais', [])).result.ativas, true)
  })
})

describe('sessões externas pelos hooks (cenários 1, 2 e 12)', () => {
  it('Claude: sessão aparece com projeto resolvido; fim de turno deixa ociosa; fim de sessão conclui', async () => {
    const id = '33333333-4444-4555-8666-777777777777'
    await hook('claude', { hook_event_name: 'SessionStart', session_id: id, cwd: PROJETO_DIR, source: 'startup', transcript_path: '/x/y.jsonl' })
    await esperar(async () => (await sessao('claude', id))?.estadoObservado === 'ativa')
    const s = (await sessao('claude', id))!
    assert.equal(s.origem, 'externa')
    assert.ok(s.projetoId, 'projeto resolvido pela pasta')
    await hook('claude', { hook_event_name: 'UserPromptSubmit', session_id: id, cwd: PROJETO_DIR, prompt: 'SEGREDO-SINTETICO-DO-PROMPT' })
    await esperar(async () => (await sessao('claude', id))?.estadoObservado === 'executando')
    await hook('claude', { hook_event_name: 'Stop', session_id: id, cwd: PROJETO_DIR, last_assistant_message: 'SEGREDO-SINTETICO-DA-RESPOSTA' })
    await esperar(async () => (await sessao('claude', id))?.estadoObservado === 'ociosa')
    await hook('claude', { hook_event_name: 'SessionEnd', session_id: id, cwd: PROJETO_DIR, reason: 'prompt_input_exit' })
    await esperar(async () => (await sessao('claude', id))?.estadoObservado === 'concluida')
  })

  it('Codex: sessão externa aparece; pedido de permissão vira "aguardando interação"', async () => {
    await hook('codex', { hook_event_name: 'SessionStart', session_id: 'codex-ext-1', cwd: PROJETO_DIR })
    await esperar(async () => (await sessao('codex', 'codex-ext-1'))?.estadoObservado === 'ativa')
    await hook('codex', { hook_event_name: 'PermissionRequest', session_id: 'codex-ext-1', cwd: PROJETO_DIR, tool_input: { command: 'SEGREDO' } })
    await esperar(async () => (await sessao('codex', 'codex-ext-1'))?.estadoObservado === 'aguardando-interacao')
    assert.equal((await sessao('codex', 'codex-ext-1'))!.origem, 'externa')
  })

  it('interrupção não vira sucesso, nem depois do fim da sessão', async () => {
    const id = '44444444-5555-4666-8777-888888888888'
    for (const e of ['SessionStart', 'UserPromptSubmit', 'Interrupt']) await hook('claude', { hook_event_name: e, session_id: id })
    await esperar(async () => (await sessao('claude', id))?.estadoObservado === 'interrompida')
    await new Promise((r) => setTimeout(r, 30))
    await hook('claude', { hook_event_name: 'SessionEnd', session_id: id })
    await esperar(async () => (await sessao('claude', id))?.eventos === 4)
    assert.equal((await sessao('claude', id))!.estadoObservado, 'interrompida')
  })

  it('nada do conteúdo do agente é gravado (prompt, resposta, ferramenta, transcript)', async () => {
    const db = await (await import('../../database/sql')).conexao()
    const tudo = JSON.stringify([db.all('SELECT * FROM dec_sessoes'), db.all('SELECT * FROM dec_eventos')])
    for (const s of ['SEGREDO', '/x/y.jsonl']) assert.ok(!tudo.includes(s), s)
  })

  it('cliente remoto não vê o caminho do workspace, só o nome da pasta', async () => {
    const remota = (await sessoes(REMOTO)).find((s) => s.workspace?.includes('alfa-sintetico'))
    assert.equal(remota?.workspace, 'alfa-sintetico')
    const local = (await sessoes()).find((s) => s.workspace?.includes('alfa-sintetico'))
    assert.equal(local?.workspace, PROJETO_DIR)
  })
})

describe('envelope: duplicados, atrasados e instância (cenários 10 e 11)', () => {
  it('o mesmo evento duas vezes conta uma; pelo hook também', async () => {
    const a = await rpc<{ duplicado: boolean }>('decisoes:evento', [envelope({ sessao: 'sess-dup' })])
    const b = await rpc<{ duplicado: boolean }>('decisoes:evento', [envelope({ sessao: 'sess-dup' })])
    assert.equal(a.result.duplicado, false)
    assert.equal(b.result.duplicado, true)
    assert.equal((await sessao('claude', 'sess-dup'))!.eventos, 1)
    const id = '55555555-6666-4777-8888-999999999999'
    await Promise.all([hookAsync('claude', { hook_event_name: 'SessionStart', session_id: id }), hookAsync('claude', { hook_event_name: 'SessionStart', session_id: id })])
    await esperar(async () => !!(await sessao('claude', id)))
    await new Promise((r) => setTimeout(r, 100))
    assert.equal((await sessao('claude', id))!.eventos, 1, 'mesma invocação registrada duas vezes conta uma')
  })

  it('evento atrasado é registrado e não sobrescreve o estado mais novo', async () => {
    await rpc('decisoes:evento', [envelope({ sessao: 'sess-ordem', id: 'e1', tipo: 'turno.inicio', em: '2026-01-01T10:00:01Z' })])
    await rpc('decisoes:evento', [envelope({ sessao: 'sess-ordem', id: 'e3', tipo: 'turno.fim', em: '2026-01-01T10:00:05Z' })])
    const r = await rpc<{ atrasado: boolean }>('decisoes:evento', [envelope({ sessao: 'sess-ordem', id: 'e2', tipo: 'turno.inicio', em: '2026-01-01T10:00:03Z' })])
    assert.equal(r.result.atrasado, true)
    const s = (await sessao('claude', 'sess-ordem'))!
    assert.equal(s.estadoObservado, 'ociosa')
    assert.equal(s.ultimoEventoTipo, 'turno.fim')
    assert.equal(s.eventos, 3)
  })

  it('outra instância, campo inválido e tipo desconhecido', async () => {
    const outra = await rpc('decisoes:evento', [envelope({ sessao: 'sess-x', instancia: 'inst-0000000000000000' })])
    assert.equal(outra.status, 500)
    assert.match(outra.error ?? '', /outra instância/)
    assert.equal(await sessao('claude', 'sess-x'), undefined)
    assert.equal((await rpc('decisoes:evento', [envelope({ sessao: 'sess-x', meta: { a: { b: 1 } } })])).status, 500)
    const desconhecido = await rpc('decisoes:evento', [envelope({ sessao: 'sess-novo-tipo', tipo: 'algo.futuro', extra: 1 })])
    assert.equal(desconhecido.status, 200)
    assert.equal((await sessao('claude', 'sess-novo-tipo'))!.estadoObservado, 'desconhecido')
    assert.deepEqual((await rpc('decisoes:hook', [{ instancia: cfgCentral.instancia, motor: 'claude', payload: { hook_event_name: 'WorktreeCreate', session_id: 'x' } }])).result, { aceito: false, ignorado: true, duplicado: false, atrasado: false })
  })

  it('entrada de agente é só deste computador', async () => {
    assert.equal((await rpc('decisoes:evento', [envelope({ sessao: 'sess-remota' })], REMOTO)).status, 403)
    assert.equal((await rpc('decisoes:hook', [{}], REMOTO)).status, 403)
  })
})

describe('execuções do próprio rickOS no mesmo registro (cenário 3)', () => {
  it('Prompt Runner: sessão controlável correlacionada à conversa; fim de turno = ociosa', async () => {
    const c = (await rpc<{ id: string }>('conv:create', [{ title: 'sintética' }])).result
    assert.equal((await rpc('conv:send', [c.id, 'oi'])).status, 200)
    await esperar(async () => (await sessao('claude', SESSAO_PR))?.estadoObservado === 'ociosa')
    const s = (await sessao('claude', SESSAO_PR))!
    assert.equal(s.origem, 'controlavel')
    assert.equal(s.conversaId, c.id)
    assert.equal(s.fonte, 'prompt-runner')
  })

  it('codex exec: sessão gerenciada pela thread; o processo terminou = sessão concluída', async () => {
    const { motorCodex } = await import('../../ia/motores/codex')
    assert.equal(await motorCodex.executar({ prompt: 'oi', timeoutMs: 10_000 } as never), 'resposta')
    await esperar(async () => (await sessao('codex', 'th-gerenciada-1'))?.estadoObservado === 'concluida')
    assert.equal((await sessao('codex', 'th-gerenciada-1'))!.origem, 'gerenciada')
  })
})

describe('retenção', () => {
  it('eventos com mais de 30 dias saem; sessões encerradas há 90 dias saem; o resto fica', async () => {
    const { podarObservacao } = await import('../observacao')
    const antes = (await sessoes()).length
    assert.deepEqual(await podarObservacao(), { eventos: 0, sessoes: 0 })
    const r = await podarObservacao(Date.now() + 91 * 86_400_000)
    assert.ok(r.eventos > 0 && r.sessoes > 0)
    const depois = await sessoes()
    assert.ok(depois.length < antes)
    assert.ok(depois.every((s) => !['concluida', 'falhou', 'interrompida'].includes(s.estadoObservado)), 'só as encerradas saíram')
  })
})
