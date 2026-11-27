import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Learning Engine v2 · F8 com MOTOR FALSO: Technical Reviewer (versão exata, evidência literal no
 * material indicado, veredito coerente, sugestões pendentes, nada reescrito, prática com aula de
 * referência, sem Learning State) e Interactive Tutor (conversa por unidade/versão, trecho
 * selecionado, hipóteses saneadas, sugestões pendentes, pista registra apoio, solução só depois de
 * revelação, cancelamento descarta resposta tardia).
 */
isolateDb('estudos-v2-f8')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'
const RAIZ = path.resolve(__dirname, '../../..')
const B = fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8')
const AULA = `# Aula\n\nCom count, remover um item do meio desloca os itens seguintes para índices menores. ${'Mecanismo de identidade. '.repeat(20)}`
const PRATICA = `## Preparação e competências\nx\n## Exercícios\n### E-1 — Remoção\nRemova b de [a, b, c]. O que acontece com c?\n## Gabarito comentado\n### E-1 — Remoção\nGABARITO-SECRETO: c passa ao índice 1.\n## Flashcards sugeridos\nNenhum.`

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let fp: typeof import('../v2/fluxoPratica')
let f8: typeof import('../v2/fluxoF8')
let ex: typeof import('../v2/executor')
let sql: typeof import('../sql')
const prompts: string[] = []
let rt: 'ok' | 'versao' | 'trecho' | 'incoerente' | 'pratica' = 'ok'
let atraso = 0

function responder(prompt: string): string {
  prompts.push(prompt)
  if (prompt.includes('revisar a qualidade de um artefato de ensino')) {
    const versaoId = prompt.match(/"versaoId": "(ar-[0-9a-f]+)"/)![1]
    const tipo = prompt.includes('"tipo": "pratica"') ? 'pratica' : 'aula'
    const aulaRef = prompt.match(/<aula_referencia>\n\{[\s\S]*?"versaoId": "(ar-[0-9a-f]+)"/)?.[1]
    const ev = rt === 'pratica'
      ? [{ origem: 'artefato', referenciaId: 'E-1', tipo: 'literal', ancora: 'E-1', trecho: 'c passa ao índice 1', descricao: 'gabarito' }, { origem: 'aula-referencia', referenciaId: aulaRef, tipo: 'literal', ancora: 'Aula', trecho: 'desloca os itens seguintes', descricao: 'aula' }]
      : [{ origem: 'artefato', referenciaId: versaoId, tipo: 'literal', ancora: 'Aula', trecho: rt === 'trecho' ? 'frase que não está na aula' : 'desloca os itens seguintes', descricao: 'd' }]
    return JSON.stringify({
      versaoId: rt === 'versao' ? 'ar-outro' : versaoId,
      tipoArtefato: tipo,
      veredito: rt === 'incoerente' ? 'aprovavel' : 'revisar',
      justificativa: 'j',
      achados: [{ id: 'T01', categoria: 'imprecisao', severidade: 'importante', evidencias: ev, impacto: 'i', correcaoProposta: 'c', comoVerificar: 'v', dependeDeVersao: false }],
      pontosFortes: [],
      incertezas: []
    })
  }
  if (prompt.includes('ser o professor que ajuda o estudante a entender')) {
    const pergunta = prompt.match(/<pergunta>\n([\s\S]*?)\n<\/pergunta>/)![1]
    return JSON.stringify({
      resposta_markdown: 'Porque o índice 2 deixa de ser pedido quando a lista encolhe.',
      diagnostico: [
        { dificuldade: 'confunde item e índice', competencia: 'C01', criterio: 'cr-inexistente', evidencia: { origem: 'pergunta', referenciaId: null, trecho: pergunta.slice(0, 10) }, proveniencia: 'hipotese' },
        { dificuldade: 'inventada', competencia: null, criterio: null, evidencia: { origem: 'pergunta', referenciaId: null, trecho: 'texto que o aluno nunca escreveu' }, proveniencia: 'hipotese' }
      ],
      sugestoes: [{ tipo: 'cartao', conteudo: 'Índice × item', criterio: null }],
      foraDoEscopo: false,
      requerRevelacao: pergunta.includes('solução')
    })
  }
  if (prompt.includes('<aula_referencia>')) return PRATICA
  if (prompt.includes('conteudoMarkdown')) return JSON.stringify({ conteudoMarkdown: AULA })
  return B
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      if (atraso) await new Promise((r) => setTimeout(r, atraso))
      return responder(req.prompt)
    }
  }))
  fluxo = await import('../v2/fluxo')
  fp = await import('../v2/fluxoPratica')
  f8 = await import('../v2/fluxoF8')
  ex = await import('../v2/executor')
  sql = await import('../sql')
})
after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})

