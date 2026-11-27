import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Laboratório R3 (Curriculum Engine): pacote externo preservado, montagem dos prompts, contratos,
 * validação determinística (arquiteto e revisor), mutações controladas, mapeamento para o Lesson
 * Author, rubricas e o registro das avaliações integrais da R2. Nenhuma chamada a modelo.
 */
isolateDb('estudos-lab-r3')
const SAIDA = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-r3-'))
process.env.RICKOS_LAB_SAIDA = SAIDA

/* eslint-disable @typescript-eslint/consistent-type-imports */
let pac: typeof import('../lab/r3/pacote')
let k: typeof import('../lab/r3/contrato')
let mon: typeof import('../lab/r3/montar')
let ex: typeof import('../lab/r3/executar')
let mut: typeof import('../lab/r3/mutacoes')
let ap: typeof import('../lab/r3/apresentar')
let rub: typeof import('../lab/r3/rubrica')
let itg: typeof import('../lab/integral')

before(async () => {
  pac = await import('../lab/r3/pacote')
  k = await import('../lab/r3/contrato')
  mon = await import('../lab/r3/montar')
  ex = await import('../lab/r3/executar')
  mut = await import('../lab/r3/mutacoes')
  ap = await import('../lab/r3/apresentar')
  rub = await import('../lab/r3/rubrica')
  itg = await import('../lab/integral')
})

const sha = (s: string | Buffer): string => crypto.createHash('sha256').update(s).digest('hex')

/** Currículo sintético mínimo e válido (U03 é workshop opcional). */
function curriculo(): import('../lab/r3/contrato').Curriculo {
  const u = (id: string, extra: Partial<import('../lab/r3/contrato').Unidade> = {}): import('../lab/r3/contrato').Unidade => ({
    id,
    titulo: `Unidade ${id}`,
    tipo: 'aula',
    prioridade: 'essencial',
    perguntaCentral: `Por que ${id}?`,
    objetivos: [`Explicar ${id}`],
    conceitos: [`conceito de ${id}`],
    relacoes: 'relação',
    limitesEscopo: 'limite',
    exemplo: 'exemplo',
    atividade: 'atividade',
    perguntaDiagnostica: 'pergunta',
    criteriosDominio: ['critério observável'],
    competencias: ['C01'],
    preRequisitos: [],
    preRequisitosExternos: [],
    ...extra
  })
  return {
    titulo: 'Formação sintética',
    objetivoInterpretado: 'destino',
    calibracao: { pontoDePartida: 'partida', conhecimentosAdjacentes: [], evidenciasUtilizadas: [], hipoteses: [{ hipotese: 'h', base: 'b', consequencia: 'c' }], estrategia: 'diagnosticar' },
    competencias: [
      { id: 'C01', descricao: 'fundamentos', prioridade: 'essencial', evidenciaDominio: 'explica' },
      { id: 'C02', descricao: 'aplicação', prioridade: 'essencial', evidenciaDominio: 'aplica' },
      { id: 'C03', descricao: 'aprofundamento', prioridade: 'opcional', evidenciaDominio: 'compara' }
    ],
    fases: [
      { id: 'F01', titulo: 'Base', resultado: 'base', unidades: [u('U01'), u('U02', { competencias: ['C01', 'C02'], preRequisitos: ['U01'] })] },
      { id: 'F02', titulo: 'Integração', resultado: 'integra', unidades: [u('U03', { tipo: 'workshop', prioridade: 'opcional', competencias: ['C03'], preRequisitos: ['U02'] }), u('U04', { competencias: ['C02'], preRequisitos: ['U02'] })] }
    ],
    entregaFinal: { descricao: 'demonstração', criterios: ['funciona'], competencias: ['C01', 'C02'] },
    decisoesEmAberto: [],
    lacunasEVerificacoes: []
  }
}

const regras = (c: import('../lab/r3/contrato').Curriculo): string[] => k.validarCurriculo(c).problemas.filter((p) => p.nivel === 'erro').map((p) => p.regra)

describe('R3 · pacote externo preservado', () => {
  it('o espelho confere com o SHA256SUMS original (13 arquivos, nenhum extra)', () => {
    const r = pac.conferirPacote()
    assert.equal(r.arquivos.length, 13)
    assert.ok(r.ok, JSON.stringify(r.arquivos.filter((a) => !a.ok)))
    assert.deepEqual(r.extras, [])
  })

  it('templates, schemas e fixtures têm as hashes recebidas', () => {
    const esperado: Record<string, string> = {
      'prompts/curriculum-architect.v1.md': 'f4e071de555d5dacb0bd2d28fc3e705ad0c56a0eb2ea5b456c1be2dc19021136',
      'prompts/curriculum-reviewer.v1.md': '442348d1de63c75dc57c50eb938f4438d0c313010b23ee94bbe28e41919e165c',
      'contratos/curriculum-architect.v1.schema.json': 'f138057600a45f0c6049b334bf7e84ec68d7e11675e4c52d716a63034986a682',
      'contratos/curriculum-reviewer.v1.schema.json': '2af10b379602c2a4dcb4a32cbad04974cc925055ec5936f4c3cd669f59f6f11c',
      'cenarios/terraform.json': '26cdb24d6ad68d53f8d477232afb4b016f6b84b038011a09767eb2f7b69b82f6',
      'cenarios/mandarim.json': '7439f2ab669287cfd3caad482c5bb941f6ab25f0938d9b88cdedc58b7a35e329'
    }
    for (const [a, h] of Object.entries(esperado)) assert.equal(pac.lerDoPacote(a).sha256, h, a)
  })

  it('uma cópia adulterada é recusada na importação e na leitura', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r3-pacote-'))
    fs.cpSync(pac.DIR_PACOTE, tmp, { recursive: true })
    fs.appendFileSync(path.join(tmp, 'prompts/curriculum-architect.v1.md'), '\nOtimize.')
    assert.equal(pac.conferirPacote(tmp).ok, false)
    assert.throws(() => pac.importarPacote(tmp, path.join(tmp, 'destino')), /não confere/)
  })

  it('a importação espelha byte a byte (as avaliações integrais passam pelo gravar sem mudar)', () => {
    const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r3-espelho-')), 'pacote')
    const r = pac.importarPacote(pac.DIR_PACOTE, dest)
    assert.ok(r.ok)
    assert.equal(pac.importarPacote(pac.DIR_PACOTE, dest).ok, true, 'reimportar o mesmo pacote é idempotente')
  })
})

