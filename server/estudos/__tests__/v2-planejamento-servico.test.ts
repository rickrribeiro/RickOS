import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'
import { expansoes, mapa } from './fixtures-planejamento'

/**
 * Planejamento por fases no produto, com MOTOR FALSO e banco descartável (flag ligada; banco novo):
 * executor do v2 (cache, cerca, cancelamento, reinício), partes imutáveis, publicação como proposta,
 * Reviewer V1.1, associação de achados e bloqueio da correção que reescreveria o currículo inteiro.
 */
const dirTeste = isolateDb('planejamento-servico')
// capacidade de contexto do motor: cache de modelos do Codex de TESTE (não o da máquina)
import fs from 'node:fs'
import path from 'node:path'
process.env.CODEX_HOME = path.join(dirTeste, 'codex')
const cacheModelos = (janela: number | null): void => {
  fs.mkdirSync(process.env.CODEX_HOME!, { recursive: true })
  fs.writeFileSync(path.join(process.env.CODEX_HOME!, 'models_cache.json'), JSON.stringify({ models: janela == null ? [] : [{ slug: 'gpt-6.2-sol', context_window: janela, effective_context_window_percent: 95 }] }))
}
cacheModelos(500_000)
process.env.RICKOS_PLANEJAMENTO_HIERARQUICO = '1'
process.env.RICKOS_INTEGRIDADE_REFERENCIAL = '1'
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let ex: typeof import('../v2/executor')
let sql: typeof import('../sql')
let pl: typeof import('../v2/planejamento/servico')
const chamadas: string[] = []
const atrasos: Record<string, number> = {}
let mapaAtual = mapa()
let propostaEmFB: false | 'melhoria' | 'bloqueante' | 'triagem' = false
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function responder(prompt: string): string {
  if (prompt.includes('<contrato_fase>')) {
    const bloco = prompt.slice(prompt.indexOf('<contrato_fase>'))
    const fase = bloco.match(/"id": "(F[A-Z])"/)![1]
    chamadas.push(fase)
    const e = expansoes()[fase]
    if (propostaEmFB === 'melhoria' && fase === 'FB') e.propostasDeRevisaoDoMapa = [{ tipo: 'dividir-conhecimento', conhecimentos: ['K10'], descricao: 'dividir', justificativa: 'j' }]
    if (propostaEmFB === 'triagem' && fase === 'FB') e.propostasDeRevisaoDoMapa = [{ tipo: 'incluir-conhecimento', conhecimentos: [], descricao: 'incluir um conhecimento que falta', justificativa: 'j' }]
    if (propostaEmFB === 'bloqueante' && fase === 'FB') {
      // o marco M01 deixa de ser realizado e a fase propõe movê-lo: a validação só aceita (aviso) por causa da proposta
      for (const u of e.unidades) u.marcos = []
      e.propostasDeRevisaoDoMapa = [{ tipo: 'ajustar-fronteira', conhecimentos: ['K12'], descricao: 'mover o marco M01 para FC', justificativa: 'M01 exige o que FC ensina' }]
    }
    return JSON.stringify(e)
  }
  if (prompt.includes('<curriculo_proposto>')) {
    chamadas.push('revisor')
    return JSON.stringify({ veredito: 'revisar', justificativa: 'j', cobertura: [], achados: [{ id: 'A01', categoria: 'profundidade', severidade: 'importante', evidencias: [{ tipo: 'literal', caminho: '/titulo', trechoLiteral: 'Formação', descricao: 'd' }], impacto: 'i', proposta: 'p', unidadesAfetadas: ['U005'], comoVerificar: 'v' }, { id: 'A02', categoria: 'cobertura', severidade: 'menor', evidencias: [{ tipo: 'literal', caminho: '/titulo', trechoLiteral: 'Formação', descricao: 'd' }], impacto: 'i', proposta: 'p', unidadesAfetadas: [], comoVerificar: 'v' }], pontosFortes: [], incertezas: [] })
  }
  if (prompt.includes('Missão: planejar uma formação por fases')) {
    chamadas.push('mapa')
    return JSON.stringify(mapaAtual)
  }
  return '{}'
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      const fase = req.prompt.includes('<contrato_fase>') ? req.prompt.slice(req.prompt.indexOf('<contrato_fase>')).match(/"id": "(F[A-Z])"/)?.[1] : 'mapa'
      if (fase && atrasos[fase]) await espera(atrasos[fase])
      return responder(req.prompt)
    }
  }))
  fluxo = await import('../v2/fluxo')
  ex = await import('../v2/executor')
  sql = await import('../sql')
  pl = await import('../v2/planejamento/servico')
})
after(async () => (await import('../../ia/motores')).definirMotorDeTeste(null))