async function aguardar(i: import('../v2/executor').InicioV2): Promise<import('../v2/executor').RunV2> {
  assert.equal(i.tipo, 'execucao')
  const id = (i as { run: { id: number } }).run.id
  for (let k = 0; k < 400; k++) {
    const r = await ex.runV2(id)
    if (r.status !== 'running') return r
    await new Promise((ok) => setTimeout(ok, 10))
  }
  throw new Error('não terminou')
}
type Painel = import('../../../shared/estudosV2').PainelV2
const perfil = (): import('../v2/recortes').PerfilV2 => ({ idiomaExplicacao: 'pt-BR', tipoEstudo: 'engenharia', idiomaAlvo: null, pedidoOriginal: 'count', objetivoFormacao: 'revisar', perfil: { declarado: { conhecimentoEspecifico: '', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] }, restricoes: { declaradas: [], decisoesReservadas: [] }, fontes: [] })

async function cenario(): Promise<{ topicId: number; aulaId: number; aulaUid: string; unitUid: string; praticaId: number }> {
  const topicId = await fluxo.criarTopico({ nome: `f8${Math.random()}`, perfil: perfil() })
  const v = await fluxo.importarCurriculo(topicId, B, 'congelado')
  await fluxo.aprovar(topicId, v.id, null, true)
  let p = (await fluxo.painel(topicId)) as Painel
  const u = p.unidades.find((x) => x.localId === 'U02')!
  await aguardar(await fluxo.gerarAula(topicId, u.uid))
  p = (await fluxo.painel(topicId)) as Painel
  const aulaId = p.unidades.find((x) => x.uid === u.uid)!.materialAtual!.id
  await aguardar(await fp.gerarPratica(topicId, aulaId))
  p = (await fluxo.painel(topicId)) as Painel
  const aula = await fluxo.abrirArtefato(aulaId, false)
  return { topicId, aulaId, aulaUid: aula.uid, unitUid: u.uid, praticaId: p.unidades.find((x) => x.uid === u.uid)!.pratica!.id }
}

describe('v2 · F8 Technical Reviewer', () => {
  it('revisão da versão exata: achado com evidência literal vira sugestão pendente; aula não é reescrita; sem Learning State no contexto', async () => {
    const { topicId, aulaId } = await cenario()
    const antes = (await fluxo.abrirArtefato(aulaId, false)).markdown
    prompts.length = 0
    rt = 'ok'
    const r = await aguardar(await f8.revisarTecnicamente(topicId, aulaId))
    assert.equal(r.status, 'ok', r.error ?? '')
    assert.ok(!/nao-avaliado|situacao/.test(prompts[0]), 'o revisor não recebe Learning State')
    assert.equal(prompts[0].match(/<aula_referencia>\n(.*)\n/)?.[1], 'nulo', 'revisão de aula: aula_referencia nula')
    const rv = await f8.revisaoTecnicaDe(aulaId)
    assert.equal(rv.status, 'revisar')
    assert.equal(rv.achados[0].evidencias[0].trecho, 'desloca os itens seguintes')
    assert.equal((await fluxo.abrirArtefato(aulaId, false)).markdown, antes, 'nenhuma correção automática')
    assert.ok(await sql.read((db) => sql.one(db, "SELECT 1 FROM study_suggestions WHERE topicId = ? AND kind = 'v2-correcao-tecnica' AND status = 'pending'", [topicId])))
    const p = (await fluxo.painel(topicId)) as Painel
    assert.equal(p.unidades.find((x) => x.localId === 'U02')!.revisaoTecnica, 'revisar')
  })

  it('rejeita versão errada, trecho inexistente e veredito incoerente; prática exige e cita a aula de referência', async () => {
    const { topicId, aulaId, praticaId } = await cenario()
    for (const modo of ['versao', 'trecho', 'incoerente'] as const) {
      rt = modo
      const r = await aguardar(await f8.revisarTecnicamente(topicId, aulaId, { forcarNova: true }))
      assert.equal(r.status, 'invalid', modo)
    }
    rt = 'pratica'
    prompts.length = 0
    const r = await aguardar(await f8.revisarTecnicamente(topicId, praticaId))
    assert.equal(r.status, 'ok', r.error ?? '')
    assert.ok(prompts[0].includes('GABARITO-SECRETO'), 'o revisor de prática recebe o material reservado')
    assert.ok(prompts[0].includes('desloca os itens seguintes'), 'e a aula de referência exata')
    const rv = await f8.revisaoTecnicaDe(praticaId)
    assert.equal(rv.achados[0].evidencias[0].trecho, null, 'trecho do gabarito não vai à interface antes da revelação')
    rt = 'ok'
  })
})

