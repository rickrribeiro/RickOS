// LK-309 — exportação JSON: ida e volta (integral) e modo compartilhar sem dados privados. Dados sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import * as camadaSql from '../../database/sql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-exp-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let exp: typeof import('../exportacao')
let imp: typeof import('../importacao')
let repo: typeof import('../repo')
let db: typeof import('../../database/db')

before(async () => {
  exp = await import('../exportacao')
  imp = await import('../importacao')
  repo = await import('../repo')
  db = await import('../../database/db')
})

const limpar = async (): Promise<void> => {
  await camadaSql.tx((d) => {
    for (const t of ['link_tag_map', 'link_projects', 'link_tags', 'link_collection_items', 'links', 'link_categories', 'link_imports']) d.run(`DELETE FROM ${t}`)
  })
}

describe('exportação JSON', () => {
  it('integral: ida e volta preserva finalidade, categoria, tags, nota, arquivamento e datas', async () => {
    await limpar()
    const cat = await repo.criarCategoria({ name: 'Leituras' })
    const a = await repo.criar({ url: 'https://example.com/a', title: 'A sintético', purpose: 'library', note: 'nota sintética', categoryId: cat.id, tags: ['Guia'] })
    const b = await repo.criar({ url: 'https://example.org/b', title: 'B sintético' })
    await repo.arquivar(b.id, true)
    const { arquivo } = await exp.exportar({ escopo: 'tudo', modo: 'integral' })
    assert.equal(arquivo.links.length, 2)
    await limpar()
    const p = await imp.previaDeTexto(JSON.stringify(arquivo))
    const r = await imp.aplicar(p.id, { reqId: 'req-exp-1', destino: 'inbox', restaurarJson: true })
    assert.ok(!('previaMudou' in r))
    const todos = (await repo.listar({ arquivados: 'todos' }, 'titulo')).itens
    const a2 = todos.find((l) => l.url === 'https://example.com/a')!
    assert.deepEqual([a2.purpose, a2.note, a2.tags.map((t) => t.name), a2.createdAt], ['library', 'nota sintética', ['Guia'], a.createdAt])
    assert.equal((await repo.listarCategorias()).find((c) => c.id === a2.categoryId)?.name, 'Leituras')
    assert.ok(todos.find((l) => l.url === 'https://example.org/b')!.archivedAt)
  })
  it('integral (tudo): ida e volta com recorrência, consumo, fila, coleções, sessões e filtros salvos', async () => {
    await limpar()
    await camadaSql.tx((d) => {
      for (const t of ['link_collections', 'link_sessions', 'link_saved_filters']) d.run(`DELETE FROM ${t}`)
    })
    const { criarColecao } = await import('../colecoes')
    const { criarSessao } = await import('../sessoes')
    const rot = await import('../rotina')
    const tag = (await repo.criarTag('Vídeo')).id
    const a = await repo.criar({ url: 'https://example.com/rec', purpose: 'primary', recurrence: { tipo: 'mensal', dia: 31, inicio: '2026-01-01' } })
    const b = await repo.criar({ url: 'https://example.com/ler', purpose: 'later', consumeIntent: 'ler', consumeState: 'in_progress', tags: ['Vídeo'] })
    await rot.adicionarFila([b.id])
    const col = await criarColecao({ name: 'Favoritos', favorite: true, color: '#123456' }, [b.id, a.id])
    await criarSessao({ name: 'Sessão sintética', source: 'safari', capturedAt: '2026-05-01T10:00:00.000Z', itens: [{ url: 'https://example.net/x', title: 'X', windowIndex: 1 }] })
    await rot.criarFiltro('Por tag e coleção', { tagIds: [tag], colecaoId: col.id }, true)
    await camadaSql.tx((d) => {
      d.run("INSERT INTO link_enrichment (linkId, summary, keyPoints, keywords, searchText, generatedAt) VALUES (?, 'Resumo sintético', '[\"Conceito\"]', '[\"chave\"]', 'resumo sintetico', '2026-05-01T00:00:00.000Z')", [b.id])
      d.run("INSERT INTO study_topics (name, createdAt) VALUES ('Estudo sintético', '2026-01-01')")
      d.run("INSERT INTO link_study (linkId, topicId, createdAt) VALUES (?, (SELECT max(id) FROM study_topics), '2026-01-01')", [b.id])
    })
    const { arquivo } = await exp.exportar({ escopo: 'tudo', modo: 'integral' })
    await limpar()
    await camadaSql.tx((d) => {
      for (const t of ['link_collections', 'link_sessions', 'link_saved_filters', 'link_enrichment', 'link_study']) d.run(`DELETE FROM ${t}`)
    })
    const p = await imp.previaDeTexto(JSON.stringify(arquivo))
    assert.ok(!('previaMudou' in (await imp.aplicar(p.id, { reqId: 'req-exp-l5-1', destino: 'inbox', restaurarJson: true }))))
    const todos = (await repo.listar({ arquivados: 'todos' })).itens
    const a2 = todos.find((l) => l.url === 'https://example.com/rec')!
    const b2 = todos.find((l) => l.url === 'https://example.com/ler')!
    assert.deepEqual(a2.recurrence, { tipo: 'mensal', dia: 31, inicio: '2026-01-01' })
    assert.deepEqual([b2.consumeIntent, b2.consumeState, b2.queuePosition !== null], ['ler', 'in_progress', true])
    assert.deepEqual([b2.resumo?.summary, b2.resumo?.keywords], ['Resumo sintético', ['chave']])
    assert.equal((await repo.listar({ termo: 'resumo sintetico' })).total, 1, 'resumo restaurado entra na busca')
    assert.equal(Object.values((await camadaSql.conexao()).one(`SELECT count(*) FROM link_study WHERE linkId = ${b2.id}`) ?? {})[0], 1, 'vínculo com Estudos restaurado pelo nome')
    const { listarColecoes, membros } = await import('../colecoes')
    const [c2] = await listarColecoes()
    assert.deepEqual([c2.name, c2.favorite, c2.color], ['Favoritos', true, '#123456'])
    assert.deepEqual((await membros(c2.id)).map((l) => l.url), ['https://example.com/ler', 'https://example.com/rec'], 'ordem preservada')
    const { listarSessoes, itensDaSessao } = await import('../sessoes')
    const [s2] = await listarSessoes()
    assert.deepEqual((await itensDaSessao(s2.id)).map((i) => [i.url, i.windowIndex]), [['https://example.net/x', 1]])
    assert.equal((await repo.listar({ arquivados: 'todos' })).total, 2, 'item de sessão não virou link')
    const [f2] = await rot.listarFiltros()
    const novaTag = (await repo.listarTags()).find((x) => x.name === 'Vídeo')!.id
    assert.deepEqual(f2.query, { tagIds: [novaTag], colecaoId: c2.id }, 'ids remapeados pelo nome')
  })
  it('compartilhar: sem nota/datas/aberturas; links sensíveis ou internos omitidos; escopo por ids', async () => {
    await limpar()
    const a = await repo.criar({ url: 'https://example.com/publico', title: 'Público', note: 'NOTA-PRIVADA-SINTETICA' })
    const s = await repo.criar({ url: 'https://example.com/x?token=TOKEN-SINTETICO' })
    const i = await repo.criar({ url: 'http://10.0.0.5/painel' })
    await repo.criar({ url: 'https://example.com/fora' })
    const r = await exp.exportar({ escopo: 'ids', ids: [a.id, s.id, i.id], modo: 'compartilhar' })
    assert.equal(r.omitidos, 2)
    assert.deepEqual(r.arquivo.links.map((l) => l.url), ['https://example.com/publico'])
    const txt = JSON.stringify(r.arquivo)
    for (const proibido of ['NOTA-PRIVADA', 'TOKEN-SINTETICO', '10.0.0.5', 'criadoEm', 'aberturas']) assert.ok(!txt.includes(proibido), proibido)
  })
})
