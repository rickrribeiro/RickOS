import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Learning Engine v2 · F5 (prática + avaliação) e F7 (workshop) com MOTOR FALSO: prática presa à
 * versão da aula, parser estrito, gabarito/pista protegidos (payload e SSE), condição da tentativa
 * pelo servidor, associação explícita exercício ↔ critério, avaliação por critério com supersedes,
 * avaliação inválida sem evento, cartões sugeridos com dedupe e aprovação, workshop sequencial,
 * revisão técnica bloqueada suspendendo evidência e ida e volta da exportação.
 */
isolateDb('estudos-v2-pratica')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'
const RAIZ = path.resolve(__dirname, '../../..')
const B = fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let fp: typeof import('../v2/fluxoPratica')
let ex: typeof import('../v2/executor')
let sql: typeof import('../sql')
const sse: string[] = []
let modoAvaliacao: 'ok' | 'extra' | 'parcial' = 'ok'
let workshopComPlanNaPrimeira = false

const PRATICA = `# Prática — count

## Preparação e competências

Revise posição × chave.

## Exercícios

### E-1 — Inserção no meio

**Competência:** prever endereços.

Com \`count\` e a lista \`[a, b]\`, insira \`x\` no meio. Quais endereços mudam?

\`\`\`md
## Gabarito comentado
### E-9 — armadilha dentro de código
\`\`\`

### E-2 — Chave estável

Escolha uma chave para \`for_each\`.

**Pista (opcional):** PISTA-RESERVADA pense no que não muda.

## Gabarito comentado

### E-1 — Inserção no meio

GABARITO-E1: o índice 1 passa a representar x; b vai para o índice 2.

### E-2 — Chave estável

GABARITO-E2: use o identificador lógico.

## Flashcards sugeridos

### C-1

- **Categoria:** Identidade
- **Frente:** O que identifica uma instância com count?
- **Verso:** A posição na lista.

### C-2

**Categoria** — Revisão
**Frente** — Frente já existente
**Verso** — duplicada
`

function responder(prompt: string): string {
  if (prompt.includes('<tentativa_id>')) {
    const tid = prompt.match(/<tentativa_id>\n(tt-[0-9a-f]+)\n<\/tentativa_id>/)![1]
    const refs = [...new Set([...prompt.matchAll(/"referencia": "((?:cr|fm)-[A-Za-z0-9-]+)"/g)].map((m) => m[1]))]
    const res = refs.map((r) => ({ criterioRef: r, resultado: modoAvaliacao === 'parcial' ? 'parcial' : 'atende', evidencias: [{ artefatoId: 'resposta', trechoLiteral: 'índice', descricao: 'cita o índice' }], justificativa: 'j', feedbackMarkdown: 'ok', limites: [] }))
    if (modoAvaliacao === 'extra') res.push({ ...res[0], criterioRef: 'cr-inventado' })
    return JSON.stringify({ tentativaId: tid, resultados: res, feedbackMarkdown: 'Você identificou o deslocamento do índice.', sugestoes: modoAvaliacao === 'parcial' ? [{ tipo: 'retomada', criterios: refs, descricao: 'rever inserção' }] : [], incertezas: [] })
  }
  if (prompt.includes('aplicar e integrar o que já foi ensinado')) {
    const refs = [...new Set([...prompt.matchAll(/"referencia": "(cr-[0-9a-f]+)"/g)].map((m) => m[1]))]
    const uid = prompt.match(/"id": "(U\d+)"/)![1]
    const t = (id: string, en: string) => ({ id, modalidade: 'texto', enunciadoMarkdown: en, recursos: [], criterios: [{ referencia: refs[0], indicadores: ['i'], evidenciaMinima: 'e', limites: 'l' }], apoiosAposTentativa: [], guiaAvaliadorMarkdown: `GUIA-${id}`, requisitosExternos: [] })
    return JSON.stringify({
      tipo: 'workshop',
      unidadeId: uid,
      apresentacaoMarkdown: 'Cenário: um diff que insere um item no meio.',
      tarefas: [t('W1', workshopComPlanNaPrimeira ? 'Previsão. Plan: 1 to add, 0 to change, 1 to destroy.' : 'Registre sua previsão dos endereços.'), t('W2', 'Trecho do plan: aws_x.a[1] must be replaced. Compare com a previsão.'), t('W3', 'Emita o parecer.')],
      entregaMarkdown: 'Previsão + parecer.',
      orientacoesAposTentativaMarkdown: 'fim',
      pendencias: []
    })
  }
  if (prompt.includes('<aula_referencia>')) return PRATICA
  if (prompt.includes('<curriculo_proposto>')) return JSON.stringify({ veredito: 'aprovavel', justificativa: 'ok', cobertura: [], achados: [], pontosFortes: [], incertezas: [] })
  if (prompt.includes('conteudoMarkdown')) return JSON.stringify({ conteudoMarkdown: `# Aula\n\n${'Mecanismo de identidade por índice e por chave. '.repeat(20)}` })
  return B
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({ id: motor, async executar(req) { return responder(req.prompt) } }))
  const ev = await import('../../events')
  ev.subscribe((canal, p) => canal === 'estudos:v2ia' && sse.push(JSON.stringify(p)))
  fluxo = await import('../v2/fluxo')
  fp = await import('../v2/fluxoPratica')
  ex = await import('../v2/executor')
  sql = await import('../sql')
})
after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})

