import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Learning Engine v2 · F2 (dados, sem IA): migração 48 sobre um banco legado v47 com dados v1,
 * versões imutáveis, identidade, aprovação transacional com concorrência, projeção da árvore
 * preservando notas e cartões, artefatos com ponteiro único, eventos idempotentes e
 * exportação/importação sem referências penduradas. Tudo em banco temporário.
 */
const dir = isolateDb('estudos-v2-dados')
const RAIZ = path.resolve(__dirname, '../../..')
/** Caminho pessoal fictício (montado, para não parecer um caminho real no repositório). */
const HOME_FICTICIO = ['', 'Users', 'alguem'].join('/')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let dbm: typeof import('../../database/db')
let sql: typeof import('../sql')
let repo: typeof import('../v2/repo')
let id: typeof import('../v2/identidade')
let bundle: typeof import('../bundle')

const curriculoB = (): import('../v2/contrato').Curriculo => JSON.parse(fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8'))
const perfil = (): import('../v2/recortes').PerfilV2 => ({
  idiomaExplicacao: 'pt-BR',
  tipoEstudo: 'engenharia',
  idiomaAlvo: null,
  pedidoOriginal: 'Quero entender quando usar count ou for_each.',
  objetivoFormacao: 'Revisar uma mudança simples.',
  perfil: { declarado: { conhecimentoEspecifico: 'Executo init/plan/apply.', conhecimentosAdjacentes: ['Programação básica'] }, evidencias: [], hipoteses: [] },
  restricoes: { declaradas: ['Só count e for_each.'], decisoesReservadas: [] },
  fontes: []
})

before(async () => {
  dbm = await import('../../database/db')
  sql = await import('../sql')
  const { usarMigracoesDeModulos } = await import('../../database/migracoesDeModulos')
  // um v47 real nunca teve migração de módulo: a fixture nasce sem elas (registro e objetos), e o teste abre com as reais
  usarMigracoesDeModulos([])
  // 1) banco completo atual → 2) rebaixado para o v47 (sem as tabelas e colunas da migração 48) com dados v1
  const db = await dbm.getDb()
  // simula um banco legado: tabelas removidas sem a checagem de FK (procedimento de reconstrução do SQLite)
  db.run('PRAGMA foreign_keys = OFF')
  for (const t of db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'study_v2_%'")[0]?.values ?? []) db.run(`DROP TABLE ${t[0]}`)
  db.run('PRAGMA foreign_keys = ON')
  for (const [t, c] of [['study_topics', 'engine'], ['study_nodes', 'v2EntityUid'], ['study_nodes', 'v2CurriculumId'], ['study_nodes', 'v2Archived']]) db.run(`ALTER TABLE ${t} DROP COLUMN ${c}`)
  db.run("INSERT INTO study_topics (id, name, status, createdAt, uid) VALUES (1, 'Redes (v1)', 'studying', '2026-01-01T00:00:00Z', 'aaaaaaaaaaaaaaaa')")
  db.run("INSERT INTO study_nodes (id, topicId, title, orderIndex, createdAt) VALUES (1, 1, 'TCP', 0, '2026-01-01T00:00:00Z')")
  db.run("INSERT INTO study_notes (topicId, nodeId, content, updatedAt) VALUES (1, 1, 'nota v1', '2026-01-01T00:00:00Z')")
  db.run('PRAGMA user_version = 47')
  dbm.closeDb() // grava e fecha (sql.js: arquivo inteiro; nativo: checkpoint); o arquivo fica como banco legado
  usarMigracoesDeModulos(null)
  await dbm.prepararMigracoesDeModulos()
  repo = await import('../v2/repo')
  id = await import('../v2/identidade')
  bundle = await import('../bundle')
})

const tx = <T>(fn: (db: import('../../database/sql').Conexao) => T): Promise<T> => sql.tx(fn)
const um = async <T>(q: string, p: (string | number | null)[] = []): Promise<T | null> => sql.read((db) => sql.one<T>(db, q, p))

async function topicoComVersao(): Promise<{ topicId: number; v1: import('../v2/repo').CurriculoRow }> {
  return tx((db) => {
    const topicId = repo.criarTopicoV2(db, { nome: 'count e for_each', perfil: perfil() })
    const c = curriculoB()
    const v1 = repo.registrarVersao(db, { topicId, origin: 'arquiteto', baseId: null, content: JSON.stringify(c), mapa: id.identidadePrimeiraVersao(c), profileId: repo.perfilVigente(db, topicId).id })
    return { topicId, v1 }
  })
}

describe('v2 · migração 48 sobre banco legado (v47)', () => {
  it('cria tabelas e colunas, preserva os dados v1 e não muda a cópia de um tópico v1', async () => {
    const v = await sql.read((db) => db.one<{ user_version: number }>('PRAGMA user_version')?.user_version)
    // a migração 48 foi aplicada (o alvo pode ser maior: migrações posteriores de outros módulos)
    assert.ok(Number(v) >= 48)
    assert.equal((await um<{ engine: string | null }>('SELECT engine FROM study_topics WHERE id = 1'))?.engine, null)
    assert.equal((await um<{ content: string }>('SELECT content FROM study_notes WHERE nodeId = 1'))?.content, 'nota v1')
    assert.ok(await um("SELECT 1 FROM sqlite_master WHERE name = 'study_v2_events'"))
    const { files } = await bundle.exportAll()
    const dados = files.find((f) => /redes-v1-.*\/dados\.json$/.test(f.path))!
    const txt = String(dados.content)
    assert.ok(!/study_v2_|v2EntityUid|"engine"/.test(txt), 'cópia de tópico v1 sem nenhuma chave v2')
  })
})

describe('v2 · versões, aprovação e projeção', () => {
  it('aprovação exige revisão ou escolha explícita; concorrência recusa e não muda nada (rollback)', async () => {
    const { topicId, v1 } = await topicoComVersao()
    await assert.rejects(tx((db) => repo.aprovarVersao(db, topicId, v1.id, null)), /não foi revisada/)
    await assert.rejects(tx((db) => repo.aprovarVersao(db, topicId, v1.id, 999, { semRevisao: true })), /Outra versão/)
    // confirmação presa à versão exata exibida: uid ou número da versão diferentes → nada é aprovado
    await assert.rejects(tx((db) => repo.aprovarVersao(db, topicId, v1.id, null, { semRevisao: true, confirmacao: { uid: v1.uid, versao: v1.version + 1 } })), /não é a versão selecionada/)
    await assert.rejects(tx((db) => repo.aprovarVersao(db, topicId, v1.id, null, { semRevisao: true, confirmacao: { uid: 'outro', versao: v1.version } })), /não é a versão selecionada/)
    assert.equal((await um<{ status: string }>('SELECT status FROM study_v2_curricula WHERE id = ?', [v1.id]))?.status, 'proposto')
    assert.equal((await um<{ n: number }>('SELECT COUNT(*) AS n FROM study_nodes WHERE topicId = ?', [topicId]))?.n, 0)
    const ap = await tx((db) => repo.aprovarVersao(db, topicId, v1.id, null, { semRevisao: true, confirmacao: { uid: v1.uid, versao: v1.version } }))
    assert.equal(ap.status, 'aprovado')
    assert.equal(ap.approvedUnreviewed, 1)
    const nos = await sql.read((db) => sql.all<{ title: string; v2EntityUid: string; parentId: number | null }>(db, 'SELECT title, v2EntityUid, parentId FROM study_nodes WHERE topicId = ? ORDER BY id', [topicId]))
    assert.equal(nos.filter((n) => n.parentId != null).length, 5, 'cinco unidades sob as fases')
    assert.ok(nos.some((n) => n.title.startsWith('U01 · ')))
  })

  it('nova versão (edição manual): nó preservado mantém id e nota; unidade removida fica arquivada com nota e cartão', async () => {
    const { topicId, v1 } = await topicoComVersao()
    await tx((db) => repo.aprovarVersao(db, topicId, v1.id, null, { semRevisao: true }))
    const mapa1 = await sql.read((db) => repo.mapaDaVersao(db, v1.id))
    const u02 = mapa1.find((e) => e.localId === 'U02')!.uid
    const u05 = mapa1.find((e) => e.localId === 'U05')!.uid
    const no02 = (await um<{ id: number }>('SELECT id FROM study_nodes WHERE v2EntityUid = ?', [u02]))!.id
    const no05 = (await um<{ id: number }>('SELECT id FROM study_nodes WHERE v2EntityUid = ?', [u05]))!.id
    await tx((db) => {
      db.run(`INSERT INTO study_notes (topicId, nodeId, content, updatedAt) VALUES (${topicId}, ${no02}, 'minha nota U02', 'x')`)
      db.run(`INSERT INTO study_flashcards (topicId, nodeId, front, back, createdAt) VALUES (${topicId}, ${no05}, 'f', 'b', 'x')`)
    })
    const c2 = curriculoB()
    c2.fases[0].unidades[1].titulo = 'count: índice (revisado)'
    for (const f of c2.fases) f.unidades = f.unidades.filter((u) => u.id !== 'U05')
    c2.entregaFinal.competencias = c2.entregaFinal.competencias
    const r = id.identidadeDerivada({ curriculo: curriculoB(), mapa: mapa1 }, c2, 'edicao-manual')
    const v2 = await tx((db) => repo.registrarVersao(db, { topicId, origin: 'edicao', baseId: v1.id, content: JSON.stringify(c2), mapa: r.mapa, profileId: null, identityNotes: { avisos: r.avisos } }))
    await tx((db) => repo.aprovarVersao(db, topicId, v2.id, v1.id, { semRevisao: true }))
    assert.equal((await um<{ id: number; title: string }>('SELECT id, title FROM study_nodes WHERE v2EntityUid = ?', [u02]))?.title, 'U02 · count: índice (revisado)')
    assert.equal((await um<{ content: string }>('SELECT content FROM study_notes WHERE nodeId = ?', [no02]))?.content, 'minha nota U02')
    assert.equal((await um<{ v2Archived: number }>('SELECT v2Archived FROM study_nodes WHERE id = ?', [no05]))?.v2Archived, 1)
    assert.ok(await um('SELECT 1 FROM study_flashcards WHERE nodeId = ?', [no05]), 'cartão da unidade removida preservado')
    assert.equal((await um<{ status: string }>('SELECT status FROM study_v2_curricula WHERE id = ?', [v1.id]))?.status, 'substituido')
    assert.equal(JSON.parse((await um<{ content: string }>('SELECT content FROM study_v2_curricula WHERE id = ?', [v1.id]))!.content).fases[0].unidades[1].titulo, curriculoB().fases[0].unidades[1].titulo, 'versão anterior imutável')
  })

  it('achados: só da proposta corrente; aplicados só quando a proposta que os incorpora é aprovada', async () => {
    const { topicId, v1 } = await topicoComVersao()
    const rev = await tx((db) => repo.registrarRevisao(db, { topicId, curriculumId: v1.id, verdict: 'revisar', content: JSON.stringify({ achados: [{ id: 'A01' }, { id: 'A02' }] }), validation: null, runId: null, achados: [{ id: 'A01', categoria: 'cobertura', severidade: 'importante' }, { id: 'A02', categoria: 'avaliacao', severidade: 'menor' }] }))
    const [a1, a2] = await sql.read((db) => repo.achados(db, v1.id))
    await tx((db) => repo.decidirAchado(db, a1.id, 'aceito', 'incluir um exemplo de renomeação'))
    await tx((db) => repo.decidirAchado(db, a2.id, 'recusado', null))
    assert.ok(rev.uid.startsWith('rv-'))
    // proposta derivada incorpora A01
    const v2 = await tx((db) => {
      const v = repo.registrarVersao(db, { topicId, origin: 'correcao', baseId: v1.id, content: JSON.stringify(curriculoB()), mapa: id.identidadeDerivada({ curriculo: curriculoB(), mapa: repo.mapaDaVersao(db, v1.id) }, curriculoB(), 'edicao-manual').mapa, profileId: null })
      db.run(`UPDATE study_v2_findings SET status = 'incorporado', proposalId = ${v.id} WHERE id = ${a1.id}`)
      return v
    })
    // a base v1 deixou de ser a proposta corrente quando v2 é aprovada → decidir sobre ela expira
    await tx((db) => repo.aprovarVersao(db, topicId, v2.id, null, { semRevisao: true }))
    assert.equal((await um<{ status: string }>('SELECT status FROM study_v2_findings WHERE id = ?', [a1.id]))?.status, 'aplicado')
    await assert.rejects(tx((db) => repo.decidirAchado(db, a2.id, 'aceito', null)), /expirado/)
    assert.equal((await um<{ status: string }>('SELECT status FROM study_v2_curricula WHERE id = ?', [v1.id]))?.status, 'descartado')
  })
})

describe('v2 · artefatos, tentativas e eventos', () => {
  it('primeira geração vira atual; regeneração espera seleção; ponteiro único por unidade e tipo', async () => {
    const { topicId, v1 } = await topicoComVersao()
    const u = (await sql.read((db) => repo.mapaDaVersao(db, v1.id))).find((e) => e.localId === 'U02')!.uid
    const a1 = await tx((db) => repo.registrarArtefato(db, { topicId, curriculumId: v1.id, unitLocalId: 'U02', unitUid: u, kind: 'aula', content: '{"conteudoMarkdown":"# A"}', inputHash: 'h1', promptId: 'p', runId: null }))
    const a2 = await tx((db) => repo.registrarArtefato(db, { topicId, curriculumId: v1.id, unitLocalId: 'U02', unitUid: u, kind: 'aula', content: '{"conteudoMarkdown":"# B"}', inputHash: 'h2', promptId: 'p', runId: null }))
    assert.equal(a1.virouAtual, true)
    assert.equal(a2.virouAtual, false)
    assert.equal((await sql.read((db) => repo.artefatoAtual(db, u, 'aula')))?.id, a1.artefato.id)
    await tx((db) => repo.selecionarArtefato(db, a2.artefato.id))
    assert.equal((await sql.read((db) => repo.artefatoAtual(db, u, 'aula')))?.id, a2.artefato.id)
    assert.equal((await um<{ n: number }>('SELECT COUNT(*) AS n FROM study_v2_current WHERE unitUid = ?', [u]))?.n, 1)
    assert.deepEqual([a1.artefato.version, a2.artefato.version], [1, 2])
  })

  it('tentativa e evento idempotentes; evento inválido recusado sem gravar', async () => {
    const { topicId, v1 } = await topicoComVersao()
    const u = (await sql.read((db) => repo.mapaDaVersao(db, v1.id))).find((e) => e.localId === 'U01')!.uid
    const { artefato } = await tx((db) => repo.registrarArtefato(db, { topicId, curriculumId: v1.id, unitLocalId: 'U01', unitUid: u, kind: 'diagnostico', content: '{}', inputHash: 'h', promptId: 'p', runId: null }))
    const t1 = await tx((db) => repo.registrarTentativa(db, { topicId, artifactId: artefato.id, taskId: 'T1', idempotencyKey: 'k-t1', answer: 'r', condition: 'independente', modality: 'texto', execution: 'nao-se-aplica' }))
    const t2 = await tx((db) => repo.registrarTentativa(db, { topicId, artifactId: artefato.id, taskId: 'T1', idempotencyKey: 'k-t1', answer: 'r', condition: 'independente', modality: 'texto', execution: 'nao-se-aplica' }))
    assert.equal(t1.uid, t2.uid)
    assert.equal(t2.nova, false)
    const e = { idempotencyKey: 'k-e1', origem: 'estudante' as const, payload: { tipo: 'conclusao-manual' as const, unidadeUid: u, concluida: true } }
    assert.equal((await tx((db) => repo.registrarEvento(db, topicId, e))).uid, (await tx((db) => repo.registrarEvento(db, topicId, e))).uid)
    await assert.rejects(tx((db) => repo.registrarEvento(db, topicId, { idempotencyKey: 'k-bad', origem: 'sistema', payload: { tipo: 'avaliacao', tentativaUid: null, criterio: { uid: 'x', fingerprint: '' }, resultado: 'atende', condicao: 'independente', avaliador: { tipo: 'ia', versao: 'v' }, evidencias: [], limites: [] } })), /inválido/)
    assert.equal(await um('SELECT 1 FROM study_v2_events WHERE idempotencyKey = ?', ['k-bad']), null)
  })
})

describe('v2 · exportação e importação (ida e volta)', () => {
  it('restaura versões, revisão, achados, artefatos, ponteiros, tentativas, eventos e execuções sem nada pendurado', async () => {
    const { topicId, v1 } = await topicoComVersao()
    await tx((db) => {
      const run = sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, startedAt, error) VALUES (?, 'aula', 'estudos.v2.aula', 'k', 'h', 'error', 'x', ?)", [topicId, `falhou em ${HOME_FICTICIO}/projeto\nstack`])
      db.run(`UPDATE study_v2_curricula SET runId = ${run} WHERE id = ${v1.id}`)
      repo.registrarRevisao(db, { topicId, curriculumId: v1.id, verdict: 'aprovavel', content: JSON.stringify({ achados: [{ id: 'A01' }] }), validation: null, runId: run, achados: [{ id: 'A01', categoria: 'c', severidade: 'menor' }] })
      repo.aprovarVersao(db, topicId, v1.id, null)
      const u = repo.mapaDaVersao(db, v1.id).find((e) => e.localId === 'U01')!.uid
      const { artefato } = repo.registrarArtefato(db, { topicId, curriculumId: v1.id, unitLocalId: 'U01', unitUid: u, kind: 'diagnostico', content: '{"x":1}', inputHash: 'h', promptId: 'p', runId: run })
      const t = repo.registrarTentativa(db, { topicId, artifactId: artefato.id, taskId: 'T1', idempotencyKey: `rt-${topicId}`, answer: 'r', condition: 'independente', modality: 'texto', execution: 'nao-se-aplica' })
      repo.registrarEvento(db, topicId, { idempotencyKey: `ev-${topicId}`, origem: 'estudante', payload: { tipo: 'tentativa', tentativaUid: t.uid, artefatoUid: artefato.uid, tarefaId: 'T1', unidadeUid: u, criterios: [], condicao: 'independente', modalidade: 'texto', execucao: 'nao-se-aplica' } })
    })
    const { files } = await bundle.exportAll()
    const uid = (await um<{ uid: string }>('SELECT uid FROM study_topics WHERE id = ?', [topicId]))!.uid
    const dados = JSON.parse(String(files.find((f) => f.path.endsWith('/dados.json') && String(f.content).includes(uid))!.content)) as import('../bundle').TopicData
    assert.ok(!JSON.stringify(dados.tables.study_v2_runs).includes(HOME_FICTICIO), 'execução sanitizada')
    assert.ok(!('prompt' in (dados.tables.study_v2_runs[0] as object)))
    const antes = { v: dados.tables.study_v2_curricula.length, a: dados.tables.study_v2_artifacts.length, e: dados.tables.study_v2_events.length }
    const { deleteStudyTopic } = await import('../../database/queries')
    await deleteStudyTopic(topicId)
    for (const t of ['study_v2_curricula', 'study_v2_events', 'study_v2_runs', 'study_v2_artifacts']) assert.equal(await um(`SELECT 1 FROM ${t} WHERE topicId = ?`, [topicId]), null, `apagar o tópico limpa ${t}`)
    const novo = await bundle.restoreTopic(dados)
    assert.ok(novo)
    const conta = async (t: string): Promise<number> => (await um<{ n: number }>(`SELECT COUNT(*) AS n FROM ${t} WHERE topicId = ?`, [novo]))!.n
    assert.deepEqual({ v: await conta('study_v2_curricula'), a: await conta('study_v2_artifacts'), e: await conta('study_v2_events') }, antes)
    // nenhuma referência pendurada
    const pend = await sql.read((db) =>
      [
        "SELECT COUNT(*) AS n FROM study_v2_curricula c WHERE c.topicId = ? AND c.runId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM study_v2_runs r WHERE r.id = c.runId AND r.topicId = c.topicId)",
        "SELECT COUNT(*) AS n FROM study_v2_topic_state s WHERE s.topicId = ? AND NOT EXISTS (SELECT 1 FROM study_v2_curricula c WHERE c.id = s.activeCurriculumId AND c.topicId = s.topicId)",
        "SELECT COUNT(*) AS n FROM study_v2_current p WHERE p.topicId = ? AND NOT EXISTS (SELECT 1 FROM study_v2_artifacts a WHERE a.id = p.artifactId AND a.topicId = p.topicId)",
        "SELECT COUNT(*) AS n FROM study_v2_findings f WHERE f.topicId = ? AND NOT EXISTS (SELECT 1 FROM study_v2_reviews r WHERE r.id = f.reviewId AND r.topicId = f.topicId)",
        "SELECT COUNT(*) AS n FROM study_v2_attempts t WHERE t.topicId = ? AND NOT EXISTS (SELECT 1 FROM study_v2_artifacts a WHERE a.id = t.artifactId AND a.topicId = t.topicId)",
        "SELECT COUNT(*) AS n FROM study_nodes n WHERE n.topicId = ? AND n.v2CurriculumId IS NOT NULL AND NOT EXISTS (SELECT 1 FROM study_v2_curricula c WHERE c.id = n.v2CurriculumId AND c.topicId = n.topicId)",
        "SELECT COUNT(*) AS n FROM study_v2_curriculum_map m WHERE m.topicId = ? AND NOT EXISTS (SELECT 1 FROM study_v2_curricula c WHERE c.id = m.curriculumId AND c.topicId = m.topicId)"
      ].map((q) => sql.one<{ n: number }>(db, q, [novo])!.n)
    )
    assert.deepEqual(pend, [0, 0, 0, 0, 0, 0, 0])
    // projeção continua coerente depois da restauração
    const st = await sql.read((db) => repo.estadoTopico(db, novo!))
    assert.ok(st.activeCurriculumId)
    assert.equal((await sql.read((db) => repo.criteriosVigentes(db, st.activeCurriculumId!))).every((c) => c.uid && c.fingerprint), true)
  })
})
