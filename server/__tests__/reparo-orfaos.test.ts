import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import initSqlJs, { type Database } from 'sql.js'
import { diferencas, executar, fotografia, montarRecuperacao, planejar, verificarRecuperacao, violacoes } from '../database/reparo/orfaos'

/**
 * Reparação de órfãos (server/database/reparo/orfaos.ts) num banco sintético: nada de dados reais.
 * O legado é simulado apagando pais com o PRAGMA desligado, como acontecia depois do primeiro export.
 */
const SQL = initSqlJs({ locateFile: () => path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm') })

async function banco(): Promise<Database> {
  const db = new (await SQL).Database()
  db.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE study_topics (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE projects (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE study_nodes (id INTEGER PRIMARY KEY, topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE, title TEXT);
    CREATE TABLE study_flashcards (id INTEGER PRIMARY KEY, topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE, nodeId INTEGER REFERENCES study_nodes(id) ON DELETE SET NULL, front TEXT);
    CREATE TABLE study_card_states (id INTEGER PRIMARY KEY, cardId INTEGER NOT NULL REFERENCES study_flashcards(id) ON DELETE CASCADE, due TEXT);
    CREATE TABLE study_notes (id INTEGER PRIMARY KEY, topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE, nodeId INTEGER REFERENCES study_nodes(id) ON DELETE CASCADE, content TEXT);
    CREATE TABLE project_events (id INTEGER PRIMARY KEY, projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, kind TEXT);
    CREATE TABLE outra (id INTEGER PRIMARY KEY, x TEXT);
    INSERT INTO study_topics VALUES (1, 'vivo'), (2, 'excluido');
    INSERT INTO projects VALUES (1, 'vivo'), (2, 'excluido');
    INSERT INTO study_nodes VALUES (10, 1, 'n vivo'), (20, 2, 'n do excluido'), (21, 2, 'n do excluido 2');
    INSERT INTO study_flashcards VALUES (100, 1, 10, 'vivo'), (200, 2, 20, 'do excluido');
    INSERT INTO study_card_states VALUES (1000, 100, 'x'), (2000, 200, 'x');
    INSERT INTO study_notes VALUES (1, 1, 10, 'nota viva'), (2, 2, NULL, 'nota do excluido');
    INSERT INTO project_events VALUES (1, 1, 'vivo'), (2, 2, 'orfao'), (3, 2, 'orfao');
    INSERT INTO outra VALUES (1, 'intocada');
  `)
  // legado: pais somem sem cascata (pragma desligado). O nó 30 nunca existiu (flashcard 101 → SET NULL).
  db.run('PRAGMA foreign_keys = OFF')
  db.run("DELETE FROM study_topics WHERE id = 2; DELETE FROM projects WHERE id = 2; INSERT INTO study_flashcards VALUES (101, 1, 30, 'vivo com nó apagado')")
  db.run('PRAGMA foreign_keys = ON')
  return db
}

describe('reparação de órfãos · plano derivado do banco atual', () => {
  it('conta violações e registros distintos separadamente; CASCADE → excluir; SET NULL com tópico válido → anular; filhos em cascata entram no plano', async () => {
    const db = await banco()
    const p = planejar(db)
    assert.deepEqual(p.bloqueios, [])
    // violações: nós 20,21 (topicId), flashcard 200 (topicId), 101 (nodeId), nota 2 (topicId), eventos 2,3
    assert.equal(p.violacoes, 7)
    const resumo = p.registros.map((r) => `${r.tabela}#${r.rowid}:${r.acao.tipo}${r.acao.tipo === 'anular' ? `(${r.acao.colunas})` : ''}:${r.origem}`)
    assert.deepEqual(resumo, [
      'project_events#2:excluir:violacao',
      'project_events#3:excluir:violacao',
      'study_card_states#2000:excluir:cascata',
      'study_flashcards#101:anular(nodeId):violacao',
      'study_flashcards#200:excluir:violacao',
      'study_nodes#20:excluir:violacao',
      'study_nodes#21:excluir:violacao',
      'study_notes#2:excluir:violacao'
    ])
    assert.deepEqual(p.paisAusentes, { projects: 1, study_nodes: 1, study_topics: 1 })
    assert.match(p.sha, /^[a-f0-9]{64}$/)
    assert.equal(planejar(db).sha, p.sha, 'determinístico')
  })

  it('simulação termina em ROLLBACK (nada muda); aplicar zera o check e muda EXATAMENTE o planejado', async () => {
    const db = await banco()
    const antes = fotografia(db)
    const p = planejar(db)
    const sim = executar(db, p, false)
    assert.equal(sim.aplicado, false)
    assert.equal(sim.violacoesDepois, 0)
    assert.deepEqual(sim.efeitosInesperados, [])
    assert.deepEqual(diferencas(antes, fotografia(db)), { excluidos: [], alterados: [], inseridos: [] }, 'simulação não altera nada')
    const r = executar(db, p, true)
    assert.equal(r.aplicado, true)
    assert.equal(violacoes(db).length, 0)
    const d = diferencas(antes, fotografia(db))
    assert.deepEqual(d.alterados, ['study_flashcards#101'])
    assert.equal(d.excluidos.length, 7)
    assert.equal(db.exec('SELECT nodeId FROM study_flashcards WHERE id = 101')[0].values[0][0], null)
    assert.equal(db.exec("SELECT x FROM outra")[0].values[0][0], 'intocada')
    assert.equal(planejar(db).violacoes, 0, 'idempotente: depois de aplicar não há o que fazer')
  })

  it('arquivo de recuperação: guarda as linhas inteiras antes da alteração e detecta adulteração', async () => {
    const db = await banco()
    const p = planejar(db)
    const rec = montarRecuperacao(db, p, { arquivo: 'x.db', sha256: 'h' }, '2026-11-29T00:00:00Z')
    assert.deepEqual(verificarRecuperacao(JSON.parse(JSON.stringify(rec)), p), [])
    assert.equal(rec.registros.find((x) => x.tabela === 'study_notes')!.linha.content, 'nota do excluido')
    const adulterado = JSON.parse(JSON.stringify(rec))
    adulterado.registros[0].linha.kind = 'mudou'
    assert.match(verificarRecuperacao(adulterado, p).join(' '), /hash dos registros não confere/)
    const incompleto = { ...rec, registros: rec.registros.slice(1) }
    incompleto.registrosSha256 = (await import('node:crypto')).createHash('sha256').update(JSON.stringify(incompleto.registros)).digest('hex')
    assert.match(verificarRecuperacao(incompleto, p).join(' '), /ausente do arquivo/)
  })

  it('cascata que atingiria registro de tópico existente: bloqueia e não executa (decisão humana)', async () => {
    const db = await banco()
    // nota de um tópico VIVO ligada a um nó órfão: a cascata do nó a apagaria
    db.run("INSERT INTO study_notes VALUES (3, 1, 20, 'nota viva presa a nó órfão')")
    const p = planejar(db)
    assert.ok(p.bloqueios.some((b) => b.includes('study_notes#3') && b.includes('decisão humana')))
    assert.throws(() => executar(db, p, true), /bloqueio/)
    assert.equal(db.exec('SELECT COUNT(*) FROM study_notes')[0].values[0][0], 3, 'nada alterado')
  })

  it('FK sem ação de exclusão (NO ACTION) com pai ausente: bloqueia', async () => {
    const db = await banco()
    db.run('CREATE TABLE ligacao (id INTEGER PRIMARY KEY, topicId INTEGER REFERENCES study_topics(id))')
    db.run('PRAGMA foreign_keys = OFF; INSERT INTO ligacao VALUES (1, 999); PRAGMA foreign_keys = ON')
    const p = planejar(db)
    assert.ok(p.bloqueios.some((b) => b.startsWith('ligacao#1') && b.includes('NO ACTION')))
  })

  it('o sha do plano vincula conjunto, ações e CONTEÚDO dos afetados; mudança em registro não afetado não o altera', async () => {
    const db = await banco()
    const a = planejar(db)
    db.run("UPDATE outra SET x = 'mudou' WHERE id = 1")
    assert.equal(planejar(db).sha, a.sha, 'registro fora do plano não muda o sha (e não é tocado)')
    db.run("UPDATE project_events SET kind = 'editado' WHERE id = 2")
    const b = planejar(db)
    assert.notEqual(b.sha, a.sha, 'conteúdo de registro afetado muda o sha')
    assert.equal(b.shaEstrutural, a.shaEstrutural, 'a estrutura (tabela, linha, ação) é a mesma')
    db.run("PRAGMA foreign_keys = OFF; INSERT INTO project_events VALUES (4, 2, 'novo'); PRAGMA foreign_keys = ON")
    assert.notEqual(planejar(db).shaEstrutural, a.shaEstrutural, 'registro afetado novo muda a estrutura')
  })
})

describe('reparação de órfãos · CLI (scripts/reparar-orfaos.ts)', () => {
  it('simulação não toca o arquivo; aplicar é recusado com o app vivo (trava), sem o sha aprovado, e funciona com ele', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orfaos-cli-'))
    const arq = path.join(dir, 'b.db')
    fs.writeFileSync(arq, Buffer.from((await banco()).export()))
    const sha = (): string => crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex')
    const cli = (...a: string[]) => spawnSync(process.execPath, ['--import', 'tsx', path.resolve(__dirname, '../../scripts/reparar-orfaos.ts'), '--banco', arq, '--saida', path.join(dir, 'saida'), ...a], { encoding: 'utf8' })
    const antes = sha()
    const sim = cli()
    assert.equal(sim.status, 0, sim.stderr)
    const plano = (JSON.parse(sim.stdout) as { planoSha: string }).planoSha
    assert.equal(sha(), antes, 'simulação não altera o arquivo')
    assert.equal(fs.statSync(path.join(dir, 'saida')).mode & 0o777, 0o700)
    assert.ok(fs.readdirSync(path.join(dir, 'saida')).some((f) => /^recuperacao-[a-f0-9]{12}\.json$/.test(f)))
    fs.writeFileSync(`${arq}.lock`, JSON.stringify({ pid: process.pid }))
    assert.match(cli('--aplicar', '--plano', plano).stderr, /Outro processo \(pid \d+\).*Pare o app/)
    fs.rmSync(`${arq}.lock`)
    assert.match(cli('--aplicar', '--plano', 'x').stderr, /--plano não confere/)
    assert.equal(sha(), antes)
    const ap = cli('--aplicar', '--plano', plano)
    assert.equal(ap.status, 0, ap.stderr)
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('b.db.pre-orfaos-')), 'cópia de segurança antes de gravar')
    assert.match(cli().stdout, /nada a fazer/)
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('banco em WAL com escritas só no -wal (app aberto/encerrado sem checkpoint): recusa nos dois modos sem tocar em nada; banco WAL limpo é reparado', async () => {
    const { DatabaseSync } = await import('node:sqlite')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orfaos-wal-'))
    const arq = path.join(dir, 'b.db')
    fs.writeFileSync(arq, Buffer.from((await banco()).export()))
    const segura = new DatabaseSync(arq) // outro processo/conexão com WAL ativo e uma escrita não transferida
    segura.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; INSERT INTO outra VALUES (2, 'só no WAL')")
    const hash = (f: string): string => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    const antes = [hash(arq), hash(`${arq}-wal`)]
    const cli = (...a: string[]) => spawnSync(process.execPath, ['--import', 'tsx', path.resolve(__dirname, '../../scripts/reparar-orfaos.ts'), '--banco', arq, '--saida', path.join(dir, 'saida'), ...a], { encoding: 'utf8' })
    for (const r of [cli(), cli('--aplicar', '--plano', 'qualquer')]) {
      assert.equal(r.status, 2)
      assert.match(r.stderr, /escritas confirmadas só no WAL/)
    }
    assert.deepEqual([hash(arq), hash(`${arq}-wal`)], antes, 'nada tocado')
    segura.close() // encerramento normal: checkpoint, -wal some
    const plano = (JSON.parse(cli().stdout) as { planoSha: string }).planoSha
    const ap = cli('--aplicar', '--plano', plano)
    assert.equal(ap.status, 0, ap.stderr)
    const d = new DatabaseSync(arq, { readOnly: true })
    assert.equal(d.prepare('PRAGMA foreign_key_check').all().length, 0)
    assert.equal((d.prepare('SELECT x FROM outra WHERE id = 2').get() as { x: string }).x, 'só no WAL', 'o que estava no WAL foi preservado')
    d.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('falha na verificação do temporário ou na verificação final: o banco fica (ou volta) exatamente como estava', async () => {
    for (const falha of ['temporario', 'final']) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orfaos-falha-'))
      const arq = path.join(dir, 'b.db')
      fs.writeFileSync(arq, Buffer.from((await banco()).export()))
      const antes = crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex')
      const run = (env: Record<string, string>, ...a: string[]) => spawnSync(process.execPath, ['--import', 'tsx', path.resolve(__dirname, '../../scripts/reparar-orfaos.ts'), '--banco', arq, '--saida', path.join(dir, 'saida'), ...a], { encoding: 'utf8', env: { ...process.env, ...env } })
      const plano = (JSON.parse(run({}).stdout) as { planoSha: string }).planoSha
      const r = run({ RICKOS_TESTE_FALHA_REPARO: falha }, '--aplicar', '--plano', plano)
      assert.equal(r.status, 2)
      assert.match(r.stderr, falha === 'temporario' ? /o original não foi tocado/ : /restaurado da cópia .* \(sha confere\)/)
      assert.equal(crypto.createHash('sha256').update(fs.readFileSync(arq)).digest('hex'), antes, falha)
      assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('.tmp-')), [], 'sem temporários')
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('escritor vivo sem trava e sem arquivo aberto (sql.js em memória): detectado pelo processo e pelo diretório de dados', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'orfaos-escritor-'))
    const arq = path.join(dir, 'b.db')
    fs.writeFileSync(arq, Buffer.from((await banco()).export()))
    const { spawn } = await import('node:child_process')
    const falso = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)', 'server/main.ts'], { env: { ...process.env, RICKOS_DATA_DIR: fs.realpathSync(dir) }, stdio: 'ignore' })
    try {
      await new Promise((r) => setTimeout(r, 300))
      const cli = spawnSync(process.execPath, ['--import', 'tsx', path.resolve(__dirname, '../../scripts/reparar-orfaos.ts'), '--banco', arq, '--saida', path.join(dir, 'saida'), '--aplicar', '--plano', 'x'], { encoding: 'utf8' })
      assert.match(cli.stderr, new RegExp(`processos que podem escrever neste banco.*pid ${falso.pid}`))
    } finally {
      falso.kill()
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

