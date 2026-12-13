// LK-102 — migração Links V2 (v50). Só bancos sintéticos em pastas temporárias; nunca a pasta real.
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import initSqlJs, { type Database } from 'sql.js'
import type { BancoSql } from '../../database/bancoSql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-mig-'))

const LEGADO_DDL = `CREATE TABLE links (
  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, url TEXT NOT NULL, checked INTEGER NOT NULL DEFAULT 0,
  tags TEXT NOT NULL DEFAULT '[]', lastOpenedAt TEXT, createdAt TEXT NOT NULL);`

interface LinhaLegada { title: string; url: string; checked: number; tags: string; lastOpenedAt: string | null; createdAt: string }

/** Dados sintéticos cobrindo os casos gerais (tags variadas/ inválidas, URLs sem esquema, duplicatas, datas nulas). */
function sinteticos(n: number): LinhaLegada[] {
  const tagsPossiveis = ['["IA"]', '["ia", " IA "]', '["Vídeo","video"]', '[]', 'não é json', '{"a":1}', '[1, "Curso", null, ""]', '["  Design   System "]']
  const urls = (i: number): string => [
    `https://example.com/artigo/${i}`, `example.org/doc/${i}?v=${i}`, `http://www.example.net/p/${i}#sec`,
    `https://example.com/artigo/${i % 50}`, `https://user:pw@example.com/priv/${i}?token=t${i}`, `http://10.0.0.${i % 250}/painel`,
    'não é uma url'
  ][i % 7]
  return Array.from({ length: n }, (_, i) => ({
    title: i % 11 === 0 ? `Título com acentuação ${i} — ação` : `Link ${i}`,
    url: urls(i),
    checked: i % 3 === 0 ? 1 : 0,
    tags: tagsPossiveis[i % tagsPossiveis.length],
    lastOpenedAt: i % 4 === 0 ? new Date(Date.UTC(2025, 0, 1 + (i % 28))).toISOString() : null,
    createdAt: new Date(Date.UTC(2024, i % 12, 1 + (i % 28))).toISOString()
  }))
}

async function bancoLegado(linhas: LinhaLegada[], extra = ''): Promise<Uint8Array> {
  const SQL = await initSqlJs()
  const db = new SQL.Database()
  db.run(LEGADO_DDL + extra)
  const st = db.prepare('INSERT INTO links (title, url, checked, tags, lastOpenedAt, createdAt) VALUES (?, ?, ?, ?, ?, ?)')
  for (const l of linhas) st.run([l.title, l.url, l.checked, l.tags, l.lastOpenedAt, l.createdAt])
  st.free()
  db.run('PRAGMA user_version = 49')
  const bytes = db.export()
  db.close()
  return bytes
}

function todas<T>(db: Database | BancoSql, sql: string, p: unknown[] = []): T[] {
  const st = db.prepare(sql)
  st.bind(p as never)
  const out: T[] = []
  while (st.step()) out.push(st.getAsObject() as T)
  st.free()
  return out
}

async function abrirEm(bytes: Uint8Array | null): Promise<{ db: BancoSql; dir: string }> {
  const { closeDb, getDb } = await import('../../database/db')
  const { setConfig } = await import('../../config')
  closeDb()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-mig-'))
  if (bytes) fs.writeFileSync(path.join(dir, 'timetracker.db'), bytes)
  setConfig({ dataDir: dir })
  return { db: await getDb(), dir }
}

after(async () => {
  const { closeDb } = await import('../../database/db')
  closeDb()
})

