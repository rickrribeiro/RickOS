import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inicioPorEnsino, portaoCalibracao, type CalibracaoDoPerfil } from '../../../shared/calibracaoInicial'

/** Calibração inicial: portão sem IA (C1) e, abaixo, sessão, validação e perfil (C2). */
describe('calibração inicial · portão (sem IA)', () => {
  it('básico/enferrujado com experiência adjacente forte → ensino direto (experiência contextualiza, não exige prova)', () => {
    assert.deepEqual(portaoCalibracao({ nivelEspecifico: 'basico', conhecimentoEspecifico: 'Usei Terraform há anos, esqueci quase tudo' }), { recomendacao: 'ensino-direto', motivo: 'basico' })
    assert.equal(inicioPorEnsino({ nivelEspecifico: 'basico' }), true)
  })

  it('não conheço → ensino direto; mas "não conheço" com conhecimento descrito → conflito, oferece calibrar', () => {
    assert.equal(portaoCalibracao({ nivelEspecifico: 'nenhum', conhecimentoEspecifico: '' }).recomendacao, 'ensino-direto')
    assert.deepEqual(portaoCalibracao({ nivelEspecifico: 'nenhum', conhecimentoEspecifico: 'Escrevo módulos com for_each' }), { recomendacao: 'calibrar', motivo: 'conflito' })
  })

  it('intermediário/avançado → oferece calibrar; o diagnóstico inicial continua na ordem enquanto não calibrar', () => {
    assert.equal(portaoCalibracao({ nivelEspecifico: 'intermediario' }).recomendacao, 'calibrar')
    assert.equal(portaoCalibracao({ nivelEspecifico: 'avancado' }).recomendacao, 'calibrar')
    assert.equal(inicioPorEnsino({ nivelEspecifico: 'avancado' }), false)
  })

  it('nível não informado ≠ "não sei": pede para informar ou começar de forma conservadora; texto vazio não vira ausência de conhecimento', () => {
    assert.deepEqual(portaoCalibracao({ nivelEspecifico: null, conhecimentoEspecifico: '' }), { recomendacao: 'informar-nivel', motivo: 'nao-informado' })
    assert.equal(inicioPorEnsino({ nivelEspecifico: null }), false)
  })

  it('calibração já registrada (inclusive pulada) → não repete; a formação começa pelo ensino', () => {
    const cal: CalibracaoDoPerfil = { status: 'pulada', sessaoUid: null, data: '2026-11-28', motivo: 'pulada pelo estudante', pontoDePartida: null, incertezasResiduais: [], limite: '' }
    assert.equal(portaoCalibracao({ nivelEspecifico: 'avancado', calibracao: cal }).recomendacao, 'ja-calibrado')
    assert.equal(inicioPorEnsino({ nivelEspecifico: 'avancado', calibracao: cal }), true)
  })
})

// ── C2: sessão, validação e perfil, com MOTOR FALSO (a suíte nunca chama IA paga) ──────────────
import { before as antes, describe as descrever, it as caso } from 'node:test'
import { isolateDb } from './helpers'
import type { PerfilV2 } from '../v2/recortes'

isolateDb('estudos-v2-calibracao')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
let cal: typeof import('../v2/calibracao')
let fluxo: typeof import('../v2/fluxo')
let sql: typeof import('../sql')
let val: typeof import('../v2/validadores')
let rec: typeof import('../v2/recortes')
const chamadas: string[] = []
let modo: 'sondar' | 'suficiente' | 'falha' = 'sondar'
let interpretacao: () => unknown = () => ({})
let atraso = 0

const PLANO = {
  operacao: 'planejar',
  status: 'sondar',
  pontoDePartida: { resumo: 'Declarou base intermediária.', porArea: [{ area: 'módulos', situacao: 'declarado', base: 'briefing', consequenciaPedagogica: 'retomada curta' }] },
  incertezas: [{ id: 'I1', descricao: 'usa for_each?', impactoNoCurriculo: 'pula ou não a ponte de identidade' }],
  sondas: [
    { id: 'S1', incertezaId: 'I1', formato: 'pergunta', enunciadoMarkdown: 'Já usou for_each? Conte um caso.', tempoEstimadoMin: 2, oQueDiscrimina: 'GUIA-PRIVADO-DISCRIMINA', indicadoresInterpretacao: ['GUIA-PRIVADO-INDICADOR'] },
    { id: 'S2', incertezaId: 'I1', formato: 'tarefa-curta', enunciadoMarkdown: 'O que muda ao remover um item com count?', tempoEstimadoMin: 2, oQueDiscrimina: 'GUIA-PRIVADO-2', indicadoresInterpretacao: ['índices deslocam'] }
  ],
  evidencias: [],
  hipotesesDeTrabalho: ['Começar com retomada curta de identidade.'],
  ausencias: ['Execução real não observada.']
}