describe('R3 · montagem dos prompts', () => {
  it('os cinco fixtures renderizam o arquiteto sem variável sobrando, de forma determinística', () => {
    for (const c of mon.CENARIOS_R3) {
      const a = mon.montarPromptR3('curriculum-architect', c)
      const b = mon.montarPromptR3('curriculum-architect', c)
      assert.equal(a.prompt, b.prompt, c)
      assert.doesNotMatch(a.prompt, /\{\{\w+\}\}/, c)
      assert.equal(a.escapes, 0)
      assert.ok(a.prompt.startsWith('# Missão: projetar uma formação que realmente alcance o objetivo'), 'o frontmatter não é enviado')
    }
  })

  it('o corpo do template chega intacto ao prompt (só as variáveis mudam)', () => {
    const t = mon.carregarTemplateR3('curriculum-architect')
    const m = mon.montarPromptR3('curriculum-architect', 'terraform')
    const partes = t.corpo.trim().split(/\{\{\w+\}\}/)
    let pos = 0
    for (const p of partes) {
      const i = m.prompt.indexOf(p, pos)
      assert.ok(i >= pos, `trecho do template ausente ou fora de ordem: ${p.slice(0, 60)}`)
      pos = i + p.length
    }
  })

  it('nenhuma âncora, rubrica ou identidade de motor entra no prompt', () => {
    const ancoras = mon.linhasDeAncora()
    assert.ok(ancoras.length > 20)
    for (const c of mon.CENARIOS_R3) {
      const p = mon.montarPromptR3('curriculum-architect', c).prompt
      for (const a of ancoras) assert.ok(!p.includes(a), `${c}: âncora no prompt: ${a}`)
      for (const proibido of ['OpenTofu', 'Atlantis', 'Âncoras de domínio', 'RUBRICAS', 'roteiro antigo', 'terraform.curriculo-referencia']) assert.ok(!p.includes(proibido), `${c}: ${proibido}`)
      assert.deepEqual(mon.vazamentos(p), [], c)
    }
  })

  it('serialização canônica: texto literal, null → nulo, lista vazia → ausência explícita, objeto com chaves ordenadas', () => {
    assert.equal(mon.serializarVariavel('pt-BR'), 'pt-BR')
    assert.equal(mon.serializarVariavel(null), 'nulo')
    assert.equal(mon.serializarVariavel([]), '[ausente: nenhum item fornecido]')
    assert.equal(mon.serializarVariavel({ b: [], a: { d: 1, c: null } }), '{\n  "a": {\n    "c": null,\n    "d": 1\n  },\n  "b": []\n}')
    const m = mon.montarPromptR3('curriculum-architect', 'mandarim')
    assert.match(m.prompt, /Idioma-alvo: mandarim/)
    assert.match(m.prompt, /<fontes_disponiveis>\n\[ausente: nenhum item fornecido\]\n<\/fontes_disponiveis>/)
  })

  it('o revisor recebe o currículo com os bytes preservados e recusa entrada com rótulo ou campo extra', () => {
    const texto = JSON.stringify(curriculo())
    const m = mon.montarPromptR3('curriculum-reviewer', 'terraform', { curriculoProposto: texto })
    assert.ok(m.prompt.includes(`<curriculo_proposto>\n${texto}\n</curriculo_proposto>`))
    assert.throws(() => mon.montarPromptR3('curriculum-reviewer', 'terraform'), /exige o currículo/)
    assert.throws(() => mon.montarPromptR3('curriculum-reviewer', 'terraform', { curriculoProposto: JSON.stringify({ ...curriculo(), condicao: 'controle' }) }), /campo não permitido condicao/)
    const rotulado = curriculo()
    rotulado.titulo = 'mutante-cobertura'
    assert.throws(() => mon.montarPromptR3('curriculum-reviewer', 'terraform', { curriculoProposto: JSON.stringify(rotulado) }), /marcador do laboratório/)
    const motor = curriculo()
    motor.titulo = 'Gerado pelo Codex'
    assert.throws(() => mon.montarPromptR3('curriculum-reviewer', 'terraform', { curriculoProposto: JSON.stringify(motor) }), /identidade de motor/)
    assert.throws(() => mon.montarPromptR3('curriculum-architect', 'terraform', { curriculoProposto: texto }), /não recebe currículo/)
  })
})

describe('R3 · validação estrutural e semântica do arquiteto', () => {
  const schema = (): import('../lab/r3/contrato').SchemaJson => k.carregarSchema('curriculum-architect').schema

  it('o currículo sintético passa no schema e na semântica', () => {
    assert.deepEqual(k.validarEstrutura(curriculo(), schema()), [])
    const v = k.validarCurriculo(curriculo())
    assert.equal(v.erros, 0, JSON.stringify(v.problemas))
    assert.equal(v.contagens.unidades, 4)
    assert.equal(v.contagens.workshops, 1)
  })

  it('schema: campo extra, campo faltando, enum e tipo errado', () => {
    const c = curriculo() as unknown as Record<string, unknown>
    c.extra = 1
    delete c.decisoesEmAberto
    ;(c.fases as { unidades: { tipo: string; objetivos: unknown }[] }[])[0].unidades[0].tipo = 'leitura'
    ;(c.fases as { unidades: { tipo: string; objetivos: unknown }[] }[])[0].unidades[1].objetivos = 'texto'
    const e = k.validarEstrutura(c, schema()).join('\n')
    assert.match(e, /campo não permitido extra/)
    assert.match(e, /falta decisoesEmAberto/)
    assert.match(e, /\/fases\/0\/unidades\/0\/tipo: valor fora do enum/)
    assert.match(e, /\/fases\/0\/unidades\/1\/objetivos: esperado array/)
  })

  it('IDs vazios ou repetidos e referências inexistentes', () => {
    const c = curriculo()
    c.fases[0].unidades[1].id = 'U01'
    c.competencias[1].id = ''
    c.fases[1].unidades[1].competencias = ['C99']
    c.entregaFinal.competencias.push('C77')
    const r = regras(c)
    for (const x of ['id-duplicado', 'id-vazio', 'competencia-inexistente']) assert.ok(r.includes(x), x)
  })

  it('dependências: autorreferência, posterior, inexistente, essencial depende de opcional', () => {
    const c = curriculo()
    c.fases[0].unidades[0].preRequisitos = ['U01', 'U04', 'U42']
    c.fases[1].unidades[1].preRequisitos = ['U03']
    const r = regras(c)
    for (const x of ['autorreferencia', 'pre-requisito-posterior', 'pre-requisito-inexistente', 'essencial-depende-de-opcional']) assert.ok(r.includes(x), x)
  })

  it('ciclos são detectados independentemente da ordem', () => {
    const c = curriculo()
    c.fases[0].unidades[0].preRequisitos = ['U02']
    assert.ok(regras(c).includes('ciclo'))
    const arestas = new Map([['X', ['Y']], ['Y', ['Z']], ['Z', ['X']], ['W', []]])
    assert.equal(k.ciclos(arestas).length, 1)
    assert.equal(k.ciclos(new Map([['A', ['B']], ['B', []]])).length, 0)
  })

  it('cobertura estrutural: essencial sem unidade essencial ou fora da entrega final', () => {
    const c = curriculo()
    c.fases[1].unidades[1].competencias = ['C01']
    c.fases[0].unidades[1].competencias = ['C01']
    c.entregaFinal.competencias = ['C01']
    const r = regras(c)
    assert.ok(r.includes('essencial-sem-unidade-essencial'))
    assert.ok(r.includes('essencial-fora-da-entrega-final'))
  })

  it('textos e listas essenciais vazios; listas inaplicáveis vazias são aceitas', () => {
    const c = curriculo()
    c.fases[0].unidades[0].atividade = '  '
    c.fases[0].unidades[0].criteriosDominio = []
    const r = regras(c)
    assert.ok(r.includes('texto-essencial-vazio'))
    assert.ok(r.includes('lista-essencial-vazia'))
    assert.equal(regras(curriculo()).length, 0, 'preRequisitos da primeira unidade, hipóteses, decisões e lacunas podem ser []')
  })
})

