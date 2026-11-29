import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Learning Engine v2 · F3 e F4 com MOTOR FALSO: currículo → revisão automática → achados →
 * correção por proposta nova → diff → aprovação; diagnóstico e aula sob demanda. Cobre cache,
 * dedupe, cerca de versão alvo, cancelamento, reinício, resposta inválida, gabarito escondido,
 * conclusão ≠ domínio e isolamento de contexto (nenhuma nota de outro tópico, nenhuma memória).
 */
isolateDb('estudos-v2-fluxo')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'
const RAIZ = path.resolve(__dirname, '../../..')

/* eslint-disable @typescript-eslint/consistent-type-imports */
let fluxo: typeof import('../v2/fluxo')
let ex: typeof import('../v2/executor')
let sql: typeof import('../sql')
const prompts: string[] = []
let atraso = 0
let invalidoUmaVez = false
const MARCADOR_OUTRO_TOPICO = 'MARCADOR-NOTA-PRIVADA-DE-OUTRO-TOPICO'

const B = fs.readFileSync(path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json'), 'utf8')
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function responder(prompt: string): string {
  if (invalidoUmaVez) {
    invalidoUmaVez = false
    return '{"titulo": "incompleto"}'
  }
  if (prompt.includes('<achados_aceitos>')) {
    const base = prompt.match(/<versao_base_id>\n(cv-[0-9a-f]+)\n<\/versao_base_id>/)![1]
    const c = JSON.parse(B)
    c.fases[0].unidades[1].exemplo += ' Inclui também um item renomeado.'
    const mapeamento = c.fases.flatMap((f: { unidades: { id: string }[] }) => f.unidades).map((u: { id: string }) => ({ tipo: 'unidade', origens: [u.id], destinos: [u.id], relacao: u.id === 'U02' ? 'alterada' : 'preservada', justificativa: 'j' }))
    return JSON.stringify({ status: 'proposta', versaoBaseId: base, curriculo: c, mudancas: [{ achadosAceitosIds: ['A01'], caminhos: ['/fases/0/unidades/1/exemplo'], descricao: 'acrescenta renomeação', justificativa: 'achado A01', comoVerificar: 'ler o exemplo' }], mapeamento, pendencias: [] })
  }
  if (prompt.includes('<curriculo_proposto>')) {
    const titulo = JSON.parse(prompt.match(/<curriculo_proposto>\n([\s\S]*?)\n<\/curriculo_proposto>/)![1]).titulo as string
    return JSON.stringify({
      veredito: 'revisar',
      justificativa: 'Falta um exemplo de renomeação.',
      cobertura: [],
      achados: [{ id: 'A01', categoria: 'cobertura', severidade: 'importante', evidencias: [{ tipo: 'literal', caminho: '/titulo', trechoLiteral: titulo.slice(0, 12), descricao: 'título' }], impacto: 'i', proposta: 'p', unidadesAfetadas: ['U02'], comoVerificar: 'v' }],
      pontosFortes: [],
      incertezas: []
    })
  }
  if (prompt.includes('descobrir o que o estudante já consegue fazer')) {
    const refs = [...new Set([...prompt.matchAll(/"referencia": "(cr-[0-9a-f]+)"/g)].map((m) => m[1]))]
    const uid = prompt.match(/"id": "(U\d+)"/)![1]
    return JSON.stringify({
      tipo: 'diagnostico',
      unidadeId: uid,
      apresentacaoMarkdown: 'Sondagem curta.',
      tarefas: [{ id: 'T1', modalidade: 'texto', enunciadoMarkdown: 'Preveja os endereços após inserir um item no meio.', recursos: [], criterios: refs.map((r) => ({ referencia: r, indicadores: ['i'], evidenciaMinima: 'e', limites: 'l' })), apoiosAposTentativa: ['Pense no índice.'], guiaAvaliadorMarkdown: 'GUIA-RESERVADO: com count, os índices seguintes deslocam.', requisitosExternos: [] }],
      entregaMarkdown: 'Entregue a previsão.',
      orientacoesAposTentativaMarkdown: 'ORIENTACAO-RESERVADA',
      pendencias: []
    })
  }
  if (prompt.includes('conteudoMarkdown')) return JSON.stringify({ conteudoMarkdown: `# Aula\n\n${'Explicação do mecanismo de identidade por chave. '.repeat(20)}` })
  return B
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      prompts.push(req.prompt)
      if (atraso) await espera(atraso)
      return responder(req.prompt)
    }
  }))
  fluxo = await import('../v2/fluxo')
  ex = await import('../v2/executor')
  sql = await import('../sql')
})

