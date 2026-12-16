import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { it } from 'node:test'

/**
 * Importar o servidor (scripts e ferramentas importam server/index sem subir o servidor) não pode abrir nem
 * gravar o banco: senão há dois escritores do mesmo arquivo.
 * Aqui outro processo detém a trava de escrita; o import precisa terminar sem nenhuma tentativa de abertura.
 */
it('importar server/index não abre o banco (recuperações de boot só em startServer)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-import-'))
  process.env.RICKOS_DATA_DIR = dir
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
  fs.writeFileSync(path.join(dir, 'timetracker.db.lock'), JSON.stringify({ pid: process.ppid }))
  const rejeicoes: unknown[] = []
  const h = (e: unknown): void => void rejeicoes.push(e)
  process.on('unhandledRejection', h)
  try {
    await import('../index')
    await new Promise((r) => setTimeout(r, 1500))
    assert.deepEqual(rejeicoes.map(String), [])
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'timetracker.db.lock'), 'utf8')).pid, process.ppid)
    assert.ok(!fs.existsSync(path.join(dir, 'timetracker.db')), 'nenhum arquivo de banco criado')
  } finally {
    process.off('unhandledRejection', h)
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
