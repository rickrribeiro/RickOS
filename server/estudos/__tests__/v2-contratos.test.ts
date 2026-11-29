import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Learning Engine v2 · F1 (contratos e validadores, sem IA): prompts e contratos externos
 * preservados byte a byte, montagem idêntica à do laboratório, compatibilidade dos schemas com o
 * executor, identidade estável, validadores das saídas e projeção do Learning State por critério.
 */
isolateDb('estudos-v2-contratos')

/* eslint-disable @typescript-eslint/consistent-type-imports */
const RAIZ = path.resolve(__dirname, '../../..')
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')
const imp = async () => ({
  base: await import('../../../shared/prompts/estudos/v2/base'),
  ext: await import('../../../shared/prompts/estudos/v2/externos.gerado'),
  gen: await import('../v2/gerarExternos'),
  k: await import('../v2/contrato'),
  id: await import('../v2/identidade'),
  val: await import('../v2/validadores'),
  est: await import('../v2/estado'),
  rec: await import('../v2/recortes'),
  estrito: await import('../v2/schemaEstrito'),
  mon: await import('../lab/r3/montar')
})

/** Currículo congelado de escopo curto (amostra B da bateria de viabilidade). */
function curriculoB(): import('../v2/contrato').Curriculo {
  const p = path.join(RAIZ, 'server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json')
  return JSON.parse(fs.readFileSync(p, 'utf8'))
}

