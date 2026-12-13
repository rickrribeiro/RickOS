import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Integridade referencial do banco inteiro (correção central em db.ts), em banco descartável:
 * o `db.export()` do sql.js (saveDb) reabre a conexão e zerava o PRAGMA foreign_keys; com
 * RICKOS_INTEGRIDADE_REFERENCIAL=1 a configuração da conexão é reaplicada depois de cada export.
 */
const dir = isolateDb('integridade')
const arquivo = path.join(dir, 'timetracker.db')
process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
let dbm: typeof import('../../database/db')
let sql: typeof import('../sql')
// carregado DEPOIS do isolateDb (a ordem de carga importa para a pasta de dados)
// eslint-disable-next-line @typescript-eslint/no-require-imports
const nativo = (require('../../database/db') as typeof import('../../database/db')).motorDoBanco() === 'nativo'
/** Mecanismos que só existem no sql.js (export que reabre a conexão; marca de arquivo por mtime/tamanho). */
const soSqlJs = { skip: nativo && 'só no sql.js: no nativo não há export nem gravação do arquivo inteiro (equivalentes em persistencia-atomica e sql-camada)' }
const fk = async (): Promise<number> => (await dbm.getDb()).exec('PRAGMA foreign_keys')[0].values[0][0] as number

before(async () => {
  dbm = await import('../../database/db')
  sql = await import('../sql')
})

async function topico(nome = 't'): Promise<number> {
  return sql.tx((db) => sql.exec(db, "INSERT INTO study_topics (name, status, createdAt) VALUES (?, 'studying', 'x')", [nome]))
}

