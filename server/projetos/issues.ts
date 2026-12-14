import { conexao, gravarAgora, tx, type Conexao } from '../database/sql'

/**
 * Espelho das issues do GitHub e issues locais (tabela github_issues, do módulo projetos).
 * Movido de server/database/queries.ts sem mudança de comportamento (Fase 5, Onda 5; diferencial em
 * server/__tests__/diferencial-onda5.test.ts).
 */

function getOne<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T | null {
  return db.one<T>(sql, params)
}

function getAll<T>(db: Conexao, sql: string, params: (string | number | null)[] = []): T[] {
  return db.all<T>(sql, params)
}

function run(db: Conexao, sql: string, params: (string | number | null)[] = []): void {
  gravarAgora(db, sql, params)
}

// ── GitHub issues (read-only mirror) ────────────────────────────────────────────

export interface DbGithubIssue {
  id: number
  number: number
  title: string
  state: string
  repo: string
  url: string | null
  labels: string | null // JSON array
  milestone: string | null
  updatedAt: string | null
  local: number
  body: string | null
}

export async function getGithubIssues(): Promise<DbGithubIssue[]> {
  const db = await conexao()
  return getAll<DbGithubIssue>(db, 'SELECT * FROM github_issues ORDER BY local DESC, updatedAt DESC')
}

/** Create a local-only issue (negative id so it never collides with GitHub ids). */
export async function createLocalIssue(repo: string, title: string, body: string | null): Promise<DbGithubIssue> {
  const db = await conexao()
  const minRow = getOne<{ m: number | null }>(db, 'SELECT MIN(id) as m FROM github_issues WHERE id < 0')
  const id = (minRow?.m ?? 0) - 1
  run(
    db,
    `INSERT INTO github_issues (id, number, title, state, repo, url, labels, milestone, updatedAt, local, body)
     VALUES (?, 0, ?, 'open', ?, NULL, '[]', NULL, ?, 1, ?)`,
    [id, title, repo, new Date().toISOString(), body]
  )
  return getOne<DbGithubIssue>(db, 'SELECT * FROM github_issues WHERE id = ?', [id])!
}

/** Mark a local issue as existing on GitHub after creation. */
export async function markIssueOnGithub(id: number, url: string, number: number): Promise<void> {
  const db = await conexao()
  run(db, 'UPDATE github_issues SET url = ?, number = ? WHERE id = ?', [url, number, id])
}

export async function deleteGithubIssue(id: number): Promise<void> {
  const db = await conexao()
  run(db, 'DELETE FROM github_issues WHERE id = ?', [id])
}

/** Full replace of the GitHub mirror — keeps local (in-app) issues. */
export async function replaceGithubIssues(issues: DbGithubIssue[]): Promise<void> {
  return tx((db) => {
    run(db, 'DELETE FROM github_issues WHERE local = 0')
    for (const i of issues) {
      run(
        db,
        `INSERT INTO github_issues (id, number, title, state, repo, url, labels, milestone, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [i.id, i.number, i.title, i.state, i.repo, i.url, i.labels, i.milestone, i.updatedAt]
      )
    }
  })
}

/** Incremental merge: insert new issues and update changed ones (keyed on GitHub id). */
export async function upsertGithubIssues(issues: DbGithubIssue[]): Promise<void> {
  return tx((db) => {
    for (const i of issues) {
      run(
        db,
        `INSERT OR REPLACE INTO github_issues (id, number, title, state, repo, url, labels, milestone, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [i.id, i.number, i.title, i.state, i.repo, i.url, i.labels, i.milestone, i.updatedAt]
      )
    }
  })
}