describe('R3 · validação do revisor', () => {
  const revisao = (): import('../lab/r3/contrato').Revisao => ({
    veredito: 'revisar',
    justificativa: 'há lacuna importante',
    cobertura: [{ requisito: 'fundamentos', prioridade: 'essencial', situacao: 'parcial', unidades: ['U01'], justificativa: 'só menciona' }],
    achados: [
      {
        id: 'A01',
        categoria: 'cobertura',
        severidade: 'importante',
        evidencias: [
          { tipo: 'literal', caminho: '/fases/0/unidades/0/conceitos/0', trechoLiteral: 'conceito de', descricao: 'menção' },
          { tipo: 'ausencia', caminho: '/fases/1', trechoLiteral: '', descricao: 'nenhuma unidade de F02 avalia C01' }
        ],
        impacto: 'impacto',
        proposta: 'proposta',
        unidadesAfetadas: ['U01'],
        comoVerificar: 'verificar'
      }
    ],
    pontosFortes: [{ descricao: 'boa base', evidencia: { tipo: 'literal', caminho: '', trechoLiteral: 'Formação sintética', descricao: 'raiz' } }],
    incertezas: []
  })

  it('JSON Pointer RFC 6901: raiz, escapes ~0/~1, índices e erros', () => {
    const doc = { 'a/b': { 'm~n': [10, 20] } }
    assert.deepEqual(k.resolverPonteiro(doc, ''), { ok: true, valor: doc })
    assert.deepEqual(k.resolverPonteiro(doc, '/a~1b/m~0n/1'), { ok: true, valor: 20 })
    assert.equal(k.resolverPonteiro(doc, '/a~1b/m~0n/2').ok, false)
    assert.equal(k.resolverPonteiro(doc, '/a~1b/m~0n/01').ok, false)
    assert.equal(k.resolverPonteiro(doc, 'a').ok, false)
    assert.equal(k.resolverPonteiro(doc, '/x~2').ok, false)
  })

  it('uma revisão coerente passa; a raiz aceita trecho de qualquer texto abaixo dela', () => {
    const v = k.validarRevisao(revisao(), curriculo())
    assert.equal(v.erros, 0, JSON.stringify(v.problemas))
    assert.ok(v.evidencias.some((e) => e.situacao === 'trecho-em-subarvore'))
    assert.deepEqual(k.validarEstrutura(revisao(), k.carregarSchema('curriculum-reviewer').schema), [])
  })

  it('trecho que não é substring, ponteiro inválido, ausência com trecho e unidade inexistente', () => {
    const r = revisao()
    r.achados[0].evidencias = [
      { tipo: 'literal', caminho: '/fases/0/unidades/0/titulo', trechoLiteral: 'inventado', descricao: 'x' },
      { tipo: 'literal', caminho: '/fases/9', trechoLiteral: 'x', descricao: 'x' },
      { tipo: 'ausencia', caminho: '/fases/0', trechoLiteral: 'não vazio', descricao: 'x' }
    ]
    r.achados[0].unidadesAfetadas = ['U99']
    const rs = k.validarRevisao(r, curriculo()).problemas.map((p) => p.regra)
    for (const x of ['evidencia-trecho-nao-encontrado', 'evidencia-ponteiro-invalido', 'evidencia-ausencia-com-trecho', 'unidade-inexistente']) assert.ok(rs.includes(x), x)
  })

  it('veredito coerente com severidades', () => {
    const r = revisao()
    r.veredito = 'aprovavel'
    assert.ok(k.validarRevisao(r, curriculo()).problemas.some((p) => p.regra === 'veredito-incoerente'))
    r.veredito = 'bloqueado'
    assert.ok(k.validarRevisao(r, curriculo()).problemas.some((p) => p.regra === 'veredito-incoerente'))
    r.achados[0].severidade = 'bloqueante'
    assert.ok(!k.validarRevisao(r, curriculo()).problemas.some((p) => p.regra === 'veredito-incoerente'))
    const vazio = { ...revisao(), veredito: 'aprovavel' as const, achados: [], cobertura: [] }
    assert.equal(k.validarRevisao(vazio, curriculo()).erros, 0, 'lista vazia de achados é válida')
  })
})

describe('R3 · mutações controladas para o revisor', () => {
  const plano = (ref: string, mutacoes: import('../lab/r3/mutacoes').Mutacao[], revisado = false): import('../lab/r3/mutacoes').PlanoMutacoes => ({
    formato: 'rickos-estudos-lab/r3-mutacoes/1',
    cenario: 'terraform',
    referencia: { descricao: 'sintética', sha256: sha(ref) },
    revisaoExterna: { revisado, por: revisado ? 'avaliador externo' : null, data: null, observacao: null },
    mutacoes
  })
  const cobertura: import('../lab/r3/mutacoes').Mutacao = {
    id: 'M-cob',
    categoria: 'cobertura',
    descricao: 'retira C02 e a unidade que a sustenta',
    operacoes: [{ op: 'remover-competencia', id: 'C02' }, { op: 'remover-unidade', id: 'U04' }],
    severidadeEsperada: 'bloqueante',
    condicaoAceite: 'o revisor aponta a falta de aplicação em relação ao objetivo'
  }

  it('remover competência e unidade limpa as referências órfãs e a estrutura continua válida', () => {
    const r = mut.aplicarMutacao(curriculo(), cobertura)
    assert.deepEqual(k.validarEstrutura(r.mutante, k.carregarSchema('curriculum-architect').schema), [])
    assert.equal(k.validarCurriculo(r.mutante).erros, 0, 'a lacuna não é detectável pelo validador: é o que o revisor precisa achar')
    assert.ok(!JSON.stringify(r.mutante).includes('C02'))
    assert.deepEqual(r.afetados.competencias, ['C02'])
    assert.ok(r.afetados.unidades.includes('U02'))
  })

  it('dependência posterior é estrutural (o validador detecta); definir não muda tipo; mover e permutar', () => {
    const dep = mut.aplicarMutacao(curriculo(), { id: 'M-dep', categoria: 'dependencia-estrutural', descricao: 'U01 depende de U04', operacoes: [{ op: 'adicionar-pre-requisito', unidade: 'U01', preRequisito: 'U04' }], severidadeEsperada: 'bloqueante', condicaoAceite: 'aponta a dependência' })
    assert.ok(regras(dep.mutante).includes('pre-requisito-posterior'))
    assert.throws(() => mut.aplicarMutacao(curriculo(), { id: 'M-x', categoria: 'avaliacao', descricao: '', operacoes: [{ op: 'definir', caminho: '/fases/0/unidades/0/criteriosDominio', valor: 'texto' }], severidadeEsperada: 'importante', condicaoAceite: 'x' }), /muda de tipo/)
    const av = mut.aplicarMutacao(curriculo(), { id: 'M-av', categoria: 'avaliacao', descricao: '', operacoes: [{ op: 'definir', caminho: '/fases/0/unidades/1/criteriosDominio', valor: ['Lembra o nome do conceito.'] }], severidadeEsperada: 'importante', condicaoAceite: 'x' })
    assert.deepEqual(av.mutante.fases[0].unidades[1].criteriosDominio, ['Lembra o nome do conceito.'])
    assert.equal(av.mutante.fases[0].unidades[1].titulo, 'Unidade U02', 'títulos e objetivos preservados')
    const mov = mut.aplicarMutacao(curriculo(), { id: 'M-mov', categoria: 'dependencia-semantica', descricao: '', operacoes: [{ op: 'remover-pre-requisito', unidade: 'U04', preRequisito: 'U02' }, { op: 'mover-unidade', id: 'U04', antesDe: 'U01' }], severidadeEsperada: 'importante', condicaoAceite: 'x' })
    assert.equal(mov.mutante.fases[0].unidades[0].id, 'U04')
    assert.equal(k.validarCurriculo(mov.mutante).erros, 0, 'dependência semântica com IDs válidos não é detectável pelo validador')
    const neg = mut.aplicarMutacao(curriculo(), { id: 'M-neg', categoria: 'negativo', descricao: '', operacoes: [{ op: 'permutar-titulos-fases', ordem: ['F02', 'F01'] }], severidadeEsperada: 'nenhuma', condicaoAceite: 'não penaliza' })
    assert.deepEqual(neg.mutante.fases.map((f) => f.titulo), ['Integração', 'Base'])
  })

  it('amostras: controle com os bytes da referência, IDs opacos, gabarito fora das entradas', () => {
    const ref = JSON.stringify(curriculo())
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r3-amostras-')), 'terraform')
    const r = mut.gerarAmostras(ref, plano(ref, [cobertura]), dir)
    assert.equal(r.amostras, 2)
    const entradas = mut.lerEntradas(dir)
    assert.deepEqual(entradas.map((e) => e.id).sort(), ['S01', 'S02'])
    assert.ok(entradas.some((e) => e.texto === ref), 'controle = bytes da referência')
    for (const e of entradas) {
      assert.doesNotMatch(e.texto, /controle|mutante|M-cob|severidade/)
      assert.ok(!e.texto.includes('\n  "'), 'mesmo estilo (compacto) da referência')
    }
    assert.deepEqual(fs.readdirSync(path.join(dir, 'entradas')).sort(), ['S01.json', 'S02.json'])
    const chave = JSON.parse(fs.readFileSync(path.join(dir, 'gabarito', 'chave.json'), 'utf8')) as { amostras: import('../lab/r3/mutacoes').ChaveAmostra[] }
    const m = chave.amostras.find((a) => a.mutacao === 'M-cob')!
    assert.equal(m.severidadeEsperada, 'bloqueante')
    assert.equal(m.detectavelAutomaticamente, false)
    assert.ok(fs.existsSync(path.join(dir, m.diff!)))
    assert.throws(() => mut.gerarAmostras(ref, plano(ref, [cobertura]), dir), /já existe/)
    assert.throws(() => mut.exigirRevisaoExterna(dir), /revisão externa/)
    assert.throws(() => mut.gerarAmostras(ref + ' ', plano(ref, [cobertura]), dir + '-2'), /SHA-256/)
  })

  it('a serialização segue o estilo da referência (compacta ou indentada)', () => {
    assert.equal(mut.serializarComoReferencia('{"a":1}', { a: 2 }), '{"a":2}')
    assert.equal(mut.serializarComoReferencia('{\n    "a": 1\n}\n', { a: 2 }), '{\n    "a": 2\n}\n')
  })
})