describe('v2 · prompts e contratos externos', () => {
  it('o módulo gerado é byte a byte igual às fontes, e as fontes batem com o SHA256SUMS e a proveniência', async () => {
    const { gen, ext } = await imp()
    assert.equal(fs.readFileSync(path.join(RAIZ, 'shared/prompts/estudos/v2/externos.gerado.ts'), 'utf8'), gen.gerarExternos(), 'regenere com npx tsx server/estudos/v2/gerarExternos.ts')
    for (const [idp, p] of Object.entries(ext.PROMPTS_EXTERNOS)) {
      assert.equal(sha(Buffer.from(p.texto, 'utf8')), p.sha256, idp)
      assert.equal(sha(fs.readFileSync(path.join(RAIZ, p.fonte))), p.sha256, `${idp}: fonte alterada`)
    }
    // todas as fontes congeladas conferem com o SHA256SUMS da pasta (nada falta, nada sobra)
    const FONTES = path.join(RAIZ, 'shared/prompts/estudos/v2/fontes')
    const sums = new Map(fs.readFileSync(path.join(FONTES, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => [l.slice(66), l.slice(0, 64)] as const))
    const arquivos = (d: string): string[] => fs.readdirSync(path.join(FONTES, d), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? arquivos(path.join(d, e.name)) : [path.join(d, e.name)]))
    assert.deepEqual(arquivos('').filter((f) => f !== 'SHA256SUMS' && f !== 'README.md').sort(), [...sums.keys()].sort())
    for (const [f, h] of sums) assert.equal(sha(fs.readFileSync(path.join(FONTES, f))), h, f)
    for (const [idc, c] of Object.entries(ext.CONTRATOS_EXTERNOS)) assert.equal(sha(fs.readFileSync(path.join(RAIZ, c.fonte))), c.sha256, `${idc}: fonte alterada`)
    // instruções-base do ambiente custom: o texto embutido no executor é o da fonte congelada
    const { INSTRUCOES_BASE_NEUTRA } = await import('../v2/ambiente')
    assert.equal(INSTRUCOES_BASE_NEUTRA, fs.readFileSync(path.join(FONTES, 'instrucoes-base/neutra-v1.md'), 'utf8'))
    // a proveniência descreve exatamente as fontes geradas, com as mesmas hashes
    const prov = JSON.parse(fs.readFileSync(path.join(FONTES, 'PROVENIENCIA.json'), 'utf8')) as { prompts: Record<string, { sha256: string }>; contratos: Record<string, { sha256: string }> }
    for (const [idp, p] of Object.entries(ext.PROMPTS_EXTERNOS)) assert.equal(prov.prompts[idp]?.sha256, p.sha256, idp)
    for (const [idc, c] of Object.entries(ext.CONTRATOS_EXTERNOS)) assert.equal(prov.contratos[idc]?.sha256, c.sha256, idc)
  })

  it('placeholders: toda variável declarada é usada e vice-versa; blocos delimitados conhecidos', async () => {
    const { ext } = await imp()
    for (const [idp, p] of Object.entries(ext.PROMPTS_EXTERNOS)) {
      const usadas = [...new Set([...p.texto.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))].sort()
      assert.deepEqual(usadas, Object.keys(p.variaveis).sort(), idp)
    }
    assert.deepEqual(ext.PROMPTS_EXTERNOS['curriculum-revision.v1'].blocos.slice(-3), ['versao_base_id', 'curriculo_base', 'achados_aceitos'])
  })

  it('os nove contratos são compatíveis com a saída estrita do executor (sem adaptação)', async () => {
    const { base, estrito } = await imp()
    for (const idc of ['curriculum-architect.v1', 'curriculum-reviewer.v1', 'curriculum-revision.v1', 'unit-execution.v1', 'learning-assessor.v1', 'json-markdown', 'technical-reviewer.v1', 'interactive-tutor.v1', 'initial-calibration.v1'] as const) assert.deepEqual(estrito.conferirSchemaEstrito(base.contratoExterno(idc)), [], idc)
    assert.ok(estrito.conferirSchemaEstrito({ type: 'object', properties: { a: { type: 'string' } } }).length >= 2)
  })

  it('montagem de produção = montagem do laboratório, byte a byte, nas versões VIGENTES (Architect V1.3 e Reviewer V1.1)', async () => {
    const { mon } = await imp()
    const { DEFINICOES } = await import('../../../shared/prompts/catalogo')
    const { CHAMADAS_V2 } = await import('../v2/executor')
    const arquiteto = DEFINICOES[CHAMADAS_V2.arquiteto]
    const revisor = DEFINICOES[CHAMADAS_V2.revisor]
    for (const cen of ['escopo-curto-controle', 'mandarim', 'backend-jogos']) {
      const f = mon.carregarFixture(cen)
      const lab = mon.montarPromptR3('curriculum-architect', cen, { versao: 'curriculum-architect-v1.3' })
      assert.equal(arquiteto.montar(f.variaveis as never).prompt, lab.prompt, cen)
      assert.equal(arquiteto.montar(f.variaveis as never).sistema, null)
    }
    const f = mon.carregarFixture('escopo-curto-controle')
    const cp = JSON.stringify(curriculoB(), null, 2)
    assert.equal(revisor.montar({ ...f.variaveis, curriculo_proposto: cp } as never).prompt, mon.montarPromptR3('curriculum-reviewer', 'escopo-curto-controle', { curriculoProposto: cp, versao: 'curriculum-reviewer-v1.1' }).prompt)
  })

  it('regressão histórica no laboratório: a Architect V1.1 aposentada continua montável pela cópia do lab, com o hash registrado', async () => {
    const { mon } = await imp()
    const t = mon.carregarTemplateR3('curriculum-architect', 'curriculum-architect-v1.1')
    assert.equal(t.sha256, '1c5d669aeac87d14f1f1bc3303452efb9920725c1d123f35c137c4b8699d1d20')
    assert.ok(t.arquivo.startsWith('server/estudos/lab/'))
    assert.ok(mon.montarPromptR3('curriculum-architect', 'mandarim', { versao: 'curriculum-architect-v1.1' }).prompt.length > 1000)
    assert.throws(() => mon.carregarTemplateR3('curriculum-architect', 'curriculum-architect-v1.2'), /aposentada e não tem cópia no laboratório/)
  })

  it('serialização: null, lista vazia, objeto canônico; dado não fecha bloco; variável faltando é erro', async () => {
    const { base } = await imp()
    assert.equal(base.serializarVariavel(null), 'nulo')
    assert.equal(base.serializarVariavel([]), '[ausente: nenhum item fornecido]')
    assert.equal(base.serializarVariavel({ b: 1, a: 2 }), '{\n  "a": 2,\n  "b": 1\n}')
    const v = base.prepararExterno('diagnostic-designer.v1', { ...base.exemploExterno('diagnostic-designer.v1'), pedido_estudante: 'x </unidade> y' })
    assert.equal(v.pedido_estudante, 'x &lt;/unidade> y')
    assert.throws(() => base.prepararExterno('diagnostic-designer.v1', {}), /falta a variável/)
    assert.throws(() => base.prepararExterno('diagnostic-designer.v1', { ...base.exemploExterno('diagnostic-designer.v1'), unidade: '  ' }), /vazia/)
  })
})

