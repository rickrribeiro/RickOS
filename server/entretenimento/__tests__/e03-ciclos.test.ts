import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e03c-'))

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

describe('reassistir e reler: ciclo novo na mesma obra', () => {
  it('série: novo ciclo zerado, anterior preservado (datas, progresso, resultado, eventos)', async () => {
    em('2026-01-10T10:00:00Z')
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento', progresso: { temporada: 3, episodio: 7 } })
    em('2026-02-01T10:00:00Z')
    await repo.avancarProgresso(o.id, 'episodio')
    await repo.atualizarObra(o.id, { status: 'concluido', nota: 5 })
    const antes = await repo.obterObra(o.id)
    em('2026-11-01T10:00:00Z')
    const r = await repo.novoCiclo(o.id)
    assert.equal(r.status, 'andamento')
    assert.equal(r.ciclos, 2)
    assert.equal(r.ciclo?.numero, 2)
    assert.equal(r.ciclo?.progresso.episodio, null)
    assert.equal(r.nota, 5, 'avaliação da obra continua')
    const depois = await repo.obterObra(o.id)
    const c1 = depois.ciclos.find((c) => c.numero === 1)!
    assert.deepEqual(c1, antes.ciclos.find((c) => c.numero === 1))
    assert.equal(c1.resultado, 'concluido')
    assert.equal(c1.progresso.episodio, 8)
    // nenhum evento antigo some; o novo ciclo ganha os seus
    for (const e of antes.eventos) assert.ok(depois.eventos.some((x) => x.id === e.id))
    assert.equal((await repo.listarObras()).length, 1, 'sem obra duplicada')
  })
  it('filme: assistir de novo e marcar assistido conclui o 2º ciclo', async () => {
    const o = await repo.criarObra({ titulo: 'Perfect Days', tipo: 'filme', status: 'concluido' })
    await repo.novoCiclo(o.id)
    const r = await repo.avancarProgresso(o.id, 'assistido')
    assert.equal(r.obra.status, 'concluido')
    const ciclos = (await repo.obterObra(o.id)).ciclos
    assert.deepEqual(ciclos.map((c) => [c.numero, c.resultado, c.progresso.assistido]), [
      [2, 'concluido', true],
      [1, 'concluido', true]
    ])
  })
  it('mangá: reler começa do zero e o capítulo do 1º ciclo fica', async () => {
    const o = await repo.criarObra({ titulo: 'Berserk', tipo: 'manga', status: 'concluido', progresso: { capitulo: '364' } })
    await repo.novoCiclo(o.id)
    const r = await repo.avancarProgresso(o.id, 'capitulo')
    assert.equal(r.obra.ciclo?.progresso.capitulo, '1')
    assert.equal((await repo.obterObra(o.id)).ciclos.find((c) => c.numero === 1)?.progresso.capitulo, '364')
  })
  it('reler com um ciclo em andamento fecha o atual como interrompido (um ciclo ativo por vez)', async () => {
    const o = await repo.criarObra({ titulo: 'Duna', tipo: 'livro', status: 'andamento', progresso: { unidade: 'pagina', pagina: 30 } })
    await repo.novoCiclo(o.id)
    const ciclos = (await repo.obterObra(o.id)).ciclos
    assert.equal(ciclos.filter((c) => !c.terminadoEm).length, 1)
    assert.equal(ciclos.find((c) => c.numero === 1)?.resultado, 'interrompido')
  })
  it('consultar ciclos não altera o progresso atual', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'concluido', progresso: { temporada: 1, episodio: 28 } })
    await repo.novoCiclo(o.id)
    await repo.avancarProgresso(o.id, 'episodio')
    const a = await repo.obterResumo(o.id)
    await repo.obterObra(o.id)
    await repo.listarHistorico({ obraId: o.id, incluirAjustes: true })
    assert.deepEqual((await repo.obterResumo(o.id)).ciclo, a.ciclo)
  })
})