after(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste(null)
})

async function aguardar(runId: number): Promise<import('../v2/executor').RunV2> {
  for (let i = 0; i < 300; i++) {
    const r = await ex.runV2(runId)
    if (r.status !== 'running') return r
    await espera(10)
  }
  throw new Error('execução não terminou')
}
async function aguardarOcioso(topicId: number): Promise<void> {
  for (let i = 0; i < 400; i++) {
    const n = await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_runs WHERE topicId = ? AND status = 'running'", [topicId])!.n)
    if (!n) return
    await espera(10)
  }
  throw new Error('execuções não terminaram')
}
const runDe = (i: import('../v2/executor').InicioV2): number => {
  assert.equal(i.tipo, 'execucao')
  return (i as { run: { id: number } }).run.id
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
async function painel(topicId: number): Promise<import('../../../shared/estudosV2').PainelV2> {
  return (await fluxo.painel(topicId)) as import('../../../shared/estudosV2').PainelV2
}

/** Tópico com currículo gerado, revisado e aprovado. */
async function topicoAprovado(): Promise<{ topicId: number; p: import('../../../shared/estudosV2').PainelV2 }> {
  const topicId = await fluxo.criarTopico({ nome: `t${Math.random()}`, perfil: perfil() })
  await aguardar(runDe(await fluxo.gerarCurriculo(topicId)))
  await aguardarOcioso(topicId)
  const p0 = await painel(topicId)
  await fluxo.aprovar(topicId, p0.propostas[0].id, null, false)
  return { topicId, p: await painel(topicId) }
}

describe('v2 · F3 currículo', () => {
  it('gera proposta, revisa automaticamente a versão exata e cria achados pendentes; nada é aprovado sozinho', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'count e for_each', perfil: perfil() })
    // nota privada de OUTRO tópico (v1): nunca pode chegar a um prompt v2
    await sql.tx((db) => {
      db.run("INSERT INTO study_topics (name, status, createdAt) VALUES ('outro', 'studying', 'x')")
      db.run(`INSERT INTO study_notes (topicId, nodeId, content, updatedAt) VALUES (last_insert_rowid(), NULL, '${MARCADOR_OUTRO_TOPICO}', 'x')`)
    })
    const ini = await fluxo.gerarCurriculo(topicId)
    const r = await aguardar(runDe(ini))
    assert.equal(r.status, 'ok')
    await aguardarOcioso(topicId)
    const p = await painel(topicId)
    assert.equal(p.ativa, null, 'nada aprovado automaticamente')
    assert.equal(p.propostas.length, 1)
    assert.equal(p.propostas[0].revisao?.verdict, 'revisar')
    assert.deepEqual(p.propostas[0].achados.map((a) => [a.findingId, a.status]), [['A01', 'pendente']])
    assert.ok(prompts.some((x) => x.includes('Quero entender quando usar count')))
    assert.ok(!prompts.some((x) => x.includes(MARCADOR_OUTRO_TOPICO)), 'isolamento: nota de outro tópico não vai a nenhum prompt')
    assert.ok(!prompts.some((x) => /mem[oó]ria pessoal/i.test(x)))
  })

  it('cache por entrada efetiva; "gerar nova" ignora o cache; dedupe de chamadas simultâneas', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'cache', perfil: perfil() })
    await aguardar(runDe(await fluxo.gerarCurriculo(topicId)))
    await aguardarOcioso(topicId)
    const n = prompts.length
    const c = await fluxo.gerarCurriculo(topicId)
    assert.equal(c.tipo, 'cache')
    assert.equal(prompts.length, n, 'cache não chama o motor')
    atraso = 60
    const [a, b] = await Promise.all([fluxo.gerarCurriculo(topicId, { forcarNova: true }), fluxo.gerarCurriculo(topicId, { forcarNova: true })])
    assert.equal(runDe(a), runDe(b), 'mesma entrada simultânea = mesma execução')
    await aguardar(runDe(a))
    atraso = 0
    await aguardarOcioso(topicId)
  })

  it('resposta fora do contrato: execução inválida e nada muda', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'invalido', perfil: perfil() })
    invalidoUmaVez = true
    const r = await aguardar(runDe(await fluxo.gerarCurriculo(topicId)))
    assert.equal(r.status, 'invalid')
    assert.ok(JSON.parse(r.validation!).erros.length)
    assert.equal((await painel(topicId)).propostas.length, 0)
  })

  it('achado aceito → correção gera PROPOSTA nova com diff e revisão própria; aprovar aplica; base antiga não pode mais ser decidida', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'correcao', perfil: perfil() })
    await aguardar(runDe(await fluxo.gerarCurriculo(topicId)))
    await aguardarOcioso(topicId)
    let p = await painel(topicId)
    const v1 = p.propostas[0]
    await assert.rejects(fluxo.corrigir(v1.id), /Aceite pelo menos um achado/)
    await fluxo.decidirAchado(v1.achados[0].id, 'aceito', 'mostrar renomeação')
    await aguardar(runDe(await fluxo.corrigir(v1.id)))
    await aguardarOcioso(topicId)
    p = await painel(topicId)
    const v2 = p.propostas.find((x) => x.origin === 'correcao')!
    assert.ok(v2, 'proposta derivada criada')
    assert.equal(v2.baseId, v1.id)
    assert.equal(p.propostas.find((x) => x.id === v1.id)?.achados[0].status, 'incorporado')
    assert.ok(v2.revisao, 'a proposta nova tem revisão própria')
    const d = await fluxo.diff(v2.id)
    assert.ok(d!.unidades.some((u) => u.idNova === 'U02' && u.campos.includes('exemplo')))
    await fluxo.aprovar(topicId, v2.id, null, false)
    p = await painel(topicId)
    assert.equal(p.ativa?.id, v2.id)
    const f = await sql.read((db) => sql.one<{ status: string }>(db, 'SELECT status FROM study_v2_findings WHERE curriculumId = ? AND findingId = ?', [v1.id, 'A01']))
    assert.equal(f?.status, 'aplicado')
    await assert.rejects(fluxo.decidirAchado(v2.achados[0].id, 'aceito', null), /expirado/)
  })

  it('edição manual cria rascunho derivado validado; revisão anterior fica desatualizada; aprovação sem revisão exige escolha explícita', async () => {
    const { topicId, p } = await topicoAprovado()
    const c = structuredClone(p.ativa!.conteudo)
    c.fases[0].unidades[1].titulo = 'count: índice (editado por mim)'
    const novaId = (await fluxo.editarCurriculo(p.ativa!.id, c, 'clareza')).id
    await assert.rejects(fluxo.aprovar(topicId, novaId, p.ativa!.id, false), /não foi revisada/)
    await fluxo.aprovar(topicId, novaId, p.ativa!.id, true)
    const q = await painel(topicId)
    assert.equal(q.ativa?.approvedUnreviewed, true)
    assert.ok(q.unidades.some((u) => u.titulo === 'count: índice (editado por mim)'))
    await assert.rejects(fluxo.editarCurriculo(q.ativa!.id, { titulo: 'quebrado' }, null), /Edição inválida/)
  })
})

