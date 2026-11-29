import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Checkpoint 3: banco real com a integridade ativada por MARCA (sem a variável) e só a variável do
 * planejamento. A previsão da migração (sem gravar) precisa considerar a marca do próprio arquivo — antes
 * recusava o planejamento por "exigir a integridade".
 */
const dir = isolateDb('previsao-marca')
const arquivo = path.join(dir, 'timetracker.db')

it('previsão honra a marca de integridade do arquivo e lista exatamente os 9 objetos, sem gravar', async () => {
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
  const dbm = await import('../../database/db')
  await dbm.getDb() // cria o banco e grava a marca (check = 0)
  dbm.closeDb()
  delete process.env.RICKOS_INTEGRIDADE_REFERENCIAL
  process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
  const antes = fs.readFileSync(arquivo)
  const m = await dbm.previsaoDeMigracao(arquivo)
  assert.equal(m?.objetosNovos.length, 9)
  assert.match(dbm.autorizacaoMigracao(arquivo, m!), /:\d+->\d+#2701ea365851$/)
  assert.deepEqual(fs.readFileSync(arquivo), antes, 'a previsão não grava')
  process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '0'
  await assert.rejects(dbm.previsaoDeMigracao(arquivo), /exige RICKOS_INTEGRIDADE_REFERENCIAL=1/, 'integridade desligada explicitamente: recusa')
  delete process.env.RICKOS_INTEGRIDADE_REFERENCIAL
})
