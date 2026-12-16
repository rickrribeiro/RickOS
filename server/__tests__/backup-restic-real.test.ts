// Integração com o restic REAL, num repositório LOCAL temporário com senha de teste gerada na hora. Nunca usa
// destino, senha ou repositório reais. Só roda com RICKOS_TESTE_RESTIC=<caminho do executável>; sem ele, é
// pulado (e a integração real fica registrada como não validada).
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { after, describe, it } from 'node:test'
import * as dbm from '../database/db'
import { verificarRestaurado } from '../backup/captura'
import { inicializar, inicializarCopia, restaurar, snapshots, verificar, versao, aplicarRetencao, type ConfigRestic } from '../backup/restic'
import { copiarRemoto, executarBackup, lerEstado, provarRemoto, resticRemoto, type ConfigBackup } from '../backup/servico'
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
    // gravação confirmada logo antes do backup (no nativo fica só no WAL até o checkpoint): tem que estar no restore
    ;(await dbm.getDb()).run("INSERT OR REPLACE INTO settings (key, value) VALUES ('marca_restic_real', 'recente')")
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
    const dados = path.join(alvo, path.dirname(m), 'dados')
    assert.ok(fs.existsSync(path.join(dados, inst.anexo.caminho)))
    // recuperável SEM o rickOS: o sqlite3 do sistema abre o arquivo restaurado sozinho (sem -wal), íntegro, com a
    // gravação recente
    assert.ok(!fs.existsSync(path.join(dados, 'timetracker.db-wal')))
    const sqlite3 = (q: string): string => execFileSync('sqlite3', ['-readonly', path.join(dados, 'timetracker.db'), q], { encoding: 'utf8' }).trim()
    assert.equal(sqlite3('PRAGMA integrity_check'), 'ok')
    assert.equal(sqlite3("SELECT value FROM settings WHERE key = 'marca_restic_real'"), 'recente')
    assert.equal(Number(sqlite3('PRAGMA user_version')), dbm.versaoAlvo())
    // e o rickOS abre a pasta restaurada como pasta de dados
    dbm.closeDb()
    const { setConfig } = await import('../config')
    setConfig({ dataDir: dados })
    assert.equal((await dbm.getDb()).exec("SELECT value FROM settings WHERE key = 'marca_restic_real'")[0].values[0][0], 'recente')
    dbm.closeDb()
    // senha errada é recusada pelo restic real
    const errada = path.join(base, 'errada')
    fs.writeFileSync(errada, 'errada', { mode: 0o600 })
    await assert.rejects(snapshots({ ...restic, senha: { tipo: 'arquivo', caminho: errada } }), (e: Error & { tipo?: string }) => e.tipo === 'senha')
    await aplicarRetencao(restic, { diarios: 7, semanais: 4, mensais: 12 })
    assert.equal((await snapshots(restic, ['rickos'])).length, 1)
  })

  it('cópia remota: init com os parâmetros do local → copy → backup novo copiado junto → prova a partir do remoto', { skip: !BIN && 'defina RICKOS_TESTE_RESTIC=<executável> para rodar' }, async () => {
    dbm.closeDb()
    await montarInstalacao(path.join(base, 'instalacao-remota'))
    const senha = path.join(base, 'senha-remota')
    fs.writeFileSync(senha, crypto.randomBytes(24).toString('base64'), { mode: 0o600 })
    const restic: ConfigRestic = { binario: BIN!, repositorio: path.join(base, 'repo-local'), senha: { tipo: 'arquivo', caminho: senha }, limiteMs: 120_000 }
    const staging = path.join(base, 'staging-remoto')
    fs.mkdirSync(staging, { mode: 0o700 })
    // o "remoto" é outra pasta local: o restic trata rclone:/sftp:/s3: pela mesma interface
    const config: ConfigBackup = { formato: 1, ativo: true, restic, intervaloHoras: 0, retencao: { diarios: 7, semanais: 4, mensais: 12, automatica: false }, staging, remoto: { ativo: true, repositorio: path.join(base, 'repo-remoto') } }
    await inicializar(restic)
    assert.equal((await executarBackup('pre-operacao', { config })).tentativa.ok, true)
    assert.equal(lerEstado().ultimaCopiaRemota ?? null, null, 'pré-operação não espera a rede')
    await inicializarCopia(restic, resticRemoto(config))
    const c = await copiarRemoto(config)
    assert.equal(c.ok, true, c.erro)
    assert.equal((await snapshots(resticRemoto(config), ['rickos'])).length, 1)
    const r = await executarBackup('manual', { config })
    assert.equal(r.tentativa.ok, true, r.tentativa.erro)
    assert.equal(lerEstado().ultimaCopiaRemota?.ok, true)
    assert.equal((await snapshots(resticRemoto(config), ['rickos'])).length, 2)
    const p = await provarRemoto(config)
    assert.equal(p.ok, true, p.erro)
    assert.equal(p.schema, dbm.versaoAlvo())
    assert.ok(!fs.readdirSync(staging).some((n) => n.startsWith('rickos-prova-remota-')), 'a pasta da prova é apagada')
    // remoto fora do ar: o backup local continua valendo, a cópia falha registrada e sem o caminho do repositório
    const fora: ConfigBackup = { ...config, remoto: { ativo: true, repositorio: path.join(base, 'remoto-inexistente') } }
    const r2 = await executarBackup('manual', { config: fora })
    assert.equal(r2.tentativa.ok, true)
    const e = lerEstado().ultimaCopiaRemota
    assert.equal(e?.ok, false)
    assert.ok(e?.erro && !e.erro.includes(base), e?.erro)
  })
})