describe('datas conhecidas dos ciclos', () => {
  it('corrige início e conclusão de um ciclo encerrado (evento de atividade, não consumo)', async () => {
    const o = await repo.criarObra({ titulo: 'O Hobbit', tipo: 'livro', status: 'concluido' })
    const det = await repo.obterObra(o.id)
    const c = det.ciclos[0]
    const r = await repo.editarCiclo(c.id, { iniciadoEm: '2024-03-01T12:00:00.000Z', terminadoEm: '2024-04-15T12:00:00.000Z' })
    assert.equal(r.ciclo?.iniciadoEm, '2024-03-01T12:00:00.000Z')
    assert.equal(r.ciclo?.terminadoEm, '2024-04-15T12:00:00.000Z')
    const depois = await repo.obterObra(o.id)
    assert.equal(depois.eventos.length, det.eventos.length + 1)
    assert.equal(depois.eventos[0].tipo, 'ciclo_datas')
    assert.equal((await repo.paginaHistorico({})).eventos.length, 0, 'não aparece como consumo')
  })
  it('recusa fim antes do início, data no futuro e fim em ciclo ativo', async () => {
    const o = await repo.criarObra({ titulo: 'X', tipo: 'livro', status: 'concluido' })
    const c = (await repo.obterObra(o.id)).ciclos[0]
    await assert.rejects(repo.editarCiclo(c.id, { iniciadoEm: '2025-05-01T12:00:00Z', terminadoEm: '2025-04-01T12:00:00Z' }), /antes do início|before|antes del/)
    await assert.rejects(repo.editarCiclo(c.id, { iniciadoEm: '2999-01-01T00:00:00Z' }))
    await assert.rejects(repo.editarCiclo(c.id, { iniciadoEm: 'ontem' }))
    const a = await repo.criarObra({ titulo: 'Y', tipo: 'livro', status: 'andamento' })
    const ca = (await repo.obterObra(a.id)).ciclos[0]
    await assert.rejects(repo.editarCiclo(ca.id, { terminadoEm: '2025-04-01T12:00:00Z' }))
    await assert.rejects(repo.editarCiclo(999_999, {}))
  })
})

describe('desfazer: nunca reverte o que veio depois', () => {
  it('outra aba/dispositivo avançou depois: o desfazer antigo é recusado e nada muda', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'andamento', progresso: { temporada: 1, episodio: 3 } })
    const abaA = await repo.avancarProgresso(o.id, 'episodio') // ep 4
    const abaB = await repo.definirProgresso(o.id, { temporada: 1, episodio: 9 }) // outra aba
    await assert.rejects(repo.desfazer(abaA.desfazer!))
    assert.equal((await repo.obterResumo(o.id)).ciclo?.progresso.episodio, 9)
    assert.ok(abaB.desfazer)
  })
  it('mudança de status depois (outra aba) também bloqueia', async () => {
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento' })
    const r = await repo.avancarProgresso(o.id, 'episodio')
    await repo.atualizarObra(o.id, { status: 'pausado' })
    await assert.rejects(repo.desfazer(r.desfazer!))
    assert.equal((await repo.obterResumo(o.id)).status, 'pausado')
  })
  it('editar as datas do ciclo invalida o desfazer pendente (não volta as datas)', async () => {
    const o = await repo.criarObra({ titulo: 'Livro', tipo: 'livro', status: 'andamento' })
    const r = await repo.definirProgresso(o.id, { unidade: 'pagina', pagina: 10 })
    const c = (await repo.obterObra(o.id)).ciclos[0]
    await repo.editarCiclo(c.id, { iniciadoEm: '2025-01-01T12:00:00.000Z' })
    await assert.rejects(repo.desfazer(r.desfazer!))
    assert.equal((await repo.obterObra(o.id)).ciclos[0].iniciadoEm, '2025-01-01T12:00:00.000Z')
  })
  it('editar metadados depois não é desfeito junto (nota, título, "atualizado em")', async () => {
    em('2026-05-01T10:00:00Z')
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento' })
    const r = await repo.avancarProgresso(o.id, 'episodio')
    em('2026-05-01T10:05:00Z')
    await repo.atualizarObra(o.id, { nota: 4, titulo: 'Dark (Netflix)' })
    const d = await repo.desfazer(r.desfazer!)
    assert.equal(d.nota, 4)
    assert.equal(d.titulo, 'Dark (Netflix)')
    assert.equal(d.atualizadoEm, '2026-05-01T10:05:00.000Z', 'a edição posterior continua sendo a última atualização')
    assert.equal(d.ciclo?.progresso.episodio ?? null, null)
  })
})