describe('v2 · continuidade', () => {
  it('retomada nunca aponta o próprio diagnóstico; diagnóstico já tentado não volta; aula lida sem prática → praticar', async () => {
    const u = (localId: string, tipo: 'aula' | 'workshop' | 'diagnostico', extra: Partial<import('../v2/fluxo').UnidadePainel> = {}): import('../v2/fluxo').UnidadePainel => ({ uid: `un-${localId}`, localId, titulo: localId, tipo, prioridade: 'essencial', fase: 'F', perguntaCentral: '', preRequisitos: [], concluida: false, aberta: false, materialAtual: null, versoes: 0, criterios: [], tentado: false, pratica: null, revisaoTecnica: 'nao-revisado', pulada: false, ...extra })
    const us = [u('U01', 'diagnostico', { tentado: true }), u('U02', 'aula'), u('U03', 'aula')]
    const r = fluxo.recomendar(us, [{ unidadeUid: 'un-U01', aulas: ['un-U01', 'un-U02'] }], true)
    assert.equal(r.unidadeUid, 'un-U02')
    assert.equal(r.acao, 'gerar-aula')
    const sem = fluxo.recomendar(us, [], true)
    assert.equal(sem.unidadeUid, 'un-U02', 'diagnóstico já tentado não volta como destino')
    const lida = fluxo.recomendar([u('U01', 'diagnostico', { tentado: true }), u('U02', 'aula', { aberta: true, materialAtual: { id: 1, kind: 'aula', version: 1 } })], [], true)
    assert.deepEqual([lida.motivo, lida.acao], ['pratica-pendente', 'praticar'])
  })

  // C1 (calibração inicial): ordem do currículo, diagnóstico inicial opcional, pular sem penalidade
  const un = (localId: string, tipo: 'aula' | 'workshop' | 'diagnostico', extra: Partial<import('../v2/fluxo').UnidadePainel> = {}): import('../v2/fluxo').UnidadePainel => ({ uid: `un-${localId}`, localId, titulo: localId, tipo, prioridade: 'essencial', fase: 'F', perguntaCentral: '', preRequisitos: [], concluida: false, aberta: false, materialAtual: null, versoes: 0, criterios: [], tentado: false, pratica: null, revisaoTecnica: 'nao-revisado', pulada: false, ...extra })
  const existente = () => [un('U01', 'diagnostico'), un('U02', 'aula'), un('U03', 'aula'), un('U04', 'diagnostico'), un('U05', 'aula')]

  it('iniciante/básico (ou calibrado/pulado): primeira AULA; o diagnóstico inicial fica opcional, citado no aviso', () => {
    const r = fluxo.recomendar(existente(), [], true, { inicioPorEnsino: true })
    assert.deepEqual([r.unidadeUid, r.acao], ['un-U02', 'gerar-aula'])
    assert.ok(r.avisos.some((a) => /U01 é opcional/.test(a)))
  })

  it('nível intermediário/avançado sem calibração: o diagnóstico inicial é o próximo na ordem, com opção de pular', () => {
    const r = fluxo.recomendar(existente(), [], true, { inicioPorEnsino: false })
    assert.deepEqual([r.unidadeUid, r.motivo, r.acao], ['un-U01', 'diagnostico-na-ordem', 'fazer-diagnostico'])
    assert.match(r.texto, /opcional/)
  })

  it('diagnóstico de fase futura nunca é antecipado; vira recomendação só quando é o próximo na ordem', () => {
    const us = existente()
    us[0].tentado = true
    assert.equal(fluxo.recomendar(us, [], true).unidadeUid, 'un-U02', 'U04 (futuro) não passa à frente de U02')
    us[1].concluida = true
    us[2].concluida = true
    const r = fluxo.recomendar(us, [], true, { inicioPorEnsino: true })
    assert.deepEqual([r.unidadeUid, r.motivo], ['un-U04', 'diagnostico-na-ordem'], 'localizado e pertinente à fase: recomendado mesmo para iniciante')
  })

  it('diagnóstico pulado não volta (nem fica "concluído"); pular de novo não é preciso', () => {
    const us = existente()
    us[0].pulada = true
    const r = fluxo.recomendar(us, [], true, { inicioPorEnsino: false })
    assert.equal(r.unidadeUid, 'un-U02')
    assert.equal(us[0].concluida, false)
    us[1].concluida = true
    us[2].concluida = true
    us[3].pulada = true
    assert.equal(fluxo.recomendar(us, [], true).unidadeUid, 'un-U05')
  })
})

