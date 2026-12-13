// Decisões do processo principal do Electron (electron/main/servidor.ts): sem abrir o Electron nem banco.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { decidirServidor, modoDesktop, pastaDoPerfil, urlDoServidor, type Saude } from '../../electron/main/servidor'
import { pastaLegadaPadrao } from '../ambiente'

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-home-')))
const legado = pastaLegadaPadrao(home)

describe('modo do app desktop', () => {
  it('instalado = stable; npm run dev = development; RICKOS_ENV explícito vale; outros valores são erro', () => {
    assert.equal(modoDesktop({}, true), 'stable')
    assert.equal(modoDesktop({}, false), 'development')
    assert.equal(modoDesktop({ RICKOS_ENV: 'development' }, true), 'development')
    assert.throws(() => modoDesktop({ RICKOS_ENV: 'test' }, false), /não vale/)
  })
  it('portas: Stable 4318, Development 4320', () => {
    assert.equal(urlDoServidor('stable', {}), 'http://127.0.0.1:4318')
    assert.equal(urlDoServidor('development', {}), 'http://127.0.0.1:4320')
  })
})

describe('perfil do Chromium fora da pasta de dados', () => {
  it('padrões por ambiente, distintos entre si e da pasta legada', () => {
    const st = pastaDoPerfil('stable', {}, '/repo', home)
    const dev = pastaDoPerfil('development', {}, '/repo', home)
    assert.notEqual(st, dev)
    assert.equal(dev, path.join('/repo', '.rickos-dev', 'electron-perfil'))
    for (const p of [st, dev]) assert.ok(!p.startsWith(legado + path.sep) && p !== legado, p)
  })
  it('perfil explícito na pasta de dados (legada ou a configurada), acima dela ou relativo: recusado', () => {
    assert.throws(() => pastaDoPerfil('stable', { RICKOS_ELECTRON_PROFILE: legado }, '/repo', home), /não pode ficar na pasta de dados/)
    assert.throws(() => pastaDoPerfil('stable', { RICKOS_ELECTRON_PROFILE: path.join(legado, 'perfil') }, '/repo', home), /não pode ficar/)
    assert.throws(() => pastaDoPerfil('development', { RICKOS_ELECTRON_PROFILE: '/dados/x', RICKOS_DATA_DIR: '/dados/x' }, '/repo', home), /não pode ficar/)
    assert.throws(() => pastaDoPerfil('development', { RICKOS_ELECTRON_PROFILE: '/dados', RICKOS_DATA_DIR: '/dados/x' }, '/repo', home), /não pode ficar/)
    assert.throws(() => pastaDoPerfil('development', { RICKOS_ELECTRON_PROFILE: 'perfil' }, '/repo', home), /absoluto/)
  })
})

describe('qual servidor usar', () => {
  const resposta = (s: Saude | null) => async (): Promise<Saude | null> => s
  const saudavel = (ambiente: string): Saude => ({ ok: true, channels: 10, ambiente, schema: 53, persistencia: 'ok' })

  it('Stable: conecta só a um servidor que se identifica como stable', async () => {
    assert.deepEqual(await decidirServidor('stable', {}, resposta(saudavel('stable'))), { tipo: 'conectar', url: 'http://127.0.0.1:4318' })
    for (const s of [saudavel('development'), { ok: true, channels: 5 } /* versão antiga sem ambiente */, { ...saudavel('stable'), persistencia: 'interrompida' }, {}]) {
      const d = await decidirServidor('stable', {}, resposta(s))
      assert.equal(d.tipo, 'erro', JSON.stringify(s))
    }
  })

  it('Stable sem servidor: erro explícito, nunca servidor embutido', async () => {
    const d = await decidirServidor('stable', {}, resposta(null))
    assert.equal(d.tipo, 'erro')
    assert.match((d as { motivo: string }).motivo, /nunca abre o banco/)
  })

  it('Development: reusa um Development, recusa o Stable, embute só sem nada rodando e sem URL explícita', async () => {
    assert.equal((await decidirServidor('development', {}, resposta(saudavel('development')))).tipo, 'conectar')
    assert.equal((await decidirServidor('development', {}, resposta(saudavel('stable')))).tipo, 'erro')
    assert.deepEqual(await decidirServidor('development', {}, resposta(null)), { tipo: 'embutir' })
    assert.equal((await decidirServidor('development', { RICKOS_SERVER_URL: 'http://127.0.0.1:4399' }, resposta(null))).tipo, 'erro')
  })
})
