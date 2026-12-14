/**
 * Fase 6C · scripts de medição (scripts/compute/): contagem de testes pelo rodapé do runner (agrupadores à parte),
 * recusa de tarefa não autorizada e relatório sem pasta, programa ou argumentos das tarefas.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
// @ts-expect-error módulo .mjs sem tipos
import { lerTap } from '../../scripts/compute/nucleo.mjs'

const TAP = `TAP version 13
# Subtest: grupo
    # Subtest: a
    ok 1 - a
      ---
      duration_ms: 1
      type: 'test'
      ...
    # Subtest: b
    ok 2 - b # SKIP só no macOS
      ---
      duration_ms: 0
      type: 'test'
      ...
    1..2
ok 1 - grupo
  ---
  duration_ms: 2
  type: 'suite'
  ...
# Subtest: grupo pulado
ok 2 - grupo pulado # SKIP só no motor nativo
  ---
  duration_ms: 0
  type: 'suite'
  ...
# Subtest: c
not ok 3 - c
  ---
  duration_ms: 1
  type: 'test'
  ...
1..3
# tests 3
# suites 2
# pass 1
# fail 1
# cancelled 0
# skipped 1
# todo 0
`

describe('6C · medição: contagem e relatório', () => {
  it('conta testes pelo rodapé; agrupadores (describe) ficam à parte e não viram testes', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tap-'))
    fs.writeFileSync(path.join(dir, 's.tap'), TAP)
    const t = lerTap(path.join(dir, 's.tap'))
    assert.deepEqual(t.rodape, { tests: 3, suites: 2, pass: 1, fail: 1, cancelled: 0, skipped: 1, todo: 0 })
    assert.equal(t.itens.testes, 3)
    assert.equal(t.itens.aprovados, 1)
    assert.deepEqual(t.itens.falhos, ['c'])
    assert.deepEqual(t.itens.pulados, ['b (só no macOS)'])
    assert.equal(t.itens.agrupadores, 2)
    assert.deepEqual(t.itens.agrupadoresPulados, ['grupo pulado (só no motor nativo)'])
    assert.equal(t.confere, 'ok (itens = rodapé)')
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const script = path.resolve('scripts/compute/medir-tarefas.mjs')
  const rodar = (manifesto: object, dir: string) => {
    fs.writeFileSync(path.join(dir, 'm.json'), JSON.stringify(manifesto))
    return spawnSync(process.execPath, [script, '--manifesto', 'm.json', '--concorrencia', '1', '--sem-sonda', '--relatorio', 'rel'], { cwd: dir, encoding: 'utf8', timeout: 60_000 })
  }

  it('recusa tarefa sem "autorizada": true e não roda nada', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tarefas-'))
    const r = rodar({ tarefas: [{ id: 'x', pasta: dir, programa: 'touch', argumentos: ['rodou'] }] }, dir)
    assert.equal(r.status, 2)
    assert.match(r.stderr, /autorizada/)
    assert.equal(fs.existsSync(path.join(dir, 'rodou')), false)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('o relatório não leva pasta, programa, argumentos nem saída da tarefa', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tarefas-'))
    const proj = path.join(dir, 'projeto-secreto-ficticio')
    fs.mkdirSync(proj)
    const r = rodar({ tarefas: [{ id: 'unitarios', autorizada: true, pasta: proj, programa: process.execPath, argumentos: ['-e', 'console.log("SAIDA-PRIVADA")', 'argumento-privado'] }] }, dir)
    assert.equal(r.status, 0, r.stderr)
    const rel = fs.readdirSync(path.join(dir, 'rel')).map((f) => fs.readFileSync(path.join(dir, 'rel', f), 'utf8')).join('\n')
    assert.match(rel, /unitarios/)
    for (const proibido of ['projeto-secreto-ficticio', 'SAIDA-PRIVADA', 'argumento-privado', process.execPath, os.userInfo().username]) assert.equal(rel.includes(proibido), false, proibido)
    fs.rmSync(dir, { recursive: true, force: true })
  })
})