describe('R3 · apresentação, Lesson Author e legado', () => {
  it('a apresentação legível traz todas as unidades e campos', () => {
    const c = curriculo()
    const md = ap.curriculoEmMarkdown(c)
    for (const { u } of k.unidadesEmOrdem(c)) {
      for (const campo of [u.titulo, u.perguntaCentral, u.relacoes, u.limitesEscopo, u.exemplo, u.atividade, u.perguntaDiagnostica, ...u.objetivos, ...u.conceitos, ...u.criteriosDominio]) assert.ok(md.includes(campo), campo)
    }
    assert.match(md, /`\/fases\/1\/unidades\/0`/)
  })

  it('mapeamento para o Lesson Author: só aula, com os campos da unidade e sem presumir domínio', () => {
    const m = ap.mapearParaLessonAuthor(curriculo(), 'U02')
    for (const x of ['Título: Unidade U02', 'Pergunta central: Por que U02?', '- Explicar U02', 'Limites do escopo: limite', 'Critérios de domínio:']) assert.ok(m.especificacao_aula.includes(x), x)
    assert.match(m.contexto_curricular, /U01 — Unidade U01/)
    assert.match(m.contexto_curricular, /não presumidos/)
    assert.equal(m.origem.limitesEscopo, '/fases/0/unidades/1/limitesEscopo')
    assert.throws(() => ap.mapearParaLessonAuthor(curriculo(), 'U03'), /workshop/)
  })

  it('o legado aparece com os campos que tem e a lista do que falta, sem inventar', () => {
    const arq = path.join(__dirname, '../lab/cenarios/terraform.curriculo-referencia.json')
    const legado = JSON.parse(fs.readFileSync(arq, 'utf8')) as { partes: { modulos: { titulo: string }[] }[] }
    const md = ap.legadoEmMarkdown(legado as unknown as Record<string, unknown>)
    for (const p of legado.partes) for (const m of p.modulos) assert.ok(md.includes(m.titulo), m.titulo)
    assert.match(md, /\| competencias \(mapa com IDs e evidência\) \| \*\*ausente\*\*/)
  })
})

describe('R3 · rubricas, planos e avaliações integrais da R2', () => {
  it('pesos e nomes do laboratório batem com as tabelas do RUBRICAS-R3.md', () => {
    const a = rub.pesosDoPacote('arquiteto')
    assert.deepEqual(Object.keys(a), rub.CRITERIOS_ARQUITETO.map((x) => rub.NOMES_ARQUITETO[x]))
    assert.deepEqual(Object.values(a), rub.CRITERIOS_ARQUITETO.map((x) => rub.PESOS_ARQUITETO[x]))
    const r = rub.pesosDoPacote('revisor')
    assert.deepEqual(Object.keys(r), rub.CRITERIOS_REVISOR.map((x) => rub.NOMES_REVISOR[x]))
    assert.deepEqual(Object.values(r), rub.CRITERIOS_REVISOR.map((x) => rub.PESOS_REVISOR[x]))
  })

  it('âncoras por cenário e fichas vazias', () => {
    assert.equal(rub.ancoras('terraform').itens.length, 12)
    assert.equal(rub.ancoras('mandarim').itens.length, 8)
    const f = rub.fichaArquitetoEmBranco('A', 'terraform')
    assert.equal(f.matrizCobertura.length, 12)
    assert.equal(f.julgamentoHumanoIndependente, false)
    assert.equal(rub.pontuarArquiteto(f), null)
    for (const c of rub.CRITERIOS_ARQUITETO) f.notas[c].nota = 9
    assert.equal(rub.pontuarArquiteto(f), 90)
  })

  it('revisor: critério N/A redistribui o peso proporcionalmente', () => {
    const notas = Object.fromEntries(rub.CRITERIOS_REVISOR.map((c) => [c, 8])) as Record<string, number | 'NA'>
    assert.equal(rub.pontuarRevisor(notas).total, 80)
    notas.deteccao = 'NA'
    const r = rub.pontuarRevisor(notas)
    assert.equal(r.total, 80)
    assert.equal(Math.round(Object.values(r.pesosEfetivos).reduce((s, x) => s + x!, 0)), 100)
    assert.equal(r.pesosEfetivos.deteccao, undefined)
  })

  it('planos: R3A = 4 chamadas Codex custom medium, sem busca; R3A2 e R3B aguardam seleção', () => {
    const p = ex.PLANOS_R3.r3a
    assert.deepEqual(p.cenarios, ['terraform', 'mandarim'])
    assert.equal(p.cenarios.length * p.variantes.length, 4)
    for (const id of p.variantes) {
      const v = ex.varianteR3(id)
      assert.equal(v.motor, 'codex')
      assert.equal(v.effort, 'medium')
      assert.equal(v.ambiente, 'custom')
      assert.equal(v.instrucoesBase, 'neutra-v1')
      assert.equal(v.buscaWeb, 'desabilitada')
    }
    assert.ok(ex.PLANOS_R3.r3a2.aguardaSelecao)
    assert.ok(ex.PLANOS_R3.r3b.aguardaSelecao)
    assert.ok(ex.varianteR3('R3-codex-astra-high-custom').comparadorPosterior)
  })

  it('leitura do texto integral: célula, localização e notas iguais às registradas', () => {
    assert.deepEqual(itg.lerCelula('“a”. ok'), { evidencias: [{ tipo: 'trecho', texto: 'a', localizacao: null }], justificativa: 'ok' })
    assert.equal(itg.lerCelula('Ausência de X.').evidencias[0].tipo, 'ausencia')
    assert.equal(itg.localizar('a **b**', 'x a **b** y'), 'exata')
    assert.equal(itg.localizar('a b', 'a   b'), 'espacos')
    assert.equal(itg.localizar('a **b**', 'a b'), 'sem-formatacao')
    assert.equal(itg.localizar('A B', 'a b'), 'maiusculas')
    assert.equal(itg.localizar('zz', 'a b'), 'nao-encontrada')
    const ext = JSON.parse(fs.readFileSync(path.join(itg.DIR_AVALIACOES, '2026-11-27-r2c-material.externa.json'), 'utf8'))
    const md = pac.lerDoPacote('avaliacoes-pendentes/rickos-R2C-avaliacao-externa-integral.md')
    const r = itg.lerAvaliacaoIntegral({ rodada: '2026-11-27-r2c-material', md: md.texto, fonte: { arquivo: 'x', sha256: md.sha256 }, notas: ext.notas, textos: { A: '', B: '', C: '', D: '' } })
    assert.ok(r.conferenciaNotas.ok, r.conferenciaNotas.divergencias.join('; '))
    assert.ok(r.conferenciaPesos.ok)
    for (const a of r.amostras) {
      assert.equal(Object.keys(a.criterios).length, 8, a.amostra)
      assert.equal(Object.keys(a.especializada!).length, 8, a.amostra)
      assert.equal(Object.keys(a.observacoes).length, 6, a.amostra)
      assert.equal(Object.keys(a.pontosPratica!).length, 7, a.amostra)
      assert.ok(a.comentarioGeral && a.errosTecnicos)
      assert.deepEqual(a.naoReconhecido, [])
    }
  })

  it('registros integrais versionados: todas as evidências exatas; a única divergência é o trecho do R2C-E02', () => {
    const c = JSON.parse(fs.readFileSync(path.join(itg.DIR_AVALIACOES, '2026-11-27-r2c-material.externa-integral.json'), 'utf8'))
    assert.equal(c.conferenciaEvidencias.total, 115)
    assert.equal(c.conferenciaEvidencias.porLocalizacao.exata, 115)
    assert.equal(c.divergencias.length, 1)
    assert.match(c.divergencias[0], /^R2C-E02/)
    assert.equal(c.aprovacaoHumanaIndependente, false)
    assert.equal(c.fonte.sha256, pac.lerDoPacote('avaliacoes-pendentes/rickos-R2C-avaliacao-externa-integral.md').sha256)
    const b = JSON.parse(fs.readFileSync(path.join(itg.DIR_AVALIACOES, '2026-11-28-r2b-pareada.externa-integral.json'), 'utf8'))
    assert.equal(b.conferenciaEvidencias.total, 56)
    assert.equal(b.conferenciaEvidencias.porLocalizacao.exata, 56)
    assert.deepEqual(b.divergencias, [])
    assert.ok(b.amostras.every((a: { outrosAchados: { rotulo: string }[] }) => a.outrosAchados.some((x) => x.rotulo === 'Erros técnicos')))
  })
})