async function ocioso(topicId: number): Promise<void> {
  for (let i = 0; i < 600; i++) {
    const n = await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_runs WHERE topicId = ? AND status = 'running'", [topicId])!.n)
    if (!n) return
    await espera(10)
  }
  throw new Error('execuções não terminaram')
}
const perfil = (): import('../v2/recortes').PerfilV2 => ({ idiomaExplicacao: 'pt-BR', tipoEstudo: 'engenharia', idiomaAlvo: null, pedidoOriginal: 'p', objetivoFormacao: 'o', perfil: { declarado: { conhecimentoEspecifico: 'zero', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] }, restricoes: { declaradas: [], decisoesReservadas: [] }, fontes: [] })

async function planoComMapaAprovado(): Promise<{ topicId: number; planUid: string }> {
  const topicId = await fluxo.criarTopico({ nome: `t${Math.random()}`, perfil: perfil() })
  const planUid = await pl.criarPlano(topicId)
  await pl.gerarMapa(planUid)
  await ocioso(topicId)
  const e = await pl.estado(topicId)
  await pl.aprovarMapa(planUid, e.mapa!.sha)
  return { topicId, planUid }
}

describe('planejamento por fases · serviço (motor falso)', () => {
  it('fluxo completo: mapa → aprovação → fases em sequência → composição → proposta → Reviewer V1.1 → achados associados', async () => {
    chamadas.length = 0
    const topicId = await fluxo.criarTopico({ nome: 'completo', perfil: perfil() })
    const planUid = await pl.criarPlano(topicId)
    assert.equal(await pl.criarPlano(topicId), planUid, 'um plano ativo por tópico')
    await pl.gerarMapa(planUid)
    await ocioso(topicId)
    let e = await pl.estado(topicId)
    assert.equal(e.mapa?.status, 'vigente')
    assert.equal(e.etapas.find((x) => x.etapa === 'aprovacao-mapa')?.status, 'pendente')
    assert.ok(e.fases.every((f) => f.etapa === 'bloqueada'))
    await assert.rejects(pl.expandir(planUid), /Aprove o mapa/)
    await pl.aprovarMapa(planUid, e.mapa!.sha)
    await pl.expandir(planUid)
    await ocioso(topicId)
    e = await pl.estado(topicId)
    assert.deepEqual(e.fases.map((f) => f.etapa), ['concluida', 'concluida', 'concluida'])
    // fases saudáveis, sem propostas de revisão do mapa: composição, publicação e Reviewer V1.1 sem intervenção
    assert.deepEqual(chamadas, ['mapa', 'FA', 'FB', 'FC', 'revisor'])
    // nada fica ativo sem a aprovação final do estudante
    assert.equal(((await fluxo.painel(topicId)) as { ativa: unknown }).ativa, null)
    const c = await pl.compor(planUid)
    assert.equal(c.status, 'vigente', JSON.stringify(c.problemas))
    assert.equal((await pl.compor(planUid)).uid, c.uid, 'composição idempotente')
    const { curriculumId } = await pl.publicar(planUid, c.sha)
    await ocioso(topicId)
    e = await pl.estado(topicId)
    assert.equal(e.proposta?.status, 'proposto')
    const rr = await sql.read((db) => sql.all<{ status: string; error: string | null; validation: string | null }>(db, "SELECT status, error, validation FROM study_v2_runs WHERE operation = 'revisor' AND topicId = ?", [topicId]))
    assert.ok(e.proposta?.revisada, JSON.stringify(rr))
    const run = await sql.read((db) => sql.one<{ chamada: string }>(db, "SELECT chamada FROM study_v2_runs WHERE operation = 'revisor' AND topicId = ?", [topicId]))
    assert.equal(run?.chamada, 'estudos.v2.revisorV11', 'proposta do planejamento é revisada pelo Reviewer V1.1')
    assert.deepEqual(e.achados.map((a) => [a.id, a.fases, a.conhecimentos, a.encaminhamento]), [['A01', ['FB'], ['K10', 'K11', 'K12'], 'regenerar-fase'], ['A02', [], [], 'revisar-mapa']])
    const v = await sql.read((db) => sql.one<{ origin: string; revisionMeta: string }>(db, 'SELECT origin, revisionMeta FROM study_v2_curricula WHERE id = ?', [curriculumId]))
    assert.equal(v?.origin, 'planejamento')
    assert.equal(JSON.parse(v!.revisionMeta).planejamento.manifesto.unidades.U005.idLocal, 'U03')
    assert.equal((await pl.publicar(planUid, c.sha)).curriculumId, curriculumId, 'publicar de novo a mesma composição não duplica')
    await assert.rejects(fluxo.corrigir(curriculumId), /composto pelo planejamento por fases/)
    assert.equal(e.progresso.concluidas, e.progresso.total - 1, 'falta só a aprovação final do estudante')

    // a chave do cache da composição inclui a versão das regras do compositor: composição salva por regras
    // anteriores (chave sem a versão) não é reaproveitada depois que a regra muda
    const { shaCanonico } = await import('../v2/planejamento/mapa')
    const { VERSAO_COMPOSICAO } = await import('../v2/planejamento/compor')
    const chave = await sql.read((db) => {
      const pid = sql.one<{ id: number; mapApprovedSha256: string }>(db, 'SELECT id, mapApprovedSha256 FROM study_v2_plans WHERE uid = ?', [planUid])!
      const fases = Object.fromEntries(sql.all<{ phaseId: string; contentSha256: string }>(db, "SELECT phaseId, contentSha256 FROM study_v2_plan_parts WHERE planId = ? AND kind = 'fase' AND status = 'vigente'", [pid.id]).map((f) => [f.phaseId, f.contentSha256]))
      const salva = sql.one<{ inputHash: string }>(db, 'SELECT inputHash FROM study_v2_plan_parts WHERE uid = ?', [c.uid])!.inputHash
      return { salva, comVersao: shaCanonico({ versao: VERSAO_COMPOSICAO, mapa: pid.mapApprovedSha256, fases }), semVersao: shaCanonico({ mapa: pid.mapApprovedSha256, fases }) }
    })
    assert.equal(chave.salva, chave.comVersao)
    assert.notEqual(chave.salva, chave.semVersao)
  })

  it('retomada e idempotência: expandir de novo não chama fases concluídas', async () => {
    const { topicId, planUid } = await planoComMapaAprovado()
    await pl.expandir(planUid, { fases: ['FA'] })
    await ocioso(topicId)
    chamadas.length = 0
    const r = await pl.expandir(planUid)
    await ocioso(topicId)
    assert.deepEqual(r.fila, ['FB', 'FC'])
    assert.deepEqual(chamadas.filter((x) => x.startsWith('F')), ['FB', 'FC'], 'FA concluída não é chamada de novo')
    chamadas.length = 0
    assert.deepEqual((await pl.expandir(planUid)).fila, [])
    await ocioso(topicId)
    assert.deepEqual(chamadas, [])
  })

  it('cancelamento impede publicação tardia e interrompe a sequência; retomar continua do ponto', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'cancelar', perfil: { ...perfil(), objetivoFormacao: 'objetivo único para não usar cache' } })
    const planUid = await pl.criarPlano(topicId)
    await pl.gerarMapa(planUid)
    await ocioso(topicId)
    await pl.aprovarMapa(planUid, (await pl.estado(topicId)).mapa!.sha)
    chamadas.length = 0
    atrasos.FB = 150
    await pl.expandir(planUid)
    for (let i = 0; i < 100 && !chamadas.includes('FA'); i++) await espera(5)
    await espera(30)
    assert.equal(await pl.cancelar(planUid), 1)
    await espera(250)
    await ocioso(topicId)
    delete atrasos.FB
    let e = await pl.estado(topicId)
    assert.deepEqual(e.fases.map((f) => f.etapa), ['concluida', 'cancelada', 'pendente'])
    assert.equal(e.fases[1].parte, null, 'resposta tardia de FB descartada')
    assert.ok(e.plano?.cancelado)
    chamadas.length = 0
    await pl.expandir(planUid)
    await ocioso(topicId)
    e = await pl.estado(topicId)
    assert.deepEqual(e.fases.map((f) => f.etapa), ['concluida', 'concluida', 'concluida'])
    assert.ok(!chamadas.includes('FA'))
  })

  it('execução antiga não sobrescreve versão mais recente: mapa aprovado mudou durante a geração → descartada', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'cerca', perfil: { ...perfil(), objetivoFormacao: 'cerca' } })
    const planUid = await pl.criarPlano(topicId)
    await pl.gerarMapa(planUid)
    await ocioso(topicId)
    const e0 = await pl.estado(topicId)
    await pl.aprovarMapa(planUid, e0.mapa!.sha)
    atrasos.FA = 120
    await pl.expandir(planUid, { fases: ['FA'] })
    await espera(20)
    const m2 = mapa()
    m2.titulo = 'Formação sintética revista'
    const ed = await pl.editarMapa(planUid, JSON.stringify(m2), e0.mapa!.sha)
    const e1 = await pl.estado(topicId)
    await pl.aprovarMapa(planUid, e1.mapa!.sha)
    await espera(200)
    await ocioso(topicId)
    delete atrasos.FA
    const st = await sql.read((db) => sql.one<{ status: string; error: string }>(db, "SELECT status, error FROM study_v2_runs WHERE requestKey = ? ORDER BY id DESC LIMIT 1", [`plano:${planUid}:fase:FA`]))
    assert.equal(st?.status, 'descartada')
    assert.equal((await pl.estado(topicId)).fases[0].parte, null)
    assert.equal(ed.status, 'vigente')
    assert.deepEqual((await pl.estado(topicId)).mapa?.versoes.map((v) => [v.seq, v.status, v.origem]), [[1, 'substituida', 'ia'], [2, 'vigente', 'edicao']])
  })

  it('reinício do servidor: execução em andamento vira falha visível; retomar repete só ela', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'reinicio', perfil: { ...perfil(), objetivoFormacao: 'reinicio' } })
    const planUid = await pl.criarPlano(topicId)
    await pl.gerarMapa(planUid)
    await ocioso(topicId)
    await pl.aprovarMapa(planUid, (await pl.estado(topicId)).mapa!.sha)
    await pl.expandir(planUid, { fases: ['FA'] })
    await ocioso(topicId)
    // simula um run de FB de um processo anterior que morreu
    await sql.tx((db) => sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, startedAt) VALUES (?, 'fase', 'estudos.v2.phaseDesigner', ?, 'h', 'running', ?)", [topicId, `plano:${planUid}:fase:FB`, sql.nowIso()]))
    assert.equal((await pl.estado(topicId)).fases[1].etapa, 'em-andamento')
    await ex.recuperarRunsV2()
    const e = await pl.estado(topicId)
    assert.equal(e.fases[1].etapa, 'falhou')
    assert.equal(e.fases[1].erro, 'servidor reiniciado')
    chamadas.length = 0
    await pl.expandir(planUid)
    await ocioso(topicId)
    assert.deepEqual((await pl.estado(topicId)).fases.map((f) => f.etapa), ['concluida', 'concluida', 'concluida'])
  })

  it('regeneração seletiva e invalidação: só a fase pedida; mapa novo invalida só contratos mudados', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'regen', perfil: { ...perfil(), objetivoFormacao: 'regen' } })
    const planUid = await pl.criarPlano(topicId)
    await pl.gerarMapa(planUid)
    await ocioso(topicId)
    const e0 = await pl.estado(topicId)
    await pl.aprovarMapa(planUid, e0.mapa!.sha)
    await pl.expandir(planUid)
    await ocioso(topicId)
    await pl.compor(planUid)
    chamadas.length = 0
    await pl.expandir(planUid, { fases: ['FB'], forcar: true })
    await ocioso(topicId)
    assert.deepEqual(chamadas, ['FB'], 'mesmo conteúdo: mesma composição e mesma proposta, sem nova revisão')
    let e = await pl.estado(topicId)
    assert.equal(e.fases[1].versoes, 2)
    assert.equal(e.composicao?.situacao, 'vigente', 'mesmo conteúdo: composição continua vigente')
    const m2 = mapa()
    m2.inventario.find((k) => k.id === 'K12')!.descricao = 'aplicação revista'
    await pl.editarMapa(planUid, JSON.stringify(m2), e.mapa!.sha)
    e = await pl.estado(topicId)
    assert.deepEqual(await pl.aprovarMapa(planUid, e.mapa!.sha), { invalidadas: ['FB', 'FC'], vigentes: ['FA'] })
    e = await pl.estado(topicId)
    assert.deepEqual(e.fases.map((f) => f.etapa), ['concluida', 'pendente', 'pendente'])
    assert.equal(e.composicao, null, 'composição anterior arquivada (invalidada), não é mais a corrente')
    assert.equal(e.etapas.find((x) => x.etapa === 'composicao')?.status, 'pendente')
    chamadas.length = 0
    await pl.expandir(planUid)
    await ocioso(topicId)
    assert.deepEqual(chamadas, ['FB', 'FC', 'revisor'], 'fases invalidadas regeneradas; nova composição publicada e revisada')
  })

  it('cache entre planos do mesmo tópico: plano novo reaproveita mapa e fases sem chamada', async () => {
    const { topicId, planUid } = await planoComMapaAprovado()
    await pl.expandir(planUid)
    await ocioso(topicId)
    await pl.arquivarPlano(planUid)
    chamadas.length = 0
    const novo = await pl.criarPlano(topicId)
    assert.notEqual(novo, planUid)
    await pl.gerarMapa(novo)
    await ocioso(topicId)
    const e = await pl.estado(topicId)
    assert.equal(e.mapa?.origem, 'cache')
    await pl.aprovarMapa(novo, e.mapa!.sha)
    await pl.expandir(novo)
    await ocioso(topicId)
    assert.deepEqual(chamadas, ['revisor'], 'mapa e fases do cache; só a revisão da nova proposta')
    assert.ok((await pl.estado(topicId)).fases.every((f) => f.etapa === 'concluida'))
  })

  async function planoComPropostas(nome: string, modo: 'melhoria' | 'bloqueante' | 'triagem'): Promise<{ topicId: number; planUid: string }> {
    const topicId = await fluxo.criarTopico({ nome, perfil: { ...perfil(), objetivoFormacao: nome } })
    const planUid = await pl.criarPlano(topicId)
    await pl.gerarMapa(planUid)
    await ocioso(topicId)
    await pl.aprovarMapa(planUid, (await pl.estado(topicId)).mapa!.sha)
    propostaEmFB = modo
    chamadas.length = 0
    await pl.expandir(planUid)
    await ocioso(topicId)
    propostaEmFB = false
    return { topicId, planUid }
  }

  it('proposta NÃO bloqueante (melhoria): a sequência segue até o Reviewer; a proposta fica visível e pendente', async () => {
    const { topicId, planUid } = await planoComPropostas('melhoria', 'melhoria')
    await ocioso(topicId)
    const e = await pl.estado(topicId)
    assert.ok(e.fases.every((f) => f.etapa === 'concluida'))
    assert.ok(e.proposta, 'publicou sem intervenção')
    assert.ok(chamadas.includes('revisor'))
    const [pr] = e.fases.find((f) => f.faseId === 'FB')!.parte!.propostas
    assert.equal(pr.classe, 'melhoria')
    assert.equal(pr.decisao, null)
    assert.deepEqual(e.propostas, { total: 1, bloqueantes: 0, pendentes: 1 })
    // decisão humana posterior: registrada, mapa intocado
    const mapaAntes = e.mapa!.sha
    await pl.decidirProposta(planUid, pr.parteUid, pr.chave, 'rejeitada', 'fora do objetivo')
    const e2 = await pl.estado(topicId)
    assert.equal(e2.fases.find((f) => f.faseId === 'FB')!.parte!.propostas[0].decisao?.decisao, 'rejeitada')
    assert.equal(e2.mapa!.sha, mapaAntes)
    assert.deepEqual(e2.propostas, { total: 1, bloqueantes: 0, pendentes: 0 })
  })

  it('proposta BLOQUEANTE (marco sem unidade): para antes de compor; rejeitar mantém o bloqueio; resolvida retoma até o Reviewer', async () => {
    const { topicId, planUid } = await planoComPropostas('bloqueante', 'bloqueante')
    const e = await pl.estado(topicId)
    assert.ok(e.fases.every((f) => f.etapa === 'concluida'), 'a fase é válida (aviso), mas a proposta bloqueia')
    assert.equal(e.composicao, null, 'não compôs sozinho')
    assert.equal(e.proposta, null)
    assert.ok(!chamadas.includes('revisor'))
    const [pr] = e.fases.find((f) => f.faseId === 'FB')!.parte!.propostas
    assert.equal(pr.classe, 'bloqueante')
    assert.match(pr.motivo, /M01/)
    assert.match(e.bloqueio ?? '', /fase FB: 1 proposta\(s\) de revisão do mapa bloqueante/)
    assert.deepEqual(e.propostas, { total: 1, bloqueantes: 1, pendentes: 1 })
    // rejeitar não resolve a lacuna: continua parado (a saída é regenerar a fase)
    assert.equal((await pl.decidirProposta(planUid, pr.parteUid, pr.chave, 'rejeitada', null)).publicado, false)
    assert.equal((await pl.estado(topicId)).proposta, null)
    // decisão desfeita e dada como resolvida (lacuna aceita): a sequência retoma e publica sem nova chamada de fase
    await pl.decidirProposta(planUid, pr.parteUid, pr.chave, null, null)
    chamadas.length = 0
    const r = await pl.decidirProposta(planUid, pr.parteUid, pr.chave, 'resolvida', 'marco aceito em FC')
    await ocioso(topicId)
    assert.equal(r.publicado, true)
    assert.deepEqual(chamadas, ['revisor'])
    const e2 = await pl.estado(topicId)
    assert.ok(e2.proposta)
    assert.equal(e2.mapa!.sha, e.mapa!.sha, 'o mapa aprovado não mudou sozinho')
    // chave de outra parte (ou inexistente) é recusada
    await assert.rejects(pl.decidirProposta(planUid, pr.parteUid, '0000000000000000:9', 'resolvida', null), /não existe mais/)
  })

  it('entrada do Reviewer acima do limite: não publica, não trunca, e diz por quê', async () => {
    process.env.RICKOS_REVISOR_MAX_CARACTERES = '100'
    try {
      const { topicId, planUid } = await planoComMapaAprovado()
      chamadas.length = 0
      await pl.expandir(planUid)
      await ocioso(topicId)
      assert.equal((await pl.estado(topicId)).proposta, null)
      assert.ok(!chamadas.includes('revisor'))
      const r = await pl.finalizarSeSaudavel(planUid)
      assert.equal(r.publicado, false)
      assert.match(r.motivo ?? '', /acima do limite de revisão integral/)
    } finally {
      delete process.env.RICKOS_REVISOR_MAX_CARACTERES
    }
  })

  it('conhecimento sem ID no inventário nunca é complementar: triagem bloqueia até decisão; rejeitar libera e revalida', async () => {
    const { topicId, planUid } = await planoComPropostas('triagem', 'triagem')
    const e = await pl.estado(topicId)
    const [pr] = e.fases.find((f) => f.faseId === 'FB')!.parte!.propostas
    assert.equal(pr.classe, 'bloqueante')
    assert.equal(pr.bloqueio, 'triagem')
    assert.equal(e.proposta, null)
    chamadas.length = 0
    const r = await pl.decidirProposta(planUid, pr.parteUid, pr.chave, 'rejeitada', 'fora do escopo')
    await ocioso(topicId)
    assert.equal(r.publicado, true)
    assert.deepEqual(chamadas, ['revisor'])
  })

  it('capacidade de contexto do motor do Reviewer: insuficiente ou desconhecida → não publica, não trunca, diz por quê', async () => {
    try {
      for (const [janela, re] of [[20_000, /não receberia o currículo integral: entrada ~\d+ tokens \+ reserva 96000 > capacidade efetiva 19000/], [null, /capacidade de contexto desconhecida para codex\/gpt-6.2-sol/]] as const) {
        cacheModelos(janela)
        const { topicId, planUid } = await planoComMapaAprovado()
        chamadas.length = 0
        await pl.expandir(planUid)
        await ocioso(topicId)
        assert.equal((await pl.estado(topicId)).proposta, null)
        assert.ok(!chamadas.includes('revisor'))
        assert.match((await pl.finalizarSeSaudavel(planUid)).motivo ?? '', re)
      }
    } finally {
      cacheModelos(500_000)
    }
  })
})


