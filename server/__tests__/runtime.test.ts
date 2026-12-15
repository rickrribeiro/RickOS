// Runtime Node suportado (server/runtime.ts): faixa, node:sqlite, ABI do release e coerência com o package.json.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { FAIXA_ENGINES, problemasDoRuntime, versaoSuportada } from '../runtime'

const raiz = path.join(__dirname, '..', '..')
const rt = { versao: '24.16.0', modules: '137', execPath: '/x/node', sqlite: '3.53.0' }

describe('runtime Node', () => {
  it('faixa: só Node 24 a partir de 24.15', () => {
    for (const v of ['24.15.0', '24.16.0', 'v24.20.1']) assert.ok(versaoSuportada(v), v)
    for (const v of ['22.13.0', '24.14.9', '24.0.0', '25.0.0', '26.1.0', '18.19.0']) assert.ok(!versaoSuportada(v), v)
  })

  it('package.json (engines), .nvmrc e o target do build dizem o mesmo que o código', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(raiz, 'package.json'), 'utf8'))
    assert.equal(pkg.engines.node, FAIXA_ENGINES)
    assert.ok(versaoSuportada(fs.readFileSync(path.join(raiz, '.nvmrc'), 'utf8').trim()))
    assert.match(fs.readFileSync(path.join(raiz, '.npmrc'), 'utf8'), /^engine-strict=true$/m)
    assert.ok(!/--target=node(?!24\b)\d+/.test(pkg.scripts['build:server']), 'build:server com target diferente de node24')
  })

  it('recusa versão fora da faixa, Node sem node:sqlite e release de outro ABI', () => {
    assert.deepEqual(problemasDoRuntime(rt, undefined, () => true), [])
    assert.match(problemasDoRuntime({ ...rt, versao: '22.12.0' }, undefined, () => true)[0], /fora da faixa/)
    assert.match(problemasDoRuntime(rt, undefined, () => false)[0], /sem o módulo node:sqlite/)
    const release = { origem: 'release' as const, node: 'v24.16.0', modules: '137' }
    assert.deepEqual(problemasDoRuntime(rt, release, () => true), [])
    assert.match(problemasDoRuntime({ ...rt, modules: '141' }, release, () => true)[0], /ABI 137.*ABI 141/)
    // checkout não tem build-info: o ABI não é comparado
    assert.deepEqual(problemasDoRuntime({ ...rt, modules: '141' }, { origem: 'checkout', node: null, modules: null }, () => true), [])
  })

  it('o servidor sai com erro explícito antes de carregar qualquer módulo quando o runtime é incompatível', () => {
    // simula o Node incompatível pelo build-info de um "release" com outro ABI (não há outro Node instalado no teste)
    const rel = fs.mkdtempSync(path.join(fs.realpathSync(require('node:os').tmpdir()), 'rickos-rt-'))
    fs.mkdirSync(path.join(rel, 'dist-server'))
    fs.writeFileSync(path.join(rel, 'build-info.json'), JSON.stringify({ formato: 1, origem: 'release', versao: '0', commit: null, schema: 1, node: 'v99.0.0', modules: '999' }))
    const entrada = path.join(rel, 'dist-server', 'main.ts')
    fs.writeFileSync(entrada, `import ${JSON.stringify(path.join(raiz, 'server', 'exigirRuntimeNoBoot'))}\nconsole.log('CARREGOU')\n`)
    const r = spawnSync(process.execPath, ['--import', 'tsx', entrada], { encoding: 'utf8', cwd: raiz, env: { ...process.env, RICKOS_DATA_DIR: path.join(rel, 'dados') } })
    fs.rmSync(rel, { recursive: true, force: true })
    assert.equal(r.status, 1)
    assert.match(r.stderr, /runtime incompatível: .*ABI 999/)
    assert.ok(!r.stdout.includes('CARREGOU'))
  })
})
