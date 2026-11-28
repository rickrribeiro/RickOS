import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Curriculum Architect V1.3 e Curriculum Reviewer V1.1 (sem IA): derivados conferidos contra as bases e
 * manifestos, só acréscimos com a redação aprovada, mesmas variáveis/blocos/contratos, catálogo sem trocar
 * a produção, par V1.3 → Reviewer V1.1. Capacidade estrutural com currículos SINTÉTICOS de 40 a 200
 * unidades e motor falso: validação, identidade, revisor e correção com o currículo integral, Lesson
 * Author seletivo e nenhum truncamento silencioso.
 */
isolateDb('estudos-v2-arquiteto-v13')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
const RAIZ = path.resolve(__dirname, '../../..')
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')
const ler = (rel: string): string => fs.readFileSync(path.join(RAIZ, rel), 'utf8')
const R3 = 'server/estudos/lab/r3'
const V12 = `${R3}/pacote-masterclass-vnext/prompts/curriculum-architect.v1.2.md`
const V13D = `${R3}/derivados/curriculum-architect-v1.3`
const RV1 = `${R3}/pacote/prompts/curriculum-reviewer.v1.md`
const RV11D = `${R3}/derivados/curriculum-reviewer-v1.1`

/** Linhas acrescentadas/removidas de um diff unificado (sem cabeçalhos). */
function linhasDoDiff(diff: string): { mais: string[]; menos: string[] } {
  const l = diff.split('\n').filter((x) => !x.startsWith('+++') && !x.startsWith('---'))
  return { mais: l.filter((x) => x.startsWith('+')).map((x) => x.slice(1)), menos: l.filter((x) => x.startsWith('-')).map((x) => x.slice(1)) }
}

/** Remove de `derivado` as linhas acrescentadas (na ordem) e devolve o resto: deve ser a base. */
function semAcrescimos(derivado: string, base: string): string[] {
  const b = base.split('\n')
  const out: string[] = []
  let j = 0
  for (const linha of derivado.split('\n')) if (j < b.length && linha === b[j]) out.push(b[j++])
  return out
}

