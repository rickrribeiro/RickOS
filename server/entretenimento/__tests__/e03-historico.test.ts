import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import type { EventoHistorico } from '../../../shared/entretenimento'
import { agruparHistorico, diaLocal } from '../../../shared/entretenimentoHistorico'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e03d-'))

let seq = 0
const ev = (e: Partial<EventoHistorico>): EventoHistorico => ({
  id: ++seq,
  obraId: 1,
  cicloId: 1,
  em: '2026-11-30T10:00:00Z',
  tipo: 'progresso',
  antes: null,
  depois: null,
  nota: null,
  obraTitulo: 'X',
  obraTipo: 'manga',
  franquiaId: null,
  cicloNumero: 1,
  cadastro: false,
  ...e
})

describe('agrupamento visual do histórico', () => {
  it('avanços seguidos da mesma obra viram um intervalo; os registros continuam todos lá', () => {
    // ordem decrescente, como vem do servidor
    const es = [
      ev({ em: '2026-11-30T22:00:00Z', antes: { capitulo: '14' }, depois: { capitulo: '15' } }),
      ev({ em: '2026-11-30T21:00:00Z', antes: { capitulo: '13' }, depois: { capitulo: '14' } }),
      ev({ em: '2026-11-30T20:00:00Z', antes: { capitulo: '12' }, depois: { capitulo: '13' } })
    ]
    const [d] = agruparHistorico(es, (iso) => iso.slice(0, 10))
    assert.equal(d.itens.length, 1)
    const g = d.itens[0]
    assert.equal(g.tipo, 'grupo')
    if (g.tipo !== 'grupo') return
    assert.deepEqual([g.antes, g.depois], [{ capitulo: '12' }, { capitulo: '15' }])
    assert.equal(g.eventos.length, 3)
  })
  it('outra obra, outro ciclo, outro tipo de evento ou outro dia quebram o grupo', () => {
    const es = [
      ev({ em: '2026-11-30T22:00:00Z' }),
      ev({ em: '2026-11-30T21:30:00Z', obraId: 2 }),
      ev({ em: '2026-11-30T21:00:00Z' }),
      ev({ em: '2026-11-30T20:30:00Z', tipo: 'temporada_concluida' }),
      ev({ em: '2026-11-30T20:00:00Z' }),
      ev({ em: '2026-11-30T19:00:00Z', cicloId: 2 }),
      ev({ em: '2026-11-29T23:00:00Z' })
    ]
    const dias = agruparHistorico(es, (iso) => iso.slice(0, 10))
    assert.deepEqual(dias.map((d) => [d.dia, d.itens.map((i) => i.tipo)]), [
      ['2026-11-30', ['evento', 'evento', 'evento', 'evento', 'evento', 'evento']],
      ['2026-11-29', ['evento']]
    ])
  })
  it('uma correção escondida no meio (salto) não vira intervalo enganoso', () => {
    const es = [
      ev({ em: '2026-11-30T22:00:00Z', antes: { capitulo: '50' }, depois: { capitulo: '51' } }),
      // (correção 13 → 50 escondida no modo "só consumo")
      ev({ em: '2026-11-30T20:00:00Z', antes: { capitulo: '12' }, depois: { capitulo: '13' } })
    ]
    assert.deepEqual(agruparHistorico(es, (iso) => iso.slice(0, 10))[0].itens.map((i) => i.tipo), ['evento', 'evento'])
  })
  it('o dia é o do fuso de quem vê', () => {
    assert.equal(diaLocal('2026-11-30T23:30:00Z', 180), '2026-11-30') // São Paulo (UTC-3)
    assert.equal(diaLocal('2026-11-30T23:30:00Z', -540), '2026-12-01') // Tóquio (UTC+9)
  })
})

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
before(async () => {
  repo = await import('../repo')
})
beforeEach(async () => {
  const { conexao: getDb } = await import('../../database/sql')
  await (await import('../../database/sql')).tx((db) => {
    for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) db.run(`DELETE FROM ${t}`)
  })
  repo.definirRelogio(null)
})
const em = (iso: string): void => repo.definirRelogio(() => new Date(iso))

