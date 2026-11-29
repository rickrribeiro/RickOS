import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Versões únicas de produção (Architect V1.3, Reviewer V1.1, Lesson Author V1.1-json e V1.1 Markdown) e
 * compatibilidade com dados de versões APOSENTADAS, com motor falso e dados sintéticos:
 * - os fluxos novos usam de fato as versões vigentes (chamada, promptId e texto montado);
 * - execuções, revisões e artefatos antigos continuam com o promptId que os produziu (nada é reinterpretado);
 * - nova revisão de proposta antiga usa o V1.1 e registra o V1.1;
 * - execução interrompida de versão antiga vira erro sem trocar a versão; a nova tentativa usa a vigente;
 * - exportação e importação preservam os identificadores aposentados;
 * - configurações salvas para chamadas aposentadas (prompt, sistema, motor, modelo, effort) ficam intactas no
 *   banco e não são aplicadas a nenhuma chamada vigente (nem transferidas automaticamente).
 */
isolateDb('estudos-v2-versoes-aposentadas')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'
const RAIZ = path.resolve(__dirname, '../../..')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let ex: typeof import('../v2/executor')
let sql: typeof import('../sql')
let repo: typeof import('../v2/repo')
let identidade: typeof import('../v2/identidade')
const prompts: { prompt: string; modelo: string }[] = []
const B = fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8')
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function responder(prompt: string): string {
  if (prompt.includes('<curriculo_proposto>')) {
    const titulo = JSON.parse(prompt.match(/<curriculo_proposto>\n([\s\S]*?)\n<\/curriculo_proposto>/)![1]).titulo as string
    return JSON.stringify({ veredito: 'revisar', justificativa: 'Falta um exemplo.', cobertura: [], achados: [{ id: 'A01', categoria: 'cobertura', severidade: 'importante', evidencias: [{ tipo: 'literal', caminho: '/titulo', trechoLiteral: titulo.slice(0, 12), descricao: 'título' }], impacto: 'i', proposta: 'p', unidadesAfetadas: ['U02'], comoVerificar: 'v' }], pontosFortes: [], incertezas: [] })
  }
  if (prompt.includes('conteudoMarkdown')) return JSON.stringify({ conteudoMarkdown: `# Aula\n\n${'Explicação do mecanismo. '.repeat(20)}` })
  return B
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      prompts.push({ prompt: req.prompt, modelo: req.modelo ?? '' })
      return responder(req.prompt)
    }
  }))
  fluxo = await import('../v2/fluxo')
  ex = await import('../v2/executor')
  sql = await import('../sql')
  repo = await import('../v2/repo')
  identidade = await import('../v2/identidade')
})

after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})

async function aguardarOcioso(topicId: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const n = await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_runs WHERE topicId = ? AND status = 'running'", [topicId])!.n)
    if (!n) return
    await espera(10)
  }
  throw new Error('execuções não terminaram')
}
const perfil = (): import('../v2/recortes').PerfilV2 => ({
  idiomaExplicacao: 'pt-BR',
  tipoEstudo: 'engenharia',
  idiomaAlvo: null,
  pedidoOriginal: 'Quero entender quando usar count ou for_each.',
  objetivoFormacao: 'Revisar uma mudança simples.',
  perfil: { declarado: { conhecimentoEspecifico: 'Executo init/plan/apply.', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] },
  restricoes: { declaradas: [], decisoesReservadas: [] },
  fontes: []
})
type Run = { id: number; operation: string; chamada: string; promptId: string; status: string; model: string | null; error: string | null }
const runs = (topicId: number): Promise<Run[]> => sql.read((db) => sql.all<Run>(db, 'SELECT id, operation, chamada, promptId, status, model, error FROM study_v2_runs WHERE topicId = ? ORDER BY id', [topicId]))
const painel = async (topicId: number): Promise<import('../../../shared/estudosV2').PainelV2> => (await fluxo.painel(topicId)) as import('../../../shared/estudosV2').PainelV2

