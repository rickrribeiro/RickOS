// Central de Decisões · pedidos, respostas, consulta e retomada, contra um servidor REAL e isolado, com a CLI de
// verdade (scripts/decisoes/rickos-decisoes.mjs) e um Claude FALSO. Cenários 4, 5, 6, 7 e 13 do aceite.
import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import type { DecisaoParaInterface, RespostaParaAgente, ResultadoParaInterface, SessaoObservada } from '../../../shared/decisoes/contrato'

const RAIZ = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-dec-dec-')))
const HOME = path.join(RAIZ, 'home')
const BIN = path.join(RAIZ, 'bin')
const DADOS = path.join(RAIZ, 'dados')
fs.mkdirSync(BIN, { recursive: true })
fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true })
process.env.HOME = HOME
process.env.RICKOS_DATA_DIR = DADOS
process.env.PATH = `${BIN}${path.delimiter}${path.dirname(process.execPath)}${path.delimiter}/usr/bin${path.delimiter}/bin`
for (const k of ['RICKOS_TOKEN', 'RICKOS_ALLOWED_ORIGINS', 'RICKOS_ALLOWED_HOSTS', 'RICKOS_DEV_WEB', 'RICKOS_CLAUDE_RUN']) delete process.env[k]

const SESSAO_PR = '77777777-8888-4999-8aaa-bbbbbbbbbbbb'
const PROMPTS = path.join(RAIZ, 'prompts-recebidos.log')
fs.writeFileSync(
  path.join(BIN, 'claude'),
  `#!${process.execPath}
const fs = require('fs')
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n')
let buf = ''
process.stdin.on('data', (d) => {
  buf += d
  if (!buf.includes('\\n')) return
  fs.appendFileSync(${JSON.stringify(PROMPTS)}, buf)
  buf = ''
  out({ type: 'system', subtype: 'init', session_id: '${SESSAO_PR}', model: 'falso' })
  out({ type: 'result', subtype: 'success', result: 'ok', session_id: '${SESSAO_PR}', usage: { input_tokens: 1, output_tokens: 1 } })
})
process.stdin.on('end', () => process.exit(0))
`,
  { mode: 0o755 }
)

const CLI = path.resolve(import.meta.dirname, '../../../scripts/decisoes/rickos-decisoes.mjs')
const REMOTO = { 'x-forwarded-for': '203.0.113.9' }
/* eslint-disable @typescript-eslint/consistent-type-imports */
let srv: import('../../index').StartedServer
let porta = 0
let central = ''
let tokenAgente = ''

function rpc<T = unknown>(canal: string, args: unknown[], o: { token?: string; extra?: Record<string, string> } = {}): Promise<{ status: number; result: T; error?: string }> {
  return new Promise((res, rej) => {
    const r = http.request(
      { host: '127.0.0.1', port: porta, method: 'POST', path: `/api/rpc/${canal}`, headers: { host: `127.0.0.1:${porta}`, 'content-type': 'application/json', authorization: `Bearer ${o.token ?? srv.chave}`, ...(o.extra ?? {}) } },
      (resp) => {
        let b = ''
        resp.on('data', (c: Buffer) => (b += c.toString()))
        resp.on('end', () => {
          const j = JSON.parse(b || '{}')
          res({ status: resp.statusCode ?? 0, result: j.result, error: j.error })
        })
      }
    )
    r.on('error', rej)
    r.end(JSON.stringify({ args }))
  })
}
/** A CLI de verdade, como um agente a chamaria. */
function cli(...a: string[]): Promise<{ codigo: number; json: Record<string, unknown> | null; stderr: string }> {
  return new Promise((res) => {
    const c = spawn(process.execPath, [CLI, '--config', central, ...a], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    c.stdout.on('data', (d: Buffer) => (out += d.toString()))
    c.stderr.on('data', (d: Buffer) => (err += d.toString()))
    c.on('close', (codigo) => res({ codigo: codigo ?? -1, json: out.trim() ? JSON.parse(out) : null, stderr: err }))
  })
}
const esperar = async (f: () => Promise<boolean>, ms = 8000): Promise<void> => {
  const ate = Date.now() + ms
  while (!(await f())) {
    if (Date.now() > ate) throw new Error('tempo esgotado esperando condição')
    await new Promise((r) => setTimeout(r, 40))
  }
}
const pendentes = async (): Promise<DecisaoParaInterface[]> => (await rpc<DecisaoParaInterface[]>('decisoes:pendentes', [])).result
const historico = async (): Promise<DecisaoParaInterface[]> => (await rpc<DecisaoParaInterface[]>('decisoes:historico', [])).result
const todas = async (): Promise<DecisaoParaInterface[]> => [...(await pendentes()), ...(await historico())]

async function subir(): Promise<void> {
  const { startServer } = await import('../../index')
  srv = await startServer({ port: porta, host: '127.0.0.1', token: '', staticDir: null }, { semAgendador: true })
}

before(async () => {
  porta = await new Promise<number>((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => res(p))
    })
  })
  await subir()
  const r = await rpc<{ config: string; cli: string }>('decisoes:ativarCredenciais', [])
  central = r.result.config
  assert.ok(r.result.cli.includes('rickos-decisoes.mjs'))
  tokenAgente = fs.readFileSync(JSON.parse(fs.readFileSync(central, 'utf8')).tokenAgente, 'utf8').trim()
})
let filho: ChildProcess | null = null
after(async () => {
  await srv?.close()
  if (filho && filho.exitCode === null) filho.kill('SIGTERM')
})

