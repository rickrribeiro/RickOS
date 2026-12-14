// Central de Decisões · scripts que rodam FORA do rickOS: hook de observação e captura de payloads.
// Tudo sintético, em pasta temporária; nenhum agente real, nenhuma configuração real.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { CAMPOS_PERMITIDOS_DO_HOOK } from '../../../shared/decisoes/adaptadores'

const RAIZ = path.resolve(import.meta.dirname, '../../..')
const HOOK = path.join(RAIZ, 'scripts/decisoes/rickos-observacao.mjs')
const CAPTURA = path.join(RAIZ, 'scripts/decisoes/capturar-payloads.mjs')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-dec-scripts-'))

const portaFechada = (): Promise<number> =>
  new Promise((res) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const p = (s.address() as net.AddressInfo).port
      s.close(() => res(p))
    })
  })

describe('hook de observação', () => {
  it('a lista de campos do script é a mesma do adaptador', () => {
    const m = fs.readFileSync(HOOK, 'utf8').match(/const CAMPOS = (\[[^\]]+\])/)
    assert.ok(m)
    assert.deepEqual(JSON.parse(m[1].replace(/'/g, '"')), [...CAMPOS_PERMITIDOS_DO_HOOK])
  })

  it('Central fora do ar: sai com 0, rápido e sem escrever no stdout (o agente segue)', async () => {
    const cfg = path.join(tmp, 'central.json')
    fs.writeFileSync(path.join(tmp, 'obs.key'), 'x'.repeat(43))
    fs.writeFileSync(cfg, JSON.stringify({ url: `http://127.0.0.1:${await portaFechada()}`, instancia: 'inst', token: path.join(tmp, 'obs.key') }))
    const t0 = Date.now()
    const r = spawnSync(process.execPath, [HOOK, '--motor', 'claude', '--config', cfg], { input: JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', prompt: 'segredo' }), encoding: 'utf8', timeout: 5000 })
    assert.equal(r.status, 0)
    assert.equal(r.stdout, '')
    assert.ok(Date.now() - t0 < 3000)
  })

  it('sem config, motor inválido ou entrada que não é JSON: sai com 0', () => {
    for (const args of [['--motor', 'claude'], ['--motor', 'gpt', '--config', '/nao/existe'], ['--motor', 'codex', '--config', path.join(tmp, 'central.json')]]) {
      const r = spawnSync(process.execPath, [HOOK, ...args], { input: 'não é json', encoding: 'utf8', timeout: 5000 })
      assert.equal(r.status, 0, args.join(' '))
      assert.equal(r.stdout, '')
    }
  })
})

describe('captura de payloads (roda à mão; aqui com payload sintético)', () => {
  it('preparar cria hooks de PROJETO num repositório temporário; o gravador nunca grava conteúdo bruto', () => {
    const p = spawnSync(process.execPath, [CAPTURA, 'preparar'], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp } })
    assert.equal(p.status, 0, p.stderr)
    const dir = p.stdout.match(/Repositório sintético: (.+)/)![1].trim()
    assert.ok(fs.realpathSync(dir).startsWith(fs.realpathSync(tmp)))
    assert.ok(fs.existsSync(path.join(dir, '.claude/settings.local.json')))
    assert.ok(fs.existsSync(path.join(dir, '.codex/hooks.json')))
    const gravador = path.join(dir, '.captura/gravar.mjs')
    const payload = { hook_event_name: 'UserPromptSubmit', session_id: 'abc-123', cwd: dir, prompt: 'TEXTO-SECRETO-SINTETICO', tool_input: { command: 'rm -rf CAMINHO-SECRETO' }, source: 'startup' }
    const g = spawnSync(process.execPath, [gravador, 'claude'], { input: JSON.stringify(payload), encoding: 'utf8' })
    assert.equal(g.status, 0)
    assert.equal(g.stdout, '')
    const gravado = fs.readFileSync(path.join(dir, '.captura/payloads.jsonl'), 'utf8')
    assert.ok(!gravado.includes('SECRETO'), 'nada de conteúdo bruto')
    assert.ok(!gravado.includes(dir), 'nada de caminho')
    const linha = JSON.parse(gravado.trim()).payload
    assert.equal(linha.hook_event_name, 'UserPromptSubmit')
    assert.equal(linha.source, 'startup')
    assert.equal(linha.session_id, '<id:7>')
    assert.equal(linha.prompt, '<texto:23>')
    assert.equal(linha.cwd, '<caminho>')
    const r = spawnSync(process.execPath, [CAPTURA, 'resumo', dir], { encoding: 'utf8' })
    assert.equal(r.status, 0, r.stderr)
    const resumo = JSON.parse(fs.readFileSync(path.join(dir, '.captura/resumo-sanitizado.json'), 'utf8'))
    assert.deepEqual(resumo.eventos['claude:UserPromptSubmit'].chaves, ['cwd', 'hook_event_name', 'prompt', 'session_id', 'source', 'tool_input'])
    const l = spawnSync(process.execPath, [CAPTURA, 'limpar', dir], { encoding: 'utf8', env: { ...process.env, TMPDIR: tmp } })
    assert.equal(l.status, 0, l.stderr)
    assert.equal(fs.existsSync(dir), false)
  })

  it('limpar recusa pasta que não foi criada por preparar', () => {
    const outra = fs.mkdtempSync(path.join(tmp, 'qualquer-'))
    const l = spawnSync(process.execPath, [CAPTURA, 'limpar', outra], { encoding: 'utf8' })
    assert.equal(l.status, 2)
    assert.ok(fs.existsSync(outra))
  })
})