describe('versões únicas de produção', () => {
  it('currículo, revisão e aula usam efetivamente Architect V1.3, Reviewer V1.1 e Lesson Author V1.1-json', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'vigentes', perfil: perfil() })
    prompts.length = 0
    await fluxo.gerarCurriculo(topicId)
    await aguardarOcioso(topicId)
    const r = await runs(topicId)
    assert.deepEqual(r.map((x) => [x.operation, x.chamada, x.promptId, x.status]), [
      ['arquiteto', 'estudos.v2.arquitetoV13', 'curriculum-architect.v1.3', 'ok'],
      ['revisor', 'estudos.v2.revisorV11', 'curriculum-reviewer.v1.1', 'ok']
    ])
    assert.ok(prompts[0].prompt.includes('Dimensione cada unidade pela natureza e complexidade do conhecimento necessário'), 'texto da V1.3')
    assert.ok(prompts[1].prompt.includes('### Viabilidade pedagógica e granularidade'), 'texto do Reviewer V1.1')
    const p = await painel(topicId)
    await fluxo.aprovar(topicId, p.propostas[0].id, null, false)
    const aula = (await painel(topicId)).unidades.find((u) => u.tipo === 'aula')!
    prompts.length = 0
    await fluxo.gerarAula(topicId, aula.uid)
    await aguardarOcioso(topicId)
    const ra = (await runs(topicId)).at(-1)!
    assert.deepEqual([ra.chamada, ra.promptId, ra.status], ['estudos.v2.aulaV11', 'aula-completa.v1.1-json', 'ok'])
    assert.ok(prompts[0].prompt.includes('rickos-lesson-renderer/1'), 'texto da V1.1-json')
    const au = await import('../v2/autoriaExterna')
    const b = await au.exportarBriefingAula(topicId, aula.uid)
    assert.equal(b.meta.promptId, 'aula-completa.v1.1')
    assert.match(b.meta.promptSha256, /^[0-9a-f]{64}$/, 'hash da FONTE congelada')
    assert.notEqual(b.meta.promptSha256, b.meta.briefingSha256, 'hash do prompt montado é outro')
  })
})

