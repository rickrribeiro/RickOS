// Integração com o restic REAL, num repositório LOCAL temporário com senha de teste gerada na hora. Nunca usa
// destino, senha ou repositório reais. Só roda com RICKOS_TESTE_RESTIC=<caminho do executável>; sem ele, é
// pulado (e a integração real fica registrada como não validada).
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import * as dbm from '../database/db'
import { verificarRestaurado } from '../backup/captura'
import { inicializar, restaurar, snapshots, verificar, versao, aplicarRetencao, type ConfigRestic } from '../backup/restic'
import { executarBackup } from '../backup/servico'
import { montarInstalacao } from './fixtures/instalacao-sintetica'

const BIN = process.env.RICKOS_TESTE_RESTIC
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-restic-real-')))
after(() => {
  dbm.closeDb()
  fs.rmSync(base, { recursive: true, force: true })
})

describe('restic real (repositório local temporário)', () => {
  it('init → backup → snapshots → check --read-data → restore → manifesto íntegro → retenção', { skip: !BIN && 'defina RICKOS_TESTE_RESTIC=<executável> para rodar' }, async () => {
    const inst = await montarInstalacao(path.join(base, 'instalacao'))
    const senha = path.join(base, 'senha')
    fs.writeFileSync(senha, crypto.randomBytes(24).toString('base64'), { mode: 0o600 })
    const restic: ConfigRestic = { binario: BIN!, repositorio: path.join(base, 'repo'), senha: { tipo: 'arquivo', caminho: senha }, limiteMs: 120_000 }
    assert.match(await versao(restic), /^restic \d/)
    await inicializar(restic)
    const staging = path.join(base, 'staging')
    fs.mkdirSync(staging, { mode: 0o700 })
    const r = await executarBackup('manual', { config: { formato: 1, ativo: true, restic, intervaloHoras: 0, retencao: { diarios: 7, semanais: 4, mensais: 12, automatica: true }, staging, verificarAposBackup: true } })
    assert.equal(r.tentativa.ok, true, r.tentativa.erro)
    await verificar(restic, true)
    const [s] = await snapshots(restic, ['rickos'])
    const alvo = path.join(base, 'restaurado')
    await restaurar(restic, s.id, alvo)
    const m = fs.readdirSync(alvo, { recursive: true }).map(String).find((p) => p.endsWith('MANIFESTO.json'))!
    const v = await verificarRestaurado(path.join(alvo, path.dirname(m)))
    assert.deepEqual(v.problemas, [])
    assert.ok(fs.existsSync(path.join(alvo, path.dirname(m), 'dados', inst.anexo.caminho)))
    // senha errada é recusada pelo restic real
    const errada = path.join(base, 'errada')
    fs.writeFileSync(errada, 'errada', { mode: 0o600 })
    await assert.rejects(snapshots({ ...restic, senha: { tipo: 'arquivo', caminho: errada } }), (e: Error & { tipo?: string }) => e.tipo === 'senha')
    await aplicarRetencao(restic, { diarios: 7, semanais: 4, mensais: 12 })
    assert.equal((await snapshots(restic, ['rickos'])).length, 1)
  })
})