describe('v2 · importação do currículo congelado', () => {
  it('importa como PROPOSTA validada (origem importado), sem aprovar; JSON inválido é recusado', async () => {
    const topicId = await fluxo.criarTopico({ nome: 'importado', perfil: perfil() })
    const v = await fluxo.importarCurriculo(topicId, B, 'congelado B')
    assert.equal(v.status, 'proposto')
    assert.equal(v.origin, 'importado')
    assert.equal(v.content, B, 'bytes preservados')
    await assert.rejects(fluxo.importarCurriculo(topicId, '{"titulo":"x"}', 'r'), /inválido/)
    assert.equal((await painel(topicId)).ativa, null)
  })
})

describe('v2 · F4 diagnóstico e aula', () => {
  it('diagnóstico: só a parte visível antes da tentativa; tentativa imutável com condição do servidor; dificuldade aponta a AULA de retomada', async () => {
    const { topicId, p } = await topicoAprovado()
    const u01 = p.unidades.find((u) => u.tipo === 'diagnostico')!
    await assert.rejects(fluxo.gerarAula(topicId, u01.uid), /só gera unidades do tipo aula/)
    await aguardar(runDe(await fluxo.gerarDiagnostico(topicId, u01.uid)))
    const q = await painel(topicId)
    const art = q.unidades.find((u) => u.uid === u01.uid)!.materialAtual!
    const fp = await import('../v2/fluxoPratica')
    const vis = await fp.abrirMaterial(art.id)
    const txt = JSON.stringify(vis)
    assert.ok(!txt.includes('GUIA-RESERVADO') && !txt.includes('ORIENTACAO-RESERVADA') && !txt.includes('Pense no índice'), 'gabarito escondido antes da tentativa')
    const k = `t-${topicId}`
    const r1 = await fp.responder({ artifactId: art.id, itemId: 'T1', answer: 'Não sei bem.', autoavaliacao: 'nao-consegui', idempotencyKey: k })
    assert.deepEqual(r1.material.itens[0].apoios, ['Pense no índice.'], 'apoios liberados depois da tentativa')
    assert.equal(r1.material.itens[0].solucao, null, 'guia só por revelação explícita')
    assert.equal(r1.material.orientacoesMarkdown, 'ORIENTACAO-RESERVADA')
    assert.equal(r1.material.itens[0].tentativas[0].condition, 'independente')
    await fp.responder({ artifactId: art.id, itemId: 'T1', answer: 'Não sei bem.', autoavaliacao: 'nao-consegui', idempotencyKey: k })
    const n = await sql.read((db) => sql.one<{ a: number; s: number }>(db, "SELECT (SELECT COUNT(*) FROM study_v2_attempts WHERE artifactId = ?) AS a, (SELECT COUNT(*) FROM study_suggestions WHERE topicId = ? AND kind = 'v2-retomada') AS s", [art.id, topicId]))
    assert.deepEqual(n, { a: 1, s: 1 }, 'idempotente e sugestão deduplicada')
    const r2 = await fp.responder({ artifactId: art.id, itemId: 'T1', answer: 'Segunda resposta', autoavaliacao: null, idempotencyKey: `${k}-2` })
    assert.equal(r2.material.itens[0].tentativas[1].condition, 'com-apoio', 'segunda resposta no mesmo item nunca é independente')
    const rev = await fp.revelarSolucao(art.id, 'T1')
    assert.match(rev.itens[0].solucao!, /GUIA-RESERVADO/)
    const r3 = await fp.responder({ artifactId: art.id, itemId: 'T1', answer: 'Depois de ver', autoavaliacao: null, idempotencyKey: `${k}-3` })
    assert.equal(r3.material.itens[0].tentativas[2].condition, 'solucao-visivel')
    const r = await painel(topicId)
    assert.equal(r.progresso?.criteriosAtende, 0, 'autoavaliação e tentativa não demonstram domínio')
    assert.equal(r.continuar.motivo, 'retomada-sugerida')
    const destino = r.unidades.find((u) => u.uid === r.continuar.unidadeUid)!
    assert.equal(destino.tipo, 'aula', 'o Continuar leva à aula de retomada, não repete o diagnóstico')
    assert.ok(r.ativa, 'currículo intacto')
  })

  it('aula sob demanda: primeira versão vira atual; nova versão espera seleção; abrir e concluir não demonstram domínio', async () => {
    const { topicId, p } = await topicoAprovado()
    const aula = p.unidades.find((u) => u.tipo === 'aula')!
    const wk = p.unidades.find((u) => u.tipo === 'workshop')!
    await assert.rejects(fluxo.gerarDiagnostico(topicId, aula.uid), /não é de diagnóstico/)
    await assert.rejects(fluxo.gerarAula(topicId, wk.uid), /só gera unidades do tipo aula/)
    await aguardar(runDe(await fluxo.gerarAula(topicId, aula.uid)))
    assert.equal((await fluxo.gerarAula(topicId, aula.uid)).tipo, 'cache')
    await aguardar(runDe(await fluxo.gerarAula(topicId, aula.uid, { forcarNova: true })))
    const vs = await fluxo.versoesDaUnidade(aula.uid, 'aula')
    assert.deepEqual(vs.map((v) => [v.version, v.atual]), [[2, false], [1, true]])
    await fluxo.selecionarVersao(vs[0].id)
    assert.equal((await fluxo.versoesDaUnidade(aula.uid, 'aula'))[0].atual, true)
    const a = await fluxo.abrirArtefato(vs[0].id)
    assert.match(a.markdown!, /^# Aula/)
    await fluxo.concluirUnidade(topicId, aula.uid, true)
    const q = await painel(topicId)
    assert.ok(q.progresso!.unidadesAbertas.includes(aula.uid))
    assert.ok(q.progresso!.concluidasManualmente.includes(aula.uid))
    assert.equal(q.progresso!.criteriosAtende, 0)
    assert.equal(q.unidades.find((u) => u.uid === aula.uid)!.concluida, true)
    assert.equal((await sql.read((db) => sql.one<{ status: string }>(db, 'SELECT status FROM study_nodes WHERE v2EntityUid = ?', [aula.uid])))?.status, 'done')
  })

  it('cerca: aula em geração quando outra versão é aprovada fica só no histórico; cancelada descarta a resposta tardia; reinício vira erro', async () => {
    const { topicId, p } = await topicoAprovado()
    const aula = p.unidades.find((u) => u.tipo === 'aula')!
    atraso = 80
    const ini = await fluxo.gerarAula(topicId, aula.uid)
    const c = structuredClone(p.ativa!.conteudo)
    c.titulo = `${c.titulo} (v2)`
    const nova = await fluxo.editarCurriculo(p.ativa!.id, c, 'troca durante a geração')
    await fluxo.aprovar(topicId, nova.id, p.ativa!.id, true)
    const r = await aguardar(runDe(ini))
    assert.equal(r.status, 'descartada')
    assert.equal((await fluxo.versoesDaUnidade(aula.uid, 'aula')).length, 0, 'nenhum material da versão antiga')
    const ini2 = await fluxo.gerarAula(topicId, aula.uid)
    await ex.cancelarV2(runDe(ini2))
    await espera(120)
    assert.equal((await ex.runV2(runDe(ini2))).status, 'canceled')
    assert.equal((await fluxo.versoesDaUnidade(aula.uid, 'aula')).length, 0, 'resposta tardia descartada')
    atraso = 0
    await sql.tx((db) => sql.exec(db, "INSERT INTO study_v2_runs (topicId, operation, chamada, requestKey, inputHash, status, startedAt) VALUES (?, 'aula', 'estudos.v2.aula', 'x', 'h', 'running', 'x')", [topicId]))
    await ex.recuperarRunsV2()
    assert.equal(await sql.read((db) => sql.one(db, "SELECT 1 FROM study_v2_runs WHERE status = 'running'")), null)
  })

  it('o prompt da aula usa o template externo sem alteração e só o recorte da unidade', async () => {
    const { topicId, p } = await topicoAprovado()
    const aula = p.unidades.find((u) => u.tipo === 'aula' && u.localId === 'U03')!
    prompts.length = 0
    await aguardar(runDe(await fluxo.gerarAula(topicId, aula.uid, { pedido: 'Use exemplos com mapas.' })))
    const pr = prompts[0]
    const { corpoDoPrompt } = await import('../../../shared/prompts/estudos/v2/base')
    const corpo = corpoDoPrompt('aula-completa.v1.1-json')
    for (const trecho of corpo.split(/\{\{\w+\}\}/)) assert.ok(pr.includes(trecho.trim().slice(0, 60)), 'texto do template preservado')
    assert.ok(pr.includes('Use exemplos com mapas.'))
    assert.ok(pr.includes('aprovada pelo estudante'))
    assert.ok(!pr.includes('U05/c1'), 'critérios de unidades não relacionadas ficam fora do recorte')
  })
})