describe('v2 · F8 Interactive Tutor', () => {
  it('leitura livre: aula + trecho; hipóteses sem trecho real descartadas; referência inexistente vira nulo; sugestões pendentes; conversa por versão', async () => {
    const { topicId, aulaId, unitUid } = await cenario()
    prompts.length = 0
    const r = await aguardar(await f8.perguntarTutor({ topicId, aulaArtifactId: aulaId, pergunta: 'Se roxa ficou na lista, por que [2] some?', trecho: 'desloca os itens seguintes', modo: 'leitura', atividade: null, idempotencyKey: 'q1' }))
    assert.equal(r.status, 'ok', r.error ?? '')
    assert.ok(prompts[0].includes('desloca os itens seguintes') && prompts[0].includes('<trechoSelecionado>'))
    assert.ok(!prompts[0].includes('GABARITO-SECRETO'), 'nenhum gabarito no contexto de leitura')
    const c = await f8.conversaTutor(aulaId)
    assert.deepEqual(c.mensagens.map((m) => m.papel), ['estudante', 'tutor'])
    const t = c.mensagens[1]
    assert.equal(t.diagnostico.length, 1, 'hipótese sem trecho real foi descartada')
    assert.equal(t.diagnostico[0].criterio, null, 'critério inexistente vira nulo')
    assert.ok(await sql.read((db) => sql.one(db, "SELECT 1 FROM study_suggestions WHERE topicId = ? AND kind = 'v2-tutor-cartao' AND status = 'pending'", [topicId])))
    const est = (await sql.read((db) => fluxo.projecaoDoTopico(db, topicId)))!
    assert.equal(est.progresso.criteriosAtende, 0, 'hipótese do tutor não é avaliação')
    // nova versão da aula: conversa separada
    await aguardar(await fluxo.gerarAula(topicId, unitUid, { forcarNova: true }))
    const vs = await fluxo.versoesDaUnidade(unitUid, 'aula')
    const c2 = await f8.conversaTutor(vs[0].id)
    assert.equal(c2.mensagens.length, 0)
    assert.equal(c2.outrasVersoes[0].mensagens, 2)
  })

  it('exercício: pista pelo tutor marca com apoio; sem revelação nada de gabarito; pedido de solução sinaliza requerRevelacao; depois de revelar, o gabarito pode ir', async () => {
    const { topicId, aulaId, praticaId } = await cenario()
    prompts.length = 0
    await aguardar(await f8.perguntarTutor({ topicId, aulaArtifactId: aulaId, pergunta: 'Me dá uma pista?', trecho: null, modo: 'pista', atividade: { artifactId: praticaId, itemId: 'E-1' }, idempotencyKey: 'p1' }))
    assert.ok(!prompts[0].includes('GABARITO-SECRETO'))
    assert.equal((await fp.abrirMaterial(praticaId)).itens[0].proximaCondicao, 'com-apoio')
    await aguardar(await f8.perguntarTutor({ topicId, aulaArtifactId: aulaId, pergunta: 'Qual é a solução?', trecho: null, modo: 'feedback', atividade: { artifactId: praticaId, itemId: 'E-1' }, idempotencyKey: 'p2' }))
    assert.equal((await f8.conversaTutor(aulaId)).mensagens.pop()!.requerRevelacao, true)
    await fp.revelarSolucao(praticaId, 'E-1')
    prompts.length = 0
    await aguardar(await f8.perguntarTutor({ topicId, aulaArtifactId: aulaId, pergunta: 'Agora explica a solução', trecho: null, modo: 'feedback', atividade: { artifactId: praticaId, itemId: 'E-1' }, idempotencyKey: 'p3' }))
    assert.ok(prompts[0].includes('GABARITO-SECRETO'), 'solução só depois da revelação registrada')
  })

  it('cancelar a conversa descarta a resposta tardia (a pergunta fica no histórico)', async () => {
    const { topicId, aulaId } = await cenario()
    atraso = 80
    const ini = await f8.perguntarTutor({ topicId, aulaArtifactId: aulaId, pergunta: 'Dúvida lenta', trecho: null, modo: 'leitura', atividade: null, idempotencyKey: 'lenta' })
    await ex.cancelarV2((ini as { run: { id: number } }).run.id)
    await new Promise((r) => setTimeout(r, 150))
    atraso = 0
    assert.deepEqual((await f8.conversaTutor(aulaId)).mensagens.map((m) => m.papel), ['estudante'])
  })
})