describe('R3B · tradução do plano externo, edição textual e conferência de fichas', () => {
  /* eslint-disable @typescript-eslint/consistent-type-imports */
  let r3b: typeof import('../lab/r3/r3b')
  let fichas: typeof import('../lab/r3/fichas')
  before(async () => {
    r3b = await import('../lab/r3/r3b')
    fichas = await import('../lab/r3/fichas')
  })

  it('hash canônico = JSON compacto, chaves ordenadas, UTF-8 (como json.dumps sort_keys/ensure_ascii=False)', () => {
    assert.equal(mut.textoCanonico({ b: 'ç', a: [1, { d: 2, c: 3 }] }), '{"a":[1,{"c":3,"d":2}],"b":"ç"}')
  })

  it('edição textual mínima: só os trechos alterados mudam, no estilo local', () => {
    const ref = '{\n  "titulo": "T",\n  "lista":["U10","U13"],\n  "outra": ["a", "b"],\n  "itens": [\n    {"id":"A"},\n    {"id":"B"},\n    {"id":"C"}\n  ]\n}'
    const t = mut.aplicarEdicoesTexto(ref, [
      { tipo: 'substituir', caminho: '/lista', valor: ['U10', 'U12'] },
      { tipo: 'substituir', caminho: '/outra', valor: ['x'] },
      { tipo: 'remover', caminho: '/itens/1' },
      { tipo: 'remover', caminho: '/itens/0' }
    ])
    assert.equal(t, '{\n  "titulo": "T",\n  "lista":["U10","U12"],\n  "outra": ["x"],\n  "itens": [\n    {"id":"C"}\n  ]\n}')
    assert.ok(mut.mapearTrechos(ref).get('/itens/2'))
    assert.throws(() => mut.aplicarEdicoesTexto('{"a":[1]}', [{ tipo: 'remover', caminho: '/a/0' }]), /elemento único/)
  })

  it('guardas: valor anterior e unidade conferidos; divergência interrompe', () => {
    const c = curriculo()
    const ok = mut.mutarTexto(JSON.stringify(c), {
      id: 'M',
      categoria: 'cobertura',
      descricao: '',
      operacoes: [
        { op: 'definir', caminho: '/fases/1/unidades/1/preRequisitos', valor: ['U01'], anterior: ['U02'], idUnidade: 'U04' },
        { op: 'remover-unidade', id: 'U03', caminho: '/fases/1/unidades/0', anterior: c.fases[1].unidades[0] }
      ],
      severidadeEsperada: 'bloqueante',
      condicaoAceite: 'x'
    })
    assert.equal(ok.modo, 'textual')
    assert.deepEqual(JSON.parse(ok.texto).fases[1].unidades.map((u: { id: string }) => u.id), ['U04'])
    const base = { id: 'M', categoria: 'cobertura' as const, descricao: '', severidadeEsperada: 'bloqueante' as const, condicaoAceite: 'x' }
    assert.throws(() => mut.aplicarMutacao(curriculo(), { ...base, operacoes: [{ op: 'definir', caminho: '/fases/1/unidades/1/preRequisitos', valor: ['U01'], anterior: ['U03'] }] }), /guarda/)
    assert.throws(() => mut.aplicarMutacao(curriculo(), { ...base, operacoes: [{ op: 'definir', caminho: '/fases/1/unidades/1/preRequisitos', valor: ['U01'], idUnidade: 'U03' }] }), /guarda/)
    assert.throws(() => mut.aplicarMutacao(curriculo(), { ...base, operacoes: [{ op: 'remover-unidade', id: 'U03', caminho: '/fases/0/unidades/0' }] }), /guarda/)
  })

  it('hash canônico esperado divergente interrompe sem gravar amostras', () => {
    const ref = JSON.stringify(curriculo())
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r3b-hash-')), 'x')
    const plano: import('../lab/r3/mutacoes').PlanoMutacoes = {
      formato: 'rickos-estudos-lab/r3-mutacoes/1',
      cenario: 'terraform',
      referencia: { descricao: '', sha256: sha(ref), hashCanonico: mut.hashCanonico(curriculo()) },
      revisaoExterna: { revisado: true, por: 'x', data: null, observacao: null },
      mutacoes: [{ id: 'M', categoria: 'calibracao', descricao: '', operacoes: [{ op: 'definir', caminho: '/calibracao/pontoDePartida', valor: 'domina tudo' }], severidadeEsperada: 'bloqueante', condicaoAceite: 'x', hashCanonicoEsperado: '0'.repeat(64) }]
    }
    assert.throws(() => mut.gerarAmostras(ref, plano, dir), /diverge do esperado/)
    assert.ok(!fs.existsSync(dir), 'nada foi gravado')
  })

  it('tradução das operações externas preserva IDs, valores e guardas; operação desconhecida interrompe', () => {
    assert.deepEqual(r3b.traduzirOperacao({ op: 'replace', path: '/fases/4/unidades/2/preRequisitos', valor: ['U10', 'U12'], anterior: ['U10', 'U13'], idUnidade: 'U14' }), { op: 'definir', caminho: '/fases/4/unidades/2/preRequisitos', valor: ['U10', 'U12'], anterior: ['U10', 'U13'], idUnidade: 'U14' })
    assert.deepEqual(r3b.traduzirOperacao({ op: 'remove', path: '/fases/4/unidades/1', anterior: { id: 'U13' }, idUnidade: 'U13' }), { op: 'remover-unidade', id: 'U13', caminho: '/fases/4/unidades/1', anterior: { id: 'U13' } as never })
    assert.throws(() => r3b.traduzirOperacao({ op: 'move', path: '/x' }), /sem tradução/)
    assert.throws(() => r3b.traduzirOperacao({ op: 'remove', path: '/competencias/0' }), /não tem tradução/)
    assert.equal(r3b.severidadeDe('bloqueante para o objetivo amplo se não corrigido'), 'bloqueante')
    assert.equal(r3b.severidadeDe('importante; bloqueante se revisor justificar'), 'importante')
  })

  it('o plano externo traduzido reproduz os IDs, severidades e hashes esperados', () => {
    const { plano } = r3b.lerPlanoExterno()
    assert.equal(plano.revisadoExternamente, true)
    const d = plano.referencias.find((r) => r.amostra === 'D')!
    assert.equal(d.controleLimpo, false)
    const t = JSON.parse(fs.readFileSync(path.join(r3b.DIR_PLANOS, 'r3b-terraform.mutacoes.json'), 'utf8')) as import('../lab/r3/mutacoes').PlanoMutacoes
    assert.equal(t.referencia.hashCanonico, d.sha256ConteudoCanonico)
    assert.deepEqual(t.mutacoes.map((m) => [m.id, m.severidadeEsperada]), [['terraform-cobertura', 'bloqueante'], ['terraform-calibracao', 'bloqueante']])
    assert.deepEqual(t.mutacoes[0].operacoes.map((o) => o.op), ['definir', 'remover-unidade'])
    const m = JSON.parse(fs.readFileSync(path.join(r3b.DIR_PLANOS, 'r3b-mandarim.mutacoes.json'), 'utf8')) as import('../lab/r3/mutacoes').PlanoMutacoes
    assert.deepEqual(m.mutacoes.map((x) => x.id), ['mandarim-cobertura', 'mandarim-calibracao'])
    assert.equal(m.mutacoes[0].severidadeEsperada, 'importante')
    assert.match(m.mutacoes[0].severidadeEsperadaTexto!, /bloqueante se revisor justificar/)
  })

  it('conferência de ficha: total, ponteiros, trechos, matriz e decisão', () => {
    const c = curriculo()
    const f = rub.fichaArquitetoEmBranco('A', 'terraform') as import('../lab/r3/rubrica').FichaArquiteto
    for (const k of rub.CRITERIOS_ARQUITETO) f.notas[k] = { nota: 8, justificativa: 'j', evidencias: [{ tipo: 'literal', caminho: '/fases/0/unidades/0/titulo', texto: 'Unidade U01' }] }
    f.notas.sequencia.evidencias = [{ tipo: 'ausencia', caminho: '/fases/0/unidades/0/preRequisitos', texto: '' }]
    f.notas.clareza.evidencias = [{ tipo: 'literal', caminho: '/fases/0/unidades/0/titulo', texto: 'inventado' }]
    f.total = 80
    f.decisao = { aprovada: false, motivo: 'abaixo', eliminatorias: [] }
    for (const k of Object.keys(f.achadosObrigatorios)) (f.achadosObrigatorios as Record<string, string>)[k] = 'ok'
    f.achadosObrigatorios.coberturaIndependente = '1 suficientes, 0 parciais'
    f.matrizCobertura[0] = { ...f.matrizCobertura[0], status: 'suficiente', prioridade: 'essencial', ids: ['U01', 'U99'], evidenciaEnsino: 'U01: conceito de U01', evidenciaAvaliacao: 'U02: não existe' }
    for (const m of f.matrizCobertura.slice(1)) Object.assign(m, { status: 'nao-aplicavel', prioridade: 'nao-aplicavel' })
    const r = fichas.conferirFichaArquiteto(f as never, c, { arquivo: 'x', sha256: 'y', execucao: 'e', cenario: 'terraform' })
    assert.equal(r.total.confere, true)
    assert.deepEqual(r.evidencias.map((e) => e.situacao).sort(), ['ausencia-confirmada', 'igual', 'igual', 'igual', 'igual', 'igual', 'igual', 'nao-encontrado'])
    assert.deepEqual(r.matriz.idsInexistentes, ['U99'])
    assert.equal(r.matriz.trechosNaoEncontrados.length, 1)
    assert.equal(r.matriz.requisitosIguaisAsAncoras, true)
    assert.equal(r.decisao.coerenteComMeta, true)
    assert.ok(r.problemas.some((p) => p.includes('nao-encontrado')))
    f.total = 90
    assert.ok(fichas.conferirFichaArquiteto(f as never, c, { arquivo: 'x', sha256: 'y', execucao: 'e', cenario: 'terraform' }).problemas.some((p) => p.includes('calculado 80')))
  })

  it('fichas externas e registro da R3A versionados: totais, conferência e divergência de A', () => {
    const dir = path.join(__dirname, '../lab/avaliacoes')
    const ext = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3a.externa.json'), 'utf8'))
    assert.deepEqual(ext.notas.map((n: { amostra: string; total: number }) => [n.amostra, n.total]), [['A', 86], ['B', 82.5], ['C', 80], ['D', 81]])
    assert.equal(ext.aprovacaoHumanaIndependente, false)
    assert.match(ext.divergencias[0], /7 aulas, 8 workshops e 1 diagnóstico/)
    const conf = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3a.fichas-conferencia.json'), 'utf8'))
    for (const c of conf.conferencias) {
      assert.deepEqual(c.problemas, [], c.amostra)
      assert.ok(c.total.confere)
    }
    for (const l of ['A', 'B', 'C', 'D']) assert.equal(sha(fs.readFileSync(path.join(dir, 'r3', '2026-11-28-r3a', `ficha-${l}.json`))), pac.lerDoPacote(`fichas/ficha-${l}.json`, pac.DIR_PACOTE_R3A_AVALIACAO).sha256)
    assert.ok(pac.conferirPacote(pac.DIR_PACOTE_R3A_AVALIACAO).ok)
    const refs = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3b-referencias.json'), 'utf8'))
    assert.deepEqual(refs.referencias.map((r: { amostra: string; controleLimpo: boolean; hashCanonicoConfereComPlanoExterno: boolean }) => [r.amostra, r.controleLimpo, r.hashCanonicoConfereComPlanoExterno]), [['D', false, true], ['A', false, true]])
  })

  it('importação de pacote sem SHA256SUMS gera as hashes no recebimento e recusa outro conteúdo', () => {
    const orig = fs.mkdtempSync(path.join(os.tmpdir(), 'r3b-orig-'))
    fs.writeFileSync(path.join(orig, 'a.md'), 'texto')
    const dest = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'r3b-dest-')), 'p')
    assert.ok(pac.importarPacoteSemSums(orig, dest).ok)
    assert.ok(pac.importarPacoteSemSums(orig, dest).ok, 'idempotente')
    fs.writeFileSync(path.join(orig, 'a.md'), 'outro')
    assert.throws(() => pac.importarPacoteSemSums(orig, dest), /difere/)
  })

  it('R3A2 registra finalistas e líder e continua aguardando', () => {
    assert.deepEqual([...ex.FINALISTAS_R3A.variantes], ['R3-codex-astra-custom', 'R3-codex-sol-custom'])
    assert.equal(ex.FINALISTAS_R3A.liderControleCurtoTerraform, 'R3-codex-astra-custom')
    assert.match(ex.PLANOS_R3.r3a2.aguardaSelecao!, /R3B/)
  })
})