describe('migrações 50 a 52 — banco legado (2.000 links sintéticos)', () => {
  const origem = sinteticos(2000)
  let db: BancoSql
  let dir: string

  it('abre, migra até a versão-alvo e grava cópia pré-migração', async () => {
    // Atualização de um banco v49: tem de chegar à versão-alvo do build (não a um número fixo, que envelhece a
    // cada migração nova) passando pelas migrações 50–52, cujas colunas são conferidas abaixo.
    const { versaoAlvo, prepararMigracoesDeModulos } = await import('../../database/db')
    await prepararMigracoesDeModulos()
    assert.ok(versaoAlvo() >= 52, 'o build inclui as migrações de Links V2')
    ;({ db, dir } = await abrirEm(await bancoLegado(origem)))
    assert.equal(db.exec('PRAGMA user_version')[0].values[0][0], versaoAlvo())
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith(`pre-migracao-v49-v${versaoAlvo()}-`)), 'cópia pré-migração')
    const cols = todas<{ name: string }>(db, 'PRAGMA table_info(links)').map((c) => c.name)
    for (const c of ['purpose', 'urlKey', 'importId', 'originGroup', 'recurrence', 'consumeState', 'queuePosition']) assert.ok(cols.includes(c), `coluna das migrações 50–52: ${c}`)
  })

  it('preserva url, título, checked, tags JSON, datas e ids', () => {
    const rows = todas<LinhaLegada & { id: number }>(db, 'SELECT id, title, url, checked, tags, lastOpenedAt, createdAt FROM links ORDER BY id')
    assert.equal(rows.length, origem.length)
    rows.forEach((r, i) => {
      const o = origem[i]
      assert.equal(r.id, i + 1)
      assert.deepEqual([r.title, r.url, r.checked, r.tags, r.lastOpenedAt, r.createdAt], [o.title, o.url, o.checked, o.tags, o.lastOpenedAt, o.createdAt])
    })
  })

  it('backfill: Inbox, legado, urlKey/domínio/busca, sem contagem retroativa', () => {
    const r = todas<Record<string, unknown>>(db, "SELECT count(*) n FROM links WHERE purpose = 'inbox' AND source = 'legado' AND urlKey IS NOT NULL AND searchText IS NOT NULL AND openCount = 0 AND archivedAt IS NULL AND updatedAt = createdAt")
    assert.equal(r[0].n, origem.length)
    const priv = todas<{ searchText: string; isInternal: number }>(db, "SELECT searchText, isInternal FROM links WHERE url LIKE '%user:pw@%'")
    assert.ok(priv.length > 0)
    for (const p of priv) assert.ok(!p.searchText.includes('pw') && !/token=t\d/.test(p.searchText), 'busca sem credenciais')
    const internos = todas<{ n: number }>(db, "SELECT count(*) n FROM links WHERE url LIKE 'http://10.%' AND isInternal = 1")
    assert.ok(internos[0].n > 0)
  })

  it('tags JSON viram entidades únicas por nameKey, com associações', () => {
    const tags = todas<{ name: string; nameKey: string }>(db, 'SELECT name, nameKey FROM link_tags ORDER BY nameKey')
    assert.deepEqual(tags.map((t) => t.nameKey), ['1', 'curso', 'design system', 'ia', 'video'])
    assert.equal(tags.find((t) => t.nameKey === 'design system')?.name, 'Design System')
    // link com '["ia", " IA "]' tem UMA associação; JSON inválido não perde o link nem cria tag
    const ia = todas<{ n: number }>(db, "SELECT count(*) n FROM link_tag_map m JOIN links l ON l.id = m.linkId JOIN link_tags t ON t.id = m.tagId WHERE l.tags = '[\"ia\", \" IA \"]'")
    const linksIa = origem.filter((o) => o.tags === '["ia", " IA "]').length
    assert.equal(ia[0].n, linksIa)
    const semTag = todas<{ n: number }>(db, "SELECT count(*) n FROM links l WHERE l.tags IN ('não é json', '{\"a\":1}', '[]') AND NOT EXISTS (SELECT 1 FROM link_tag_map m WHERE m.linkId = l.id)")
    assert.equal(semTag[0].n, origem.filter((o) => ['não é json', '{"a":1}', '[]'].includes(o.tags)).length)
  })

  it('integridade referencial e idempotência', async () => {
    assert.equal(db.exec('PRAGMA foreign_key_check').length, 0)
    const antes = todas<{ n: number }>(db, 'SELECT (SELECT count(*) FROM link_tags) + (SELECT count(*) FROM link_tag_map) * 1000 n')[0].n
    const { migrarLinksV2 } = await import('../migracao')
    migrarLinksV2(db)
    const depois = todas<{ n: number }>(db, 'SELECT (SELECT count(*) FROM link_tags) + (SELECT count(*) FROM link_tag_map) * 1000 n')[0].n
    assert.equal(depois, antes)
  })

  it('consultas do código legado continuam funcionando no banco migrado', () => {
    assert.equal(todas(db, 'SELECT * FROM links ORDER BY id ASC').length, origem.length)
    db.run('INSERT INTO links (title, url, checked, tags, createdAt) VALUES (?, ?, 0, ?, ?)', ['Legado', 'https://example.com/novo', '["x"]', new Date().toISOString()])
    const novo = todas<{ purpose: string; source: string }>(db, "SELECT purpose, source FROM links WHERE title = 'Legado'")[0]
    assert.deepEqual(novo, { purpose: 'inbox', source: 'manual' })
    db.run('UPDATE links SET title = ?, url = ?, tags = ? WHERE id = ?', ['T', 'https://example.com/t', '[]', 1])
    db.run('UPDATE links SET checked = ? WHERE id = ?', [1, 1])
  })
})