describe('Architect V1.3 e Reviewer V1.1 · prompts derivados', () => {
  it('manifestos conferem com os bytes; bases preservadas com as hashes anteriores', () => {
    for (const [dir, arq, diff] of [[V13D, 'curriculum-architect.v1.3.md', 'curriculum-architect.v1.3.diff'], [RV11D, 'curriculum-reviewer.v1.1.md', 'curriculum-reviewer.v1.1.diff']] as const) {
      const man = JSON.parse(ler(`${dir}/manifesto.json`)) as { sha256: string; derivadoDe: { arquivo: string; sha256: string }; diff: { sha256: string } }
      assert.equal(man.sha256, sha(fs.readFileSync(path.join(RAIZ, dir, arq))), arq)
      assert.equal(man.diff.sha256, sha(fs.readFileSync(path.join(RAIZ, dir, diff))), diff)
      assert.equal(man.derivadoDe.sha256, sha(fs.readFileSync(path.join(RAIZ, R3, man.derivadoDe.arquivo))), man.derivadoDe.arquivo)
    }
    assert.equal(sha(fs.readFileSync(path.join(RAIZ, V12))), 'd86fa7d646f475258db0c9701b653c3aa65ba937cfc74abb5d2df7054e1cd4eb', 'V1.2 intacta')
    assert.equal(sha(fs.readFileSync(path.join(RAIZ, RV1))), '442348d1de63c75dc57c50eb938f4438d0c313010b23ee94bbe28e41919e165c', 'Reviewer V1 intacto')
    assert.equal(sha(fs.readFileSync(path.join(RAIZ, R3, 'derivados/curriculum-architect-v1.1/curriculum-architect.v1.1.md'))), '1c5d669aeac87d14f1f1bc3303452efb9920725c1d123f35c137c4b8699d1d20', 'V1.1 intacta')
  })

  it('o diff só acrescenta (a única linha trocada é a versão do frontmatter) e reproduz a base', () => {
    for (const [base, dir, arq, de, para] of [[V12, V13D, 'curriculum-architect.v1.3', '1.2.0', '1.3.0'], [RV1, RV11D, 'curriculum-reviewer.v1.1', '1.0.0', '1.1.0']] as const) {
      const d = linhasDoDiff(ler(`${dir}/${arq}.diff`))
      assert.deepEqual(d.menos, [`version: "${de}"`], arq)
      assert.ok(d.mais.includes(`version: "${para}"`), arq)
      const derivado = ler(`${dir}/${arq}.md`)
      const baseTroca = ler(base).replace(`version: "${de}"`, `version: "${para}"`)
      assert.deepEqual(semAcrescimos(derivado, baseTroca), baseTroca.split('\n'), `${arq}: a base inteira aparece, na ordem, dentro do derivado`)
      assert.equal(derivado.split('\n').length, baseTroca.split('\n').length + d.mais.length - 1, `${arq}: nada além dos acréscimos`)
    }
  })

  it('redação aprovada presente, cada seção uma vez e na posição prevista', () => {
    const t = ler(`${V13D}/curriculum-architect.v1.3.md`)
    const ordem = ['## Percurso como experiência de ensino', '### Entrada na formação', '### Prática progressiva e integração', '### Continuidade', '## Planejamento por competências', '## Adaptação ao domínio', '### Outros domínios', '### Ecossistema e capacidade de decisão', '## Como especificar cada unidade', '### Dimensionamento pedagógico', '### Teste de separação pedagógica', '## Formato', '## Dados de entrada']
    let pos = -1
    for (const h of ordem) {
      const re = new RegExp(`^${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'gm')
      assert.equal((t.match(re) ?? []).length, 1, h)
      const p = t.search(re)
      assert.ok(p > pos, `ordem: ${h}`)
      pos = p
    }
    for (const frase of [
      'Dimensione cada unidade pela natureza e complexidade do conhecimento necessário, não pela quantidade de campos que o contrato permite preencher.',
      'Quando o estudante declarar preferência por aulas focadas, interprete isso como redução do escopo temático por unidade, preservando a profundidade de masterclass.',
      '- O estudante provavelmente precisará revisar um desses mecanismos sem revisar os demais?',
      'Busque títulos específicos, úteis como índice de consulta de um excelente livro técnico.',
      'Não reintroduza diagnóstico obrigatório.',
      'Distinguir demonstração guiada, aplicação assistida, aplicação independente, simulação e execução real.',
      'Não presumir domínio demonstrado a partir da simples posição de uma unidade no currículo.',
      'Não converter a formação em um catálogo de ferramentas nem impor stacks específicas sem justificativa.'
    ])
      assert.ok(t.includes(frase), frase)
    const r = ler(`${RV11D}/curriculum-reviewer.v1.1.md`)
    assert.ok(r.indexOf('### Viabilidade pedagógica e granularidade') > r.indexOf('7. Registre achados acionáveis'))
    assert.ok(r.indexOf('### Viabilidade pedagógica e granularidade') < r.indexOf('## Severidade e decisão'))
    for (const frase of ['A uniformidade é um sinal para investigação, não um erro automático.', 'Não exigir um número mínimo ou máximo de aulas, conceitos, critérios ou workshops.', 'Um problema sistemático de densidade não precisa ser tratado como menor apenas por não constituir erro técnico.', 'Não apresentar referências inexistentes, não inventar índices e não substituir evidência literal por paráfrase.'])
      assert.ok(r.includes(frase), frase)
  })

  it('gerado = fontes; mesmas variáveis, blocos e contratos; candidatos no catálogo sem trocar a produção', async () => {
    const ext = await import('../../../shared/prompts/estudos/v2/externos.gerado')
    const { gerarExternos } = await import('../v2/gerarExternos')
    assert.equal(gerarExternos(), ler('shared/prompts/estudos/v2/externos.gerado.ts'))
    const P = ext.PROMPTS_EXTERNOS
    assert.deepEqual(P['curriculum-architect.v1.3'].variaveis, P['curriculum-architect.v1.2'].variaveis)
    assert.deepEqual(P['curriculum-architect.v1.3'].blocos, P['curriculum-architect.v1.2'].blocos)
    assert.deepEqual(P['curriculum-reviewer.v1.1'].variaveis, P['curriculum-reviewer.v1'].variaveis)
    assert.deepEqual(P['curriculum-reviewer.v1.1'].blocos, P['curriculum-reviewer.v1'].blocos)
    assert.equal(P['curriculum-architect.v1.2'].sha256, 'd86fa7d646f475258db0c9701b653c3aa65ba937cfc74abb5d2df7054e1cd4eb')
    assert.equal(P['curriculum-reviewer.v1'].sha256, '442348d1de63c75dc57c50eb938f4438d0c313010b23ee94bbe28e41919e165c')
    const ex = await import('../v2/executor')
    const { DEFINICOES: c } = await import('../../../shared/prompts/catalogo')
    assert.equal(Object.keys(ex.VERSOES_PROMPT_V2.arquiteto)[0], '1.1', 'produção segue padrão')
    assert.equal(Object.keys(ex.VERSOES_PROMPT_V2.revisor)[0], '1.0')
    assert.equal(ex.VERSOES_PROMPT_V2.revisor['1.0'].chamada, ex.CHAMADAS_V2.revisor)
    for (const [nova, ref] of [['estudos.v2.arquitetoV13', 'estudos.v2.arquitetoV12'], ['estudos.v2.revisorV11', 'estudos.v2.revisor']] as const) {
      assert.equal(c[nova].motor, c[ref].motor, nova)
      assert.equal(c[nova].modelo.setting, c[ref].modelo.setting, `${nova}: mesmo modelo e ambiente da geração anterior`)
      assert.equal(c[nova].effort?.setting, c[ref].effort?.setting, nova)
    }
    // par aprovado: V1.3 → Reviewer V1.1; o resto segue no V1; escolha explícita prevalece
    assert.equal(ex.versaoRevisorPara('curriculum-architect.v1.3'), '1.1')
    assert.equal(ex.versaoRevisorPara('curriculum-architect.v1.2'), '1.0')
    assert.equal(ex.versaoRevisorPara(null), '1.0')
    assert.equal(ex.versaoRevisorPara('curriculum-architect.v1.3', '1.0'), '1.0')
  })

  it('mesmos dados montam V1.2 e V1.3 diferindo só nos acréscimos', async () => {
    const gw = await import('../../ia/gateway')
    const rec = await import('../v2/recortes')
    const p = perfilTerraform()
    const d = rec.dadosArquiteto(p, { competenciasDemonstradas: [], unidadesConcluidas: [], duvidasRegistradas: [], errosRegistrados: [] })
    const a = await gw.montarChamada('estudos.v2.arquitetoV12', d as never)
    const b = await gw.montarChamada('estudos.v2.arquitetoV13', d as never)
    assert.deepEqual(semAcrescimos(b.prompt, a.prompt), a.prompt.split('\n'))
    assert.ok(b.prompt.includes('"granularidade": "focada"'), 'a preferência chega igual')
    assert.ok(!b.prompt.startsWith('---'))
  })
})

// ── capacidade estrutural ─────────────────────────────────────────────────────

type Cur = import('../v2/contrato').Curriculo

/** Currículo sintético válido com N unidades (aulas, workshops a cada 7, um diagnóstico opcional). */
function sintetico(n: number, porFase = 10): Cur {
  const comps = Array.from({ length: Math.max(5, Math.ceil(n / 8)) }, (_, i) => ({ id: `C${String(i + 1).padStart(2, '0')}`, descricao: `Competência sintética ${i + 1} com texto suficiente.`, prioridade: 'essencial', evidenciaDominio: `Evidência observável ${i + 1}.` }))
  const unidades = Array.from({ length: n }, (_, i) => {
    const id = `U${String(i + 1).padStart(3, '0')}`
    const tipo = i === 3 ? 'diagnostico' : (i + 1) % 7 === 0 ? 'workshop' : 'aula'
    const k = comps[i % comps.length].id
    // número de conceitos variável, sem molde
    const nConceitos = 1 + (i % 6)
    return {
      id,
      titulo: `Mecanismo sintético ${i + 1}: um assunto específico`,
      tipo,
      prioridade: i === 3 ? 'opcional' : 'essencial',
      perguntaCentral: `Pergunta central ${i + 1}?`,
      objetivos: [`Objetivo ${i + 1}.`],
      conceitos: Array.from({ length: nConceitos }, (_, j) => `Conceito ${i + 1}.${j + 1} com explicação.`),
      relacoes: `Relações da unidade ${i + 1}.`,
      limitesEscopo: `Limites da unidade ${i + 1}; aprofundado depois.`,
      exemplo: `Exemplo ${i + 1}.`,
      atividade: `Atividade ${i + 1}.`,
      perguntaDiagnostica: `Diagnóstica ${i + 1}?`,
      criteriosDominio: [`Critério ${i + 1}.`],
      competencias: [k, ...(i >= comps.length ? [comps[(i + 1) % comps.length].id] : [])].filter((x, j, a) => a.indexOf(x) === j),
      preRequisitos: i === 0 || i === 4 ? [] : [`U${String(i === 4 ? 3 : i).padStart(3, '0')}`].filter((x) => x !== 'U004'),
      preRequisitosExternos: []
    }
  })
  const fases = []
  for (let f = 0; f * porFase < n; f++) fases.push({ id: `F${String(f + 1).padStart(2, '0')}`, titulo: `Fase ${f + 1}`, resultado: `Resultado ${f + 1}.`, unidades: unidades.slice(f * porFase, (f + 1) * porFase) })
  return {
    titulo: `Formação sintética de ${n} unidades`,
    objetivoInterpretado: 'Objetivo sintético.',
    calibracao: (JSON.parse(ler('server/estudos/__tests__/fixtures-v2/escopo-curto.curriculo.json')) as Cur).calibracao,
    competencias: comps,
    fases,
    entregaFinal: { descricao: 'Entrega sintética.', criterios: ['Critério final.'], competencias: comps.map((c) => c.id) },
    decisoesEmAberto: [],
    lacunasEVerificacoes: []
  } as unknown as Cur
}

function perfilTerraform(): import('../v2/recortes').PerfilV2 {
  return {
    idiomaExplicacao: 'pt-BR',
    tipoEstudo: 'engenharia',
    idiomaAlvo: null,
    pedidoOriginal: 'Quero aprender Terraform na AWS em profundidade.',
    objetivoFormacao: 'Operar infraestrutura com Terraform.',
    perfil: { declarado: { conhecimentoEspecifico: 'Nunca usei.', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] },
    restricoes: { declaradas: [], decisoesReservadas: [], preferencias: { granularidade: 'focada' } },
    fontes: []
  } as never
}

let fluxo: typeof import('../v2/fluxo')
let ex: typeof import('../v2/executor')
let sql: typeof import('../sql')
let proximo: Cur | null = null
const prompts: { prompt: string }[] = []
const espera = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

function responder(prompt: string): string {
  if (prompt.includes('<curriculo_proposto>')) return JSON.stringify({ veredito: 'aprovavel', justificativa: 'ok', cobertura: [], achados: [], pontosFortes: [], incertezas: [] })
  return JSON.stringify(proximo)
}

before(async () => {
  const { definirMotorDeTeste } = await import('../../ia/motores')
  definirMotorDeTeste((motor) => ({
    id: motor,
    async executar(req) {
      prompts.push({ prompt: req.prompt })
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

async function aguardarOcioso(topicId: number): Promise<void> {
  for (let i = 0; i < 1000; i++) {
    const n = await sql.read((db) => sql.one<{ n: number }>(db, "SELECT COUNT(*) AS n FROM study_v2_runs WHERE topicId = ? AND status = 'running'", [topicId])!.n)
    if (!n) return
    await espera(10)
  }
  throw new Error('execuções não terminaram')
}

describe('capacidade estrutural · currículos extensos sintéticos (motor falso, sem IA)', () => {
  it('schema e validador não limitam fases, unidades nem competências (40, 100 e 200 unidades)', async () => {
    const { validarSaidaArquiteto } = await import('../v2/validadores')
    const { identidadePrimeiraVersao } = await import('../v2/identidade')
    const ext = await import('../../../shared/prompts/estudos/v2/externos.gerado')
    const schema = ext.CONTRATOS_EXTERNOS['curriculum-architect.v1'].texto
    assert.ok(!/"max(Items|Length|Properties)"/.test(schema), 'contrato sem limites de quantidade/tamanho')
    for (const n of [40, 100, 200]) {
      const c = sintetico(n)
      const v = validarSaidaArquiteto(JSON.parse(JSON.stringify(c)))
      assert.ok(v.ok, `${n}: ${v.erros.slice(0, 3).join(' · ')}`)
      const unidades = v.curriculo!.fases.flatMap((f) => f.unidades)
      assert.equal(unidades.length, n, `${n}: nenhuma unidade descartada`)
      const mapa = identidadePrimeiraVersao(v.curriculo!)
      assert.equal(mapa.filter((e) => e.tipo === 'unidade').length, n)
    }
  })

  it('geração V1.3 de 120 unidades: materializa inteira, Reviewer V1.1 recebe os bytes integrais, aprovação, painel e exportação completos', async () => {
    proximo = sintetico(120)
    const topicId = await fluxo.criarTopico({ nome: 'sintético 120', perfil: perfilTerraform() })
    const ini = await fluxo.gerarCurriculo(topicId, { versaoPrompt: '1.3' })
    assert.equal(ini.tipo, 'execucao')
    await aguardarOcioso(topicId)
    const runs = await sql.read((db) => sql.all<{ operation: string; chamada: string; promptId: string; status: string; contextChars: number }>(db, 'SELECT operation, chamada, promptId, status, contextChars FROM study_v2_runs WHERE topicId = ? ORDER BY id', [topicId]))
    assert.deepEqual(runs.map((r) => [r.operation, r.chamada, r.promptId, r.status]), [
      ['arquiteto', 'estudos.v2.arquitetoV13', 'curriculum-architect.v1.3', 'ok'],
      ['revisor', 'estudos.v2.revisorV11', 'curriculum-reviewer.v1.1', 'ok']
    ])
    const p = (await fluxo.painel(topicId)) as import('../../../shared/estudosV2').PainelV2
    const prop = p.propostas[0]
    assert.equal(prop.conteudo.fases.flatMap((f) => f.unidades).length, 120)
    const conteudo = await sql.read((db) => sql.one<{ content: string }>(db, 'SELECT content FROM study_v2_curricula WHERE id = ?', [prop.id])!.content)
    const promptRevisor = prompts.map((x) => x.prompt).find((x) => x.includes('<curriculo_proposto>'))!
    assert.ok(promptRevisor.includes(conteudo), 'o Reviewer recebe o currículo integral, byte a byte')
    assert.ok(promptRevisor.includes('### Viabilidade pedagógica e granularidade'))
    assert.ok(runs[1].contextChars > conteudo.length)
    // nova revisão manual da mesma proposta continua no V1.1; escolha explícita do V1 é respeitada
    const r2 = await fluxo.revisar(prop.id, { forcarNova: true, versaoPrompt: '1.0' })
    assert.equal(r2.tipo, 'execucao')
    assert.equal((r2 as { run: { promptId: string } }).run.promptId, 'curriculum-reviewer.v1')
    await aguardarOcioso(topicId)
    // aprovação (aqui, no teste) projeta as 120 unidades na árvore; a exportação leva o conteúdo inteiro
    await fluxo.aprovar(topicId, prop.id, null, true)
    const pa = (await fluxo.painel(topicId)) as import('../../../shared/estudosV2').PainelV2
    assert.equal(pa.unidades.length, 120)
    const nos = await sql.read((db) => sql.one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM study_nodes WHERE topicId = ? AND v2CurriculumId IS NOT NULL', [topicId])!.n)
    assert.ok(nos >= 120, `nós projetados: ${nos}`)
    const { exportAll } = await import('../bundle')
    const exp = await exportAll()
    const dados = exp.files.filter((f) => typeof f.content === 'string' && f.content.includes('Formação sintética de 120 unidades'))
    assert.ok(dados.some((f) => (f.content as string).includes('Mecanismo sintético 120: um assunto específico')), 'exportação sem truncar a última unidade')
  })

  it('correção recebe a base integral; Lesson Author continua seletivo e declara o que omite', async () => {
    const rec = await import('../v2/recortes')
    const { identidadePrimeiraVersao } = await import('../v2/identidade')
    const c = sintetico(200)
    const bytes = JSON.stringify(c, null, 2)
    const est = { competenciasDemonstradas: [], unidadesConcluidas: [], duvidasRegistradas: [], errosRegistrados: [] }
    const corr = rec.dadosCorrecao(perfilTerraform(), est, 'cv-x', bytes, [])
    assert.equal(corr.curriculo_base, bytes)
    const rv = rec.dadosRevisor(perfilTerraform(), est, bytes)
    assert.equal(rv.curriculo_proposto, bytes)
    const mapa = identidadePrimeiraVersao(c)
    const d = rec.dadosAula(perfilTerraform(), c, 'U005', mapa, null, { numero: 1, aprovadaEm: null }, null)
    const ctx = String(d.contexto_curricular)
    assert.ok(!ctx.includes('Conceito 150.1'), 'o Lesson Author não recebe o currículo inteiro')
    assert.match(ctx, /… e mais \d+ unidades posteriores nas mesmas competências, omitidas aqui/, 'omissão declarada, nunca silenciosa')
    const ultima = rec.dadosAula(perfilTerraform(), c, 'U198', mapa, null, { numero: 1, aprovadaEm: null }, null)
    assert.ok(String(ultima.contexto_curricular).includes('198ª de 200'))
    assert.ok(String(ultima.contexto_curricular).length < 40_000, `contexto da aula proporcional: ${String(ultima.contexto_curricular).length}`)
  })
})