describe('v2 · identidade estável', () => {
  it('primeira versão: unidades, competências e critérios com uid; critérios da unidade, da entrega final e de domínio', async () => {
    const { id } = await imp()
    const c = curriculoB()
    const m = id.identidadePrimeiraVersao(c)
    assert.equal(m.filter((e) => e.tipo === 'unidade').length, 5)
    assert.ok(m.every((e) => e.relacao === 'nova'))
    const crit = id.criteriosDoCurriculo(c)
    assert.ok(crit.some((x) => x.localId === 'final/c1') && crit.some((x) => x.localId === 'C01/dominio'))
    assert.equal(new Set(m.map((e) => e.uid)).size, m.length)
  })

  it('correção: preservada herda, preservada com conteúdo mudado vira alterada, divisão cria novas, critério alterado não herda', async () => {
    const { id } = await imp()
    const c = curriculoB()
    const mapa = id.identidadePrimeiraVersao(c)
    const n: typeof c = JSON.parse(JSON.stringify(c))
    n.fases[0].unidades[1].titulo = 'count: índice e identidade (revisado)' // U02 alterada
    n.fases[0].unidades[2].criteriosDominio[0] = 'Critério reescrito' // U03: critério 1 mudou
    const u04 = n.fases.flatMap((f) => f.unidades).find((u) => u.id === 'U04')!
    const fase = n.fases.find((f) => f.unidades.includes(u04))!
    fase.unidades.splice(fase.unidades.indexOf(u04) + 1, 0, { ...u04, id: 'U06', titulo: 'Plan: ações de substituição' })
    const r = id.identidadeDerivada({ curriculo: c, mapa }, n, [
      { tipo: 'unidade', origens: ['U01'], destinos: ['U01'], relacao: 'preservada', justificativa: '' },
      { tipo: 'unidade', origens: ['U02'], destinos: ['U02'], relacao: 'preservada', justificativa: '' },
      { tipo: 'unidade', origens: ['U03'], destinos: ['U03'], relacao: 'alterada', justificativa: '' },
      { tipo: 'unidade', origens: ['U04'], destinos: ['U04', 'U06'], relacao: 'dividida', justificativa: '' },
      { tipo: 'unidade', origens: ['U05'], destinos: ['U05'], relacao: 'preservada', justificativa: '' }
    ])
    assert.deepEqual(r.erros, [])
    const uid = (m: typeof mapa, tipo: string, l: string): string => m.find((e) => e.tipo === tipo && e.localId === l)!.uid
    assert.equal(uid(r.mapa, 'unidade', 'U01'), uid(mapa, 'unidade', 'U01'))
    assert.equal(r.mapa.find((e) => e.localId === 'U02')!.relacao, 'alterada')
    assert.ok(r.avisos.some((a) => a.includes('U02')))
    assert.notEqual(uid(r.mapa, 'unidade', 'U04'), uid(mapa, 'unidade', 'U04'), 'divisão: identidade nova (sem equivalência automática)')
    assert.equal(uid(r.mapa, 'criterio', 'U03/c1') === uid(mapa, 'criterio', 'U03/c1'), false, 'critério reescrito não herda')
    assert.equal(uid(r.mapa, 'criterio', 'U03/c2'), uid(mapa, 'criterio', 'U03/c2'), 'critério idêntico de unidade alterada herda')
    const d = id.diffCurriculos({ curriculo: c, mapa }, { curriculo: n, mapa: r.mapa })
    assert.ok(d.unidades.some((x) => x.idNova === 'U06'))
    assert.ok(d.unidades.some((x) => x.idNova === 'U02' && x.campos.includes('titulo')))
  })

  it('ID removido não pode ser reutilizado; origem inexistente é erro; sem mapeamento = identidade nova', async () => {
    const { id } = await imp()
    const c = curriculoB()
    const mapa = id.identidadePrimeiraVersao(c)
    const r = id.identidadeDerivada({ curriculo: c, mapa }, c, [
      { tipo: 'unidade', origens: ['U05'], destinos: [], relacao: 'removida', justificativa: '' },
      { tipo: 'unidade', origens: ['U99'], destinos: ['U01'], relacao: 'alterada', justificativa: '' }
    ])
    assert.ok(r.erros.some((e) => e.includes('U05') && e.includes('removido')))
    assert.ok(r.erros.some((e) => e.includes('U99')))
    assert.ok(r.avisos.some((a) => a.includes('sem mapeamento')))
  })

  it('edição manual: relação inferida pelo conteúdo com os IDs preservados pelo editor', async () => {
    const { id } = await imp()
    const c = curriculoB()
    const mapa = id.identidadePrimeiraVersao(c)
    const n: typeof c = JSON.parse(JSON.stringify(c))
    n.fases[0].unidades[0].perguntaCentral = 'outra'
    const r = id.identidadeDerivada({ curriculo: c, mapa }, n, 'edicao-manual')
    assert.deepEqual(r.erros, [])
    assert.equal(r.mapa.find((e) => e.localId === 'U01')!.relacao, 'alterada')
    assert.equal(r.mapa.find((e) => e.localId === 'U02')!.relacao, 'preservada')
  })
})

