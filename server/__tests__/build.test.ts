// Identidade do build e a regra "Stable só roda artefato de release" (server/build.ts).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { exigirArtefatoDeRelease, lerInfoBuild } from '../build'

const rel = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-release-'))
fs.mkdirSync(path.join(rel, 'dist-server'))
fs.writeFileSync(path.join(rel, 'build-info.json'), JSON.stringify({ formato: 1, origem: 'release', versao: '1.0.0', commit: 'abc1234', construidoEm: '2026-01-01T00:00:00Z', schema: 53, node: null, modules: null }))
const principal = path.join(rel, 'dist-server', 'main.js')

describe('identidade do build', () => {
  it('release: lê build-info.json ao lado de dist-server/', () => {
    assert.deepEqual(lerInfoBuild(principal), { origem: 'release', versao: '1.0.0', commit: 'abc1234', construidoEm: '2026-01-01T00:00:00Z', schema: 53, node: null, modules: null })
  })
  it('checkout (sem build-info, ou inválido): origem checkout', () => {
    assert.equal(lerInfoBuild('/repo/server/main.ts').origem, 'checkout')
    const ruim = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-release-ruim-'))
    fs.writeFileSync(path.join(ruim, 'build-info.json'), '{"origem":"release"}')
    assert.equal(lerInfoBuild(path.join(ruim, 'dist-server', 'main.js')).origem, 'checkout')
  })
})

describe('Stable só roda artefato de release', () => {
  const release = lerInfoBuild(principal)
  it('release compilado, sem watch: aceito', () => {
    exigirArtefatoDeRelease(release, { argv: ['node', principal], execArgv: [] })
  })
  it('checkout, tsx, watch ou fonte .ts: recusado', () => {
    assert.throws(() => exigirArtefatoDeRelease(lerInfoBuild('/repo/server/main.ts'), { argv: ['node', '/repo/dist-server/main.js'], execArgv: [] }), /artefato de release/)
    assert.throws(() => exigirArtefatoDeRelease(release, { argv: ['node', principal], execArgv: ['--import', 'tsx'] }), /tsx\/watch/)
    assert.throws(() => exigirArtefatoDeRelease(release, { argv: ['node', principal], execArgv: ['--watch'] }), /tsx\/watch/)
    assert.throws(() => exigirArtefatoDeRelease(release, { argv: ['node', '/repo/server/main.ts'], execArgv: [] }), /tsx\/watch/)
  })
})