describe('integridade referencial · correção central', () => {
  it('FKs continuam ativas depois de saveDb/export, várias vezes; funções registradas também', async () => {
    assert.equal(await fk(), 1)
    for (let i = 0; i < 3; i++) {
      dbm.saveDb()
      assert.equal(await fk(), 1)
    }
    assert.equal((await dbm.getDb()).exec("SELECT ulower('AÇÃO')")[0].values[0][0], 'ação')
  })

  it('inserção e atualização com pai inexistente são recusadas', async () => {
    const t = await topico()
    await assert.rejects(sql.tx((db) => sql.exec(db, "INSERT INTO study_nodes (topicId, title, createdAt) VALUES (999999, 'n', 'x')")), /FOREIGN KEY/)
    const n = await sql.tx((db) => sql.exec(db, "INSERT INTO study_nodes (topicId, title, createdAt) VALUES (?, 'n', 'x')", [t]))
    await assert.rejects(sql.tx((db) => sql.exec(db, 'UPDATE study_nodes SET topicId = 999999 WHERE id = ?', [n])), /FOREIGN KEY/)
  })

  it('transação: violação no meio desfaz tudo (rollback), e o pragma segue ativo depois', async () => {
    const antes = await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_topics')!.n)
    await assert.rejects(
      sql.tx((db) => {
        sql.exec(db, "INSERT INTO study_topics (name, status, createdAt) VALUES ('dentro', 'studying', 'x')")
        sql.exec(db, "INSERT INTO study_nodes (topicId, title, createdAt) VALUES (999999, 'n', 'x')")
      }),
      /FOREIGN KEY/
    )
    assert.equal(await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_topics')!.n), antes)
    assert.equal(await fk(), 1)
  })

  it('ON DELETE CASCADE e SET NULL disparam depois de saves (antes não disparavam)', async () => {
    const t = await topico('cascata')
    const n = await sql.tx((db) => sql.exec(db, "INSERT INTO study_nodes (topicId, title, createdAt) VALUES (?, 'n', 'x')", [t]))
    await sql.tx((db) => sql.exec(db, "INSERT INTO study_flashcards (topicId, nodeId, front, back, createdAt) VALUES (?, ?, 'f', 'b', 'x')", [t, n]))
    dbm.saveDb()
    await sql.tx((db) => sql.exec(db, 'DELETE FROM study_nodes WHERE id = ?', [n]))
    assert.equal(await sql.read((db) => sql.one<{ nodeId: number | null }>(db, 'SELECT nodeId FROM study_flashcards WHERE topicId = ?', [t])!.nodeId), null, 'SET NULL')
    await sql.tx((db) => sql.exec(db, 'DELETE FROM study_topics WHERE id = ?', [t]))
    assert.equal(await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_flashcards WHERE topicId = ?', [t])!.n), 0, 'CASCADE')
  })

  it('saveDb com transação aberta é recusado (o export descartaria a transação em silêncio)', soSqlJs, async () => {
    const db = await dbm.getDb()
    db.run('BEGIN')
    assert.throws(() => dbm.saveDb(), /transação aberta/)
    db.run('ROLLBACK')
    dbm.saveDb()
  })

  it('reinício e restauração reabrem com integridade', async () => {
    dbm.saveDb()
    const bytes = fs.readFileSync(arquivo)
    dbm.closeDb()
    assert.equal(await fk(), 1)
    assert.equal((await (await import('../../database/substituicao')).substituirBanco(bytes, 'importacao')).ok, true)
    assert.equal(await fk(), 1)
  })

  it('órfãos preexistentes: foreign_key_check os lista; mudar coluna que não é chave segue possível; mudar a chave para outro inexistente não', async () => {
    const db = await dbm.getDb()
    const t = await topico('orfao')
    const n = await sql.tx((d) => sql.exec(d, "INSERT INTO study_nodes (topicId, title, createdAt) VALUES (?, 'n', 'x')", [t]))
    // simula o legado: o tópico some sem cascata (pragma desligado, como acontecia depois do primeiro save)
    db.run('PRAGMA foreign_keys = OFF')
    db.run(`DELETE FROM study_topics WHERE id = ${t}`)
    db.run('PRAGMA foreign_keys = ON')
    assert.ok((db.exec('PRAGMA foreign_key_check(study_nodes)')[0]?.values ?? []).some((v) => v[1] === n))
    await sql.tx((d) => sql.exec(d, "UPDATE study_nodes SET title = 'renomeado' WHERE id = ?", [n]))
    await assert.rejects(sql.tx((d) => sql.exec(d, 'UPDATE study_nodes SET topicId = 888888 WHERE id = ?', [n])), /FOREIGN KEY/)
    // limpeza do teste (nunca automática no banco real)
    await sql.tx((d) => sql.exec(d, 'DELETE FROM study_nodes WHERE id = ?', [n]))
  })

  it('exclusão explícita de tópico v2 (ordem de queries.deleteStudyTopic) funciona com as FKs NO ACTION ativas', async () => {
    const q = await import('../../database/queries')
    const t = await topico('v2')
    await sql.tx((d) => {
      const run = sql.exec(d, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, startedAt) VALUES (?, 'arquiteto', 'c', 'k', 'h', 'ok', 'x')", [t])
      const perfil = sql.exec(d, "INSERT INTO study_v2_profiles (topicId, version, content, origin, createdAt) VALUES (?, 1, '{}', 'criacao', 'x')", [t])
      sql.exec(d, "INSERT INTO study_v2_curricula (uid, topicId, version, status, origin, content, contentSha256, runId, profileId, createdAt) VALUES ('cv-x', ?, 1, 'proposto', 'arquiteto', '{}', 'h', ?, ?, 'x')", [t, run, perfil])
    })
    dbm.saveDb()
    await q.deleteStudyTopic(t)
    assert.equal(await sql.read((d) => sql.one<{ n: number }>(d, 'SELECT COUNT(*) AS n FROM study_v2_curricula WHERE topicId = ?', [t])!.n), 0)
    assert.deepEqual((await dbm.getDb()).exec('PRAGMA foreign_key_check')[0]?.values ?? [], [])
  })

  // ── persistência protegida (mesma flag) ──
  const trava = (): string => `${arquivo}.lock`
  const donoTrava = (): number => (JSON.parse(fs.readFileSync(trava(), 'utf8')) as { pid: number }).pid

  it('gravação atômica: nenhum temporário fica para trás e o arquivo reabre íntegro', async () => {
    await topico('atomico')
    dbm.saveDb()
    assert.deepEqual(fs.readdirSync(dir).filter((f) => f.includes('.tmp-')), [])
    dbm.closeDb()
    assert.equal(await sql.read((d) => sql.one<{ n: number }>(d, "SELECT COUNT(*) AS n FROM study_topics WHERE name = 'atomico'")!.n), 1)
  })

  it('falha de gravação depois do export: erro visível, configuração da conexão reaplicada e o arquivo anterior intacto', soSqlJs, async () => {
    await topico('gravado') // tx grava depois do COMMIT
    const antes = fs.readFileSync(arquivo)
    ;(await dbm.getDb()).run("INSERT INTO study_topics (name, status, createdAt) VALUES ('so-em-memoria', 'studying', 'x')")
    fs.chmodSync(dir, 0o500) // diretório sem escrita: o temporário não pode ser criado
    try {
      assert.throws(() => dbm.saveDb(), /Persistência interrompida: .*(EACCES|EPERM).*NÃO foram salvas/)
    } finally {
      fs.chmodSync(dir, 0o700)
    }
    assert.deepEqual(fs.readFileSync(arquivo), antes, 'o arquivo bom não foi truncado')
    // nada continua em silêncio: leitura e gravação seguintes falham com a mesma mensagem, sem sobrescrever
    await assert.rejects(dbm.getDb(), /Persistência interrompida/)
    assert.throws(() => dbm.saveDb(), /Persistência interrompida/)
    assert.equal(dbm.estadoPersistencia().ok, false)
    assert.deepEqual(fs.readFileSync(arquivo), antes)
    // reinício (aqui: recarregar do arquivo) volta ao último estado salvo; a operação não salva não aparece
    dbm.recarregarDoArquivo()
    assert.equal(await fk(), 1, 'PRAGMA foreign_keys ativo na conexão reaberta')
    assert.equal((await dbm.getDb()).exec("SELECT ulower('É')")[0].values[0][0], 'é', 'funções registradas')
    assert.equal(await sql.read((d) => sql.one<{ n: number }>(d, "SELECT COUNT(*) AS n FROM study_topics WHERE name = 'so-em-memoria'")!.n), 0)
    assert.equal(await sql.read((d) => sql.one<{ n: number }>(d, "SELECT COUNT(*) AS n FROM study_topics WHERE name = 'gravado'")!.n), 1)
    dbm.saveDb()
  })

  it('a configuração da conexão é reaplicada mesmo quando a gravação falha depois do export', soSqlJs, async () => {
    const db = await dbm.getDb()
    fs.chmodSync(dir, 0o500)
    try {
      assert.throws(() => dbm.saveDb(), /Persistência interrompida/)
    } finally {
      fs.chmodSync(dir, 0o700)
    }
    // a mesma conexão (que o export reabriu) segue com FKs e funções — nada de conexão "crua" por trás
    assert.equal(db.exec('PRAGMA foreign_keys')[0].values[0][0], 1)
    assert.equal(db.exec("SELECT ulower('Ç')")[0].values[0][0], 'ç')
    dbm.recarregarDoArquivo()
  })

  it('escritor único: outro processo vivo com a trava → abrir é recusado; trava de processo morto é retomada', async () => {
    await dbm.getDb()
    dbm.closeDb()
    assert.ok(!fs.existsSync(trava()), 'fechar libera a trava')
    fs.writeFileSync(trava(), JSON.stringify({ pid: process.ppid }))
    await assert.rejects(dbm.getDb(), /Outro processo \(pid \d+\) já escreve neste banco/)
    fs.writeFileSync(trava(), JSON.stringify({ pid: 2 ** 22 + 12345 })) // pid inexistente
    await dbm.getDb()
    assert.equal(donoTrava(), process.pid)
  })

  it('trava tomada por outro processo durante a execução: gravar é recusado e o banco fica interrompido', async () => {
    await dbm.getDb()
    fs.writeFileSync(trava(), JSON.stringify({ pid: process.ppid }))
    // a próxima ESCRITA confere a trava (sql.js: ao gravar o arquivo; nativo: no início da transação)
    await assert.rejects(topico('depois-da-trava-perdida'), /Persistência interrompida: este processo não detém mais a trava/)
    await assert.rejects(dbm.getDb(), /Persistência interrompida/)
    fs.writeFileSync(trava(), JSON.stringify({ pid: process.pid }))
    dbm.recarregarDoArquivo()
    await dbm.getDb()
    await topico('recuperado')
  })

  it('divergência entre memória e arquivo: arquivo alterado por fora → não sobrescreve e avisa', soSqlJs, async () => {
    await dbm.getDb()
    dbm.saveDb()
    const externo = fs.readFileSync(arquivo)
    fs.writeFileSync(arquivo, Buffer.concat([externo, Buffer.alloc(0)]))
    fs.utimesSync(arquivo, new Date(), new Date(Date.now() + 5000))
    assert.throws(() => dbm.saveDb(), /Persistência interrompida: o arquivo do banco mudou fora deste processo/)
    assert.deepEqual(fs.readFileSync(arquivo), externo, 'o arquivo de fora ficou como estava')
    await assert.rejects(dbm.getDb(), /Persistência interrompida/)
    dbm.recarregarDoArquivo()
    await dbm.getDb() // recarrega o arquivo de fora
  })

  it('marca no banco: ativada pela variável com foreign_key_check = 0, vale sem a variável; = 0 desliga (rollback)', async () => {
    const db = await dbm.getDb()
    assert.equal(db.exec("SELECT value FROM settings WHERE key = 'rickos_integridade_referencial'")[0]?.values[0][0], '1')
    dbm.closeDb()
    delete process.env.RICKOS_INTEGRIDADE_REFERENCIAL
    assert.equal(dbm.integridadeReferencial(), true, 'vale sem a variável (dev:web, Electron, servidor embutido)')
    dbm.saveDb()
    assert.equal(await fk(), 1)
    for (let i = 0; i < 2; i++) dbm.saveDb()
    assert.equal(await fk(), 1, 'FKs continuam depois de saves, sem a variável')
    process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '0'
    assert.equal(dbm.integridadeReferencial(), false, 'rollback explícito')
    process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
  })
})

