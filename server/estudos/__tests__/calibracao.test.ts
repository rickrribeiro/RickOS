import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { isolateDb, resetStudies } from './helpers'
import { AULA_TURNO, MASTERCLASS_BACKEND } from './fixtures'

/**
 * Ponto de partida (destino ≠ o que faço hoje ≠ adjacentes) e recalibração do início do roteiro.
 * Motor FALSO: nenhuma chamada real. Verifica o que vai ao provedor e que aplicar não duplica nada.
 */
isolateDb('estudos-calibracao')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let tutor: typeof import('../tutor')
let recal: typeof import('../recalibrar')
let motores: typeof import('../../ia/motores')
let q: typeof import('../../database/queries')
let prompts: string[] = []
let fila: string[] = []

before(async () => {
  repo = await import('../repo')
  tutor = await import('../tutor')
  recal = await import('../recalibrar')
  motores = await import('../../ia/motores')
  q = await import('../../database/queries')
  motores.definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      prompts.push(req.prompt)
      return fila.shift() ?? '{}'
    }
  }))
})
after(() => motores.definirMotorDeTeste(null))
beforeEach(async () => {
  await resetStudies()
  const { getDb } = await import('../../database/db')
  const db = await getDb()
  for (const t of ['study_lesson_turns', 'study_lessons', 'study_plans', 'study_ai_runs', 'study_suggestions']) db.run(`DELETE FROM ${t}`)
  prompts = []
  fila = []
})

async function esperar(runId: number): Promise<import('../tutor').RunRow> {
  for (let i = 0; i < 400; i++) {
    const r = (await tutor.listRuns({ limit: 50 })).find((x) => x.id === runId)!
    if (r.status !== 'running') return r
    await new Promise((res) => setTimeout(res, 5))
  }
  throw new Error('execução não terminou')
}

const PEDIDO = 'Quero estudar Terraform até um nível engenheiro DevOps/infra especialista de nível big tech'
const PONTO = {
  destino: 'especialista em Terraform no nível de big tech',
  autonomiaAtual: 'contato básico e antigo, só manutenção; não começo sozinho num diretório vazio',
  adjacentes: ['AWS', 'Kubernetes'],
  fonte: 'campo',
  hipotese: null,
  perguntaPratica: null,
  exigeParaAcompanhar: ['ler um bloco resource']
}

describe('ponto de partida', () => {
  it('persiste no tópico e vai ao gerador de roteiro e à aula; sem informar, o gerador é instruído a declarar hipótese', async () => {
    const semPonto = await repo.createTopic({ name: 'Terraform' })
    fila.push(JSON.stringify(MASTERCLASS_BACKEND))
    await esperar((await tutor.startMasterclass(semPonto.id, PEDIDO)).id)
    assert.ok(prompts[0].includes('(não informei no campo; use o que o pedido disser ou declare uma hipótese'))
    assert.ok(prompts[0].includes('Calibre o ponto de partida separando três coisas'))

    const t = await repo.createTopic({ name: 'Terraform 2', startMode: 'retomar', startText: 'altero variáveis em módulos existentes, com ajuda' })
    assert.deepEqual([t.startMode, t.startText], ['retomar', 'altero variáveis em módulos existentes, com ajuda'])
    fila.push(JSON.stringify({ ...MASTERCLASS_BACKEND, pontoDePartida: PONTO }))
    await esperar((await tutor.startMasterclass(t.id, PEDIDO)).id)
    const p = prompts.at(-1)!
    assert.ok(p.includes('Já usei, mas preciso retomar'))
    assert.ok(p.includes('O que consigo fazer hoje sozinho, nas minhas palavras: altero variáveis em módulos existentes, com ajuda'))
    const [plano] = await tutor.listPlans(t.id)
    const { lessonId } = await tutor.approvePlan(plano.id)
    fila.push(JSON.stringify(AULA_TURNO))
    await esperar((await tutor.sendTurn(lessonId!, 'não entendi o plan', 'chave-calib-001')).id)
    const aula = prompts.at(-1)!
    assert.ok(aula.includes('- Destino: especialista em Terraform no nível de big tech'))
    assert.ok(aula.includes('- O que faço hoje sozinho na habilidade: contato básico e antigo'))
    assert.ok(aula.includes('- Conhecimentos adjacentes (para analogias, não para pular fundamentos): AWS; Kubernetes'))
    assert.ok(aula.includes('Já usei, mas preciso retomar'), 'ponto atual do tópico também vai à aula')
    assert.ok(aula.includes('Calibre pelo que consigo fazer hoje na habilidade específica'))
    // valor inválido não entra
    const x = await repo.updateTopic(t.id, { startMode: 'expert' as never, startText: '  ' })
    assert.deepEqual([x.startMode, x.startText], [null, null])
  })
})

