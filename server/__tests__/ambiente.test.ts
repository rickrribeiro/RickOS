// Identidade de ambiente e política da pasta de dados (server/ambiente.ts). Só pastas temporárias; a "pasta
// legada" dos testes é uma pasta sintética passada em opts.legado, nunca a real.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { ARQUIVO_MARCADOR, ambienteDoProcesso, gravarMarcador, lerMarcador, PORTA_DEV_PADRAO, PORTA_STABLE, resolverAmbiente, validarPastaDeDados } from '../ambiente'
import { dataDir, setConfig } from '../config'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ambiente-')))
const novo = (nome: string): string => path.join(base, nome)
const legado = novo('legado-time-tracker')
fs.mkdirSync(legado)
fs.writeFileSync(path.join(legado, 'timetracker.db'), 'sintetico')
const opts = { legado }
const modo = (p: string): number => fs.statSync(p).mode & 0o777

describe('ambiente do processo', () => {
  it('sem RICKOS_ENV é development; valores conhecidos passam; desconhecido é erro', () => {
    assert.equal(ambienteDoProcesso({}), 'development')
    assert.equal(ambienteDoProcesso({ RICKOS_ENV: 'stable' }), 'stable')
    assert.throws(() => ambienteDoProcesso({ RICKOS_ENV: 'producao' }), /inválido/)
  })

  it('dentro do test runner é test, e stable é recusado', () => {
    assert.equal(ambienteDoProcesso({ NODE_TEST_CONTEXT: 'child-v8' }), 'test')
    assert.equal(ambienteDoProcesso({ NODE_TEST_CONTEXT: 'child-v8', RICKOS_ENV: 'development' }), 'test')
    assert.throws(() => ambienteDoProcesso({ NODE_TEST_CONTEXT: 'child-v8', RICKOS_ENV: 'stable' }), /Stable/)
  })
})

describe('resolução de pasta e porta', () => {
  it('Development sem variáveis: pasta sintética no checkout e porta própria (nunca a real nem 4318)', () => {
    const r = resolverAmbiente({}, '/repo/exemplo')
    assert.deepEqual(r, { ambiente: 'development', dataDir: path.join('/repo/exemplo', '.rickos-dev', 'dados'), port: PORTA_DEV_PADRAO, origemDataDir: 'padrao' })
    assert.notEqual(PORTA_DEV_PADRAO, PORTA_STABLE)
  })

  it('Stable exige RICKOS_DATA_DIR explícito e usa a porta do Stable', () => {
    assert.throws(() => resolverAmbiente({ RICKOS_ENV: 'stable' }), /exige RICKOS_DATA_DIR/)
    assert.equal(resolverAmbiente({ RICKOS_ENV: 'stable', RICKOS_DATA_DIR: '/dados/x' }).port, PORTA_STABLE)
  })

  it('configuração ambígua ou contraditória é erro', () => {
    assert.throws(() => resolverAmbiente({ RICKOS_DATA_DIR: 'relativo/dados' }), /absoluto/)
    assert.throws(() => resolverAmbiente({ RICKOS_PORT: String(PORTA_STABLE) }), /reservada ao Stable/)
    assert.throws(() => resolverAmbiente({ RICKOS_PORT: 'abc' }), /inválida/)
    assert.throws(() => resolverAmbiente({ RICKOS_ENV: 'prod', RICKOS_DATA_DIR: '/x' }), /inválido/)
  })
})