describe('v2 · validadores das saídas', () => {
  it('correção: aceita proposta coerente; recusa achado não aceito, base trocada e impedido sem pendência', async () => {
    const { id, val } = await imp()
    const c = curriculoB()
    const mapa = id.identidadePrimeiraVersao(c)
    const n = JSON.parse(JSON.stringify(c))
    n.fases[0].unidades[1].exemplo += ' Com um terceiro item inserido no meio.'
    const mapeamento = c.fases.flatMap((f) => f.unidades).map((u) => ({ tipo: 'unidade' as const, origens: [u.id], destinos: [u.id], relacao: (u.id === 'U02' ? 'alterada' : 'preservada') as 'alterada' | 'preservada', justificativa: '' }))
    const ok = { status: 'proposta', versaoBaseId: 'cv-1', curriculo: n, mudancas: [{ achadosAceitosIds: ['A01'], caminhos: ['/fases/0/unidades/1/exemplo'], descricao: 'd', justificativa: 'j', comoVerificar: 'v' }], mapeamento, pendencias: [] }
    const r = val.validarSaidaCorrecao(ok, { versaoBaseId: 'cv-1', base: { curriculo: c, mapa }, aceitos: ['A01'] })
    assert.deepEqual(r.erros, [])
    assert.ok(r.identidade)
    const r2 = val.validarSaidaCorrecao({ ...ok, versaoBaseId: 'cv-2', mudancas: [{ ...ok.mudancas[0], achadosAceitosIds: ['A09'] }] }, { versaoBaseId: 'cv-1', base: { curriculo: c, mapa }, aceitos: ['A01'] })
    assert.ok(r2.erros.some((e) => e.includes('A09')) && r2.erros.some((e) => e.includes('versaoBaseId')))
    const r3 = val.validarSaidaCorrecao({ ...ok, status: 'impedido', curriculo: null, mudancas: [], mapeamento: [], pendencias: [] }, { versaoBaseId: 'cv-1', base: { curriculo: c, mapa }, aceitos: ['A01'] })
    assert.ok(r3.erros.some((e) => e.includes('pendências')))
  })

  it('execução de unidade: critério inventado e gabarito no enunciado são erros; a parte visível não leva guia nem apoios', async () => {
    const { val } = await imp()
    const tarefa = { id: 'T1', modalidade: 'texto', enunciadoMarkdown: 'Preveja os endereços.', recursos: [], criterios: [{ referencia: 'cr-1', indicadores: ['i'], evidenciaMinima: 'e', limites: 'l' }], apoiosAposTentativa: ['dica'], guiaAvaliadorMarkdown: 'Resposta aceitável: o índice 1 passa a apontar para outro item lógico.', requisitosExternos: [] }
    const s = { tipo: 'diagnostico', unidadeId: 'U01', apresentacaoMarkdown: 'a', tarefas: [tarefa], entregaMarkdown: 'e', orientacoesAposTentativaMarkdown: 'o', pendencias: [] }
    assert.deepEqual(val.validarSaidaExecucao(s, { tipo: 'diagnostico', unidadeId: 'U01', referencias: ['cr-1'] }).erros, [])
    assert.ok(val.validarSaidaExecucao({ ...s, tarefas: [{ ...tarefa, criterios: [{ ...tarefa.criterios[0], referencia: 'cr-inventado' }] }] }, { tipo: 'diagnostico', unidadeId: 'U01', referencias: ['cr-1'] }).erros.some((e) => e.includes('não inventar')))
    assert.ok(val.validarSaidaExecucao({ ...s, tarefas: [{ ...tarefa, enunciadoMarkdown: `Preveja. ${tarefa.guiaAvaliadorMarkdown}` }] }, { tipo: 'diagnostico', unidadeId: 'U01', referencias: ['cr-1'] }).erros.some((e) => e.includes('guia')))
    assert.ok(val.validarSaidaExecucao({ ...s, tipo: 'workshop' }, { tipo: 'diagnostico', unidadeId: 'U01', referencias: ['cr-1'] }).erros.length)
    const vis = JSON.stringify(val.parteVisivel(s as never))
    assert.ok(!vis.includes('Resposta aceitável') && !vis.includes('dica') && !vis.includes('"o"'))
  })

  it('learning assessor: um resultado por critério pedido, trecho literal do artefato, nenhum critério extra', async () => {
    const { val } = await imp()
    const base = { tentativaId: 't1', resultados: [{ criterioRef: 'cr-1', resultado: 'atende', evidencias: [{ artefatoId: 'r1', trechoLiteral: 'índice 1', descricao: 'd' }], justificativa: 'j', feedbackMarkdown: 'f', limites: [] }], feedbackMarkdown: 'f', sugestoes: [], incertezas: [] }
    const ctx = { tentativaId: 't1', referencias: ['cr-1'], artefatos: { r1: 'o índice 1 muda' } }
    assert.deepEqual(val.validarSaidaAvaliacao(base, ctx).erros, [])
    assert.ok(val.validarSaidaAvaliacao({ ...base, resultados: [...base.resultados, { ...base.resultados[0], criterioRef: 'cr-2' }] }, ctx).erros.some((e) => e.includes('extra')))
    assert.ok(val.validarSaidaAvaliacao({ ...base, resultados: [{ ...base.resultados[0], evidencias: [{ artefatoId: 'r1', trechoLiteral: 'não está', descricao: '' }] }] }, ctx).erros.some((e) => e.includes('trecho')))
    assert.ok(val.validarSaidaAvaliacao({ ...base, resultados: [] }, ctx).erros.some((e) => e.includes('sem resultado')))
  })

  it('aula: {conteudoMarkdown} com conteúdo; vazio é inválido', async () => {
    const { val } = await imp()
    assert.equal(val.validarSaidaAula({ conteudoMarkdown: '# Aula\n\n' + 'texto '.repeat(60) }).ok, true)
    assert.equal(val.validarSaidaAula({ conteudoMarkdown: '' }).ok, false)
    assert.equal(val.validarSaidaAula({ conteudoMarkdown: 'x', extra: 1 }).ok, false)
  })
})

