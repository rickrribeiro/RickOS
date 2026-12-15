// Pontos de captura no servidor real (Fase 7.1): canal RPC com defeito vira registro; validação e argumento
// recusado pelo contrato não; o canal `erros:registrar` do front valida tamanho e sanitiza. Pasta temporária, dados
// sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { setConfig } from '../../config'
import { registroValido } from '../../../shared/erros/registro'

const DADOS = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-erros-http-'))
setConfig({ dataDir: DADOS })

describe('erros · captura no servidor', () => {
  it('RPC: defeito registrado uma vez; validação, contrato recusado e canal inexistente não', async () => {
    const porta = await new Promise<number>((res) => {
      const s = net.createServer().listen(0, '127.0.0.1', () => {
        const p = (s.address() as net.AddressInfo).port
        s.close(() => res(p))
      })
    })
    const { startServer } = await import('../../index')
    const { handlers } = await import('../../rpc')
    const srv = await startServer({ port: porta, host: '127.0.0.1', token: '', staticDir: null }, { semAgendador: true })
    handlers.set('testeerros:defeito', () => {
      const o: { a?: { b: number } } = {}
      return o.a!.b
    })
    handlers.set('testeerros:validacao', () => {
      throw new Error('Título obrigatório')
    })
    const chamar = (canal: string, args: unknown[]): Promise<number> =>
      new Promise((res, rej) => {
        const r = http.request({ host: '127.0.0.1', port: porta, method: 'POST', path: `/api/rpc/${canal}`, headers: { host: `127.0.0.1:${porta}`, 'content-type': 'application/json', authorization: `Bearer ${srv.chave}` } }, (resp) => {
          resp.resume()
          resp.on('end', () => res(resp.statusCode ?? 0))
        })
        r.on('error', rej)
        r.end(JSON.stringify({ args }))
      })
    try {
      assert.equal(await chamar('testeerros:defeito', []), 500)
      assert.equal(await chamar('testeerros:validacao', []), 500)
      assert.equal(await chamar('canal:inexistente', []), 404)
      assert.equal(await chamar('erros:registrar', [{ operacao: 'segundo-plano', classe: 'TypeError', mensagem: 'x'.repeat(3_000), pilha: '' }]), 400)
      assert.equal(await chamar('erros:registrar', [{ operacao: 'outra', classe: 'TypeError', mensagem: 'x', pilha: '' }]), 400)
      assert.equal(
        await chamar('erros:registrar', [{ operacao: 'segundo-plano', pagina: 'todo', classe: 'TypeError', mensagem: 'falhou com senha=hunter2-ficticia', pilha: 'TypeError: x\n    at f (http://127.0.0.1/assets/index-abc12345.js:1:1)' }]),
        200
      )
      const bruto = fs.readFileSync(path.join(DADOS, 'logs', 'erros', 'atual.jsonl'), 'utf8')
      const linhas = bruto.trim().split('\n').map((l) => JSON.parse(l) as { origem: string; operacao: string; classe: string })
      assert.ok(linhas.every(registroValido))
      assert.deepEqual(
        linhas.map((l) => `${l.origem} ${l.operacao} ${l.classe}`),
        ['backend testeerros:defeito TypeError', 'frontend segundo-plano TypeError']
      )
      assert.ok(!bruto.includes('hunter2'))
    } finally {
      handlers.delete('testeerros:defeito')
      handlers.delete('testeerros:validacao')
      await srv.close()
    }
  })

  it('job: falha interna vira registro; rede fora não', async () => {
    const { jobPeriodico } = await import('../../jobs')
    const ativo = path.join(DADOS, 'logs', 'erros', 'atual.jsonl')
    const antes = fs.existsSync(ativo) ? fs.readFileSync(ativo, 'utf8') : ''
    const esperar = async (j: { rodando(): boolean }): Promise<void> => {
      for (let i = 0; i < 100; i++) {
        await new Promise((r) => setTimeout(r, 10))
        if (i > 3 && !j.rodando()) return
      }
    }
    const defeito = jobPeriodico('testeerros.defeito', 'teste', 5, 3_600_000, async () => {
      throw new RangeError('Invalid time value')
    })
    const rede = jobPeriodico('testeerros.rede', 'teste', 5, 3_600_000, async () => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('connect'), { code: 'ECONNREFUSED' }) })
    })
    const erroOriginal = console.error
    console.error = () => undefined
    try {
      const off1 = defeito.iniciar()
      const off2 = rede.iniciar()
      await esperar(defeito)
      await esperar(rede)
      off1()
      off2()
    } finally {
      console.error = erroOriginal
    }
    const novas = fs.readFileSync(ativo, 'utf8').slice(antes.length).trim().split('\n').map((l) => JSON.parse(l) as { origem: string; operacao: string; classe: string })
    assert.deepEqual(novas.map((l) => `${l.origem} ${l.operacao} ${l.classe}`), ['job testeerros.defeito RangeError'])
  })
})