describe('Development e a pasta de dados', () => {
  it('pasta nova: criada com 700 e marcada como development (600)', () => {
    const d = novo('dev-nova')
    const v = validarPastaDeDados(d, 'development', opts)
    assert.equal(v.marcador?.ambiente, 'development')
    assert.equal(modo(d), 0o700)
    assert.equal(modo(path.join(d, ARQUIVO_MARCADOR)), 0o600)
    assert.equal(validarPastaDeDados(d, 'development', opts).marcador?.id, v.marcador?.id, 'segunda validação reaproveita o marcador')
  })

  it('recusa a pasta real legada, por qualquer caminho equivalente, e o que está dentro ou acima dela', () => {
    const alias = novo('alias-legado')
    fs.symlinkSync(legado, alias)
    for (const d of [legado, `${legado}/`, path.join(legado, '..', path.basename(legado)), alias, path.join(legado, 'sub'), path.join(alias, 'sub'), base])
      assert.throws(() => validarPastaDeDados(d, 'development', opts), /dados reais/, d)
    assert.deepEqual(fs.readdirSync(legado), ['timetracker.db'], 'nada criado na pasta legada')
  })

  it('recusa pasta marcada como Stable, link para ela e subpasta dela', () => {
    const st = novo('stable')
    fs.mkdirSync(st)
    gravarMarcador(st, 'stable')
    const link = novo('link-stable')
    fs.symlinkSync(st, link)
    for (const d of [st, link, path.join(st, 'sub'), path.join(link, 'sub')]) assert.throws(() => validarPastaDeDados(d, 'development', opts), /Stable/, d)
    assert.ok(!fs.existsSync(path.join(st, 'sub')))
  })

  it('pasta existente com arquivos e sem marcador: recusa, sem marcar nem criar nada', () => {
    const d = novo('sem-marcador')
    fs.mkdirSync(d)
    fs.writeFileSync(path.join(d, 'timetracker.db'), 'x')
    assert.throws(() => validarPastaDeDados(d, 'development', opts), /nenhum marcador/)
    assert.deepEqual(fs.readdirSync(d), ['timetracker.db'])
  })

  it('marcador corrompido é erro (não sei a que ambiente a pasta pertence)', () => {
    const d = novo('marcador-ruim')
    fs.mkdirSync(d)
    fs.writeFileSync(path.join(d, ARQUIVO_MARCADOR), '{"ambiente":"stable"')
    assert.throws(() => validarPastaDeDados(d, 'development', opts), /Marcador de ambiente inválido/)
    assert.throws(() => lerMarcador(d), /inválido/)
  })

  it('caminho relativo é recusado', () => {
    assert.throws(() => validarPastaDeDados('dados', 'development', opts), /absoluta/)
  })
})

describe('Stable e a pasta de dados', () => {
  it('pasta sem marcador (legada ou nova) é recusada: adoção é humana', () => {
    assert.throws(() => validarPastaDeDados(legado, 'stable', opts), /não está marcada como Stable/)
    assert.throws(() => validarPastaDeDados(novo('stable-inexistente'), 'stable', opts), /não está marcada/)
    assert.ok(!fs.existsSync(novo('stable-inexistente')), 'Stable não cria pasta')
  })

  it('pasta de development não é aceita como Stable', () => {
    const d = novo('dev-como-stable')
    validarPastaDeDados(d, 'development', opts)
    assert.throws(() => validarPastaDeDados(d, 'stable', opts), /é de development/)
  })

  it('pasta marcada como Stable é aceita, inclusive por link simbólico (canônica)', () => {
    const st = novo('stable-ok')
    fs.mkdirSync(st)
    const m = gravarMarcador(st, 'stable')
    const link = novo('stable-ok-link')
    fs.symlinkSync(st, link)
    const v = validarPastaDeDados(link, 'stable', opts)
    assert.equal(v.canonico, st)
    assert.equal(v.marcador?.id, m.id)
  })

  it('gravarMarcador nunca sobrescreve um marcador existente', () => {
    const d = novo('marcador-unico')
    fs.mkdirSync(d)
    gravarMarcador(d, 'development')
    assert.throws(() => gravarMarcador(d, 'stable'), /EEXIST/)
    assert.equal(lerMarcador(d)?.ambiente, 'development')
  })
})

describe('teste e a pasta de dados', () => {
  it('fora do temporário é recusado; Stable no temporário também', () => {
    assert.throws(() => validarPastaDeDados(path.join(os.homedir(), 'rickos-nao-existe'), 'test', opts), /fora do diretório temporário/)
    const st = novo('stable-tmp')
    fs.mkdirSync(st)
    gravarMarcador(st, 'stable')
    assert.throws(() => validarPastaDeDados(st, 'test', opts), /Stable/)
  })

  it('dataDir() valida a pasta configurada antes de usá-la', () => {
    const antes = dataDir()
    const st = novo('stable-config')
    fs.mkdirSync(st)
    gravarMarcador(st, 'stable')
    setConfig({ dataDir: st })
    try {
      assert.throws(() => dataDir(), /Stable/)
    } finally {
      setConfig({ dataDir: antes })
    }
    assert.equal(dataDir(), antes)
  })
})
