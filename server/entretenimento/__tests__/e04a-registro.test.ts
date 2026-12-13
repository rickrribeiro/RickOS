import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { NOTA_IMPORTACAO } from '../../../shared/entretenimento'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e04a-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let run: (sql: string, p?: (string | number)[]) => Promise<void>
before(async () => {
  repo = await import('../repo')
  const { conexao: getDb } = await import('../../database/sql')
  run = async (sql, p = []) => void (await getDb()).run(sql, p)
})
beforeEach(async () => {
  for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) await run(`DELETE FROM ${t}`)
  repo.definirRelogio(null)
})
const em = (iso: string): void => repo.definirRelogio(() => new Date(iso))
const NOV = { de: '2026-11-01T00:00:00Z', ate: '2026-12-01T00:00:00Z' }

describe('filme cadastrado como concluído', () => {
  it('não conta como assistido na data do cadastro; a conclusão fica, a data não é inventada', async () => {
    em('2026-11-10T10:00:00Z')
    const f = await repo.criarObra({ titulo: 'Perfect Days', tipo: 'filme', status: 'concluido' })
    assert.equal(f.status, 'concluido')
    assert.equal(f.ciclo?.datasDoRegistro, true, 'datas do ciclo são as do registro')
    const s = await repo.estatisticas(NOV)
    assert.equal(s.filmes, 0)
    assert.equal(s.obrasConcluidas, 0)
    assert.equal((await repo.paginaHistorico(NOV)).eventos.length, 0)
  })
  it('registros antigos (antes da nota de cadastro) também ficam fora, sem reescrever o banco', async () => {
    em('2026-11-10T10:00:00Z')
    const f = await repo.criarObra({ titulo: 'Dune 2', tipo: 'filme', status: 'concluido' })
    await run('UPDATE ent_events SET note = NULL WHERE workId = ?', [f.id]) // como era antes da E03
    assert.equal((await repo.estatisticas(NOV)).filmes, 0)
    assert.equal((await repo.paginaHistorico(NOV)).eventos.length, 0)
    assert.equal((await repo.obterResumo(f.id)).ciclo?.datasDoRegistro, true)
    // consumo de verdade depois do cadastro continua contando
    em('2026-11-20T10:00:00Z')
    await repo.novoCiclo(f.id)
    await repo.avancarProgresso(f.id, 'assistido')
    assert.equal((await repo.estatisticas(NOV)).filmes, 1)
    // e nada no banco foi reescrito
    const notas = (await repo.obterObra(f.id)).eventos.map((e) => e.nota)
    assert.ok(notas.every((n) => n === null))
  })
  it('assistir pelo botão (consumo real) conta, com data', async () => {
    em('2026-11-05T10:00:00Z')
    const f = await repo.criarObra({ titulo: 'Paprika', tipo: 'filme' })
    em('2026-11-06T10:00:00Z')
    const r = await repo.avancarProgresso(f.id, 'assistido')
    assert.equal((await repo.estatisticas(NOV)).filmes, 1)
    assert.ok(!r.obra.ciclo?.datasDoRegistro)
  })
  it('corrigir as datas do ciclo as torna conhecidas', async () => {
    const f = await repo.criarObra({ titulo: 'Akira', tipo: 'filme', status: 'concluido' })
    const c = (await repo.obterObra(f.id)).ciclos[0]
    assert.equal(c.datasDoRegistro, true)
    const r = await repo.editarCiclo(c.id, { iniciadoEm: '2020-05-01T12:00:00.000Z', terminadoEm: '2020-05-01T12:00:00.000Z' })
    assert.ok(!r.ciclo?.datasDoRegistro)
  })
})

describe('importação futura (planilha)', () => {
  it('eventos com a nota de importação são registro: não viram estatística nem histórico de consumo', async () => {
    em('2026-11-10T10:00:00Z')
    const o = await repo.criarObra({ titulo: 'One Piece', tipo: 'manga', status: 'quero' })
    em('2026-11-12T10:00:00Z')
    await repo.definirProgresso(o.id, { capitulo: '1100' })
    await run('UPDATE ent_events SET note = ? WHERE workId = ?', [NOTA_IMPORTACAO, o.id])
    assert.equal((await repo.estatisticas(NOV)).capitulos, 0)
    assert.equal((await repo.paginaHistorico(NOV)).eventos.length, 0)
    assert.ok((await repo.paginaHistorico({ ...NOV, incluirAjustes: true })).eventos.every((e) => e.cadastro))
  })
})