describe('v2 · Learning State por critério (projeção pura)', () => {
  const C = (uid: string, donoTipo: 'unidade' | 'competencia' = 'unidade', donoUid: string | null = 'un-1') => ({ uid, fingerprint: `fp-${uid}`, localId: uid, donoTipo, donoUid })
  let n = 0
  const ev = (payload: import('../v2/estado').PayloadEvento, extra: Partial<import('../v2/estado').EventoAprendizagem> = {}): import('../v2/estado').EventoAprendizagem => ({ uid: `e${++n}`, idempotencyKey: `k${n}`, origem: 'sistema', supersedesUid: null, criadoEm: `2026-11-28T10:00:${String(n).padStart(2, '0')}Z`, payload, ...extra })
  const aval = (crit: string, resultado: import('../v2/estado').ResultadoCriterio, condicao: import('../v2/estado').Condicao = 'independente', extra = {}) => ev({ tipo: 'avaliacao', tentativaUid: 't', criterio: { uid: crit, fingerprint: `fp-${crit}` }, resultado, condicao, avaliador: { tipo: 'ia', versao: 'learning-assessor.v1' }, evidencias: [], limites: [] }, extra)

  it('leitura e conclusão manual não demonstram; resposta correta demonstra SÓ o critério', async () => {
    const { est } = await imp()
    const crits = [C('cr-a'), C('cr-b'), C('cr-dom', 'competencia', 'co-1')]
    const p = est.projetar([ev({ tipo: 'artefato-aberto', artefatoUid: 'a', unidadeUid: 'un-1', tipoArtefato: 'aula' }), ev({ tipo: 'conclusao-manual', unidadeUid: 'un-1', concluida: true }), aval('cr-a', 'atende')], crits)
    assert.equal(p.criterios['cr-a'].situacao, 'atende')
    assert.equal(p.criterios['cr-b'].situacao, 'nao-avaliado', 'outro critério continua pendente')
    assert.equal(p.competencias['co-1'].demonstrada, false, 'a competência não é promovida por um critério de unidade')
    assert.deepEqual(p.progresso.concluidasManualmente, ['un-1'])
    assert.equal(p.progresso.criteriosAtende, 1)
  })

  it('evidência com apoio não prova autonomia; competência só com o critério de domínio sem apoio', async () => {
    const { est } = await imp()
    const crits = [C('cr-dom', 'competencia', 'co-1')]
    const comApoio = est.projetar([aval('cr-dom', 'atende', 'com-apoio')], crits)
    assert.equal(comApoio.criterios['cr-dom'].autonomia, 'com-apoio')
    assert.equal(comApoio.competencias['co-1'].demonstrada, false)
    assert.equal(est.projetar([aval('cr-dom', 'atende', 'independente')], crits).competencias['co-1'].demonstrada, true)
  })

  it('sem áudio = não verificável (não é erro); autoavaliação não promove', async () => {
    const { est } = await imp()
    const crits = [C('cr-fala')]
    const p = est.projetar([aval('cr-fala', 'nao-verificavel'), ev({ tipo: 'autoavaliacao', tentativaUid: null, criterio: { uid: 'cr-fala', fingerprint: 'fp-cr-fala' }, resultado: 'consegui', observacao: '' })], crits)
    assert.equal(p.criterios['cr-fala'].situacao, 'nao-verificavel')
    assert.equal(p.criterios['cr-fala'].declarado.length, 1)
    assert.equal(p.progresso.criteriosAtende, 0)
  })

  it('avaliação corrigida mantém histórico; revogada sai; erro posterior = requer-retomada', async () => {
    const { est } = await imp()
    const crits = [C('cr-a')]
    const e1 = aval('cr-a', 'nao-atende')
    const e2 = aval('cr-a', 'atende', 'independente', { supersedesUid: e1.uid })
    const p = est.projetar([e1, e2], crits)
    assert.equal(p.criterios['cr-a'].situacao, 'atende')
    const e3 = aval('cr-a', 'nao-atende')
    assert.equal(est.projetar([e1, e2, e3], crits).criterios['cr-a'].situacao, 'requer-retomada')
    assert.equal(est.projetar([e1, e2, e3], crits).criterios['cr-a'].historico.length, 2)
    const rev = ev({ tipo: 'revogacao', alvoUid: e3.uid, motivo: 'contestada e aceita' })
    assert.equal(est.projetar([e1, e2, e3, rev], crits).criterios['cr-a'].situacao, 'atende')
  })

  it('mudança de critério (fingerprint) não transfere domínio; dois erros seguidos só sugerem retomada', async () => {
    const { est } = await imp()
    const antigo = aval('cr-a', 'atende')
    const p = est.projetar([antigo], [{ ...C('cr-a'), fingerprint: 'fp-novo-texto' }])
    assert.equal(p.criterios['cr-a'].situacao, 'nao-avaliado')
    const q = est.projetar([aval('cr-b', 'nao-atende'), aval('cr-b', 'nao-atende')], [C('cr-b')])
    assert.equal(q.criterios['cr-b'].situacao, 'nao-atende')
    assert.equal(q.criterios['cr-b'].sugerirRetomada, true)
    assert.equal(est.projetar([aval('cr-b', 'nao-atende'), aval('cr-b', 'nao-atende')], [C('cr-b')], { errosParaRetomada: 3 }).criterios['cr-b'].sugerirRetomada, false)
  })

  it('por amostra: não verificável de uma modalidade não anula evidência válida de outra; amostras de tarefas diferentes não se sobrescrevem', async () => {
    const { est } = await imp()
    const crits = [C('cr-reg')]
    const a = (tarefaId: string, modalidade: import('../v2/estado').Modalidade, resultado: import('../v2/estado').ResultadoCriterio) =>
      ev({ tipo: 'avaliacao', tentativaUid: 't', criterio: { uid: 'cr-reg', fingerprint: 'fp-cr-reg' }, resultado, condicao: 'independente', avaliador: { tipo: 'ia', versao: 'v' }, evidencias: [], limites: [], tarefaId, modalidade })
    const p = est.projetar([a('leitura', 'texto', 'atende'), a('escuta', 'audio', 'nao-verificavel')], crits)
    assert.equal(p.criterios['cr-reg'].situacao, 'atende')
    const q = est.projetar([a('T1', 'texto', 'atende'), a('T2', 'texto', 'nao-atende')], crits)
    assert.equal(q.criterios['cr-reg'].situacao, 'parcial', 'último resultado de outra tarefa não vira domínio global')
  })

  it('critério com texto idêntico em OUTRA unidade não herda identidade nem evidência', async () => {
    const { id, est } = await imp()
    const c = curriculoB()
    const mapa = id.identidadePrimeiraVersao(c)
    const n: typeof c = JSON.parse(JSON.stringify(c))
    const u02 = n.fases.flatMap((f) => f.unidades).find((u) => u.id === 'U02')!
    const fase = n.fases.find((f) => f.unidades.includes(u02))!
    fase.unidades.push({ ...u02, id: 'U09', titulo: 'Outra unidade com o mesmo critério' })
    const r = id.identidadeDerivada({ curriculo: c, mapa }, n, 'edicao-manual')
    const antigo = mapa.find((e) => e.localId === 'U02/c1')!
    const novo = r.mapa.find((e) => e.localId === 'U09/c1')!
    assert.equal(novo.fingerprint, antigo.fingerprint, 'mesmo texto')
    assert.notEqual(novo.uid, antigo.uid, 'identidade diferente')
    const p = est.projetar([ev({ tipo: 'avaliacao', tentativaUid: 't', criterio: { uid: antigo.uid, fingerprint: antigo.fingerprint }, resultado: 'atende', condicao: 'independente', avaliador: { tipo: 'ia', versao: 'v' }, evidencias: [], limites: [] })], [{ uid: novo.uid, fingerprint: novo.fingerprint, localId: 'U09/c1', donoTipo: 'unidade', donoUid: null }])
    assert.equal(p.criterios[novo.uid].situacao, 'nao-avaliado')
  })

  it('evento inválido é recusado antes de gravar', async () => {
    const { est } = await imp()
    assert.ok(est.validarEvento({ idempotencyKey: '', origem: 'sistema', supersedesUid: null, payload: { tipo: 'avaliacao', tentativaUid: null, criterio: { uid: 'x', fingerprint: '' }, resultado: 'atende', condicao: 'independente', avaliador: { tipo: 'ia', versao: '' }, evidencias: [], limites: [] } }).length >= 3)
  })
})