const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
async function aguardar(i: import('../v2/executor').InicioV2): Promise<import('../v2/executor').RunV2> {
  assert.equal(i.tipo, 'execucao')
  const id = (i as { run: { id: number } }).run.id
  for (let k = 0; k < 400; k++) {
    const r = await ex.runV2(id)
    if (r.status !== 'running') return r
    await espera(10)
  }
  throw new Error('não terminou')
}
type Painel = import('../../../shared/estudosV2').PainelV2
const painel = async (t: number): Promise<Painel> => (await fluxo.painel(t)) as Painel
const perfil = (): import('../v2/recortes').PerfilV2 => ({ idiomaExplicacao: 'pt-BR', tipoEstudo: 'engenharia', idiomaAlvo: null, pedidoOriginal: 'count', objetivoFormacao: 'revisar', perfil: { declarado: { conhecimentoEspecifico: '', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] }, restricoes: { declaradas: [], decisoesReservadas: [] }, fontes: [] })

/** Tópico com B aprovado, aula U02 gerada e prática gerada dessa aula. */
async function cenario(): Promise<{ topicId: number; p: Painel; aulaId: number; pratica: import('../v2/fluxoPratica').MaterialProtegido }> {
  const topicId = await fluxo.criarTopico({ nome: `p${Math.random()}`, perfil: perfil() })
  const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
  await fluxo.aprovar(topicId, v.id, null, true)
  let p = await painel(topicId)
  const u02 = p.unidades.find((u) => u.localId === 'U02')!
  await sql.tx((db) => {
    db.run(`INSERT INTO study_flashcards (topicId, front, back, createdAt, status) VALUES (${topicId}, 'Frente já existente', 'x', 'x', 'active')`)
  })
  await aguardar(await fluxo.gerarAula(topicId, u02.uid))
  p = await painel(topicId)
  const aulaId = p.unidades.find((u) => u.uid === u02.uid)!.materialAtual!.id
  const r = await aguardar(await fp.gerarPratica(topicId, aulaId))
  assert.equal(r.status, 'ok', r.error ?? '')
  p = await painel(topicId)
  return { topicId, p, aulaId, pratica: await fp.abrirMaterial(p.unidades.find((u) => u.uid === u02.uid)!.pratica!.id) }
}