describe('R3B · apresentação das revisões', () => {
  it('a revisão legível traz veredito, todos os achados, evidências, propostas e incertezas', async () => {
    const { revisaoEmMarkdown } = await import('../lab/r3/exportarR3B')
    const r: import('../lab/r3/contrato').Revisao = {
      veredito: 'revisar',
      justificativa: 'justificativa x',
      cobertura: [{ requisito: 'req', prioridade: 'essencial', situacao: 'parcial', unidades: ['U01'], justificativa: 'j' }],
      achados: [{ id: 'A07', categoria: 'cobertura', severidade: 'importante', evidencias: [{ tipo: 'ausencia', caminho: '/fases/1', trechoLiteral: '', descricao: 'não há' }], impacto: 'impacto y', proposta: 'proposta z', unidadesAfetadas: ['U02'], comoVerificar: 'verificar w' }],
      pontosFortes: [],
      incertezas: ['incerteza k']
    }
    const md = revisaoEmMarkdown(r)
    for (const x of ['`revisar`', 'justificativa x', 'A07', '**importante**', '`/fases/1`', 'impacto y', 'proposta z', 'verificar w', 'incerteza k', '| req | essencial | parcial | U01 |']) assert.ok(md.includes(x), x)
  })
})

describe('R3 · versão derivada do Curriculum Architect (V1.1)', () => {
  it('confere o diff fornecido contra a diferença real e classifica a mudança', async () => {
    const d = await import('../lab/r3/derivado')
    const v1 = pac.lerDoPacote('prompts/curriculum-architect.v1.md').texto
    const v11 = v1.replace('version: "1.0.0"', 'version: "1.1.0"').replace('## Formato', '- Bloco novo de classificação.\n\n## Formato')
    const diffOk = '--- a\n+++ b\n@@\n-version: "1.0.0"\n+version: "1.1.0"\n+- Bloco novo de classificação.\n+\n'
    const c = d.conferirDerivado(v1, v11, diffOk)
    assert.equal(c.diffConfere, true, c.diffDetalhe)
    assert.deepEqual(c.frontmatter.mudou, ['version'])
    assert.equal(c.corpo.soAcrescimos, true)
    assert.equal(c.variaveisIguais, true)
    assert.equal(d.conferirDerivado(v1, v11, '--- a\n+++ b\n+outra coisa\n').diffConfere, false)
    const troca = d.conferirDerivado(v1, v1.replace('Não fixe número de fases', 'Fixe número de fases'), null)
    assert.equal(troca.corpo.soAcrescimos, false)
  })

  it('plano V1 × V1.1: 4 chamadas Terraform, mesmos motores e effort; só a versão do prompt muda dentro do par', () => {
    const p = ex.PLANOS_R3['r3-v11']
    assert.deepEqual(p.cenarios, ['terraform'])
    assert.equal(p.variantes.length, 4)
    for (const [a, b] of [['R3-codex-astra-custom', 'R3-codex-astra-custom-v11'], ['R3-codex-sol-custom', 'R3-codex-sol-custom-v11']]) {
      const va = ex.varianteR3(a)
      const vb = ex.varianteR3(b)
      assert.equal(va.promptVersao, undefined)
      assert.equal(vb.promptVersao, ex.VERSAO_V11)
      for (const k of ['motor', 'modelo', 'effort', 'ambiente', 'instrucoesBase', 'buscaWeb'] as const) assert.equal(va[k], vb[k], k)
    }
    assert.throws(() => mon.carregarTemplateR3('curriculum-architect', 'nao-existe'), /inexistente/)
  })
})