function responder(prompt: string): string {
  chamadas.push(prompt)
  if (modo === 'falha') throw new Error('motor indisponível')
  const op = prompt.match(/<operacao>\n(\w+)\n<\/operacao>/)?.[1]
  if (op === 'planejar') return JSON.stringify(modo === 'suficiente' ? { ...PLANO, status: 'suficiente', sondas: [] } : PLANO)
  if (op === 'interpretar') return JSON.stringify(interpretacao())
  return '{}'
}

const perfil = (nivel: 'intermediario' | 'basico' = 'intermediario', tipo: 'engenharia' | 'idioma' = 'engenharia'): PerfilV2 => ({
  idiomaExplicacao: 'pt-BR', tipoEstudo: tipo, idiomaAlvo: tipo === 'idioma' ? 'mandarim' : null, pedidoOriginal: 'Quero aprender', objetivoFormacao: 'Objetivo',
  perfil: { declarado: { conhecimentoEspecifico: 'uso count', conhecimentosAdjacentes: ['Experiência: AWS (não indica domínio do assunto)'], nivelEspecifico: nivel }, evidencias: [], hipoteses: [] },
  restricoes: { declaradas: [], decisoesReservadas: [] }, fontes: []
})
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
async function aguardar(): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const n = await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_runs WHERE status = 'running'")!.n)
    if (!n) return
    await espera(10)
  }
}
const interpretacaoValida = () => ({
  operacao: 'interpretar', status: 'interpretado', pontoDePartida: PLANO.pontoDePartida, incertezas: [],
  sondas: [], hipotesesDeTrabalho: [], ausencias: ['Execução não observada.'],
  evidencias: [{ area: 'for_each', observacao: 'relata uso em módulos', sondaId: 'S1', trechoLiteral: 'usei for_each com mapas', natureza: 'declaracao', forca: 'moderada', limites: 'relato, sem execução observada', impactoNoCurriculo: 'ponte curta' }]
})

antes(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({ id: motor, async executar(req) { if (atraso) await espera(atraso); return responder(req.prompt) } }))
  cal = await import('../v2/calibracao')
  fluxo = await import('../v2/fluxo')
  sql = await import('../sql')
  val = await import('../v2/validadores')
  rec = await import('../v2/recortes')
})