describe('dados de versões aposentadas', () => {
  /** Tópico com proposta do Architect V1.1, revisão do Reviewer V1 e aula V1.0-json, gravados como o app antigo gravava. */
  async function topicoLegado(): Promise<{ topicId: number; propostaId: number; runAntigo: number; aulaUid: string; artId: number }> {
    const topicId = await fluxo.criarTopico({ nome: `legado ${Math.random()}`, perfil: perfil() })
    const ids = await sql.tx((db) => {
      const runAntigo = sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, motor, model, effort, promptId, promptSha256, startedAt, finishedAt) VALUES (?, 'arquiteto', 'estudos.v2.arquiteto', 'arquiteto:x', 'h-antigo', 'ok', 'codex', 'gpt-6.2-sol', 'medium', 'curriculum-architect.v1.1', ?, 'x', 'x')", [topicId, 'a'.repeat(64)])
      const v = repo.registrarVersao(db, { topicId, origin: 'arquiteto', baseId: null, content: B, mapa: identidade.identidadePrimeiraVersao(JSON.parse(B)), runId: runAntigo, profileId: null })
      const runRev = sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, promptId, startedAt) VALUES (?, 'revisor', 'estudos.v2.revisor', 'revisor:x', 'h-rev', 'ok', 'curriculum-reviewer.v1', 'x')", [topicId])
      repo.registrarRevisao(db, { topicId, curriculumId: v.id, verdict: 'aprovavel', content: JSON.stringify({ achados: [] }), validation: null, runId: runRev, achados: [] })
      return { propostaId: v.id, runAntigo }
    })
    // aprova pelo app (projeção na árvore) e grava uma aula V1.0-json como o app antigo gravava
    await fluxo.aprovar(topicId, ids.propostaId, null, true)
    const aula = (await painel(topicId)).unidades.find((u) => u.tipo === 'aula')!
    const artId = await sql.tx((db) => {
      const run = sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, promptId, startedAt) VALUES (?, 'aula', 'estudos.v2.aula', ?, 'h-aula', 'ok', 'aula-completa.v1-json', 'x')", [topicId, `aula:${aula.uid}`])
      const ativa = repo.estadoTopico(db, topicId).activeCurriculumId!
      return repo.registrarArtefato(db, { topicId, curriculumId: ativa, unitLocalId: aula.localId, unitUid: aula.uid, kind: 'aula', content: '{"conteudoMarkdown":"# Aula antiga"}', inputHash: 'h-aula', promptId: 'aula-completa.v1-json', runId: run }).artefato.id
    })
    return { topicId, propostaId: ids.propostaId, runAntigo: ids.runAntigo, aulaUid: aula.uid, artId }
  }

  it('execuções, revisões e artefatos antigos continuam com o promptId que os produziu; rótulo da aula antiga preservado', async () => {
    const t = await topicoLegado()
    const r = await runs(t.topicId)
    assert.deepEqual(r.map((x) => [x.chamada, x.promptId]), [
      ['estudos.v2.arquiteto', 'curriculum-architect.v1.1'],
      ['estudos.v2.revisor', 'curriculum-reviewer.v1'],
      ['estudos.v2.aula', 'aula-completa.v1-json']
    ])
    const versoes = await fluxo.versoesDaUnidade(t.aulaUid, 'aula')
    assert.equal(versoes.find((v) => v.id === t.artId)?.promptId, 'aula-completa.v1-json', 'a versão histórica da aula continua identificada')
    assert.ok(ex.PROMPTS_V2_APOSENTADOS.includes('aula-completa.v1-json'))
  })

  it('nova revisão de proposta antiga usa o Reviewer V1.1 e registra o V1.1; a revisão antiga continua V1', async () => {
    const topicId = await fluxo.criarTopico({ nome: `legado-rev ${Math.random()}`, perfil: perfil() })
    const propostaId = await sql.tx((db) => {
      const runAntigo = sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, promptId, startedAt) VALUES (?, 'arquiteto', 'estudos.v2.arquitetoV12', 'arquiteto:y', 'h-v12', 'ok', 'curriculum-architect.v1.2', 'x')", [topicId])
      return repo.registrarVersao(db, { topicId, origin: 'arquiteto', baseId: null, content: B, mapa: identidade.identidadePrimeiraVersao(JSON.parse(B)), runId: runAntigo, profileId: null }).id
    })
    prompts.length = 0
    await fluxo.revisar(propostaId, { forcarNova: true })
    await aguardarOcioso(topicId)
    const r = await runs(topicId)
    assert.deepEqual(r.map((x) => [x.chamada, x.promptId]), [
      ['estudos.v2.arquitetoV12', 'curriculum-architect.v1.2'],
      ['estudos.v2.revisorV11', 'curriculum-reviewer.v1.1']
    ])
    assert.ok(prompts[0].prompt.includes('### Viabilidade pedagógica e granularidade'))
  })

  it('execução interrompida de versão antiga vira erro sem trocar a versão; a nova tentativa usa a vigente', async () => {
    const topicId = await fluxo.criarTopico({ nome: `interrompida ${Math.random()}`, perfil: perfil() })
    const runId = await sql.tx((db) => sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, promptId, startedAt) VALUES (?, 'arquiteto', 'estudos.v2.arquiteto', ?, 'h-velho', 'running', 'curriculum-architect.v1.1', 'x')", [topicId, `arquiteto:${topicId}`]))
    await ex.recuperarRunsV2()
    const velho = await ex.runV2(runId)
    assert.equal(velho.status, 'error')
    assert.equal(velho.promptId, 'curriculum-architect.v1.1', 'a versão registrada não muda')
    assert.equal(velho.chamada, 'estudos.v2.arquiteto')
    await fluxo.gerarCurriculo(topicId, { forcarNova: true })
    await aguardarOcioso(topicId)
    const novo = (await runs(topicId)).find((x) => x.operation === 'arquiteto' && x.id !== runId)!
    assert.deepEqual([novo.chamada, novo.promptId, novo.status], ['estudos.v2.arquitetoV13', 'curriculum-architect.v1.3', 'ok'])
  })

  it('exportação e importação preservam os identificadores aposentados', async () => {
    const t = await topicoLegado()
    const bundle = await import('../bundle')
    const { files } = await bundle.exportAll()
    const uid = (await sql.read((db) => sql.one<{ uid: string }>(db, 'SELECT uid FROM study_topics WHERE id = ?', [t.topicId])))!.uid
    const dados = JSON.parse(String(files.find((f) => f.path.endsWith('/dados.json') && String(f.content).includes(uid))!.content)) as import('../bundle').TopicData
    const { deleteStudyTopic } = await import('../../database/queries')
    await deleteStudyTopic(t.topicId)
    const novo = await bundle.restoreTopic(dados)
    assert.ok(novo)
    const r = await runs(novo!)
    assert.deepEqual(r.map((x) => [x.chamada, x.promptId]), [
      ['estudos.v2.arquiteto', 'curriculum-architect.v1.1'],
      ['estudos.v2.revisor', 'curriculum-reviewer.v1'],
      ['estudos.v2.aula', 'aula-completa.v1-json']
    ])
    const art = await sql.read((db) => sql.all<{ promptId: string }>(db, "SELECT promptId FROM study_v2_artifacts WHERE topicId = ? AND kind = 'aula'", [novo!]))
    assert.deepEqual(art.map((a) => a.promptId), ['aula-completa.v1-json'])
  })

  it('configurações salvas para chamadas aposentadas ficam intactas e não são aplicadas às vigentes', async () => {
    const q = await import('../../database/queries')
    await q.setAiChamadaPrompt('estudos.v2.arquiteto', 'TEMPLATE-ANTIGO-PERSONALIZADO {{pedido_estudante}}', 'SISTEMA-ANTIGO')
    await q.setAiChamadaMotor('estudos.v2.aula', 'claude-code')
    await q.setAiChamadaModelo('estudos.v2.revisor', 'modelo-antigo-x', 'high')
    const antes = (await q.getAiChamadas()).filter((c) => ['estudos.v2.arquiteto', 'estudos.v2.aula', 'estudos.v2.revisor'].includes(c.id))
    assert.equal(antes.length, 3)
    const topicId = await fluxo.criarTopico({ nome: `config ${Math.random()}`, perfil: perfil() })
    prompts.length = 0
    await fluxo.gerarCurriculo(topicId)
    await aguardarOcioso(topicId)
    for (const p of prompts) {
      assert.ok(!p.prompt.includes('TEMPLATE-ANTIGO-PERSONALIZADO'), 'o prompt personalizado antigo não é transferido para a V1.3')
      assert.notEqual(p.modelo, 'modelo-antigo-x', 'o modelo salvo para o Reviewer antigo não vale para o V1.1')
    }
    const r = await runs(topicId)
    assert.ok(r.every((x) => x.status === 'ok' && x.model !== 'modelo-antigo-x'))
    // as linhas antigas continuam como estavam (nada apagado em silêncio)
    const depois = (await q.getAiChamadas()).filter((c) => ['estudos.v2.arquiteto', 'estudos.v2.aula', 'estudos.v2.revisor'].includes(c.id))
    assert.deepEqual(depois, antes)
    // e uma configuração da chamada VIGENTE continua valendo
    await q.setAiChamadaModelo('estudos.v2.arquitetoV13', 'modelo-escolhido-v13', 'medium')
    await fluxo.gerarCurriculo(topicId, { forcarNova: true })
    await aguardarOcioso(topicId)
    assert.equal((await runs(topicId)).filter((x) => x.operation === 'arquiteto').at(-1)!.model, 'modelo-escolhido-v13')
  })
})
