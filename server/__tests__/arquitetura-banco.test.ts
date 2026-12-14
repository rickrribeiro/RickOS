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
  'server/backup/captura.ts': 'abre a CÓPIA do backup para conferir integridade, nunca o banco em uso'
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

/**
 * GUARDRAIL das escritas em autocommit (fechamento da Fase 2b). Complementa o detector em tempo de execução
 * (server/database/autocommit.ts) com o que dá para ver no código:
 *  - tx() nunca recebe função async (a transação não pode atravessar um await; o tx também recusa em runtime);
 *  - controle de transação (BEGIN/COMMIT/SAVEPOINT…) por `.run` só dentro de server/database/ e nas migrações
 *    listadas (que rodam sobre o BancoSql da migração, não sobre a Conexao dos domínios);
 *  - requisições RPC e tarefas do agendador abrem uma unidade de trabalho (emUnidade);
 *  - cada exceção `escritasIndependentes` está listada aqui com o motivo (nova exceção = revisão explícita).
 */
const CONTROLE_TX_PERMITIDO: Record<string, string> = {
  'server/links/migracao.ts': 'SAVEPOINT dentro da transação da migração (BancoSql), não da Conexao'
}
const EXCECOES_AUTOCOMMIT: Record<string, number> = {
  'server/automacoes/agendados.ts': 1, // agendamento: marca antes da IA; Inbox e notificação são o desfecho (jobs.test.ts)
  'server/automacoes/regras.ts': 1, // regra: notificação, Inbox e lastFiredAt são avisos independentes (jobs.test.ts)
  'server/services/notifications.ts': 1, // poda idempotente de notificações
  'server/viagens/repo.ts': 1, // poda idempotente do histórico de busca de hospedagem
  'server/memory/jobs.ts': 2, // desfecho do job depois do I/O (sucesso/falha); reconciliação cobre a queda
  'server/memory/agent.ts': 2, // desfecho do lote por produtor depois da IA (sucesso/falha)
  'server/aiconv/runner.ts': 1, // turno do Prompt Runner vive além da requisição; cada gravação é o estado completo (fronteiras-execucao.test.ts)
  'server/confirmacaoLocal.ts': 1 // confirmação local idempotente, gravada antes do valor que libera (fronteiras-execucao.test.ts)
}

describe('escritas em autocommit (estático)', () => {
  const codigo = (f: string): string => semComentarios(fs.readFileSync(path.join(ROOT, f), 'utf8'))
  const servidor = FONTES.filter((f) => f.startsWith('server/'))

  it('tx() nunca recebe função async', () => {
    const violacoes = servidor.filter((f) => /\btx\s*\(\s*async\b/.test(codigo(f)))
    assert.deepEqual(violacoes, [], `tx(async …) em: ${violacoes.join(', ')}`)
  })

  it('BEGIN/COMMIT/ROLLBACK/SAVEPOINT por .run só na camada e nas migrações listadas', () => {
    const re = /\.run\(\s*['"`]\s*(BEGIN|COMMIT|END|ROLLBACK|SAVEPOINT|RELEASE)\b/i
    const violacoes = servidor.filter((f) => !naCamada(f) && !(f in CONTROLE_TX_PERMITIDO) && re.test(codigo(f)))
    assert.deepEqual(violacoes, [], `controle de transação fora do tx(): ${violacoes.join(', ')}`)
    for (const f of Object.keys(CONTROLE_TX_PERMITIDO)) assert.match(codigo(f), re, `${f} não faz mais controle de transação: remova da lista`)
  })

  it('cada requisição RPC e cada tarefa do agendador é uma unidade de trabalho', () => {
    const rpc = codigo('server/rpc.ts')
    assert.match(rpc, /emUnidade\(`rpc \$\{channel\}`/, 'callRpc abre a unidade da requisição')
    assert.match(rpc, /const agendar = [^\n]*emUnidade\(/, 'agendar abre a unidade da tarefa')
    assert.match(rpc, /const repetir = [^\n]*emUnidade\(/, 'repetir abre a unidade da tarefa')
    assert.match(codigo('server/memory/jobs.ts'), /emUnidade\(`job \$\{kind\}`/, 'cada job é uma unidade')
  })

  it('exceções escritasIndependentes só onde listadas, na quantidade listada', () => {
    const uso = Object.fromEntries(
      servidor.filter((f) => f !== 'server/database/autocommit.ts').map((f) => [f, (codigo(f).match(/\bescritasIndependentes\s*\(/g) ?? []).length] as const).filter(([, n]) => n > 0)
    )
    assert.deepEqual(uso, EXCECOES_AUTOCOMMIT)
  })
})