describe('recalibrar o início ("ficou avançado demais")', () => {
  it('proposta fica fora do mapa; prévia sem IA; aplicar entra antes do roteiro, não duplica, preserva nota/progresso/aula', async () => {
    const t = await repo.createTopic({ name: 'Terraform' })
    const meu = await q.createStudyNode(t.id, null, 'Minhas anotações soltas', null, null)
    fila.push(JSON.stringify(MASTERCLASS_BACKEND))
    await esperar((await tutor.startMasterclass(t.id, PEDIDO)).id)
    const [plano] = await tutor.listPlans(t.id)
    const { lessonId } = await tutor.approvePlan(plano.id)
    const antes = await q.getStudyNodes(t.id)
    const id = (titulo: string): number => antes.find((n) => n.title === titulo)!.id
    const m1 = id('Do input ao estado compartilhado') // tem aula (abertura) e vai ganhar nota
    const m2 = id('Autoridade: servidor, host ou relay') // vai ter progresso
    const m3 = id('Predição do cliente e reconciliação') // vazio
    await q.saveStudyNote(t.id, m1, 'minha nota')
    const n2 = antes.find((n) => n.id === m2)!
    await q.updateStudyNode(m2, n2.title, n2.description, 'doing', n2.estimatedHours)

    const resposta = {
      diagnostico: 'A primeira aula supunha escrever e aplicar configuração sozinho.',
      pontoDePartida: { ...PONTO, autonomiaAtual: 'lê configuração com ajuda; não começa do zero' },
      entrada: {
        titulo: 'Primeiros passos com Terraform',
        porque: 'Ler, alterar e prever um plano antes de módulos.',
        modulos: [
          { ...MASTERCLASS_BACKEND.partes[0].modulos[0], titulo: 'Um main.tf mínimo: ler e prever o plan', minutos: 30 },
          { ...MASTERCLASS_BACKEND.partes[0].modulos[0], titulo: 'Alterar e conferir o resultado', minutos: 30 }
        ]
      },
      ajustes: [
        { id: m1, acao: 'remover', motivo: 'redundante' }, // protegido (aula + nota) → vira adiar
        { id: m2, acao: 'manter', motivo: 'marco que ainda faz sentido' },
        { id: m3, acao: 'remover', motivo: 'coberto pela entrada' }, // vazio → pode remover
        { id: 999999, acao: 'remover', motivo: 'id inventado' }
      ],
      abertura: { titulo: 'Seu primeiro plan', situacao: 's', aula: 'Veja este `main.tf`:\n\n```hcl\nresource "aws_s3_bucket" "b" { bucket = "x" }\n```\n\nO que o `terraform plan` vai mostrar?', primeiroPasso: 'Rode terraform init.', pergunta: 'O que o plan vai mostrar?' }
    }
    fila.push(JSON.stringify(resposta))
    const run = await recal.startRecalibrar(t.id, 'ficou avançado demais', { startMode: 'retomar', startText: 'só mantive módulos prontos' })
    const fim = await esperar(run.id)
    assert.deepEqual([fim.status, fim.model, fim.effort], ['ok', 'gpt-6.2-astra', 'high'])
    const pr = prompts.at(-1)!
    assert.ok(pr.includes('(F — recalibrar o início)'))
    assert.ok(pr.includes(`[id ${m1}] Do input ao estado compartilhado (tem nota, tem aula)`))
    assert.ok(pr.includes(`[id ${m2}] Autoridade: servidor, host ou relay (em andamento)`))
    assert.ok(pr.includes('O que consigo fazer hoje sozinho, nas minhas palavras: só mantive módulos prontos'))
    assert.equal((await repo.getTopic(t.id))!.startText, 'só mantive módulos prontos', 'ponto de partida persistido')
    assert.equal((await q.getStudyNodes(t.id)).length, antes.length, 'proposta não mexe no mapa')

    const n = prompts.length
    const v = (await recal.getRecalibracao(t.id))!
    assert.equal(prompts.length, n, 'ver a proposta = zero chamadas')
    assert.deepEqual(v.ajustes.map((a) => [a.id, a.acao, a.protegido]), [[m1, 'adiar', true], [m2, 'manter', true], [m3, 'remover', false]])
    assert.ok(v.aberturaMd.includes('resource "aws_s3_bucket"'))

    const r = await recal.aplicarRecalibracao(v.id)
    const depois = await q.getStudyNodes(t.id)
    assert.equal(depois.length, antes.length + 3 - 1, '+parte +2 módulos −1 vazio removido')
    for (const tit of ['Do input ao estado compartilhado', 'Autoridade: servidor, host ou relay', 'Panorama ponta a ponta']) assert.equal(depois.filter((x) => x.title === tit).length, 1, `sem duplicar: ${tit}`)
    assert.ok(!depois.some((x) => x.id === m3))
    const raiz = depois.filter((x) => x.parentId == null).sort((a, b) => a.orderIndex - b.orderIndex).map((x) => x.title)
    assert.deepEqual(raiz.slice(0, 3), ['Minhas anotações soltas', 'Primeiros passos com Terraform', 'Panorama ponta a ponta'])
    assert.equal((await q.getStudyNote(t.id, m1))!.content, 'minha nota')
    assert.equal(depois.find((x) => x.id === m2)!.status, 'doing')
    assert.equal((await tutor.getLesson(lessonId!)).turns.length, 1, 'aula antiga intacta')
    const irmaos = depois.filter((x) => x.parentId === depois.find((y) => y.id === m1)!.parentId).sort((a, b) => a.orderIndex - b.orderIndex)
    assert.equal(irmaos.at(-1)!.id, m1, 'adiado = vai para o fim entre os irmãos')
    // nova primeira aula com a abertura proposta, ligada ao MESMO plano
    const nova = await tutor.getLesson(r.lessonId!)
    assert.equal(nova.lesson.title, 'Um main.tf mínimo: ler e prever o plan')
    assert.equal(nova.lesson.planId, plano.id)
    assert.equal((await tutor.listPlans(t.id)).filter((p) => p.status === 'approved').length, 1)
    const conteudo = JSON.parse((await tutor.listPlans(t.id))[0].content)
    assert.equal(conteudo.pontoDePartida.autonomiaAtual, 'lê configuração com ajuda; não começa do zero')
    assert.equal(conteudo.recalibracoes.length, 1)
    assert.equal(prompts.length, n, 'aplicar = zero chamadas')
    // o Continuar aponta para a nova entrada
    const c = await repo.getContinue()
    assert.equal(c.nodeId, depois.find((x) => x.title === 'Um main.tf mínimo: ler e prever o plan')!.id)
    // proposta consumida; sem roteiro aprovado não há recalibração
    await assert.rejects(recal.aplicarRecalibracao(v.id), /sugest/i)
    const outro = await repo.createTopic({ name: 'Vazio' })
    await assert.rejects(recal.startRecalibrar(outro.id, 'x'), /roteiro aprovado/)
    assert.ok(meu.id)
  })

  it('o turno da aula pode sugerir recalibrar (payload), sem mudar nada sozinho', async () => {
    const t = await repo.createTopic({ name: 'Terraform' })
    fila.push(JSON.stringify(MASTERCLASS_BACKEND))
    await esperar((await tutor.startMasterclass(t.id, PEDIDO)).id)
    const [plano] = await tutor.listPlans(t.id)
    const { lessonId } = await tutor.approvePlan(plano.id)
    const antes = (await q.getStudyNodes(t.id)).length
    fila.push(JSON.stringify({ ...AULA_TURNO, recalibrar: 'começar por um main.tf mínimo antes de módulos' }))
    await esperar((await tutor.sendTurn(lessonId!, 'ficou avançado demais', 'chave-calib-002')).id)
    const l = await tutor.getLesson(lessonId!)
    assert.equal(JSON.parse(l.turns.at(-1)!.payload!).recalibrar, 'começar por um main.tf mínimo antes de módulos')
    assert.equal((await q.getStudyNodes(t.id)).length, antes)
    assert.equal(await recal.getRecalibracao(t.id), null)
  })
})