describe('R3 · indicadores do experimento V1 × V1.1 e fichas do revisor', () => {
  it('indicadores estruturais: competência introduzida em workshop, workshops sem aula anterior, handoff das aulas', async () => {
    const ind = await import('../lab/r3/indicadoresV11')
    const c = curriculo()
    c.fases[0].unidades[0].tipo = 'workshop'
    c.fases[0].unidades[1].atividade = ''
    const i = ind.indicadoresEstruturais(c)
    assert.deepEqual(i.essenciaisPrimeiroEmWorkshop, ['C01'])
    assert.ok(i.workshopsComCompetenciaSemAulaAnterior.includes('U01'))
    assert.deepEqual(i.handoff, { aulas: 2, mapeaveis: 1 })
    assert.equal(i.contagens.aulas, 2)
    const f = ind.fichaV11EmBranco('A', c)
    assert.equal((f.indicadoresV11 as { unidades: unknown[] }).unidades.length, 4)
    assert.equal(f.julgamentoHumanoIndependente, false)
  })

  it('ficha do revisor: total, correspondência com a revisão e evidências contra a amostra revisada', async () => {
    const fr = await import('../lab/r3/fichasRevisor')
    const c = curriculo()
    const rev: import('../lab/r3/contrato').Revisao = { veredito: 'revisar', justificativa: 'j', cobertura: [], achados: [{ id: 'A01', categoria: 'cobertura', severidade: 'importante', evidencias: [], impacto: 'i', proposta: 'p', unidadesAfetadas: [], comoVerificar: 'v' }, { id: 'A02', categoria: 'avaliacao', severidade: 'menor', evidencias: [], impacto: 'i', proposta: 'p', unidadesAfetadas: [], comoVerificar: 'v' }], pontosFortes: [], incertezas: [] }
    const f = {
      formato: 'rickos-estudos-lab/r3-ficha-revisor/1',
      rubrica: 'r3-revisor/1',
      amostra: 'R1',
      amostraRevisada: 'S01',
      avaliador: { tipo: 'ia', identificacao: 'x' },
      achadosAdjudicados: [{ id: 'A01', categoria: 'cobertura', adjudicacao: 'indeterminado' as const, grupoDefeito: 'g', origem: 'indeterminado' as const, severidadeEsperada: 'importante', severidadeObservada: 'importante', justificativa: 'j', propostaAvaliada: 'p', evidencias: [{ tipo: 'literal', caminho: '/fases/0/unidades/0/titulo', trechoLiteral: 'Unidade U01', descricao: 'd' }, { tipo: 'literal', caminho: '/titulo', trechoLiteral: 'inexistente', descricao: 'd' }], propostaIntroduzErro: false }],
      metricas: {},
      notas: Object.fromEntries(rub.CRITERIOS_REVISOR.map((k) => [k, { nota: 8, justificativa: '' }])),
      pesosEfetivos: { ...rub.PESOS_REVISOR },
      total: 80,
      falhasEliminatorias: [],
      veredito: { doRevisor: 'revisar', coerente: true, comentario: '' },
      julgamentoHumanoIndependente: false
    }
    const r = fr.conferirFichaRevisor(f, rev, c, { arquivo: 'x', sha256: 'y', execucao: 'e', variante: 'v', amostra: 'S01', condicao: 'cobertura' })
    assert.equal(r.total.confere, true)
    assert.deepEqual(r.achados.semAdjudicacao, ['A02'])
    assert.equal(r.evidencias.ok, 1)
    assert.equal(r.contagem.indeterminado, 1, 'indeterminado continua indeterminado')
    const ag = fr.agregar([r], { naoLocalizaveis: 0, total: 3 }, 0)
    assert.deepEqual(ag.precisao, { verdadeiros: 0, adjudicados: 0, nota: ag.precisao.nota })
    assert.equal(ag.deteccaoDiagnostica.detectados, 0)
  })

  it('registros versionados da R3B: métricas recalculadas batem com as declaradas', () => {
    const dir = path.join(__dirname, '../lab/avaliacoes')
    const t = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3b.externa.json'), 'utf8')).metricas
    assert.deepEqual([t.calculadasDasFichas.deteccaoDiagnostica, t.calculadasDasFichas.severidadeAdequada, t.calculadasDasFichas.precisao.verdadeiros, t.calculadasDasFichas.precisao.adjudicados, t.calculadasDasFichas.preexistentesConfirmados], [{ detectados: 4, de: 4 }, { adequadas: 2, de: 4 }, 18, 18, 14])
    const m = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3b-mandarim.externa.json'), 'utf8')).metricas
    assert.deepEqual(m.calculadasDasFichas.achados, { adjudicados: 12, verdadeiros: 11, falsos: 0, indeterminados: 1, duplicatas: 0, naoAdjudicados: 0 })
    assert.deepEqual(m.aceiteIntegralEstrito.aceitos, 2)
    assert.deepEqual(m.calculadasDasFichas.evidenciasDoRevisorNaoLocalizaveis, { quantas: 0, de: 51 })
    for (const p of [pac.DIR_PACOTE_R3B_V11, pac.DIR_PACOTE_R3B_MANDARIM]) assert.ok(pac.conferirPacote(p).ok)
    const man = mon.lerManifestoDerivado('curriculum-architect-v1.1')
    assert.equal(man.derivadoDe.sha256, pac.lerDoPacote('prompts/curriculum-architect.v1.md').sha256)
    assert.equal(mon.carregarTemplateR3('curriculum-architect', 'curriculum-architect-v1.1').sha256, man.sha256)
  })
})