descrever('calibração inicial · sessão (C2)', () => {
  caso('sondar: o cliente nunca vê o guia privado; responder S1, pular S2, interpretar; proposta só vira perfil ao confirmar', async () => {
    modo = 'sondar'
    interpretacao = interpretacaoValida
    const id = await fluxo.criarTopico({ nome: 'tf', perfil: perfil() })
    await cal.iniciarCalibracao(id)
    await aguardar()
    let e = await cal.estadoCalibracao(id)
    assert.equal(e.sessao?.fase, 'sondando')
    assert.doesNotMatch(JSON.stringify(e), /GUIA-PRIVADO|oQueDiscrimina|indicadoresInterpretacao/)
    const s = e.sessao!.uid
    await cal.responderSonda(id, s, 'S1', 'respondida', 'Sim, usei for_each com mapas no trabalho.')
    await cal.responderSonda(id, s, 'S2', 'pulada', null)
    const antesConf = await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_v2_profiles WHERE topicId = ?', [id])!.n)
    await cal.enviarRespostas(id, s)
    await aguardar()
    e = await cal.estadoCalibracao(id)
    assert.equal(e.sessao?.fase, 'proposta')
    assert.equal(e.sessao?.proposta?.saida.evidencias[0].forca, 'fraca', 'declaração rebaixada para fraca')
    assert.doesNotMatch(JSON.stringify(e), /GUIA-PRIVADO/)
    // o plano privado foi ao motor na interpretação (é dele), mas a pulada não gera evidência
    assert.match(chamadas.at(-1)!, /GUIA-PRIVADO-DISCRIMINA/)
    assert.equal(await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_v2_profiles WHERE topicId = ?', [id])!.n), antesConf, 'nada gravado antes de confirmar')
    await cal.confirmarCalibracao(id, s)
    const p = (await sql.read((db) => sql.one<{ content: string; origin: string }>(db, 'SELECT content, origin FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC LIMIT 1', [id])!))
    assert.equal(p.origin, 'calibracao')
    const pf = JSON.parse(p.content) as PerfilV2
    assert.equal(pf.perfil.calibracao?.status, 'interpretado')
    assert.equal(pf.perfil.declarado.conhecimentoEspecifico, 'uso count', 'declarações intactas')
    const ev = pf.perfil.evidencias[0] as { origem: string; sondaId: string; forca: string }
    assert.deepEqual([ev.origem, ev.sondaId, ev.forca], ['calibracao-inicial', 'S1', 'fraca'])
    // Architect recebe o mesmo snapshot aprovado (situação e limites), sem respostas privadas inteiras
    const dados = rec.dadosArquiteto(pf, { competenciasDemonstradas: [], unidadesConcluidas: [], duvidasRegistradas: [], errosRegistrados: [] })
    assert.match(JSON.stringify(dados.perfil_estudante), /calibracao-inicial.*não demonstra domínio|não demonstra domínio/s)
    // nada no Learning State
    assert.equal(await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_events WHERE topicId = ? AND type IN ('avaliacao','tentativa')", [id])!.n), 0)
  })

  caso('todas as sondas puladas/indisponíveis: NENHUMA chamada de interpretação; proposta do sistema com hipóteses não confirmadas', async () => {
    modo = 'sondar'
    const id = await fluxo.criarTopico({ nome: 'tf2', perfil: perfil() })
    await cal.iniciarCalibracao(id)
    await aguardar()
    const s = (await cal.estadoCalibracao(id)).sessao!.uid
    await cal.responderSonda(id, s, 'S1', 'indisponivel', null)
    await cal.responderSonda(id, s, 'S2', 'respondida', '   ')
    const n = chamadas.length
    await cal.enviarRespostas(id, s)
    assert.equal(chamadas.length, n, 'sem chamada')
    const e = await cal.estadoCalibracao(id)
    assert.equal(e.sessao?.proposta?.origem, 'sistema')
    assert.equal(e.sessao?.proposta?.status, 'pulada', 'resposta vazia conta como pulada')
    assert.match(e.sessao!.proposta!.saida.hipotesesDeTrabalho[0], /não confirmada/)
    assert.deepEqual(e.sessao!.proposta!.saida.evidencias, [])
  })

  caso('suficiente: uma chamada, proposta sem sondas; confirmar grava status suficiente', async () => {
    modo = 'suficiente'
    const id = await fluxo.criarTopico({ nome: 'tf3', perfil: perfil() })
    const n = chamadas.length
    await cal.iniciarCalibracao(id)
    await aguardar()
    assert.equal(chamadas.length, n + 1)
    const e = await cal.estadoCalibracao(id)
    assert.equal(e.sessao?.fase, 'proposta')
    await cal.confirmarCalibracao(id, e.sessao!.uid)
    assert.equal((await cal.estadoCalibracao(id)).calibracao?.status, 'suficiente')
    assert.equal((await cal.estadoCalibracao(id)).portao.recomendacao, 'ja-calibrado')
  })

  caso('briefing alterado durante o planejamento: resultado descartado (cerca); a sessão fica obsoleta; confirmar recusa', async () => {
    modo = 'suficiente'
    atraso = 60
    const id = await fluxo.criarTopico({ nome: 'tf4', perfil: perfil() })
    await cal.iniciarCalibracao(id)
    await fluxo.atualizarTopico(id, { nome: 'tf4', perfil: { ...perfil(), objetivoFormacao: 'Outro objetivo' }, arquitetoPerfil: 'sol' })
    await aguardar()
    atraso = 0
    const run = await sql.read((db) => sql.one<{ status: string }>(db, "SELECT status FROM study_v2_runs WHERE topicId = ? AND operation = 'calibracao' ORDER BY id DESC LIMIT 1", [id])!)
    assert.equal(run.status, 'descartada')
    const e = await cal.estadoCalibracao(id)
    assert.equal(e.sessao?.fase, 'obsoleta')
    await assert.rejects(cal.confirmarCalibracao(id, e.sessao!.uid), /briefing mudou|resultado/)
  })

  caso('falha da calibração não impede gerar a formação a partir do briefing; "gerar direto" registra o estado factual', async () => {
    modo = 'falha'
    const id = await fluxo.criarTopico({ nome: 'tf5', perfil: perfil('basico') })
    await cal.iniciarCalibracao(id)
    await aguardar()
    assert.equal((await cal.estadoCalibracao(id)).sessao?.fase, 'falhou')
    modo = 'suficiente'
    await cal.semCalibracao(id, 'nao-necessaria')
    const e = await cal.estadoCalibracao(id)
    assert.equal(e.calibracao?.status, 'nao-necessaria')
    assert.equal(e.sessao, null, 'sessão pendente encerrada')
    await cal.semCalibracao(id, 'pulada')
    assert.equal((await cal.estadoCalibracao(id)).calibracao?.status, 'nao-necessaria', 'segunda chamada não sobrescreve')
    const r = await fluxo.gerarCurriculo(id)
    assert.ok(r.tipo === 'execucao' || r.tipo === 'cache')
    await aguardar()
  })

  caso('isolamento entre tópicos: a sessão de um tópico não aparece no outro', async () => {
    modo = 'sondar'
    const a = await fluxo.criarTopico({ nome: 'A', perfil: perfil() })
    const b = await fluxo.criarTopico({ nome: 'B', perfil: perfil() })
    await cal.iniciarCalibracao(a)
    await aguardar()
    assert.ok((await cal.estadoCalibracao(a)).sessao)
    assert.equal((await cal.estadoCalibracao(b)).sessao, null)
    await assert.rejects(cal.responderSonda(b, (await cal.estadoCalibracao(a)).sessao!.uid, 'S1', 'respondida', 'x'), /inexistente/)
  })
})

descrever('calibração inicial · validação semântica', () => {
  const plano = PLANO as unknown as import('../v2/validadores').SaidaCalibracao
  const resp = [{ sondaId: 'S1', status: 'respondida' as const, resposta: 'Sim, usei for_each com mapas no trabalho.' }, { sondaId: 'S2', status: 'pulada' as const, resposta: null }]
  const interp = (ev: unknown[], extra: Record<string, unknown> = {}) => ({ ...interpretacaoValida(), evidencias: ev, ...extra })
  const base = interpretacaoValida().evidencias[0]

  caso('planejar: limites, IDs, tempo total > 10, evidência proibida, referência curricular', () => {
    const v = (o: Record<string, unknown>) => val.validarSaidaCalibracao({ ...PLANO, ...o }, { operacao: 'planejar', tipoEstudo: 'engenharia' }).erros.join(' | ')
    assert.equal(val.validarSaidaCalibracao(PLANO, { operacao: 'planejar', tipoEstudo: 'engenharia' }).erros.length, 0)
    assert.match(v({ sondas: PLANO.sondas.map((s) => ({ ...s, tempoEstimadoMin: 6 })) }), /tempo estimado total 12/)
    assert.match(v({ sondas: [PLANO.sondas[0], PLANO.sondas[0]] }), /repetidos/)
    assert.match(v({ sondas: [{ ...PLANO.sondas[0], incertezaId: 'I9' }] }), /inexistente/)
    assert.match(v({ sondas: Array.from({ length: 6 }, (_, i) => ({ ...PLANO.sondas[0], id: `S${i}`, tempoEstimadoMin: 1 })) }), /6 sondas/)
    assert.match(v({ evidencias: [base] }), /evidencias deve ser \[\]/)
    assert.match(v({ status: 'suficiente' }), /suficiente com sondas/)
    assert.match(v({ hipotesesDeTrabalho: ['Pular U02 e o critério cr-abc12345'] }), /referência curricular/)
    assert.match(v({ sondas: [{ ...PLANO.sondas[0], tempoEstimadoMin: 1.5 }] }), /inteiro positivo/)
  })

  caso('interpretar: trecho inventado, sonda inexistente, evidência de sonda pulada, incerteza fora do plano', () => {
    const v = (o: Record<string, unknown>) => val.validarSaidaCalibracao(o, { operacao: 'interpretar', tipoEstudo: 'engenharia', plano, respostas: resp }).erros.join(' | ')
    assert.match(v(interp([{ ...base, trechoLiteral: 'domino Terraform' }])), /trechoLiteral ausente/)
    assert.match(v(interp([{ ...base, sondaId: 'S9' }])), /sonda inexistente/)
    assert.match(v(interp([{ ...base, sondaId: 'S2' }])), /sem resposta/)
    assert.match(v(interp([], { incertezas: [{ id: 'I7', descricao: 'd', impactoNoCurriculo: 'i' }] })), /não existe no plano/)
    assert.match(v(interp([], { sondas: PLANO.sondas })), /sondas deve ser \[\]/)
  })

  caso('idioma sem áudio: amostra oral/auditiva descartada; relato oral (declaração) fica, fraco', () => {
    const r = [{ sondaId: 'S1', status: 'respondida' as const, resposta: 'Consigo pedir comida e entendo quando falam devagar.' }]
    const oral = { ...base, area: 'compreensão oral', observacao: 'entende fala lenta', trechoLiteral: 'entendo quando falam devagar', natureza: 'amostra-textual', forca: 'moderada' }
    const relato = { ...oral, natureza: 'declaracao', forca: 'moderada' }
    const x = val.validarSaidaCalibracao(interp([oral, relato]), { operacao: 'interpretar', tipoEstudo: 'idioma', plano, respostas: r })
    assert.equal(x.erros.length, 0)
    assert.equal(x.saida!.evidencias.length, 1)
    assert.deepEqual([x.saida!.evidencias[0].natureza, x.saida!.evidencias[0].forca], ['declaracao', 'fraca'])
    assert.ok(x.avisos.some((a) => /sem áudio/.test(a)))
  })
})

descrever('calibração inicial · esclarecimentos de planejamento (sem IA)', () => {
  caso('suficiente com incerteza: responder na confirmação vira declaração, sai das residuais e não chama IA', async () => {
    modo = 'suficiente'
    const id = await fluxo.criarTopico({ nome: 'esc1', perfil: perfil('basico') })
    await cal.iniciarCalibracao(id)
    await aguardar()
    const e = await cal.estadoCalibracao(id)
    assert.deepEqual(e.sessao?.proposta?.saida.incertezas.map((i) => i.id), ['I1'])
    const n = chamadas.length
    await assert.rejects(cal.confirmarCalibracao(id, e.sessao!.uid, [{ incertezaId: 'I9', resposta: 'x' }]), /inexistente/)
    await cal.confirmarCalibracao(id, e.sessao!.uid, [{ incertezaId: 'I1', resposta: 'Vou assumir uma infraestrutura existente na AWS.' }])
    assert.equal(chamadas.length, n, 'nenhuma chamada de IA para incorporar a resposta')
    const pf = JSON.parse((await sql.read((db) => sql.one<{ content: string }>(db, 'SELECT content FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC LIMIT 1', [id])!)).content) as PerfilV2
    assert.equal(pf.perfil.declarado.esclarecimentos?.[0].resposta, 'Vou assumir uma infraestrutura existente na AWS.')
    assert.equal(pf.perfil.declarado.esclarecimentos?.[0].pergunta, 'usa for_each?')
    assert.deepEqual(pf.perfil.calibracao?.incertezasResiduais, [])
    assert.equal(pf.perfil.evidencias.length, 0, 'resposta de contexto não é evidência')
    assert.match(JSON.stringify(rec.dadosArquiteto(pf, { competenciasDemonstradas: [], unidadesConcluidas: [], duvidasRegistradas: [], errosRegistrados: [] }).perfil_estudante), /infraestrutura existente na AWS/)
  })

  caso('em branco a incerteza fica explícita; responder depois (sem IA) e editar o briefing preserva a resposta', async () => {
    modo = 'suficiente'
    const id = await fluxo.criarTopico({ nome: 'esc2', perfil: perfil('basico') })
    await cal.iniciarCalibracao(id)
    await aguardar()
    const s = (await cal.estadoCalibracao(id)).sessao!.uid
    await cal.confirmarCalibracao(id, s, [{ incertezaId: 'I1', resposta: '   ' }])
    assert.deepEqual((await cal.estadoCalibracao(id)).calibracao?.incertezasResiduais.map((i) => i.id), ['I1'], 'em branco = continua incerteza para o Architect')
    const n = chamadas.length
    await assert.rejects(cal.esclarecerIncertezas(id, [{ incertezaId: 'I1', resposta: '' }]), /Escreva uma resposta/)
    await cal.esclarecerIncertezas(id, [{ incertezaId: 'I1', resposta: 'Do zero, num projeto novo.' }])
    assert.equal(chamadas.length, n)
    const origem = await sql.read((db) => sql.one<{ origin: string }>(db, 'SELECT origin FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC LIMIT 1', [id])!.origin)
    assert.equal(origem, 'esclarecimento')
    assert.deepEqual((await cal.estadoCalibracao(id)).calibracao?.incertezasResiduais, [])
    await assert.rejects(cal.esclarecerIncertezas(id, [{ incertezaId: 'I1', resposta: 'outra' }]), /Não há incertezas abertas/)
    await fluxo.atualizarTopico(id, { nome: 'esc2', perfil: { ...perfil('basico'), objetivoFormacao: 'Objetivo revisto' }, arquitetoPerfil: 'sol' })
    const pf = JSON.parse((await sql.read((db) => sql.one<{ content: string }>(db, 'SELECT content FROM study_v2_profiles WHERE topicId = ? ORDER BY version DESC LIMIT 1', [id])!)).content) as PerfilV2
    assert.equal(pf.perfil.declarado.esclarecimentos?.[0].resposta, 'Do zero, num projeto novo.', 'editar o briefing não apaga o esclarecimento')
  })
})
