// Isolamento dos testes: nenhum teste alcança a pasta de dados real (CLAUDE.md, "Banco real × migrações").
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { dataDir, exigirIsolamentoEmTeste, getConfig, setConfig } from '../config'

const pastaReal = (): string =>
  process.platform === 'darwin'
    ? path.join(os.homedir(), 'Library', 'Application Support', 'time-tracker')
    : path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'time-tracker')

describe('isolamento dos testes', () => {
  it('o test runner do Node marca o processo (se o Node mudar isso, este teste avisa)', () => {
    assert.ok(process.env.NODE_TEST_CONTEXT, 'NODE_TEST_CONTEXT ausente: a barreira de config.ts deixaria de valer')
  })

  it('a pasta de dados do processo é temporária', () => {
    const tmp = fs.realpathSync(os.tmpdir())
    assert.ok(fs.realpathSync(dataDir()).startsWith(tmp + path.sep), getConfig().dataDir)
  })

  it('a pasta real é recusada antes de qualquer acesso', () => {
    const anterior = getConfig().dataDir
    setConfig({ dataDir: pastaReal() })
    try {
      assert.throws(() => dataDir(), /fora do diretório temporário/)
    } finally {
      setConfig({ dataDir: anterior })
    }
  })

  it('qualquer pasta fora do temporário é recusada e não é criada', () => {
    const fora = path.join(os.homedir(), `rickos-teste-nao-criar-${process.pid}`)
    assert.throws(() => exigirIsolamentoEmTeste(fora), /fora do diretório temporário/)
    const anterior = getConfig().dataDir
    setConfig({ dataDir: fora })
    try {
      assert.throws(() => dataDir())
    } finally {
      setConfig({ dataDir: anterior })
    }
    assert.equal(fs.existsSync(fora), false)
  })

  it('link simbólico dentro do temporário apontando para fora é recusado', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-teste-link-'))
    const link = path.join(base, 'dados')
    fs.symlinkSync(os.homedir(), link)
    assert.throws(() => exigirIsolamentoEmTeste(link), /fora do diretório temporário/)
    fs.rmSync(base, { recursive: true, force: true })
  })

  it('o banco aberto pelos testes fica no temporário', async () => {
    const { getDb, dbFilePath } = await import('../database/db')
    await getDb()
    assert.ok(fs.realpathSync(dbFilePath()).startsWith(fs.realpathSync(os.tmpdir()) + path.sep))
  })
})