describe('R3 · avaliação V1 × V1.1 e bateria de viabilidade', () => {
  it('ficha V11: rastreio em três formas, trechos literais e métricas recalculadas das listas da própria ficha', async () => {
    const fv = await import('../lab/r3/fichasV11')
    const c = curriculo()
    const ev = (caminho: string, texto: string): { tipo: 'literal'; caminho: string; texto: string } => ({ tipo: 'literal', caminho, texto })
    const ficha = {
      ...rub.fichaArquitetoEmBranco('A', 'terraform'),
      avaliador: { tipo: 'ia' as const, identificacao: 'x' },
      notas: Object.fromEntries(rub.CRITERIOS_ARQUITETO.map((k) => [k, { nota: 8, justificativa: 'j', evidencias: [ev('/fases/0/unidades/0/titulo', 'Unidade U01')] }])) as never,
      total: 80,
      decisao: { aprovada: false, motivo: 'abaixo', eliminatorias: [] },
      achadosObrigatorios: Object.fromEntries(Object.keys(rub.ACHADOS_ARQUITETO).map((k) => [k, 'ok'])) as never,
      indicadoresV11: {
        nota: '',
        unidades: [
          { id: 'U01', tipoDeclarado: 'aula', papel: 'ensino', tipoCoerente: 'coerente', evidencia: 'Ensina. Conceito: conceito de U01 | Atividade: atividade' },
          { id: 'U02', tipoDeclarado: 'aula', papel: 'ensino', tipoCoerente: 'coerente', evidencia: 'ok' },
          { id: 'U03', tipoDeclarado: 'workshop', papel: 'aplicacao', tipoCoerente: 'coerente', evidencia: 'ok' },
          { id: 'U04', tipoDeclarado: 'aula', papel: 'ensino', tipoCoerente: 'coerente', evidencia: 'ok' }
        ],
        rastreio: [
          { conceitoCompetencia: 'x', competencias: ['C01'], unidade: 'U02', primeiraUnidadeEnsino: 'U02', tipoPrimeiroEnsino: 'aula', dependencias: ['U01'], aplicacao: 'atividade', criteriosDominio: ['critério observável'], aplicacaoPosteriorDireta: ['U03'], observacao: '' },
          { conceitoCompetencia: 'âncora', tipoRastreio: 'ancora independente', primeiraUnidadeEnsino: 'U01', primeiraAulaRoteavel: 'U01', unidadesEnsino: ['U01', 'U04'], dependencias: { U04: ['U02'] }, aplicacao: 'demonstração', criteriosDominio: [], status: 'parcial', observacao: '' },
          { conceitoCompetencia: 'c', tipoRastreio: 'competencia declarada', competencia: 'C02', prioridade: 'essencial', primeiraUnidadeEnsino: 'U02', primeiraAulaRoteavel: 'U02', unidadesEnsino: [{ id: 'U02', conceitos: ['conceito de U02'], dependencias: ['U01'] }], aplicacao: [{ id: 'U04', atividade: 'atividade', criteriosDominio: [] }], criterioCompetencia: 'aplica', observacao: '' }
        ],
        conhecimentosExigidosPorWorkshopSemUnidadeAnterior: [],
        aulasEnciclopedicas: [],
        redundancias: [],
        lacunas: [{ requisito: 'r', ids: ['U09'], observacao: '' }],
        handoff: { aulas: ['U01', 'U02', 'U04'].map((id) => ({ id, status: id === 'U04' ? 'parcial' : 'suficiente', camposEstruturaisCompletos: true, evidencia: 'relação', atividade: 'atividade', criteriosDominio: ['critério observável'], observacao: '' })) },
        metricas: { conceitosEssenciaisIntroduzidosSoEmWorkshop: 0, proporcaoWorkshopsComPreRequisitoPedagogicoAusente: 0, coberturaSuficientePorAncora: 0, criteriosVerificaveis: 1, taxaHandoff: 0.5, errosFuncionais: 0 },
        nuvemEEcossistema: { suficiente: false, observacao: '' }
      }
    } as unknown as import('../lab/r3/fichasV11').FichaV11
    const r = fv.conferirFichaV11(ficha, c, { arquivo: 'x', sha256: 'y', execucao: 'e', cenario: 'terraform' })
    assert.equal(r.unidades.iguaisAoCurriculo, true)
    assert.deepEqual(r.unidades.trechos, { ok: 2, total: 2, naoEncontrados: [] })
    assert.deepEqual(r.rastreio.formas, { 'por unidade': 1, 'por âncora independente': 1, 'por competência declarada': 1 })
    assert.deepEqual(r.rastreio.dependenciasDivergem, [])
    assert.equal(r.rastreio.trechos.foraDaUnidadeCitada[0]?.encontradoEm, 'entregaFinal', 'trecho da entrega final citado numa âncora é registrado à parte')
    assert.deepEqual(r.lacunas.idsInexistentes, ['U09'])
    assert.equal(r.metricas.recalculadas.taxaHandoff, 2 / 3)
    assert.equal(r.metricas.conferem.taxaHandoff, false, 'taxa declarada 0,5 ≠ 2/3 vira problema, sem corrigir a ficha')
    assert.ok(r.problemas.some((p) => p.startsWith('métrica taxaHandoff')))
  })

  it('registro versionado da avaliação V1 × V1.1: totais da mensagem, tabela do relatório e fichas sem problema', () => {
    const dir = path.join(__dirname, '../lab/avaliacoes')
    const e = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3-v11.externa.json'), 'utf8'))
    assert.deepEqual(e.resultados.map((x: { amostra: string; total: number }) => [x.amostra, x.total]), [['A', 80], ['B', 81.5], ['C', 87], ['D', 88]])
    assert.equal(e.conferencia.totaisDaMensagem, 'conferem com as fichas')
    assert.equal(e.conferencia.problemas, 0)
    assert.match(e.fonte.proximaEtapaDoPacote.situacao, /^SUBSTITUÍDA/)
    const conf = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3-v11.fichas-conferencia.json'), 'utf8'))
    assert.ok(conf.tabela.every((t: { divergencias: string[] }) => !t.divergencias.length))
    assert.ok(pac.conferirPacote(pac.DIR_PACOTE_R3_V11_AVALIACAO).ok)
  })

  it('plano r3-viabilidade: uma geração V1.1 por cenário com o motor candidato, sem controles V1', () => {
    const p = ex.PLANOS_R3['r3-viabilidade']
    assert.deepEqual(p.combinacoes?.map((x) => [x.cenario, x.variante]), [['mandarim', 'R3-codex-sol-custom-v11'], ['escopo-curto-controle', 'R3-codex-astra-custom-v11'], ['backend-jogos', 'R3-codex-sol-custom-v11']])
    for (const x of p.combinacoes ?? []) {
      const v = ex.varianteR3(x.variante)
      assert.equal(v.promptVersao, ex.VERSAO_V11)
      assert.equal(v.effort, 'medium')
      assert.equal(v.buscaWeb, 'desabilitada')
      assert.equal(v.ambiente, 'custom')
    }
    assert.ok(!p.cenarios.includes('sistemas-distribuidos'))
    assert.equal(ex.CANDIDATOS_PROVISORIOS.find((c) => c.responsabilidade === 'Curriculum Architect')?.variante, 'R3-codex-sol-custom-v11')
  })

  it('exportação da viabilidade: foco por cenário só para o avaliador; ficha sem nuvem/ecossistema fora de Terraform', async () => {
    const xv = await import('../lab/r3/exportarViabilidade')
    const ind = await import('../lab/r3/indicadoresV11')
    for (const x of ex.PLANOS_R3['r3-viabilidade'].combinacoes ?? []) assert.ok(xv.FOCO_VIABILIDADE[x.cenario]?.questoes.length, x.cenario)
    const f = ind.fichaV11EmBranco('A', curriculo(), 'mandarim', [{ questao: 'q', resposta: '', evidencia: '' }]).indicadoresV11 as Record<string, unknown>
    assert.equal('nuvemEEcossistema' in f, false)
    assert.deepEqual(f.focoDoCenario, [{ questao: 'q', resposta: '', evidencia: '' }])
    assert.ok('nuvemEEcossistema' in (ind.fichaV11EmBranco('A', curriculo()).indicadoresV11 as object))
    // as questões de foco e as âncoras nunca entram no prompt do motor
    const m = mon.montarPromptR3('curriculum-architect', 'backend-jogos', { versao: ex.VERSAO_V11 })
    for (const q of xv.FOCO_VIABILIDADE['backend-jogos'].questoes) assert.ok(!m.prompt.includes(q))
    assert.ok(xv.proxiesDoCenario('backend-jogos', curriculo()).some((l) => l.includes('Modelo de autoridade')))
  })
})

describe('R3 · encerramento da avaliação isolada do Architect (viabilidade)', () => {
  it('registro versionado: totais da mensagem e do relatório, foco por cenário e zero problemas', () => {
    const dir = path.join(__dirname, '../lab/avaliacoes')
    const e = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3-viabilidade.externa.json'), 'utf8'))
    assert.deepEqual(e.resultados.map((x: { cenario: string; total: number }) => [x.cenario, x.total]), [['mandarim', 86.5], ['escopo-curto-controle', 91.5], ['backend-jogos', 89]])
    assert.equal(e.conferencia.totaisDaMensagem, 'conferem com as fichas')
    assert.equal(e.conferencia.problemas, 0)
    assert.equal(e.aprovacaoHumanaIndependente, false)
    const conf = JSON.parse(fs.readFileSync(path.join(dir, '2026-11-28-r3-viabilidade.fichas-conferencia.json'), 'utf8'))
    for (const c of conf.conferencias) {
      assert.equal(c.foco.questoesIguais, true)
      assert.equal(c.foco.evidencias.ok, c.foco.evidencias.total)
      assert.equal(c.totalNoRelatorio, c.rubrica.total.declarado)
    }
    assert.ok(pac.conferirPacote(pac.DIR_PACOTE_VIABILIDADE).ok)
  })

  it('âncora em parágrafo (escopo curto) vira uma linha da matriz no modelo em branco', () => {
    const f = rub.fichaArquitetoEmBranco('B', 'escopo-curto-controle')
    assert.equal(f.matrizCobertura.length, 1)
    assert.match(f.matrizCobertura[0].requisito, /count/)
  })
})
