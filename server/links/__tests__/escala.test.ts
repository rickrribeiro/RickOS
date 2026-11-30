// Escala com dados 100% sintéticos (example.com). Mede e IMPRIME os tempos reais (linhas "# bench").
// Limites generosos para não ficar instável; o critério CA-BUSCA-3 (< 50 ms com 5.000) é conferido à parte.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'

process.env.RICKOS_PROIBIR_DADOS_REAIS = '1'
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-escala-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let url: typeof import('../../../shared/links/url')

const PALAVRAS = ['terraform', 'kubernetes', 'arquitetura', 'servidor', 'jogos', 'video', 'curso', 'api', 'design', 'react', 'banco', 'rede']
const r = (i: number, k: number): string => PALAVRAS[(i * 7 + k * 13) % PALAVRAS.length]

async function popular(n: number): Promise<void> {
  const { getDb, saveDb } = await import('../../database/db')
  const db = await getDb()
  for (const t of ['link_tag_map', 'link_tags', 'links', 'link_categories']) db.run(`DELETE FROM ${t}`)
  db.run('BEGIN')
  for (let c = 1; c <= 10; c++) db.run('INSERT INTO link_categories (id, name, nameKey, sortOrder, createdAt) VALUES (?, ?, ?, ?, ?)', [c, `Cat ${c}`, `cat ${c}`, c, '2026-01-01'])
  for (let t = 1; t <= 60; t++) db.run('INSERT INTO link_tags (id, name, nameKey, createdAt) VALUES (?, ?, ?, ?)', [t, `tag${t}`, `tag${t}`, '2026-01-01'])
  const ins = db.prepare(`INSERT INTO links (id, title, url, checked, tags, createdAt, purpose, categoryId, updatedAt, source, urlKey, domain, searchText, note)
    VALUES (?, ?, ?, 0, '[]', ?, ?, ?, ?, 'manual', ?, ?, ?, ?)`)
  const map = db.prepare('INSERT OR IGNORE INTO link_tag_map (linkId, tagId) VALUES (?, ?)')
  const fins = ['inbox', 'primary', 'later', 'library']
  for (let i = 1; i <= n; i++) {
    const u = `https://site${i % 300}.example.com/${r(i, 1)}/${i}?utm_source=x`
    const title = `${r(i, 2)} ${r(i, 3)} guia ${i}`
    const note = `${r(i, 4)} nota sintética`
    const criado = new Date(Date.UTC(2025, i % 12, 1 + (i % 28))).toISOString()
    ins.run([i, title, u, criado, fins[i % 4], (i % 10) + 1, criado, url.urlKey(u), url.dominio(u), url.textoDeBusca({ title, url: u, note }), note])
    for (let k = 0; k < 3; k++) map.run([i, ((i * (k + 3)) % 60) + 1])
  }
  ins.free()
  map.free()
  db.run('COMMIT')
  saveDb()
}

async function medir(rotulo: string, fn: () => Promise<unknown>, rep = 10): Promise<number> {
  await fn() // aquecimento
  const ts: number[] = []
  for (let k = 0; k < rep; k++) {
    const t0 = performance.now()
    await fn()
    ts.push(performance.now() - t0)
  }
  ts.sort((a, b) => a - b)
  const mediana = ts[Math.floor(ts.length / 2)]
  process.stdout.write(`# bench ${rotulo}: mediana ${mediana.toFixed(2)} ms (min ${ts[0].toFixed(2)}, max ${ts[ts.length - 1].toFixed(2)})\n`)
  return mediana
}

before(async () => {
  repo = await import('../repo')
  url = await import('../../../shared/links/url')
})

describe('escala sintética', () => {
  for (const n of [1000, 5000, 20000]) {
    it(`${n} links: busca, filtros, página, contagens e lote`, async () => {
      await popular(n)
      const filtros = { termo: 'kubern', finalidades: ['later' as const, 'inbox' as const], tagIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], tagsModo: 'qualquer' as const }
      const busca = await medir(`${n} termo+2 filtros (página de 100)`, () => repo.listar(filtros, 'recentes', 100, 0))
      await medir(`${n} lista sem filtro (página de 100)`, () => repo.listar({}, 'recentes', 100, 0))
      await medir(`${n} termo em 2 palavras`, () => repo.listar({ termo: 'arquitetura guia' }, 'titulo', 100, 0))
      await medir(`${n} contagens`, () => repo.contagens())
      const pagina = await repo.listar(filtros, 'recentes', 100, 0)
      process.stdout.write(`# bench ${n} resultados do filtro composto: ${pagina.total}\n`)
      assert.ok(pagina.total > 0 && pagina.itens.length > 0)
      // lote: prévia sobre até 1.000 ids (sem gravar)
      const ids = Array.from({ length: Math.min(1000, n) }, (_, i) => i + 1)
      await medir(`${n} prévia de lote (${ids.length} ids)`, () => repo.previaLote(ids, { tipo: 'tags_adicionar', nomes: ['tag1'] }), 5)
      const prev = await repo.previaLote(ids, { tipo: 'finalidade', valor: 'library' })
      const t0 = performance.now()
      await repo.aplicarLote(ids, { tipo: 'finalidade', valor: 'library' }, prev.token)
      process.stdout.write(`# bench ${n} aplicar lote finalidade (${ids.length} ids, inclui saveDb): ${(performance.now() - t0).toFixed(2)} ms\n`)
      assert.ok(busca < 500, `busca ${busca} ms`)
    })
  }
})
