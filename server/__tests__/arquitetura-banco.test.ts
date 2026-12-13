import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'

/**
 * GUARDRAIL da camada de banco (Fase 2, entrega 2.7): domínios só falam com o SQLite por server/database/sql.ts.
 *
 *  1. Driver (sql.js, node:sqlite, better-sqlite3) só é importado dentro de server/database/ e nas exceções
 *     de infraestrutura listadas em INFRA, cada uma com o motivo;
 *  2. Persistência direta (getDb, saveDb, export do driver) só dentro de server/database/: fora dela a
 *     gravação do arquivo é responsabilidade da camada (tx/gravar) e acontece antes de a operação retornar.
 * Precisou de outra exceção? Prefira estender a camada. Nunca adicione um domínio em INFRA para silenciar o teste.
 */
const ROOT = path.resolve(__dirname, '../..')

const INFRA: Record<string, string> = {
  'server/backup/captura.ts': 'abre a CÓPIA do backup para conferir integridade, nunca o banco em uso',
  'server/links/migracao.ts': 'migração 50, executada por database/db.ts durante a abertura do banco (antes da camada)'
}

const DRIVER = /(from\s+|import\(\s*)['"](sql\.js|node:sqlite|better-sqlite3)['"]/
const PERSISTENCIA_DIRETA: RegExp[] = [/\bgetDb\s*\(/, /\bsaveDb\s*\(/, /\bimport\s*\{[^}]*\b(getDb|saveDb)\b[^}]*\}\s*from\s*['"][./]*database\/db['"]/, /\.export\s*\(\s*\)/]

function arquivos(dir: string): string[] {
  const out: string[] = []
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, e.name)
    if (e.isDirectory()) {
      if (e.name === '__tests__' || e.name === 'node_modules') continue
      out.push(...arquivos(rel))
    } else if (/\.(ts|tsx|mts)$/.test(e.name)) out.push(rel)
  }
  return out
}

/** Código sem comentários (menções em comentário não são uso). */
const semComentarios = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

const FONTES = ['server', 'shared', 'src', 'electron'].flatMap(arquivos)
const naCamada = (f: string): boolean => f.startsWith('server/database/')

describe('arquitetura do banco', () => {
  it('driver SQLite só dentro de server/database/ (e da infraestrutura listada)', () => {
    const violacoes = FONTES.filter((f) => !naCamada(f) && !(f in INFRA) && DRIVER.test(semComentarios(fs.readFileSync(path.join(ROOT, f), 'utf8'))))
    assert.deepEqual(violacoes, [], `importam o driver direto (use server/database/sql.ts): ${violacoes.join(', ')}`)
  })

  it('nenhuma persistência direta (getDb/saveDb/export) fora de server/database/', () => {
    const violacoes = FONTES.filter((f) => !naCamada(f)).flatMap((f) => {
      const src = semComentarios(fs.readFileSync(path.join(ROOT, f), 'utf8'))
      return PERSISTENCIA_DIRETA.filter((re) => re.test(src)).map((re) => `${f} (${re.source})`)
    })
    assert.deepEqual(violacoes, [], `persistência fora da camada: ${violacoes.join(', ')}`)
  })

  it('as exceções de infraestrutura existem e ainda precisam do driver (nada de entrada morta)', () => {
    for (const f of Object.keys(INFRA)) {
      const src = semComentarios(fs.readFileSync(path.join(ROOT, f), 'utf8'))
      assert.match(src, DRIVER, `${f} não importa mais o driver: remova-o de INFRA`)
    }
  })

  it('o detector pega os casos que deve pegar (autoteste)', () => {
    assert.ok(DRIVER.test("import type { Database } from 'sql.js'"))
    assert.ok(DRIVER.test("const m = await import('node:sqlite')"))
    assert.ok(DRIVER.test('import Database from "better-sqlite3"'))
    assert.ok(PERSISTENCIA_DIRETA.some((re) => re.test('  saveDb()')))
    assert.ok(PERSISTENCIA_DIRETA.some((re) => re.test("import { getDb } from '../database/db'")))
    assert.ok(PERSISTENCIA_DIRETA.some((re) => re.test('const bytes = db.export()')))
    assert.ok(!PERSISTENCIA_DIRETA.some((re) => re.test(semComentarios('// o saveDb() antigo'))))
  })
})
