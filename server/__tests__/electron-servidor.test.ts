// Decisões do processo principal do Electron (electron/main/servidor.ts): sem abrir o Electron nem banco.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { decidirServidor, mesmaOrigem, modoDesktop, pastaDoPerfil, permissaoPermitida, urlDoServidor, urlExternaPermitida, type Saude } from '../../electron/main/servidor'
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

  it('Development: reusa um Development, recusa o Stable e, sem servidor, nunca embute (erro "ausente")', async () => {
    assert.equal((await decidirServidor('development', {}, resposta(saudavel('development')))).tipo, 'conectar')
    const outro = await decidirServidor('development', {}, resposta(saudavel('stable')))
    assert.equal(outro.tipo, 'erro')
    assert.equal((outro as { ausente?: boolean }).ausente, undefined, 'servidor de outro ambiente não é "ausente": não se espera por ele')
    for (const env of [{}, { RICKOS_SERVER_URL: 'http://127.0.0.1:4399' }]) {
      const d = await decidirServidor('development', env, resposta(null))
      assert.equal(d.tipo, 'erro')
      assert.equal((d as { ausente?: boolean }).ausente, true)
      assert.match((d as { motivo: string }).motivo, /nunca abre o banco/)
    }
  })

  it('o processo principal do Electron não importa o servidor nem o driver SQLite', () => {
    const dir = path.resolve(__dirname, '../../electron')
    const arquivos: string[] = []
    const andar = (d: string): void => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name)
        if (e.isDirectory()) andar(p)
        else if (/\.tsx?$/.test(e.name)) arquivos.push(p)
      }
    }
    andar(dir)
    for (const f of arquivos) {
      const src = fs.readFileSync(f, 'utf8')
      const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1])
      for (const i of imports) {
        assert.ok(!/server\/(index|database|rpc)|sql\.js|node:sqlite|better-sqlite3/.test(i), `${path.relative(dir, f)} importa ${i}`)
        if (i.includes('/server/')) assert.match(i, /server\/ambiente$/, `${path.relative(dir, f)} só pode usar server/ambiente (puro): ${i}`)
      }
    }
  })
})

describe('políticas da janela do desktop', () => {
  const ui = 'http://127.0.0.1:4318/'
  it('mesma origem: só esquema+host+porta iguais; URL inválida não passa', () => {
    assert.equal(mesmaOrigem('http://127.0.0.1:4318/#/todo', ui), true)
    assert.equal(mesmaOrigem('http://127.0.0.1:4319/', ui), false)
    assert.equal(mesmaOrigem('http://localhost:4318/', ui), false)
    assert.equal(mesmaOrigem('about:srcdoc', ui), false)
    assert.equal(mesmaOrigem(undefined, ui), false)
    assert.equal(mesmaOrigem('não é url', ui), false)
  })
  it('permissões: só as usadas pela interface e só para a origem dela', () => {
    assert.equal(permissaoPermitida('clipboard-sanitized-write', 'http://127.0.0.1:4318', ui), true)
    for (const p of ['media', 'geolocation', 'midi', 'notifications', 'clipboard-read', 'openExternal', 'hid', 'serial'])
      assert.equal(permissaoPermitida(p, 'http://127.0.0.1:4318', ui), false, p)
    assert.equal(permissaoPermitida('clipboard-sanitized-write', 'https://example.com', ui), false)
    assert.equal(permissaoPermitida('clipboard-sanitized-write', undefined, ui), false)
  })
  it('links externos: só http(s) e mailto', () => {
    for (const u of ['https://example.com/a?b=1', 'http://example.com', 'mailto:alguem@example.com']) assert.equal(urlExternaPermitida(u), true, u)
    for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'smb://example.com/x', 'vscode://file/x', 'ms-msdt:x', '', 'x'.repeat(9000), 42, null])
      assert.equal(urlExternaPermitida(u), false, String(u).slice(0, 30))
  })
})