describe('v2 · F5 prática', () => {
  it('prática presa à versão da aula; parser ignora cabeçalho dentro de código; cartões sugeridos com dedupe', async () => {
    const { pratica, topicId } = await cenario()
    assert.deepEqual(pratica.itens.map((i) => i.id), ['E-1', 'E-2'])
    assert.ok(pratica.itens[0].enunciadoMarkdown.includes('E-9'), 'código preservado no enunciado, não virou item')
    assert.equal(pratica.cartoes.length, 1, 'C-2 tem a frente de um cartão existente: não duplicado')
    assert.equal(pratica.cartoes[0].status, 'suggested')
    assert.equal(pratica.cartoes[0].categoria, 'Identidade')
    await fp.aprovarCartoes([pratica.cartoes[0].id])
    assert.equal((await sql.read((db) => sql.one<{ status: string }>(db, 'SELECT status FROM study_flashcards WHERE id = ?', [pratica.cartoes[0].id])))?.status, 'active')
    assert.ok(await sql.read((db) => sql.one(db, "SELECT 1 FROM study_card_states WHERE cardId = ? AND direction = 'forward'", [pratica.cartoes[0].id])), 'SRS existente reaproveitado')
    assert.ok(topicId)
  })

  it('gabarito e pista protegidos no payload e no SSE; pista vira com-apoio; segunda resposta nunca independente', async () => {
    const { pratica } = await cenario()
    const txt = JSON.stringify(pratica)
    assert.ok(!txt.includes('GABARITO-E1') && !txt.includes('PISTA-RESERVADA'), 'nada reservado no payload inicial')
    assert.ok(!sse.some((x) => x.includes('GABARITO') || x.includes('PISTA')), 'nada reservado no SSE')
    assert.equal(pratica.itens[1].temPista, true)
    const comPista = await fp.pedirPista(pratica.id, 'E-2')
    assert.match(comPista.itens[1].pista!, /PISTA-RESERVADA/)
    assert.equal(comPista.itens[1].proximaCondicao, 'com-apoio')
    const r = await fp.responder({ artifactId: pratica.id, itemId: 'E-2', answer: 'id lógico', idempotencyKey: `e2-${pratica.id}`, autoavaliacao: null })
    assert.equal(r.material.itens[1].tentativas[0].condition, 'com-apoio')
    const r1 = await fp.responder({ artifactId: pratica.id, itemId: 'E-1', answer: 'o índice 1 muda', idempotencyKey: `e1-${pratica.id}`, autoavaliacao: null })
    assert.equal(r1.material.itens[0].tentativas[0].condition, 'independente')
    const r1b = await fp.responder({ artifactId: pratica.id, itemId: 'E-1', answer: 'de novo', idempotencyKey: `e1b-${pratica.id}`, autoavaliacao: null })
    assert.equal(r1b.material.itens[0].tentativas[1].condition, 'com-apoio')
    assert.equal(r1b.material.itens[0].solucao, null, 'tentar não revela o gabarito')
    const rev = await fp.revelarSolucao(pratica.id, 'E-1')
    assert.match(rev.itens[0].solucao!, /GABARITO-E1/)
    const r1c = await fp.responder({ artifactId: pratica.id, itemId: 'E-1', answer: 'depois de ver', idempotencyKey: `e1c-${pratica.id}`, autoavaliacao: null })
    assert.equal(r1c.material.itens[0].tentativas[2].condition, 'solucao-visivel')
  })

  it('associação explícita: critério de outra unidade é recusado; depois da resposta não muda; sem associação a avaliação é só formativa', async () => {
    const { pratica, topicId, p } = await cenario()
    const outro = p.unidades.find((u) => u.localId === 'U03')!.criterios[0].uid
    await assert.rejects(fp.associarCriterio(pratica.id, 'E-1', outro, true), /não pertence/)
    // E-2 sem associação: avaliação formativa, nenhum evento de domínio
    const r = await fp.responder({ artifactId: pratica.id, itemId: 'E-2', answer: 'uso o índice', idempotencyKey: `f-${pratica.id}`, autoavaliacao: null })
    await assert.rejects(fp.associarCriterio(pratica.id, 'E-2', pratica.itens[1].criteriosDisponiveis[0].uid, true), /antes de responder/)
    await aguardar(await fp.avaliarTentativa(r.tentativaUid))
    const evs = await sql.read((db) => sql.all<{ type: string }>(db, 'SELECT type FROM study_v2_events WHERE topicId = ? ORDER BY id', [topicId]))
    assert.ok(evs.some((e) => e.type === 'feedback'))
    assert.ok(!evs.some((e) => e.type === 'avaliacao'), 'formativo não gera evento de avaliação')
    const m = await fp.abrirMaterial(pratica.id)
    assert.equal(m.itens[1].tentativas[0].feedback?.resultados[0].formativo, true)
  })

  it('avaliação por critério associado: condição do servidor; com apoio não prova autonomia; reavaliação substitui; inválida não cria evento', async () => {
    const { pratica, topicId } = await cenario()
    const crit = pratica.itens[0].criteriosDisponiveis[0]
    await fp.associarCriterio(pratica.id, 'E-1', crit.uid, true)
    const r = await fp.responder({ artifactId: pratica.id, itemId: 'E-1', answer: 'o índice 1 passa a ser x', idempotencyKey: `a-${pratica.id}`, autoavaliacao: null })
    modoAvaliacao = 'extra'
    const inv = await aguardar(await fp.avaliarTentativa(r.tentativaUid))
    assert.equal(inv.status, 'invalid')
    assert.equal(await sql.read((db) => sql.one(db, "SELECT 1 FROM study_v2_events WHERE topicId = ? AND type = 'avaliacao'", [topicId])), null)
    assert.ok(await sql.read((db) => sql.one(db, 'SELECT 1 FROM study_v2_attempts WHERE uid = ?', [r.tentativaUid])), 'tentativa preservada')
    modoAvaliacao = 'ok'
    await aguardar(await fp.avaliarTentativa(r.tentativaUid, { forcarNova: true }))
    let q = await painel(topicId)
    const c = q.unidades.find((u) => u.localId === 'U02')!.criterios.find((x) => x.uid === crit.uid)!
    assert.deepEqual([c.situacao, c.autonomia], ['atende', 'independente'])
    modoAvaliacao = 'parcial'
    await aguardar(await fp.avaliarTentativa(r.tentativaUid, { forcarNova: true }))
    modoAvaliacao = 'ok'
    q = await painel(topicId)
    assert.equal(q.unidades.find((u) => u.localId === 'U02')!.criterios.find((x) => x.uid === crit.uid)!.situacao, 'parcial', 'reavaliação substitui (supersedes), não acumula')
    assert.ok(q.retomadas.length >= 1, 'sugestão de retomada pendente')
    const n = (await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_events WHERE topicId = ? AND type = 'avaliacao'", [topicId])))!.n
    assert.equal(n, 2, 'histórico preservado (duas avaliações, a segunda substitui a primeira)')
    // tentativa com pista: atende, mas só com apoio
    await fp.associarCriterio(pratica.id, 'E-2', crit.uid, true)
    await fp.pedirPista(pratica.id, 'E-2')
    const r2 = await fp.responder({ artifactId: pratica.id, itemId: 'E-2', answer: 'pela pista: o índice', idempotencyKey: `b-${pratica.id}`, autoavaliacao: null })
    await aguardar(await fp.avaliarTentativa(r2.tentativaUid))
    const est = (await sql.read((db) => fluxo.projecaoDoTopico(db, topicId)))!.criterios[crit.uid]
    assert.equal(est.historico.filter((h) => h.amostra.startsWith('E-2')).pop()?.condicao, 'com-apoio')
  })

  it('revisão técnica bloqueada suspende a evidência apoiada na prática (sem apagar)', async () => {
    const { pratica, topicId } = await cenario()
    const crit = pratica.itens[0].criteriosDisponiveis[0]
    await fp.associarCriterio(pratica.id, 'E-1', crit.uid, true)
    const r = await fp.responder({ artifactId: pratica.id, itemId: 'E-1', answer: 'o índice', idempotencyKey: `s-${pratica.id}`, autoavaliacao: null })
    await aguardar(await fp.avaliarTentativa(r.tentativaUid))
    await sql.tx((db) => {
      const repo = require('../v2/repo') as typeof import('../v2/repo')
      repo.registrarArtefato(db, { topicId, curriculumId: (repo.estadoTopico(db, topicId).activeCurriculumId)!, unitLocalId: 'U02', unitUid: pratica.uid, kind: 'revisao-tecnica', content: JSON.stringify({ versaoId: pratica.uid, tipoArtefato: 'pratica', veredito: 'bloqueado' }), inputHash: 'h', promptId: 'technical-reviewer.v1', runId: null })
    })
    const est = (await sql.read((db) => fluxo.projecaoDoTopico(db, topicId)))!.criterios[crit.uid]
    assert.equal(est.situacao, 'nao-avaliado')
    assert.equal(est.suspensas, 1)
  })
})

describe('v2 · F7 workshop sequencial', () => {
  it('etapas liberadas em sequência; plan só depois da previsão; pular sem penalidade; aviso se a 1ª etapa já mostra plan', async () => {
    const topicId = await fluxo.criarTopico({ nome: `w${Math.random()}`, perfil: perfil() })
    const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
    await fluxo.aprovar(topicId, v.id, null, true)
    const p = await painel(topicId)
    const u05 = p.unidades.find((u) => u.tipo === 'workshop')!
    await assert.rejects(fp.gerarWorkshop(topicId, p.unidades.find((u) => u.tipo === 'aula')!.uid), /não é um workshop/)
    await aguardar(await fp.gerarWorkshop(topicId, u05.uid))
    const id = (await painel(topicId)).unidades.find((u) => u.uid === u05.uid)!.materialAtual!.id
    let m = await fp.abrirMaterial(id)
    assert.deepEqual(m.itens.map((i) => i.bloqueada), [false, true, true])
    assert.ok(!JSON.stringify(m).includes('must be replaced'), 'o plan não está no payload antes da previsão')
    assert.equal(m.sequenciaAviso, null)
    await assert.rejects(fp.responder({ artifactId: id, itemId: 'W2', answer: 'x', idempotencyKey: 'w2', autoavaliacao: null }), /etapa anterior/)
    m = (await fp.responder({ artifactId: id, itemId: 'W1', answer: 'previsão: [1] muda', idempotencyKey: `w1-${id}`, autoavaliacao: null })).material
    assert.deepEqual(m.itens.map((i) => i.bloqueada), [false, false, true])
    assert.match(m.itens[1].enunciadoMarkdown, /must be replaced/)
    assert.ok(!JSON.stringify(m).includes('GUIA-W'), 'guia reservado não sai')
    m = await fp.marcarIndisponivel(id, 'W2', 'desistencia')
    assert.equal(m.itens[2].bloqueada, false)
    const q = await painel(topicId)
    assert.equal(q.unidades.find((u) => u.uid === u05.uid)!.tentado, true)
    workshopComPlanNaPrimeira = true
    await aguardar(await fp.gerarWorkshop(topicId, u05.uid, { forcarNova: true }))
    workshopComPlanNaPrimeira = false
    const vs = await fluxo.versoesDaUnidade(u05.uid, 'workshop')
    assert.match((await fp.abrirMaterial(vs[0].id)).sequenciaAviso ?? '', /sequência previsão → plan não está garantida/)
  })
})

describe('v2 · exportação com prática, tentativas e eventos', () => {
  it('ida e volta preserva prática, tentativas, avaliações e cartões sugeridos', async () => {
    const { pratica, topicId } = await cenario()
    const crit = pratica.itens[0].criteriosDisponiveis[0]
    await fp.associarCriterio(pratica.id, 'E-1', crit.uid, true)
    const r = await fp.responder({ artifactId: pratica.id, itemId: 'E-1', answer: 'o índice', idempotencyKey: `x-${pratica.id}`, autoavaliacao: null })
    await aguardar(await fp.avaliarTentativa(r.tentativaUid))
    const bundle = await import('../bundle')
    const { files } = await bundle.exportAll()
    const uid = (await sql.read((db) => sql.one<{ uid: string }>(db, 'SELECT uid FROM study_topics WHERE id = ?', [topicId])))!.uid
    const dados = JSON.parse(String(files.find((f) => f.path.endsWith('/dados.json') && String(f.content).includes(uid))!.content)) as import('../bundle').TopicData
    const { deleteStudyTopic } = await import('../../database/queries')
    await deleteStudyTopic(topicId)
    const novo = (await bundle.restoreTopic(dados))!
    const n = (t: string): Promise<number> => sql.read((db) => sql.one<{ n: number }>(db, `SELECT COUNT(*) AS n FROM ${t} WHERE topicId = ?`, [novo])!.n)
    assert.equal(await n('study_v2_attempts'), dados.tables.study_v2_attempts.length)
    assert.equal(await n('study_v2_events'), dados.tables.study_v2_events.length)
    const st = (await sql.read((db) => fluxo.projecaoDoTopico(db, novo)))!.criterios[crit.uid]
    assert.equal(st.situacao, 'atende', 'a projeção restaurada reproduz o estado')
    const pend = await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_v2_attempts t WHERE t.topicId = ? AND NOT EXISTS (SELECT 1 FROM study_v2_artifacts a WHERE a.id = t.artifactId AND a.topicId = t.topicId)', [novo])!.n)
    assert.equal(pend, 0)
  })
})