/** O banco deste processo não reabre depois de fechado: o "reinício" é um servidor standalone na mesma pasta e porta. */
async function subirFilho(): Promise<void> {
  filho = spawn(process.execPath, ['--import', 'tsx', path.resolve(import.meta.dirname, '../../main.ts')], { env: { ...process.env, RICKOS_DATA_DIR: DADOS, RICKOS_PORT: String(porta) }, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  filho.stdout!.on('data', (b: Buffer) => (out += b.toString()))
  filho.stderr!.on('data', (b: Buffer) => (out += b.toString()))
  for (let i = 0; i < 300 && !/servidor em http/.test(out); i++) await new Promise((r) => setTimeout(r, 50))
  assert.match(out, /servidor em http/, out)
}

let pedido = { id: '', ticket: '' }

describe('agente pede, pessoa responde, agente consulta (cenários 4, 5 e 6)', () => {
  it('pedido pela CLI aparece pendente, com origem, bloqueante primeiro; a sessão fica "aguardando decisão"', async () => {
    await rpc('decisoes:evento', [{ v: 1, instancia: JSON.parse(fs.readFileSync(central, 'utf8')).instancia, fonte: 'hook', motor: 'claude', sessao: 'sess-cli-1', id: 'e1', tipo: 'turno.inicio', em: new Date().toISOString() }])
    const info = await cli('solicitar', '--tipo', 'notificacao', '--motor', 'codex', '--sessao', 'sess-info', '--pergunta', 'Terminei a etapa 1.')
    assert.equal(info.codigo, 0, info.stderr)
    const r = await cli('solicitar', '--motor', 'claude', '--sessao', 'sess-cli-1', '--pergunta', 'Qual fila usar? <b>negrito</b> **md**', '--contexto', 'Contexto sintético.', '--alternativa', 'Fila A', '--alternativa', 'Fila B', '--recomendacao', 'Fila A', '--tarefa', 'tarefa sintética')
    assert.equal(r.codigo, 0, r.stderr)
    pedido = { id: String(r.json!.id), ticket: String(r.json!.ticket) }
    assert.equal(r.json!.estado, 'pendente')
    const ps = await pendentes()
    assert.equal(ps[0].id, pedido.id, 'bloqueante antes da notificação')
    assert.equal(ps[0].motor, 'claude')
    assert.equal(ps[0].sessao, 'sess-cli-1')
    assert.equal(ps[0].pergunta, 'Qual fila usar? <b>negrito</b> **md**', 'texto guardado como veio (a interface mostra como texto puro)')
    assert.equal(ps[0].solicitadaPor, 'agente')
    assert.equal(ps[1].bloqueante, false)
    const s = (await rpc<SessaoObservada[]>('decisoes:sessoes', [])).result.find((x) => x.sessao === 'sess-cli-1')!
    assert.equal(s.estado, 'aguardando-decisao')
    assert.equal(s.estadoObservado, 'executando')
    const db = await (await import('../../database/sql')).conexao()
    assert.ok(!JSON.stringify(db.all('SELECT * FROM dec_decisoes')).includes(pedido.ticket), 'ticket só como hash')
  })

  it('limites por campo e campos obrigatórios', async () => {
    assert.equal((await cli('solicitar', '--motor', 'claude', '--sessao', 's', '--pergunta', 'x'.repeat(501))).codigo, 1)
    assert.equal((await cli('solicitar', '--motor', 'claude', '--pergunta', 'sem sessão')).codigo, 2)
    const nove = Array.from({ length: 9 }, (_, i) => ['--alternativa', `op${i}`]).flat()
    assert.equal((await cli('solicitar', '--motor', 'claude', '--sessao', 's', '--pergunta', 'p', ...nove)).codigo, 1)
  })

  it('antes da resposta: status pendente, "resposta" sai 5, aguardar esgota com 4', async () => {
    assert.equal((await cli('status', pedido.id, '--ticket', pedido.ticket)).json!.estado, 'pendente')
    assert.equal((await cli('resposta', pedido.id, '--ticket', pedido.ticket)).codigo, 5)
    assert.equal((await cli('aguardar', pedido.id, '--ticket', pedido.ticket, '--intervalo', '2', '--maximo', '1')).codigo, 4)
  })

  it('a pessoa responde (também de fora, pelo celular); o agente consulta: "consultada" fica registrada', async () => {
    const espera = cli('aguardar', pedido.id, '--ticket', pedido.ticket, '--intervalo', '2', '--maximo', '30')
    const r = await rpc<DecisaoParaInterface>('decisoes:responder', [pedido.id, { alternativa: 0, texto: 'Use a fila A com retentativa.' }], { extra: REMOTO })
    assert.equal(r.status, 200, r.error)
    assert.equal(r.result.estado, 'respondida')
    assert.equal(r.result.respondidaPor, 'humano:bearer')
    assert.equal(r.result.consultadaEm, null, 'registrada, ainda não consultada')
    const a = await espera
    assert.equal(a.codigo, 0, a.stderr)
    const resp = a.json as unknown as RespostaParaAgente
    assert.equal(resp.natureza, 'decisao-humana-registrada')
    assert.match(resp.naoAutoriza, /Não autoriza/)
    assert.deepEqual({ rotulo: resp.resposta!.rotulo, texto: resp.resposta!.texto }, { rotulo: 'Fila A', texto: 'Use a fila A com retentativa.' })
    const d = (await historico()).find((x) => x.id === pedido.id)!
    assert.ok(d.consultadaEm, 'consultada')
    assert.equal(d.entregueEm, null)
    assert.equal((await rpc('decisoes:responder', [pedido.id, { alternativa: 1 }])).status, 500, 'resposta não muda depois de registrada')
  })

  it('execução retomada (observada): atividade da mesma sessão depois da consulta', async () => {
    const instancia = JSON.parse(fs.readFileSync(central, 'utf8')).instancia
    await rpc('decisoes:evento', [{ v: 1, instancia, fonte: 'hook', motor: 'claude', sessao: 'sess-cli-1', id: 'e2', tipo: 'turno.inicio', em: new Date(Date.now() + 1000).toISOString() }])
    await esperar(async () => !!(await historico()).find((x) => x.id === pedido.id)?.retomadaEm)
  })
})

describe('credencial de agente × pessoa (cenário 7; proteção contra erro, não contra quem lê o disco)', () => {
  it('o token de agente não responde nem encerra, nem com o ticket; não administra nada', async () => {
    const r = await cli('solicitar', '--motor', 'claude', '--sessao', 'sess-7', '--pergunta', 'Posso apagar a pasta?', '--tipo', 'aprovacao-operacional')
    const { id, ticket } = r.json as { id: string; ticket: string }
    const comAgente = { token: tokenAgente }
    for (const [canal, args] of [['decisoes:responder', [id, { alternativa: null, texto: 'sim' }]], ['decisoes:encerrar', [id]], ['decisoes:entregar', [id]], ['decisoes:pendentes', []], ['decisoes:ativarCredenciais', []], ['settings:set', ['claude_command', 'x']], ['conv:send', ['x', 'y']], ['conv:respond', ['x', 'r', { kind: 'allow' }]], ['projects:delegationCreate', [1, null, null]]] as const) {
      assert.equal((await rpc(canal, [...args], comAgente)).status, 403, canal)
    }
    assert.equal((await pendentes()).find((x) => x.id === id)?.estado, 'pendente', 'continua pendente')
    // ticket de outro pedido não vale; sem ticket não lê
    assert.equal((await cli('status', id, '--ticket', pedido.ticket)).codigo, 1)
    assert.equal((await rpc('decisoes:consultar', [id, 'x'.repeat(32)], comAgente)).status, 500)
    // entrada de agente é local
    assert.equal((await rpc('decisoes:solicitar', [{}], { ...comAgente, extra: REMOTO })).status, 403)
    // o próprio agente cancela o próprio pendente
    assert.equal((await cli('cancelar', id, '--ticket', ticket)).codigo, 0)
    assert.equal((await historico()).find((x) => x.id === id)?.estado, 'cancelada')
    assert.equal((await cli('cancelar', id, '--ticket', ticket)).codigo, 1, 'só pendente')
  })
})

describe('Prompt Runner: entregar a resposta e retomar a execução controlada', () => {
  it('decisão de uma conversa: a pessoa entrega; vira mensagem da pessoa; a retomada é observada', async () => {
    const c = (await rpc<{ id: string }>('conv:create', [{ title: 'conversa sintética' }])).result
    await rpc('conv:send', [c.id, 'comece'])
    await esperar(async () => (await rpc<SessaoObservada[]>('decisoes:sessoes', [])).result.some((s) => s.sessao === SESSAO_PR && s.estadoObservado === 'ociosa'))
    const r = await cli('solicitar', '--motor', 'claude', '--sessao', SESSAO_PR, '--pergunta', 'Sigo com a opção 2?', '--alternativa', 'sim', '--alternativa', 'não')
    const { id } = r.json as { id: string }
    assert.equal((await pendentes()).find((x) => x.id === id)?.controlavel, true)
    assert.equal((await rpc('decisoes:entregar', [id])).status, 500, 'só depois de respondida')
    await rpc('decisoes:responder', [id, { alternativa: 0 }])
    const e = await rpc<DecisaoParaInterface>('decisoes:entregar', [id])
    assert.equal(e.status, 200, e.error)
    assert.ok(e.result.entregueEm)
    await esperar(async () => !!(await historico()).find((x) => x.id === id)?.retomadaEm)
    const recebido = fs.readFileSync(PROMPTS, 'utf8')
    assert.match(recebido, /não autoriza comandos/)
    assert.match(recebido, /alternativa \\"sim\\"/)
    const sem = await cli('solicitar', '--motor', 'codex', '--sessao', 'sess-externa', '--pergunta', 'p')
    const id2 = (sem.json as { id: string }).id
    await rpc('decisoes:responder', [id2, { texto: 'ok' }])
    assert.match((await rpc('decisoes:entregar', [id2])).error ?? '', /CLI/, 'sessão externa: o agente consulta pela CLI')
  })
})

describe('resultados: validação presa ao commit certo (cenário 8) e integração recusada recuperável (cenário 9)', () => {
  const R1 = 'a'.repeat(40)
  const R2 = 'b'.repeat(40)
  const relato = (o: Record<string, unknown>) => ({ v: 1, instancia: JSON.parse(fs.readFileSync(central, 'utf8')).instancia, motor: 'codex', sessao: 'sess-res', tarefa: 'tarefa sintética', ...o })
  const tokenObs = () => fs.readFileSync(JSON.parse(fs.readFileSync(central, 'utf8')).token, 'utf8').trim()
  const resultados = async () => (await rpc<ResultadoParaInterface[]>('decisoes:resultados', [])).result
  const de = async (r: string) => (await resultados()).find((x) => x.resultado === r)!

  it('cada validação fica no seu commit; a sessão mostra "validando" pelo resultado mais recente', async () => {
    const t = tokenObs()
    const base = Date.now()
    assert.equal((await rpc('decisoes:resultado', [relato({ resultado: R1, validacao: 'aprovada', integracao: 'integravel', em: new Date(base).toISOString() })], { token: t })).status, 200)
    await new Promise((r) => setTimeout(r, 5))
    await rpc('decisoes:resultado', [relato({ resultado: R2, validacao: 'validando', em: new Date(base + 10).toISOString() })], { token: t })
    assert.equal((await de(R1)).validacao, 'aprovada')
    assert.equal((await de(R2)).validacao, 'validando')
    const s = (await rpc<SessaoObservada[]>('decisoes:sessoes', [])).result.find((x) => x.sessao === 'sess-res')
    assert.equal(s, undefined, 'resultado não inventa sessão observada')
    await rpc('decisoes:evento', [{ v: 1, instancia: JSON.parse(fs.readFileSync(central, 'utf8')).instancia, fonte: 'exec-json', motor: 'codex', sessao: 'sess-res', id: 'r1', tipo: 'turno.fim', em: new Date(base).toISOString() }])
    assert.equal((await rpc<SessaoObservada[]>('decisoes:sessoes', [])).result.find((x) => x.sessao === 'sess-res')!.estado, 'validando')
    await rpc('decisoes:resultado', [relato({ resultado: R2, validacao: 'falhou', integracao: 'falhou-validacao', em: new Date(base + 20).toISOString() })], { token: t })
    assert.equal((await de(R1)).validacao, 'aprovada', 'a falha de R2 não toca R1')
    assert.equal((await de(R2)).validacao, 'falhou')
    // relato atrasado (mais antigo) de R2 não desfaz o mais novo
    const atr = await rpc<{ atrasado: boolean }>('decisoes:resultado', [relato({ resultado: R2, validacao: 'aprovada', em: new Date(base + 15).toISOString() })], { token: t })
    assert.equal(atr.result.atrasado, true)
    assert.equal((await de(R2)).validacao, 'falhou')
    // a revisão pedida aponta o commit exato
    const r = await cli('solicitar', '--tipo', 'revisao-de-resultado', '--motor', 'codex', '--sessao', 'sess-res', '--pergunta', 'Revise o resultado.', '--artefato', R2)
    assert.equal((await pendentes()).find((x) => x.id === (r.json as { id: string }).id)!.artefato, R2)
  })

  it('integração recusada mantém o ref preservado; relato posterior "aplicado" atualiza o mesmo registro', async () => {
    const t = tokenObs()
    const R3 = 'c'.repeat(12)
    await rpc('decisoes:resultado', [relato({ resultado: R3, refResultado: 'refs/rickos/resultados/tarefa-x', integracao: 'recusado', em: new Date().toISOString() })], { token: t })
    assert.deepEqual([(await de(R3)).integracao, (await de(R3)).refResultado], ['recusado', 'refs/rickos/resultados/tarefa-x'])
    await new Promise((r) => setTimeout(r, 5))
    await rpc('decisoes:resultado', [relato({ resultado: R3, validacao: 'aprovada', integracao: 'aplicado', integrado: 'd'.repeat(40), em: new Date().toISOString() })], { token: t })
    const x = await de(R3)
    assert.deepEqual([x.integracao, x.validacao, x.refResultado, x.integrado], ['aplicado', 'aprovada', 'refs/rickos/resultados/tarefa-x', 'd'.repeat(40)])
    assert.equal((await resultados()).filter((y) => y.resultado === R3).length, 1)
  })

  it('recusas: token de agente, remoto, outra instância, ref fora de refs/rickos/resultados, commit inválido', async () => {
    const ok = relato({ resultado: R1, em: new Date().toISOString() })
    assert.equal((await rpc('decisoes:resultado', [ok], { token: tokenAgente })).status, 403)
    assert.equal((await rpc('decisoes:resultado', [ok], { token: tokenObs(), extra: REMOTO })).status, 403)
    assert.equal((await rpc('decisoes:resultados', [], { token: tokenObs() })).status, 403)
    for (const mau of [{ ...ok, instancia: 'inst-0000000000000000' }, { ...ok, refResultado: 'refs/heads/main' }, { ...ok, refResultado: 'refs/rickos/resultados/../x' }, { ...ok, resultado: 'HEAD' }, { ...ok, validacao: 'ok' }]) {
      assert.equal((await rpc('decisoes:resultado', [mau], { token: tokenObs() })).status, 500, JSON.stringify(mau))
    }
  })
})

describe('reinício (cenário 13)', { timeout: 60_000 }, () => {
  it('encerrar arquiva (histórico com origem); retenção da observação não apaga decisões', async () => {
    const info = (await pendentes()).find((x) => x.tipo === 'notificacao')!
    assert.equal((await rpc<DecisaoParaInterface>('decisoes:encerrar', [info.id])).result.estado, 'encerrada')
    const antes = (await todas()).length
    const { podarObservacao } = await import('../observacao')
    await podarObservacao(Date.now() + 400 * 86_400_000)
    assert.equal((await todas()).length, antes)
    const h = (await historico()).find((x) => x.id === info.id)!
    assert.equal(h.motor, 'codex')
    assert.equal(h.sessao, 'sess-info')
  })
  it('pendentes, respostas e tickets sobrevivem ao reinício do servidor', async () => {
    const r = await cli('solicitar', '--motor', 'claude', '--sessao', 'sess-13', '--pergunta', 'Antes do reinício?')
    const { id, ticket } = r.json as { id: string; ticket: string }
    const antes = (await todas()).map((d) => [d.id, d.estado]).sort()
    await srv.close()
    assert.equal((await cli('status', id, '--ticket', ticket)).codigo, 1, 'Central fora do ar: a CLI falha explícita, o agente decide')
    await subirFilho()
    assert.deepEqual((await todas()).map((d) => [d.id, d.estado]).sort(), antes)
    assert.equal((await cli('status', id, '--ticket', ticket)).json!.estado, 'pendente')
    await rpc('decisoes:responder', [id, { texto: 'depois do reinício' }])
    assert.equal(((await cli('resposta', id, '--ticket', ticket)).json as { resposta: { texto: string } }).resposta.texto, 'depois do reinício')
  })

})
