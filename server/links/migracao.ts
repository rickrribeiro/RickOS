/**
 * Links V2 — migração aditiva (LK-102, docs/links/arquitetura.md §3 "Migração e recuperação").
 *
 * - Só ADD COLUMN, índices, backfill e tags JSON → entidades. Nada é apagado/renomeado; `tags` e `checked` ficam.
 * - Tudo num SAVEPOINT: erro = desfaz e PROPAGA (a abertura falha antes de gravar o arquivo; user_version não sobe).
 * - Único erro tolerado: "duplicate column name" (coluna já existente → reexecução).
 * - Backfill idempotente: só linhas com urlKey IS NULL (as anteriores à V2).
 */
import type { BancoSql as Database } from '../database/bancoSql'
import { classificarRisco, dominio, nomeExibido, nomeKey, textoDeBusca, urlKey } from '../../shared/links/url'

export const COLUNAS_LINKS_V2: Array<[string, string]> = [
  ['purpose', "TEXT NOT NULL DEFAULT 'inbox'"],
  ['archivedAt', 'TEXT'],
  ['urlKey', 'TEXT'],
  ['domain', 'TEXT'],
  ['description', 'TEXT'],
  ['note', 'TEXT'],
  ['reason', 'TEXT'],
  ['categoryId', 'INTEGER REFERENCES link_categories(id) ON DELETE SET NULL'],
  ['pinned', 'INTEGER NOT NULL DEFAULT 0'],
  ['sortOrder', 'REAL'],
  ['openCount', 'INTEGER NOT NULL DEFAULT 0'],
  ['updatedAt', 'TEXT'],
  ['source', "TEXT NOT NULL DEFAULT 'manual'"],
  ['isInternal', 'INTEGER NOT NULL DEFAULT 0'],
  ['searchText', 'TEXT']
]

const INDICES = [
  'CREATE INDEX IF NOT EXISTS idx_links_purpose ON links(purpose, archivedAt)',
  'CREATE INDEX IF NOT EXISTS idx_links_urlKey ON links(urlKey)',
  'CREATE INDEX IF NOT EXISTS idx_links_category ON links(categoryId)',
  'CREATE INDEX IF NOT EXISTS idx_links_domain ON links(domain)'
]