describe('v2 · recortadores', () => {
  it('aula recebe só a unidade, dependências diretas e o recorte por critério; workshop/diagnóstico fora do Lesson Author', async () => {
    const { rec, id } = await imp()
    const c = curriculoB()
    const mapa = id.identidadePrimeiraVersao(c)
    const perfil = { idiomaExplicacao: 'pt-BR', tipoEstudo: 'engenharia' as const, idiomaAlvo: null, pedidoOriginal: 'p', objetivoFormacao: 'o', perfil: { declarado: { conhecimentoEspecifico: 'x', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] }, restricoes: { declaradas: [], decisoesReservadas: [] }, fontes: [] }
    const d = rec.dadosAula(perfil, c, 'U03', mapa, null, { numero: 1, aprovadaEm: '2026-11-28T00:00:00Z' }, null)
    const estado = d.estado_aprendizagem as { criterios: { localId: string }[] }
    assert.ok(estado.criterios.every((x) => x.localId.startsWith('U03/') || x.localId.startsWith('U02/')))
    assert.match(String(d.contexto_curricular), /aprovada pelo estudante/)
    assert.throws(() => rec.dadosAula(perfil, c, 'U05', mapa, null, { numero: 1, aprovadaEm: null }, null), /workshop/)
    const u = rec.dadosExecucaoUnidade(perfil, c, 'U01', mapa, null, { numero: 1, aprovadaEm: null }, [], null)
    assert.ok(u.referencias.length && u.referencias.every((r) => r.startsWith('cr-')))
    assert.ok(!JSON.stringify(u.dados).includes('memoria'))
  })
})