describe('histórico no banco', () => {
  it('padrão: só consumo; correção, status e cadastro só em "todas"', async () => {
    em('2026-11-01T10:00:00Z')
    const o = await repo.criarObra({ titulo: 'Berserk', tipo: 'manga', status: 'andamento', progresso: { capitulo: '10' } })
    em('2026-11-02T10:00:00Z')
    await repo.avancarProgresso(o.id, 'capitulo')
    await repo.definirProgresso(o.id, { capitulo: '12' }, { correcao: true })
    await repo.atualizarObra(o.id, { status: 'pausado' })
    const consumo = await repo.paginaHistorico({})
    assert.deepEqual(consumo.eventos.map((e) => e.tipo), ['progresso'])
    const todas = await repo.paginaHistorico({ incluirAjustes: true })
    assert.deepEqual(todas.eventos.map((e) => e.tipo).sort(), ['ciclo_iniciado', 'correcao', 'progresso', 'progresso', 'status', 'status'].sort())
    assert.equal(todas.eventos.filter((e) => e.cadastro).length, 3, 'status + ciclo + progresso inicial do cadastro')
  })
  it('progresso inicial de cadastros antigos (antes da nota) também é reconhecido', async () => {
    const o = await repo.criarObra({ titulo: 'Velho', tipo: 'anime', status: 'andamento', progresso: { temporada: 1, episodio: 5 } })
    const { conexao: getDb } = await import('../../database/sql')
    ;(await getDb()).run('UPDATE ent_events SET note = NULL WHERE workId = ?', [o.id])
    assert.equal((await repo.paginaHistorico({})).eventos.filter((e) => e.tipo === 'progresso').length, 0)
  })
  it('paginação por cursor: sem repetir nem pular, mesmo com eventos no mesmo instante', async () => {
    em('2026-11-10T10:00:00Z')
    const o = await repo.criarObra({ titulo: 'One Piece', tipo: 'manga', status: 'andamento' })
    for (let i = 0; i < 7; i++) await repo.avancarProgresso(o.id, 'capitulo') // todos no mesmo instante
    const vistos: number[] = []
    let cursor = null
    let paginas = 0
    do {
      const p: Awaited<ReturnType<typeof repo.paginaHistorico>> = await repo.paginaHistorico({ limite: 3, cursor })
      vistos.push(...p.eventos.map((e) => e.id))
      cursor = p.proximo
      paginas++
    } while (cursor && paginas < 10)
    assert.equal(vistos.length, 7)
    assert.equal(new Set(vistos).size, 7)
    assert.equal(paginas, 3)
  })
  it('filtros: período em instantes (fuso local), tipo, obra e franquia', async () => {
    const f = await repo.criarFranquia({ titulo: 'Duna' })
    em('2026-11-29T10:00:00Z')
    const a = await repo.criarObra({ titulo: 'Duna (filme)', tipo: 'filme', franquiaId: f.id })
    const b = await repo.criarObra({ titulo: 'Outro', tipo: 'anime', status: 'andamento' })
    em('2026-11-30T23:30:00Z') // 1º de dezembro em Tóquio; 30 de novembro em São Paulo
    await repo.avancarProgresso(a.id, 'assistido')
    em('2026-11-30T12:00:00Z')
    await repo.avancarProgresso(b.id, 'episodio')
    // "30/11 em Tóquio" = [2026-11-29T15:00Z, 2026-11-30T15:00Z)
    const toquio = await repo.paginaHistorico({ de: '2026-11-29T15:00:00Z', ate: '2026-11-30T15:00:00Z' })
    assert.deepEqual(toquio.eventos.map((e) => e.obraTitulo), ['Outro'])
    // "30/11 em São Paulo" = [2026-11-30T03:00Z, 2026-12-01T03:00Z)
    const sp = await repo.paginaHistorico({ de: '2026-11-30T03:00:00Z', ate: '2026-12-01T03:00:00Z' })
    assert.equal(sp.eventos.filter((e) => e.tipo === 'filme_assistido').length, 1)
    assert.ok((await repo.paginaHistorico({ franquiaId: f.id })).eventos.every((e) => e.obraId === a.id))
    assert.ok((await repo.paginaHistorico({ obraId: b.id })).eventos.every((e) => e.obraId === b.id))
    assert.ok((await repo.paginaHistorico({ tipoObra: 'filme' })).eventos.every((e) => e.obraTipo === 'filme'))
  })
  it('vários ciclos: cada evento diz o seu ciclo', async () => {
    const o = await repo.criarObra({ titulo: 'Arcane', tipo: 'serie', status: 'concluido', progresso: { temporada: 2, temporadaConcluida: true } })
    em('2026-11-30T10:00:00Z')
    await repo.novoCiclo(o.id)
    await repo.avancarProgresso(o.id, 'episodio')
    const h = (await repo.paginaHistorico({ incluirAjustes: true })).eventos
    assert.ok(h.some((e) => e.cicloNumero === 1) && h.some((e) => e.cicloNumero === 2))
    const consumo = (await repo.paginaHistorico({})).eventos
    assert.ok(consumo.some((e) => e.tipo === 'ciclo_iniciado' && e.cicloNumero === 2), 'reassistir aparece no consumo')
  })
})