function adicionarColuna(db: Database, tabela: string, coluna: string, def: string): void {
  try {
    db.run(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${def}`)
  } catch (e) {
    if (!/duplicate column name/i.test(String((e as Error)?.message ?? e))) throw e
  }
}

function contar(db: Database, sql: string): number {
  const r = db.exec(sql)
  return Number(r[0]?.values?.[0]?.[0] ?? 0)
}

/** Lê o JSON legado de tags; valores não-string viram string; inválido → []. Nunca lança. */
export function tagsLegadas(json: unknown): string[] {
  if (typeof json !== 'string') return []
  try {
    const v = JSON.parse(json)
    if (!Array.isArray(v)) return []
    return v.filter((x) => typeof x === 'string' || typeof x === 'number').map((x) => nomeExibido(String(x))).filter(Boolean)
  } catch {
    return []
  }
}

export interface OpcoesMigracao {
  /** Só para testes: lança depois desta etapa, para provar o rollback. */
  falharApos?: 'colunas' | 'backfill' | 'tags'
}

export function migrarLinksV2(db: Database, opts: OpcoesMigracao = {}): void {
  db.run('SAVEPOINT links_v2')
  try {
    const antes = contar(db, 'SELECT count(*) FROM links')
    for (const [c, def] of COLUNAS_LINKS_V2) adicionarColuna(db, 'links', c, def)
    for (const sql of INDICES) db.run(sql)
    if (opts.falharApos === 'colunas') throw new Error('falha injetada (colunas)')

    const agora = new Date().toISOString()
    const pend = db.prepare('SELECT id, title, url, tags, createdAt FROM links WHERE urlKey IS NULL ORDER BY id')
    const linhas: Array<{ id: number; title: string; url: string; tags: string; createdAt: string }> = []
    while (pend.step()) linhas.push(pend.getAsObject() as never)
    pend.free()

    const upd = db.prepare(
      "UPDATE links SET urlKey = ?, domain = ?, searchText = ?, isInternal = ?, updatedAt = COALESCE(updatedAt, createdAt, ?), source = 'legado' WHERE id = ? AND urlKey IS NULL"
    )
    for (const l of linhas) {
      const url = String(l.url ?? '')
      upd.run([urlKey(url), dominio(url), textoDeBusca({ title: l.title, url }), classificarRisco(url).interno ? 1 : 0, agora, l.id])
    }
    upd.free()
    if (opts.falharApos === 'backfill') throw new Error('falha injetada (backfill)')

    const insTag = db.prepare('INSERT OR IGNORE INTO link_tags (name, nameKey, createdAt) VALUES (?, ?, ?)')
    const idTag = db.prepare('SELECT id FROM link_tags WHERE nameKey = ?')
    const map = db.prepare('INSERT OR IGNORE INTO link_tag_map (linkId, tagId) VALUES (?, ?)')
    for (const l of linhas) {
      for (const nome of tagsLegadas(l.tags)) {
        const key = nomeKey(nome)
        if (!key) continue
        insTag.run([nome, key, agora]) // primeira grafia vista vira o nome exibido
        idTag.bind([key])
        idTag.step()
        const tagId = Number(idTag.get()[0])
        idTag.reset()
        map.run([l.id, tagId])
      }
    }
    insTag.free()
    idTag.free()
    map.free()
    if (opts.falharApos === 'tags') throw new Error('falha injetada (tags)')

    const depois = contar(db, 'SELECT count(*) FROM links')
    if (depois !== antes) throw new Error(`migração Links V2: contagem mudou (${antes} → ${depois})`)
    const orfaos = db.exec('PRAGMA foreign_key_check(link_tag_map)')
    if (orfaos.length && orfaos[0].values.length) throw new Error('migração Links V2: link_tag_map com referência inválida')
    db.run('RELEASE links_v2')
  } catch (e) {
    db.run('ROLLBACK TO links_v2')
    db.run('RELEASE links_v2')
    throw e
  }
}

/**
 * Migração 51 (LK-303): de onde veio cada link importado (importação e grupo/pasta de origem). Aditiva, num
 * SAVEPOINT; só "duplicate column name" é tolerado. A tabela `link_imports` nasce no SCHEMA (tabela nova).
 */
export function migrarLinksV2Importacao(db: Database): void {
  db.run('SAVEPOINT links_v2_51')
  try {
    adicionarColuna(db, 'links', 'importId', 'INTEGER REFERENCES link_imports(id) ON DELETE SET NULL')
    adicionarColuna(db, 'links', 'originGroup', 'TEXT')
    db.run('CREATE INDEX IF NOT EXISTS idx_links_importId ON links(importId)')
    db.run('RELEASE links_v2_51')
  } catch (e) {
    db.run('ROLLBACK TO links_v2_51')
    db.run('RELEASE links_v2_51')
    throw e
  }
}

/**
 * Migração 52 (L4): recorrência dos Primários, consumo do Ver depois e fila prioritária manual. Aditiva, num
 * SAVEPOINT; só "duplicate column name" é tolerado. Tabelas novas (`link_radar_state`, `link_saved_filters`)
 * nascem no SCHEMA.
 */
export function migrarLinksV2Rotina(db: Database): void {
  db.run('SAVEPOINT links_v2_52')
  try {
    for (const [c, def] of [
      ['recurrence', 'TEXT'],
      ['recurLastDoneOn', 'TEXT'],
      ['recurLastOutcome', 'TEXT'],
      ['recurSnoozedUntil', 'TEXT'],
      ['consumeIntent', 'TEXT'],
      ['consumeState', 'TEXT'],
      ['consumedAt', 'TEXT'],
      ['queuePosition', 'REAL'],
      ['queuedAt', 'TEXT']
    ]) adicionarColuna(db, 'links', c, def)
    db.run('CREATE INDEX IF NOT EXISTS idx_links_queue ON links(queuePosition)')
    db.run('RELEASE links_v2_52')
  } catch (e) {
    db.run('ROLLBACK TO links_v2_52')
    db.run('RELEASE links_v2_52')
    throw e
  }
}