describe('migração v50 — outros cenários', () => {
  it('banco novo nasce na versão atual com as colunas', async () => {
    const { versaoAlvo } = await import('../../database/db')
    const { db } = await abrirEm(null)
    assert.equal(db.exec('PRAGMA user_version')[0].values[0][0], versaoAlvo())
    const cols = todas<{ name: string }>(db, 'PRAGMA table_info(links)').map((c) => c.name)
    for (const c of ['purpose', 'archivedAt', 'urlKey', 'searchText', 'openCount', 'categoryId', 'importId', 'originGroup', 'recurrence', 'consumeState', 'queuePosition']) assert.ok(cols.includes(c), c)
  })

  it('falha injetada em cada etapa: desfaz tudo e propaga', async () => {
    const { migrarLinksV2 } = await import('../migracao')
    const SQL = await initSqlJs()
    for (const etapa of ['colunas', 'backfill', 'tags'] as const) {
      const db = new SQL.Database(await bancoLegado(sinteticos(50)))
      const { SCHEMA } = await import('../../database/schema')
      db.run(SCHEMA)
      assert.throws(() => migrarLinksV2(db, { falharApos: etapa }), /falha injetada/)
      const cols = todas<{ name: string }>(db, 'PRAGMA table_info(links)').map((c) => c.name)
      assert.ok(!cols.includes('purpose'), `colunas desfeitas (${etapa})`)
      assert.equal(todas<{ n: number }>(db, 'SELECT count(*) n FROM link_tags')[0].n, 0)
      assert.equal(todas<{ n: number }>(db, 'SELECT count(*) n FROM links')[0].n, 50)
      // e depois roda normalmente
      migrarLinksV2(db)
      assert.ok(todas<{ name: string }>(db, 'PRAGMA table_info(links)').some((c) => c.name === 'purpose'))
      db.close()
    }
  })

  it('erro inesperado na abertura: arquivo intacto e versão não sobe', async () => {
    // link_tags pré-existente com schema incompatível → o INSERT da migração falha de verdade
    const bytes = await bancoLegado(sinteticos(20), 'CREATE TABLE link_tags (id INTEGER PRIMARY KEY, outro TEXT);')
    const hash = crypto.createHash('sha256').update(bytes).digest('hex')
    const { closeDb, getDb } = await import('../../database/db')
    const { setConfig } = await import('../../config')
    closeDb()
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-mig-'))
    const arq = path.join(dir, 'timetracker.db')
    fs.writeFileSync(arq, bytes)
    setConfig({ dataDir: dir })
    await assert.rejects(getDb(), (e: Error) => {
      process.stdout.write(`# erro da abertura: ${e.message}\n`)
      return /link_tags|no column named/i.test(e.message)
    })
    assert.equal(crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex'), hash, 'arquivo não foi tocado')
    const SQL = await initSqlJs()
    const reaberto = new SQL.Database(fs.readFileSync(arq))
    assert.equal(reaberto.exec('PRAGMA user_version')[0].values[0][0], 49)
    reaberto.close()
  })
})
