// LK-309 — exportação JSON: ida e volta (integral) e modo compartilhar sem dados privados. Dados sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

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
  const d = await db.getDb()
  for (const t of ['link_tag_map', 'link_projects', 'link_tags', 'links', 'link_categories', 'link_imports']) d.run(`DELETE FROM ${t}`)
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