describe('planejamento por fases · emenda versionada (serviço)', () => {
  it('nova parte (edicao, basedOnUid), base arquivada e imutável, idempotente, recusa base mudada, leva as decisões e não publica sozinha', async () => {
    propostaEmFB = 'melhoria'
    try {
      const { topicId, planUid } = await planoComMapaAprovado()
      await pl.expandir(planUid)
      await ocioso(topicId)
      let e = await pl.estado(topicId)
      const fb = e.fases.find((f) => f.faseId === 'FB')!.parte!
      await pl.decidirProposta(planUid, fb.uid, fb.propostas[0].chave, 'resolvida', 'já contemplada')
      await ocioso(topicId)
      const revisoes = chamadas.filter((c) => c === 'revisor').length
      const { U } = await import('./fixtures-planejamento')
      const emenda = {
        id: 'A99-FB',
        faseId: 'FB',
        base: { parteUid: fb.uid, conteudoSha: fb.sha },
        achados: ['A99'],
        motivo: 'prática antes da integração',
        insercoes: [{ depoisDe: 'U02', antesDe: ['U03'], unidade: U('U09', { tipo: 'workshop', preRequisitos: ['U02'] }, { aplica: ['K10'], retoma: ['K10', 'K11'] }) }],
        vinculos: [],
        lacunas: []
      }
      const r = await pl.emendarFase(planUid, emenda)
      assert.equal(r.aplicada, true)
      const partes = await sql.read((db) => sql.all<{ uid: string; status: string; origin: string; basedOnUid: string | null; contractSha256: string }>(db, "SELECT uid, status, origin, basedOnUid, contractSha256 FROM study_v2_plan_parts WHERE phaseId = 'FB' AND planId = (SELECT id FROM study_v2_plans WHERE uid = ?) ORDER BY seq", [planUid]))
      assert.deepEqual(partes.map((p) => [p.uid === fb.uid ? 'base' : p.uid === r.uid ? 'emenda' : '?', p.status, p.origin, p.basedOnUid === fb.uid]), [['base', 'substituida', 'ia', false], ['emenda', 'vigente', 'edicao', true]])
      assert.equal(partes[0].contractSha256, partes[1].contractSha256, 'contrato da fase não muda')
      assert.deepEqual(await pl.emendarFase(planUid, emenda), { uid: r.uid, aplicada: false, problemas: [] }, 'reexecução não aplica de novo')
      await assert.rejects(pl.emendarFase(planUid, { ...emenda, id: 'outra' }), /mudou desde a aprovação/)
      e = await pl.estado(topicId)
      const nova = e.fases.find((f) => f.faseId === 'FB')!.parte!
      assert.equal(nova.origem, 'edicao')
      assert.deepEqual(nova.unidades.map((u) => u.id), ['U01', 'U02', 'U09', 'U03'])
      assert.equal(nova.propostas[0].decisao?.decisao, 'resolvida', 'decisão sobre a proposta acompanha a parte nova')
      assert.equal(e.composicao, null, 'nenhuma composição vigente depois da emenda')
      const comps = await sql.read((db) => sql.all<{ status: string }>(db, "SELECT status FROM study_v2_plan_parts WHERE kind = 'composicao' AND planId = (SELECT id FROM study_v2_plans WHERE uid = ?)", [planUid]))
      assert.ok(comps.length && comps.every((x) => x.status === 'invalidada'), 'composição anterior fica como histórico, invalidada')
      assert.equal(chamadas.filter((c) => c === 'revisor').length, revisoes, 'a emenda não publica nem revisa por conta própria')
      const c = await pl.compor(planUid)
      assert.equal(c.status, 'vigente', JSON.stringify(c.problemas))
      const comp = await sql.read((db) => sql.one<{ content: string }>(db, 'SELECT content FROM study_v2_plan_parts WHERE uid = ?', [c.uid]))
      const man = JSON.parse(comp!.content).manifesto
      assert.deepEqual(man.emendas.map((x: { id: string; base: { parteUid: string } }) => [x.id, x.base.parteUid]), [['A99-FB', fb.uid]])
    } finally {
      propostaEmFB = false
    }
  })
})
