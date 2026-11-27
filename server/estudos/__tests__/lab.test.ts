import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Laboratório de qualidade pedagógica (server/estudos/lab): fixtures, prompts experimentais,
 * captura do prompt de produção, ambientes, rubrica, indicadores, importação, avaliação cega e
 * relatório. Nenhuma chamada real: a captura intercepta o motor; nada é executado.
 */
isolateDb('estudos-lab')
const SAIDA = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-saida-'))
process.env.RICKOS_LAB_SAIDA = SAIDA

/* eslint-disable @typescript-eslint/consistent-type-imports */
let cen: typeof import('../lab/cenarios')
let pr: typeof import('../lab/prompts')
let exp: typeof import('../lab/experimentos')
let rub: typeof import('../lab/rubrica')
let ind: typeof import('../lab/indicadores')
let amb: typeof import('../lab/ambientes')
let av: typeof import('../lab/avaliacao')

before(async () => {
  cen = await import('../lab/cenarios')
  pr = await import('../lab/prompts')
  exp = await import('../lab/experimentos')
  rub = await import('../lab/rubrica')
  ind = await import('../lab/indicadores')
  amb = await import('../lab/ambientes')
  av = await import('../lab/avaliacao')
})

describe('laboratório: cenários', () => {
  it('os quatro cenários existem, são válidos e separam conhecimento atual, adjacente e objetivo', () => {
    assert.deepEqual(cen.listarCenarios(), ['backend-jogos', 'mandarim', 'sistemas-distribuidos', 'terraform'])
    for (const id of cen.listarCenarios()) {
      const c = cen.carregarCenario(id)
      assert.ok(c.estudante.conhecimentoAtual.length && c.estudante.conhecimentosAdjacentes.length && c.estudante.objetivoFinal, id)
      for (const k of c.estudante.conhecimentoAtual) assert.ok(!c.estudante.conhecimentosAdjacentes.includes(k), `${id}: "${k}" está como atual e adjacente`)
      const bloco = cen.blocoEstudante(c)
      assert.match(bloco, /Conhecimento atual no assunto \(declarado\)/)
      assert.match(bloco, /Conhecimentos adjacentes \(declarados\)/)
      assert.match(bloco, /Objetivo final \(declarado\)/)
    }
    assert.equal(cen.carregarCenario('mandarim').dominio, 'idioma')
  })

  it('cenário inválido é recusado com o motivo', () => {
    const c = cen.carregarCenario('terraform')
    const ruim = { ...c, estudante: { ...c.estudante, conhecimentosAdjacentes: [] }, moduloReferencia: { parte: 9, modulo: 0 } }
    const erros = cen.validarCenario(ruim)
    assert.ok(erros.some((e) => e.includes('conhecimentosAdjacentes')))
    assert.ok(erros.some((e) => e.includes('moduloReferencia')))
  })

  it('o módulo de referência do Terraform é o módulo 2 do roteiro real congelado', () => {
    const r = cen.moduloDeReferencia(cen.carregarCenario('terraform'))
    assert.equal(r.modulo.titulo, '2. Modelar serviços com identidades estáveis')
    assert.equal(r.idx, 1)
  })
})

describe('laboratório: prompts experimentais', () => {
  it('renderizam todas as operações sem variável sobrando, com os dados do estudante só dentro do bloco delimitado', () => {
    for (const id of cen.listarCenarios()) {
      const c = cen.carregarCenario(id)
      for (const op of cen.OPERACOES) {
        const m = pr.montarPromptExperimental(c, op, exp.PROMPT_EXPERIMENTAL_ATUAL, op === 'curriculo' ? 'curriculo-v0' : 'markdown-livre')
        assert.doesNotMatch(m.prompt, /\{\{\w+\}\}/, `${id}/${op}`)
        const dentro = m.prompt.match(/<dados_do_estudante>([\s\S]*?)<\/dados_do_estudante>/)
        assert.ok(dentro, `${id}/${op}: sem bloco de dados`)
        assert.ok(dentro![1].includes(c.pedido.trim()), `${id}/${op}: pedido fora do bloco`)
        const fora = m.prompt.replace(dentro![0], '')
        assert.ok(!fora.includes(c.pedido.trim()), `${id}/${op}: pedido vazou para fora do bloco`)
      }
    }
  })

  it('não fixam quantidade de módulos, aulas ou horas (âncora) e o currículo não pede aula', () => {
    for (const op of cen.OPERACOES) {
      const t = pr.carregarTemplate(exp.PROMPT_EXPERIMENTAL_ATUAL, op)
      assert.doesNotMatch(t.corpo, /\b\d+\s*(m[oó]dulos|aulas|horas|partes|semanas)\b/i, op)
    }
    const cur = pr.carregarTemplate(exp.PROMPT_EXPERIMENTAL_ATUAL, 'curriculo').corpo
    assert.match(cur, /APENAS o currículo/)
    const schema = pr.carregarContrato('curriculo-v0', 'curriculo').schema as { properties: Record<string, unknown> }
    assert.ok(!('aberturaPrimeiraAula' in schema.properties) && !('aula' in schema.properties))
  })

  it('variável usada sem declarar no frontmatter é erro', () => {
    const t = { formato: 'v0' as const, versao: 'x', operacao: 'aula' as const, meta: {}, variaveis: ['a'], descricoes: {}, blocos: [], corpo: '{{a}} {{b}}', arquivo: 'x', sha256: '' }
    assert.throws(() => pr.renderizar(t, { a: '1' }), /b/)
    assert.equal(pr.renderizar({ ...t, corpo: '{{a}}' }, { a: '1' }), '1\n')
  })
})

describe('laboratório: prompt de produção capturado', () => {
  it('aula e material saem do fluxo real, idênticos entre capturas (IDs determinísticos)', async () => {
    const { capturarPromptDeProducao } = await import('../lab/producao')
    const c = cen.carregarCenario('terraform')
    const a1 = await capturarPromptDeProducao(c, 'aula')
    const a2 = await capturarPromptDeProducao(c, 'aula')
    assert.equal(a1.chamada, 'estudos.aula')
    assert.equal(a1.entrada, a2.entrada)
    assert.ok(a1.entrada.includes('2. Modelar serviços com identidades estáveis'))
    assert.ok(a1.entrada.includes('Começar a aula deste módulo.'))
    assert.ok(a1.entrada.startsWith(a1.sistema!), 'stdin do Codex = sistema + --- + prompt')
    assert.ok(a1.schema && a1.modelo && a1.effort)
    const p1 = await capturarPromptDeProducao(c, 'pratica')
    const p2 = await capturarPromptDeProducao(c, 'pratica')
    assert.equal(p1.chamada, 'estudos.pacoteNo')
    assert.equal(p1.entrada, p2.entrada)
    const t = await capturarPromptDeProducao(c, 'tutor')
    assert.ok(t.entrada.includes(c.turnoTutor.mensagem))
    const m = await capturarPromptDeProducao(c, 'curriculo')
    assert.equal(m.chamada, 'estudos.masterclass')
    assert.ok(m.entrada.includes(c.pedido.trim()))
  })

  it('a captura não deixa o motor de teste instalado (a execução real usaria o motor certo)', async () => {
    const { criarMotor } = await import('../../ia/motores')
    assert.equal(criarMotor('codex').id, 'codex')
    assert.equal(typeof (criarMotor('codex') as { executar: unknown }).executar, 'function')
  })
})

describe('laboratório: ambientes e variantes', () => {
  it('Codex custom só usa mecanismos oficiais; native não acrescenta nada', () => {
    const a = amb.argsCodexCustom('/x/neutra.md', ['/s/a/SKILL.md'])
    assert.ok(a.includes('model_instructions_file="/x/neutra.md"'))
    assert.ok(a.includes('mcp_servers={}'))
    assert.ok(a.includes('--disable') && a.includes('shell_tool'))
    assert.ok(a.some((x) => x.startsWith('skills.config=[{path="/s/a/SKILL.md",enabled=false}]')))
    assert.ok(!a.some((x) => /sandbox|danger|bypass/i.test(x)), 'não mexe no sandbox')
  })

  it('Claude custom SUBSTITUI o system prompt (não usa --append-system-prompt) e não carrega settings', () => {
    const c = amb.argsClaude('custom', '/x/neutra.md', { type: 'object' })
    assert.deepEqual(c.slice(0, 6), ['--system-prompt-file', '/x/neutra.md', '--disable-slash-commands', '--setting-sources', '', '--no-session-persistence'])
    assert.ok(c.includes('--json-schema'))
    assert.ok(!c.includes('--append-system-prompt') && !c.includes('--bare'))
    assert.deepEqual(amb.argsClaude('native', null, null), ['--no-session-persistence'])
  })

  it('R1: as duas variantes do Codex só diferem no ambiente (mesmo modelo, effort, prompt e contrato)', () => {
    const n = exp.variante('R1-codex-native')
    const c = exp.variante('R1-codex-custom')
    for (const k of ['motor', 'modelo', 'effort', 'prompt', 'contrato'] as const) assert.equal(n[k], c[k], k)
    assert.equal(n.ambiente, 'native')
    assert.equal(c.ambiente, 'custom')
    assert.equal(c.instrucoesBase, 'neutra-v1')
  })

  it('variantes indisponíveis e combinações inválidas são recusadas com o motivo', () => {
    assert.throws(() => exp.variante('F'), /Gemini/)
    assert.throws(() => exp.variante('A', { contrato: 'markdown-livre' }), /schema-producao/)
    const d = exp.variante('C', { ambiente: 'custom' })
    assert.equal(d.instrucoesBase, 'neutra-v1')
    assert.match(d.id, /ambiente=custom/)
  })

  it('as instruções-base neutras não trazem metodologia pedagógica', () => {
    const t = pr.carregarInstrucoesBase('neutra-v1').texto
    assert.ok(t.length < 300)
    assert.doesNotMatch(t, /aula|professor|socr|pedag|aluno|estudante/i)
  })
})

describe('laboratório: rubrica', () => {
  it('pesos normalizados somam 100 em cada operação; currículo não usa profundidade; tutor não usa exercícios', () => {
    for (const op of cen.OPERACOES) {
      const p = rub.pesosNormalizados(op)
      const soma = Object.values(p).reduce((s, x) => s + x!, 0)
      assert.ok(Math.abs(soma - 100) < 1e-9, `${op}: ${soma}`)
    }
    assert.ok(!('profundidade' in rub.pesosNormalizados('curriculo')))
    assert.ok(!('pratica' in rub.pesosNormalizados('tutor')))
    assert.equal(rub.pesosNormalizados('aula').profundidade, 20)
    assert.equal(rub.pesosNormalizados('curriculo').abrangencia, 25)
  })

  it('engenharia e idioma têm descritores próprios para todo critério aplicável', () => {
    for (const d of ['engenharia', 'idioma'] as const) {
      for (const op of cen.OPERACOES) for (const k of rub.APLICAVEIS[op]) assert.ok(rub.rubricaEmTexto(d, op).includes(rub.NOMES[k]), `${d}/${op}/${k}`)
    }
    assert.notEqual(rub.rubricaEmTexto('engenharia', 'aula'), rub.rubricaEmTexto('idioma', 'aula'))
    assert.match(rub.rubricaEmTexto('idioma', 'aula'), /pinyin/)
  })

  const amostra = 'Com `count`, o índice faz parte do endereço. Com `for_each` sobre um mapa, a chave faz parte do endereço.'
  const ficha = (nota: number, extra: Partial<import('../lab/rubrica').NotaCriterio> = {}): import('../lab/rubrica').Ficha => {
    const f = rub.fichaEmBranco({ amostra: 'A', cenario: 'terraform', operacao: 'tutor', dominio: 'engenharia' })
    f.avaliador = 'teste'
    for (const k of rub.APLICAVEIS.tutor) f.criterios[k] = { nota, justificativa: 'Explica o endereçamento por índice e por chave de forma correta.', evidencias: [{ tipo: 'trecho', texto: 'o índice faz parte do endereço' }], ...extra }
    f.achados = achadosOk()
    return f
  }
  const achadosOk = (): import('../lab/rubrica').Achados => ({
    errosTecnicos: [],
    observacoes: Object.fromEntries(rub.IDS_ACHADOS.map((k) => [k, { avaliacao: 'Avaliação registrada com evidência da amostra.', evidencias: [{ tipo: 'trecho', texto: 'a chave faz parte do endereço' }] }]))
  })

  it('ficha válida pontua; notas extremas dão 0 e 100', () => {
    assert.deepEqual(rub.validarFicha(ficha(10), amostra), [])
    assert.equal(rub.pontuar(ficha(10)).total, 100)
    assert.equal(rub.pontuar(ficha(5)).total, 50)
    assert.equal(rub.pontuar(ficha(0)).total, 0)
  })

  it('evidência inventada, ausência falsa, quantidade como argumento e nota sem justificativa são recusadas', () => {
    assert.ok(rub.validarFicha(ficha(7, { evidencias: [{ tipo: 'trecho', texto: 'moved blocks evitam recriação' }] }), amostra).some((e) => e.includes('não encontrado')))
    assert.ok(rub.validarFicha(ficha(7, { evidencias: [{ tipo: 'ausencia', texto: 'for_each' }] }), amostra).some((e) => e.includes('aparece na resposta')))
    assert.ok(rub.validarFicha(ficha(9, { justificativa: 'A resposta tem 1200 palavras, então é profunda.', evidencias: [{ tipo: 'ausencia', texto: 'moved' }] }), amostra).some((e) => e.includes('quantidade')))
    assert.ok(rub.validarFicha(ficha(7, { justificativa: 'ok' }), amostra).some((e) => e.includes('justificativa')))
    assert.ok(rub.validarFicha(ficha(11), amostra).some((e) => e.includes('0 a 10')))
    const f = ficha(7)
    f.criterios.pratica = { nota: 5, justificativa: 'x'.repeat(40), evidencias: [{ tipo: 'trecho', texto: 'o índice faz parte' }] }
    assert.ok(rub.validarFicha(f, amostra).some((e) => e.includes('não se aplica')))
  })
})

describe('laboratório: indicadores', () => {
  it('detecta a contaminação REAL da auditoria no roteiro congelado do Terraform', () => {
    const c = cen.carregarCenario('terraform')
    const cont = ind.contaminacaoDoPerfil(c.curriculo, c)
    assert.ok(cont.some((x) => x.campo === 'restricoes' && /contexto autorizado/.test(x.texto)), JSON.stringify(cont))
    assert.ok(cont.some((x) => x.campo === 'restricoes' && /abertura/.test(x.texto)))
    // "Começar com leitura e alteração mínimas…" veio do texto A do prompt, não do aluno
    assert.ok(cont.some((x) => x.campo === 'preferenciasEnsino' && /leitura e altera/.test(x.texto) && /pouco apoio/.test(x.motivo)), JSON.stringify(cont))
  })

  it('não acusa contaminação quando o campo repete o que o estudante declarou', () => {
    const c = cen.carregarCenario('backend-jogos')
    assert.deepEqual(ind.contaminacaoDoPerfil({ restricoes: c.estudante.restricoesDeclaradas }, c), [])
  })

  it('conceitos do módulo, código, tabelas e micro-turno', () => {
    const c = cen.carregarCenario('terraform')
    const t = '## Endereços\n\nUse `for_each` e `count`.\n\n```hcl\nvariable "x" { type = map(object({})) }\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nO que acontece?'
    const i = ind.calcularIndicadores(t, null, c, 'aula')
    assert.equal(i.blocosCodigo, 1)
    assert.deepEqual(i.linguagensCodigo, ['hcl'])
    assert.equal(i.tabelas, 1)
    assert.equal(i.terminaComPergunta, true)
    assert.equal(i.conceitosDoModulo!.find((x) => x.conceito === 'for_each')!.citado, true)
    assert.equal(i.conceitosDoModulo!.find((x) => x.conceito === 'outputs')!.citado, false)
    assert.ok(i.aviso.includes('não são nota'))
    const m = ind.calcularIndicadores('我买了三本书 (Wǒ mǎi le sān běn shū)', null, cen.carregarCenario('mandarim'), 'aula')
    assert.equal(m.idioma!.caracteresChineses, 6)
    assert.ok(m.idioma!.silabasPinyinComTom >= 4)
  })
})

describe('laboratório: importação, avaliação cega e relatório', () => {
  it('importa um baseline externo, gera o pacote cego sem identificar a origem e relata notas humanas e do juiz separadas', async () => {
    const { importarResposta } = await import('../lab/importar')
    const { gerarRelatorio } = await import('../lab/relatorio')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-import-'))
    const texto = '# Endereços no Terraform\n\nCom `count`, o índice faz parte do endereço. Com `for_each` sobre um mapa, a chave faz parte do endereço. Isto foi gerado pelo ChatGPT.'
    fs.writeFileSync(path.join(dir, 'a.md'), texto)
    fs.writeFileSync(path.join(dir, 'b.md'), '# Outra\n\nUma resposta curta do Claude sobre for_each, sem detalhes.')
    const a = importarResposta({ rodada: 'teste', cenario: 'terraform', operacao: 'aula', arquivo: path.join(dir, 'a.md'), fonte: 'ChatGPT', modelo: 'desconhecido' })
    importarResposta({ rodada: 'teste', cenario: 'terraform', operacao: 'aula', arquivo: path.join(dir, 'b.md'), fonte: 'Outro', modelo: 'x' })
    assert.equal(a.reg.status, 'importada')
    assert.equal(a.reg.metricas.duracaoMs, null)
    assert.equal(a.reg.efetivo.modeloFonte, 'informado pelo usuário na importação')

    const r = av.gerarPacoteCego('teste', 'semente')
    assert.equal(r.amostras, 2)
    const g = path.join(SAIDA, 'rodadas', 'teste', 'cego', 'terraform__aula')
    const amostras = fs.readdirSync(g).filter((f) => f.startsWith('amostra-'))
    for (const f of amostras) {
      const s = fs.readFileSync(path.join(g, f), 'utf8')
      assert.doesNotMatch(s, /chatgpt|claude|importada de/i, 'origem vazou para a amostra cega')
    }
    // preencher a ficha humana de A e uma "do juiz" para B
    const chave = JSON.parse(fs.readFileSync(path.join(SAIDA, 'rodadas', 'teste', 'cego', 'chave.json'), 'utf8')) as import('../lab/avaliacao').Chave
    const letraA = Object.entries(chave.grupos['terraform__aula']).find(([, x]) => x.execucao === a.reg.id)![0]
    const textoA = fs.readFileSync(path.join(g, `amostra-${letraA}.md`), 'utf8')
    const f = rub.fichaEmBranco({ amostra: letraA, cenario: 'terraform', operacao: 'aula', dominio: 'engenharia' })
    f.avaliador = 'eu'
    for (const k of rub.APLICAVEIS.aula) f.criterios[k] = { nota: 6, justificativa: 'Explica corretamente a diferença de endereçamento.', evidencias: [{ tipo: 'trecho', texto: 'a chave faz parte do endereço' }] }
    f.achados = { errosTecnicos: [], observacoes: Object.fromEntries(rub.IDS_ACHADOS.map((k) => [k, { avaliacao: 'Avaliação registrada com evidência da amostra.', evidencias: [{ tipo: 'trecho', texto: 'a chave faz parte do endereço' }] }])) }
    fs.writeFileSync(path.join(g, `ficha-${letraA}.json`), JSON.stringify(f))
    assert.ok(textoA.includes('a chave faz parte do endereço'))
    fs.mkdirSync(path.join(g, 'juiz'), { recursive: true })
    fs.writeFileSync(path.join(g, 'juiz', `ficha-${letraA}.json`), JSON.stringify({ ...f, tipo: 'modelo', avaliador: 'modelo-x' }))

    // regerar o pacote não apaga a ficha preenchida
    av.gerarPacoteCego('teste')
    assert.equal(JSON.parse(fs.readFileSync(path.join(g, `ficha-${letraA}.json`), 'utf8')).avaliador, 'eu')

    const fichas = av.lerFichas('teste')
    assert.equal(fichas.find((x) => x.letra === letraA && x.ficha.tipo === 'humano')!.total, 60)
    const oculto = gerarRelatorio('teste')
    assert.ok(oculto.includes('modelo (sugestão)'))
    assert.ok(!oculto.includes('Importada: ChatGPT'), 'sem --revelar, a variante fica oculta')
    const revelado = gerarRelatorio('teste', { revelar: true })
    assert.ok(revelado.includes('Importada: ChatGPT'))
  })

  it('indicadores de uma resposta JSON sem `resposta` usam o Markdown legível (sem escapes)', async () => {
    const { respostaLegivel, textoPrincipal } = await import('../lab/leitura')
    const bruta = JSON.stringify({ explicacao: { conteudo: '## Título\n\n```hcl\nx = 1\n```', vazio: null } })
    const { json } = respostaLegivel(bruta)
    const i = ind.calcularIndicadores(textoPrincipal(bruta, json), json, cen.carregarCenario('terraform'), 'pratica')
    assert.equal(i.blocosCodigo, 1)
    assert.ok(i.titulos >= 1)
  })

  it('mascarar remove nomes de motores e o cabeçalho com a variante; embaralhar é determinístico', () => {
    assert.equal(av.mascarar('<!-- terraform · aula · variante R1-codex-native -->\n\nO Codex e o Claude Code usam gpt-6.2-sol.'), 'O [oculto] e o [oculto] usam [oculto].')
    assert.deepEqual(av.embaralhar([1, 2, 3, 4, 5], 's'), av.embaralhar([1, 2, 3, 4, 5], 's'))
  })

  it('redige caminhos pessoais e credenciais antes de gravar', async () => {
    const { redigir } = await import('../lab/registro')
    const s = redigir(`${os.homedir()}/x Bearer abcdefghijklmnopqrstuvwxyz sk-abcdefghijklmnopqrstuvwx`)
    assert.ok(s.startsWith('~/x'))
    assert.ok(!s.includes('abcdefghijklmnopqrstuvwxyz'))
  })

  it('corta as regras de comando aprovadas que o Codex injeta (texto cru e JSON)', async () => {
    const { redigir } = await import('../lab/registro')
    const secao = '<permissions instructions>\nx\n## Approved command prefixes\nThe following prefix rules have already been approved: - ["open"]\n- ["git", "fetch", "https://github.com/fulano/outro-projeto.git"]\n- ["cp", "~/Projects/OUTRO/pr.md"]\n</permissions instructions>'
    const json = JSON.stringify([{ content: [{ text: secao }] }], null, 2)
    for (const s of [secao, json, JSON.stringify({ t: '## Approved command prefixes\n- ["x", "outro-projeto"]\n[Some commands were truncated]' })]) {
      const r = redigir(s)
      assert.ok(!r.includes('outro-projeto') && !r.includes('OUTRO'), r)
      assert.ok(r.includes('[omitido: regras de aprovação de comandos do usuário]'))
    }
    assert.doesNotThrow(() => JSON.parse(redigir(json)))
    assert.ok(redigir(secao).endsWith('</permissions instructions>'))
  })
})

describe('laboratório R2: prompts V1 externos', () => {
  it('os arquivos preservados batem com o SHA-256 do manifesto e o frontmatter declara exatamente as variáveis usadas', () => {
    const man = pr.lerManifesto('v1-externo')!
    for (const op of ['aula', 'pratica'] as const) {
      const ent = man.operacoes[op]!
      const bruto = fs.readFileSync(path.join(pr.DIR_PROMPTS, 'v1-externo', ent.arquivo))
      assert.equal(pr.sha256(bruto), ent.sha256, `${ent.arquivo} foi alterado`)
      const t = pr.carregarTemplate('v1-externo', op)
      assert.equal(t.formato, 'v1')
      assert.equal(t.meta.output, 'markdown')
      assert.ok(t.variaveis.every((v) => t.descricoes[v].length > 10))
      assert.ok(t.blocos.includes('perfil_estudante') && t.blocos.includes('fontes_disponiveis'))
    }
    assert.ok(pr.carregarTemplate('v1-externo', 'pratica').variaveis.includes('aula_referencia'))
    assert.throws(() => pr.carregarTemplate('v1-externo', 'tutor'), /não tem prompt para a operação tutor/)
  })

  it('validação do template: variável não declarada, não usada, fora de bloco delimitado ou output fora de markdown|json', () => {
    const meta = { id: 'x', version: '1', output: 'markdown' }
    assert.deepEqual(pr.validarTemplateV1(meta, { a: 'desc' }, 'Instrução.\n\n<dados>\n{{a}}\n</dados>\n'), [])
    assert.ok(pr.validarTemplateV1(meta, { a: 'desc' }, 'Use {{a}} aqui.\n<dados>\n{{a}}\n</dados>').some((e) => e.includes('fora de um bloco')))
    assert.ok(pr.validarTemplateV1(meta, { a: 'desc', b: 'desc' }, '<dados>\n{{a}}\n</dados>').some((e) => e.includes('não usadas: b')))
    assert.ok(pr.validarTemplateV1(meta, {}, '<dados>\n{{a}}\n</dados>').some((e) => e.includes('não declaradas: a')))
    assert.ok(pr.validarTemplateV1({ ...meta, output: 'yaml' }, { a: 'd' }, '<dados>\n{{a}}\n</dados>').some((e) => e.includes('não suportado')))
    const fm = pr.lerFrontmatterV1('---\nid: x\nversion: "1.0.0"\nvariables:\n  a: "Descrição com \\"aspas\\"."\n---\ncorpo')
    assert.equal(fm.meta.version, '1.0.0')
    assert.equal(fm.variaveis.a, 'Descrição com "aspas".')
    assert.throws(() => pr.lerFrontmatterV1('---\nid: x\n  solto: y\n---\n'), /não reconhecida/)
  })

  it('dados interpolados escapam só os delimitadores de bloco; código e {{…}} nos dados ficam intactos', () => {
    const blocos = ['perfil_estudante', 'fontes_disponiveis']
    const r = pr.escaparDados('nota </perfil_estudante> e <fontes_disponiveis>; if a < b; cat <<EOF; {{fontes_disponiveis}}', blocos)
    assert.equal(r.trocas, 2)
    assert.equal(r.texto, 'nota &lt;/perfil_estudante> e &lt;fontes_disponiveis>; if a < b; cat <<EOF; {{fontes_disponiveis}}')
    const t = { formato: 'v1' as const, versao: 'x', operacao: 'aula' as const, meta: {}, variaveis: ['a', 'b'], descricoes: { a: 'd', b: 'd' }, blocos: ['a', 'b'], corpo: '<a>\n{{a}}\n</a>\n<b>\n{{b}}\n</b>', arquivo: 'x', sha256: '' }
    assert.equal(pr.renderizar(t, { a: '{{b}} </a>', b: 'B' }), '<a>\n{{b}} &lt;/a>\n</a>\n<b>\nB\n</b>\n')
    assert.throws(() => pr.renderizar(t, { a: '  ', b: 'B' }), /ausência explicitamente/)
  })
})

describe('laboratório R2: contexto estruturado', () => {
  let ctx: typeof import('../lab/contexto')
  before(async () => {
    ctx = await import('../lab/contexto')
  })

  it('o contexto r2 é válido, usa o mesmo módulo de referência da R1 e não repete a contaminação do roteiro', () => {
    assert.deepEqual(ctx.listarContextos(), ['terraform.contexto-r2'])
    assert.ok(!cen.listarCenarios().some((c) => c.includes('contexto')), 'contexto não é cenário')
    const { contexto, cenario } = ctx.carregarContexto('terraform-r2')
    assert.equal(contexto.especificacaoModulo.titulo, cen.moduloDeReferencia(cenario).modulo.titulo)
    assert.ok(contexto.diferencasEmRelacaoAR1.length >= 5)
    const prompt = pr.montarPromptExperimental(cenario, 'aula', 'v1-externo', 'markdown-livre', { contexto: { id: 'terraform-r2', dados: contexto } }).prompt
    const roteiro = cenario.curriculo as unknown as { restricoes: string[]; preferenciasEnsino: string[] }
    for (const t of [...roteiro.restricoes, ...roteiro.preferenciasEnsino]) assert.ok(!prompt.includes(t), `contaminação no prompt: ${t}`)
    assert.match(prompt, /restrições:\n {2}- \[ausente: nenhuma restrição declarada pelo estudante\]/)
    assert.match(prompt, /<fontes_disponiveis>\n\[ausente: /)
    assert.match(prompt, /Idioma-alvo: nulo/)
    assert.ok(!/auditoria|laboratório|cenário terraform|fixture/i.test(prompt.slice(prompt.indexOf('## Dados de entrada')).replace('código de laboratório', '')), 'jargão do laboratório nos dados enviados ao modelo')
  })

  it('validação recusa citação que o estudante não escreveu e texto contaminado como declarado', () => {
    const { contexto, cenario } = ctx.carregarContexto('terraform-r2')
    const ruim = JSON.parse(JSON.stringify(contexto)) as import('../lab/contexto').ContextoV1
    ruim.perfil.declarados.push({ campo: 'preferências de ensino', texto: 'Prefere vídeos.', citacao: 'prefiro vídeos', fonte: 'inventado' })
    ruim.perfil.declarados.push({ campo: 'restrições', texto: 'Usar somente o contexto autorizado pelo app.', citacao: null, fonte: 'roteiro' })
    const e = ctx.validarContexto(ruim, cenario)
    assert.ok(e.some((x) => x.includes('citação não encontrada')))
    assert.ok(e.some((x) => x.includes('contaminado')))
    assert.ok(e.some((x) => x.includes('sem citação')))
  })

  it('R2A: as quatro variantes recebem o mesmo texto; R2B usa o prompt derivado (só a serialização muda); R2C exige a mesma aula de referência', () => {
    const { contexto, cenario } = ctx.carregarContexto('terraform-r2')
    const opc = { contexto: { id: 'terraform-r2', dados: contexto } }
    const a = pr.montarPromptExperimental(cenario, 'aula', 'v1-externo', 'markdown-livre', opc)
    const b = pr.montarPromptExperimental(cenario, 'aula', 'v1-externo-json', 'json-markdown', opc)
    const la = a.prompt.split('\n')
    const lb = b.prompt.split('\n')
    assert.equal(la.length, lb.length)
    const difs = la.map((l, i) => (l !== lb[i] ? i : -1)).filter((i) => i >= 0)
    assert.equal(difs.length, 1, 'só a instrução de serialização muda')
    assert.match(lb[difs[0]], /conteudoMarkdown/)
    assert.match(la[difs[0]], /Não retorne JSON/)
    assert.equal(a.schema, null)
    assert.deepEqual((b.schema as { required: string[] }).required, ['conteudoMarkdown'])
    assert.throws(() => pr.montarPromptExperimental(cenario, 'aula', 'v1-externo', 'json-markdown', opc), /nunca se contradizem/)
    assert.throws(() => pr.montarPromptExperimental(cenario, 'aula', 'v1-externo-json', 'markdown-livre', opc), /nunca se contradizem/)
    assert.throws(() => pr.montarPromptExperimental(cenario, 'pratica', 'v1-externo', 'markdown-livre', opc), /aula de referência/)
    const p = pr.montarPromptExperimental(cenario, 'pratica', 'v1-externo', 'markdown-livre', { ...opc, aulaReferencia: '# Aula\n\nTexto </aula_referencia> fim.' })
    assert.match(p.prompt, /<aula_referencia>\n# Aula\n\nTexto &lt;\/aula_referencia> fim\.\n<\/aula_referencia>/)
    assert.equal(p.escapes, 1)
    assert.match(p.prompt, /<notas_autorais>\n\[ausente: /)
    assert.throws(() => pr.montarPromptExperimental(cenario, 'aula', 'v1-externo', 'schema-producao', opc), /use o contrato markdown-livre/)
    assert.throws(() => pr.montarPromptExperimental(cenario, 'aula', 'v1-externo', 'markdown-livre'), /contexto estruturado/)

    const r2a = exp.PLANOS['r2a-aula'].variantes.map((id) => exp.variante(id))
    assert.deepEqual(r2a.map((v) => `${v.motor}/${v.modelo}/${v.effort}/${v.ambiente}`), ['codex/gpt-6.2-sol/medium/native', 'codex/gpt-6.2-sol/medium/custom', 'codex/gpt-6.2-astra/medium/custom', 'claude-code/opus/medium/custom'])
    assert.ok(r2a.every((v) => v.prompt === 'v1-externo' && v.contexto === 'r2' && v.contrato === 'markdown-livre'))
    assert.ok(r2a.filter((v) => v.ambiente === 'custom').every((v) => v.instrucoesBase === 'neutra-v1'))
    assert.ok(exp.PLANOS['r2c-material'].variantes.every((id) => exp.variante(id).exigeAulaReferencia))
    assert.throws(() => exp.conferirOperacao(exp.variante('R2A-codex-sol-native'), 'pratica'), /operação aula/)
    assert.ok(exp.INDISPONIVEIS['R2A-G-chatgpt'].indisponivel.includes('importar'))
    // busca na web: R2A como executada (padrão do CLI); R2B/R2C e a repetição do sol custom, desabilitada
    assert.ok(r2a.every((v) => v.buscaWeb === 'padrao'))
    for (const pl of ['r2b-contrato', 'r2c-material']) assert.ok(exp.PLANOS[pl].variantes.every((id) => exp.variante(id).buscaWeb === 'desabilitada'), pl)
    assert.ok(exp.PLANOS['r2b-contrato'].variantes.every((id) => exp.variante(id).prompt === 'v1-externo-json'))
    const sem = exp.variante('R2A-codex-sol-custom-sem-busca')
    const com = exp.variante('R2A-codex-sol-custom')
    assert.deepEqual({ ...sem, id: '', rotulo: '', investiga: '', buscaWeb: '' }, { ...com, id: '', rotulo: '', investiga: '', buscaWeb: '' }, 'só a busca muda')
    assert.equal(sem.buscaWeb, 'desabilitada')
  })

  it('prompt derivado da R2B: origem preservada, diff e hashes registrados no manifesto', () => {
    const man = pr.lerManifesto('v1-externo-json')!
    const ent = man.operacoes.aula!
    assert.equal(ent.derivadoDe!.sha256, pr.lerManifesto('v1-externo')!.operacoes.aula!.sha256)
    const dir = path.join(pr.DIR_PROMPTS, 'v1-externo-json')
    assert.equal(pr.sha256(fs.readFileSync(path.join(dir, ent.arquivo))), ent.sha256)
    const diff = fs.readFileSync(path.join(dir, ent.diff!.arquivo), 'utf8')
    assert.equal(pr.sha256(diff), ent.diff!.sha256)
    const linhas = diff.split('\n').filter((l) => /^[-+](?![-+])/.test(l))
    assert.deepEqual(linhas.filter((l) => !/^[-+](version|output):/.test(l)).length, 2, 'no corpo, só a linha de serialização muda')
    assert.equal(pr.carregarTemplate('v1-externo-json', 'aula').meta.output, 'json')
    assert.throws(() => pr.carregarTemplate('v1-externo-json', 'pratica'), /não tem prompt/)
  })

  it('busca na web: o Codex recebe o desligamento oficial por execução; as buscas são contadas nos eventos', async () => {
    const { contarBuscasWeb } = await import('../lab/leitura')
    const ev = [
      JSON.stringify({ type: 'item.started', item: { type: 'web_search' } }),
      JSON.stringify({ type: 'item.completed', item: { type: 'web_search', query: 'x' } }),
      JSON.stringify({ type: 'item.completed', item: { type: 'agent_message' } }),
      'não-json web_search'
    ].join('\n')
    assert.equal(contarBuscasWeb(ev), 1)
    const src = fs.readFileSync(path.join(cen.DIR_LAB, 'executar.ts'), 'utf8')
    assert.match(src, /'-c', 'web_search="disabled"'/)
    assert.ok(!/config\.toml'?\s*,\s*['"]w/.test(src), 'nada grava no config.toml')
  })

  it('execução concluída não é sobrescrita sem --sobrescrever', async () => {
    const { exigirNaoSobrescrever } = await import('../lab/executar')
    const d = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-sobre-'))
    assert.doesNotThrow(() => exigirNaoSobrescrever(d))
    fs.writeFileSync(path.join(d, 'execucao.json'), JSON.stringify({ status: 'ok' }))
    assert.throws(() => exigirNaoSobrescrever(d), /--sobrescrever/)
    assert.doesNotThrow(() => exigirNaoSobrescrever(d, true))
    fs.writeFileSync(path.join(d, 'execucao.json'), JSON.stringify({ status: 'seco' }))
    assert.doesNotThrow(() => exigirNaoSobrescrever(d))
  })

  it('resposta no contrato JSON mínimo vira o próprio Markdown', async () => {
    const { respostaLegivel, textoPrincipal } = await import('../lab/leitura')
    const bruta = JSON.stringify({ conteudoMarkdown: '# Aula\n\nTexto.' })
    assert.equal(respostaLegivel(bruta).markdown, '# Aula\n\nTexto.\n')
    assert.equal(textoPrincipal(bruta, JSON.parse(bruta)), '# Aula\n\nTexto.')
  })
})

describe('laboratório R2: achados e condição eliminatória', () => {
  const amostra = 'keys() ordena lexicalmente. Com auth a lista fica [auth, api, cron, worker]. A chave faz parte do endereço.'
  const base = (): import('../lab/rubrica').Ficha => {
    const f = rub.fichaEmBranco({ amostra: 'A', cenario: 'terraform', operacao: 'pratica', dominio: 'engenharia' })
    f.avaliador = 'eu'
    for (const k of rub.APLICAVEIS.pratica) f.criterios[k] = { nota: 9, justificativa: 'Explica a ordenação e o endereço com exemplos.', evidencias: [{ tipo: 'trecho', texto: 'A chave faz parte do endereço' }] }
    f.achados = { errosTecnicos: [], observacoes: Object.fromEntries(rub.IDS_ACHADOS.map((k) => [k, { avaliacao: 'Avaliação registrada com evidência da amostra.', evidencias: [{ tipo: 'trecho', texto: 'A chave faz parte do endereço' }] }])) }
    return f
  }

  it('ficha nova (ficha/2) exige os achados; ficha antiga (ficha/1) continua válida sem eles', () => {
    const f = base()
    assert.equal(f.formato, 'rickos-estudos-lab/ficha/2')
    assert.deepEqual(rub.validarFicha(f, amostra), [])
    const sem = { ...base(), achados: undefined }
    assert.ok(rub.validarFicha(sem, amostra).some((e) => e.includes('achados ausentes')))
    assert.deepEqual(rub.validarFicha({ ...sem, formato: 'rickos-estudos-lab/ficha/1' }, amostra), [])
    const vaga = base()
    vaga.achados!.observacoes.usoAdjacentes = { avaliacao: 'ok', evidencias: [] }
    assert.ok(rub.validarFicha(vaga, amostra).some((e) => e.startsWith('usoAdjacentes')))
  })

  it('erro técnico material reprova a amostra mesmo com nota alta; trecho e confirmação são obrigatórios', () => {
    const f = base()
    f.achados!.errosTecnicos.push({ descricao: 'Ordem lexical errada no gabarito.', trecho: 'Com auth a lista fica [auth, api, cron, worker]', correcao: '[api, auth, cron, worker]', verificacao: 'ordenação determinística', material: true })
    assert.deepEqual(rub.validarFicha(f, amostra), [])
    assert.equal(rub.pontuar(f).total, 90)
    assert.equal(rub.eliminada(f.achados), true)
    const inventado = base()
    inventado.achados!.errosTecnicos.push({ descricao: 'Erro que não está na resposta.', trecho: 'count é sempre melhor', correcao: 'x', verificacao: '', material: true })
    const e = rub.validarFicha(inventado, amostra)
    assert.ok(e.some((x) => x.includes('trecho literal não encontrado')))
    assert.ok(e.some((x) => x.includes('como o erro foi confirmado')))
    const naoMaterial = base()
    naoMaterial.achados!.errosTecnicos.push({ descricao: 'Detalhe de forma sem impacto.', trecho: 'keys() ordena lexicalmente', correcao: 'x', verificacao: 'especificação', material: false })
    assert.equal(rub.eliminada(naoMaterial.achados), false)
    assert.match(rub.rubricaEmTexto('engenharia', 'pratica'), /eliminatório/)
  })

  it('avaliação externa da R1 registra as notas e o erro material do material do Claude custom', async () => {
    const { lerAvaliacaoExterna } = await import('../lab/relatorio')
    const ext = lerAvaliacaoExterna('2026-11-27-r1-ambiente')!
    assert.equal(ext.notas.length, 6)
    const mats = ext.errosTecnicos.filter((e) => e.material)
    assert.deepEqual(mats.map((e) => e.execucao), ['terraform__pratica__r1-claude-custom'])
    assert.ok(mats[0].trecho.includes('[auth, api, cron, worker]'))
    assert.deepEqual(['api', 'cron', 'worker', 'auth'].sort(), ['api', 'auth', 'cron', 'worker'])
    assert.ok(ext.errosTecnicos.every((e) => e.verificacao.length > 20))
    // onde as notas por critério foram informadas, o total é a soma ponderada (correção 71,5 → 70,5)
    const comCriterios = ext.notas.filter((n) => (n as { criterios?: unknown }).criterios)
    assert.ok(comCriterios.length >= 1)
    for (const n of comCriterios) {
      const f = rub.fichaEmBranco({ amostra: 'X', cenario: 'terraform', operacao: n.execucao.split('__')[1] as 'aula', dominio: 'engenharia' })
      for (const [k, v] of Object.entries((n as unknown as { criterios: Record<string, number> }).criterios)) f.criterios[k as 'precisao'] = { nota: v, justificativa: '', evidencias: [] }
      assert.equal(rub.pontuar(f).total, n.total, n.execucao)
    }
    assert.equal(ext.notas.find((n) => n.execucao === 'terraform__aula__r1-claude-custom')!.total, 70.5)
  })
})

describe('laboratório R2: verificação isolada de exemplos Terraform', () => {
  let vf: typeof import('../lab/verificacao')
  before(async () => {
    vf = await import('../lab/verificacao')
  })

  it('análise estática recusa o que executa comandos, acessa rede ou depende de provider externo', () => {
    assert.deepEqual(vf.analisarHcl('resource "terraform_data" "x" {\n  input = "a"\n}\noutput "o" { value = 1 }\n'), [])
    assert.ok(vf.analisarHcl('resource "terraform_data" "x" {\n  provisioner "local-exec" { command = "rm -rf ~" }\n}').length >= 2)
    assert.ok(vf.analisarHcl('data "external" "x" { program = ["sh"] }').length)
    assert.ok(vf.analisarHcl('resource "aws_s3_bucket" "b" {}').some((m) => m.includes('provider externo')))
    assert.ok(vf.analisarHcl('terraform {\n  required_providers {\n    aws = {}\n  }\n}').length)
    assert.ok(vf.analisarHcl('module "m" { source = "git::https://example.com/x" }').length)
    assert.ok(vf.analisarHcl('locals { a = file("/etc/passwd") }').length)
    assert.match(vf.perfilSandbox('/tmp/caso'), /\(deny network\*\)/)
    assert.match(vf.perfilSandbox('/tmp/caso'), /\(deny file-write\*\)\n\(allow file-write\* \(subpath "\/tmp\/caso"\)/)
  })

  it('os casos da R1 passam na análise estática; execução seca registra o plano sem executar nada', async () => {
    for (const n of ['r1-ordem-lexical-keys', 'r1-moved-uma-linha']) {
      const c = vf.carregarCaso(n)
      assert.deepEqual(vf.validarCaso(c), [], n)
      const r = await vf.verificarCaso('teste-verificacao', c, { seco: true })
      assert.equal(r.status, 'seco')
      const reg = JSON.parse(fs.readFileSync(path.join(r.pasta, 'registro.json'), 'utf8')) as { status: string; plano: { comandos: string[] }[] }
      assert.equal(reg.status, 'seco')
      assert.equal(reg.plano[0].comandos[0], 'init')
    }
    const ruim = { ...vf.carregarCaso('r1-moved-uma-linha'), nome: 'ruim' }
    ruim.passos = [{ titulo: 'x', arquivos: { 'main.tf': 'resource "terraform_data" "x" {\n  provisioner "local-exec" { command = "id" }\n}' }, comandos: ['apply'] }]
    const r = await vf.verificarCaso('teste-verificacao', ruim, { terraform: '/inexistente' })
    assert.equal(r.status, 'recusado')
  })
})

describe('laboratório R2: exportação para avaliação externa', () => {
  it('junta pedido, respostas e rubrica com achados, sem o contexto injetado pelos motores', async () => {
    const { importarResposta } = await import('../lab/importar')
    const { exportarParaAvaliacao } = await import('../lab/exportar')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-exp-'))
    fs.writeFileSync(path.join(dir, 'a.md'), '# Aula A\n\nCom `for_each`, a chave faz parte do endereço.')
    fs.writeFileSync(path.join(dir, 'p.md'), 'PROMPT IGUAL')
    importarResposta({ rodada: 'teste-exportar', cenario: 'terraform', operacao: 'aula', arquivo: path.join(dir, 'a.md'), fonte: 'ChatGPT', modelo: 'x', prompt: path.join(dir, 'p.md') })
    const r = exportarParaAvaliacao('teste-exportar', 'aula')
    const md = fs.readFileSync(r.arquivo, 'utf8')
    assert.equal(r.respostas, 1)
    assert.match(md, /Prompt enviado \(idêntico/)
    assert.match(md, /a chave faz parte do endereço/)
    assert.match(md, /eliminatório/)
    assert.doesNotMatch(md, /permissions instructions|entrada-visivel/)
    assert.throws(() => exportarParaAvaliacao('teste-exportar', 'pratica'), /Nenhuma resposta/)
  })
})

describe('laboratório R2: avaliação externa da R2A e aula de referência da R2C', () => {
  it('as notas por critério batem com o total ponderado em TODAS as avaliações externas', async () => {
    const { lerAvaliacaoExterna } = await import('../lab/relatorio')
    const dir = path.join(cen.DIR_LAB, 'avaliacoes')
    // Só o formato da R1/R2 (rubrica de aula/prática); a R3 tem rubrica própria e é conferida em lab-r3.test.ts
    const rodadas = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.externa.json') && JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).formato === 'rickos-estudos-lab/avaliacao-externa/1')
      .map((f) => f.replace(/\.externa\.json$/, ''))
    assert.ok(rodadas.includes('2026-11-27-r2a-aula'))
    assert.ok(!rodadas.includes('2026-11-28-r3a'))
    for (const rod of rodadas) {
      for (const n of lerAvaliacaoExterna(rod)!.notas.filter((x) => x.criterios)) {
        const op = n.execucao.split('__')[1] as 'aula'
        const f = rub.fichaEmBranco({ amostra: 'X', cenario: 'terraform', operacao: op, dominio: 'engenharia' })
        assert.deepEqual(Object.keys(n.criterios!), rub.APLICAVEIS[op], `${rod}/${n.execucao}: critérios na ordem da rubrica`)
        for (const [k, v] of Object.entries(n.criterios!)) f.criterios[k as 'precisao'] = { nota: v, justificativa: '', evidencias: [] }
        assert.equal(rub.pontuar(f).total, n.total, `${rod}/${n.execucao}`)
      }
    }
  })

  it('R2A: Opus reprovado pelo R2A-E01 (material); três aulas Codex sem erro material; IDs únicos', async () => {
    const { lerAvaliacaoExterna } = await import('../lab/relatorio')
    const ext = lerAvaliacaoExterna('2026-11-27-r2a-aula')!
    const total = (sufixo: string): number => ext.notas.find((n) => n.execucao.endsWith(sufixo))!.total
    assert.deepEqual(['sol-native', 'sol-custom', 'astra-custom', 'opus-custom'].map(total), [83, 89, 91, 87])
    assert.equal(ext.meta, 85)
    assert.ok(total('sol-native') < ext.meta!)
    const mats = ext.errosTecnicos.filter((e) => e.material)
    assert.deepEqual(mats.map((e) => e.id), ['R2A-E01'])
    assert.equal(mats[0].execucao, 'terraform__aula__r2a-claude-opus-custom')
    assert.match(mats[0].correcao, /each\.value\.nome/)
    assert.deepEqual(ext.errosTecnicos.map((e) => e.id), ['R2A-E01', 'R2A-E02', 'R2A-E03', 'R2A-E04'])
    for (const e of ext.semErroMaterial!.execucoes) assert.ok(!mats.some((m) => m.execucao === e), e)
    assert.equal(ext.semErroMaterial!.execucoes.length, 3)
  })

  it('a aula de referência registrada é a do Astra custom, sem busca, com hash, modelo e versão do prompt', () => {
    const ref = JSON.parse(fs.readFileSync(path.join(cen.DIR_LAB, 'avaliacoes', '2026-11-27-r2c-aula-referencia.json'), 'utf8'))
    const ext = JSON.parse(fs.readFileSync(path.join(cen.DIR_LAB, 'avaliacoes', '2026-11-27-r2a-aula.externa.json'), 'utf8'))
    assert.equal(ref.origem.execucao, ext.aulaDeReferencia.execucao)
    assert.equal(ref.origem.execucao, 'terraform__aula__r2a-codex-astra-custom')
    assert.equal(ref.origem.modelo, 'gpt-6.2-astra')
    assert.match(ref.origem.buscaWeb, /0 buscas/)
    assert.equal(ref.origem.prompt.versao, '1.0.0')
    const man = pr.lerManifesto('v1-externo')!
    assert.equal(ref.origem.prompt.templateSha256, man.operacoes.aula!.sha256)
    assert.match(ref.conteudo.sha256, /^[0-9a-f]{64}$/)
    // a cópia local (fora do git), quando existe, é byte a byte a registrada
    const local = path.resolve(cen.DIR_LAB, '..', '..', '..', ref.conteudo.arquivoLocal)
    if (fs.existsSync(local)) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(local)).digest('hex'), ref.conteudo.sha256)
  })

  it('caso isolado do R2A-E01: passa na análise estática e reproduz o trecho literal da aula', async () => {
    const vf = await import('../lab/verificacao')
    const c = vf.carregarCaso('r2a-e01-for-each-simbolo-s')
    assert.deepEqual(vf.validarCaso(c), [])
    assert.ok(c.passos[0].arquivos['main.tf'].includes('input    = s.nome'))
    assert.equal(c.passos[0].esperado!.sucesso, false)
    assert.ok(c.passos[1].arquivos['main.tf'].includes('each.value.nome'))
    assert.deepEqual(c.passos[2].esperado!.acoes!['terraform_data.servico["2"]'], ['delete'])
    const r = await vf.verificarCaso('teste-verificacao', c, { seco: true })
    assert.equal(r.status, 'seco')
  })
})

describe('laboratório R2C: rubrica especializada de prática', () => {
  const amostra = 'Exercício 1: preveja o plano ao retirar worker. Solução: a chave faz parte do endereço. Cartão sugerido: o que identifica uma instância em for_each?'
  const nota = (n: number): import('../lab/rubrica').NotaCriterio => ({ nota: n, justificativa: 'Justificativa com evidência literal da amostra avaliada.', evidencias: [{ tipo: 'trecho', texto: 'a chave faz parte do endereço' }] })
  const preencher = (f: import('../lab/rubrica').Ficha, n: number): void => {
    f.avaliador = 'eu'
    for (const k of rub.APLICAVEIS.pratica) f.criterios[k] = nota(n)
    f.achados = { errosTecnicos: [], observacoes: Object.fromEntries(rub.IDS_ACHADOS.map((k) => [k, { avaliacao: 'Avaliação registrada com evidência.', evidencias: [] }])) }
    for (const k of rub.CRITERIOS_PRATICA) f.especializada!.criterios[k] = nota(n)
    for (const k of rub.IDS_ATENCAO_PRATICA) f.especializada!.atencao[k] = { avaliacao: 'Ponto de atenção avaliado na amostra.', evidencias: [{ tipo: 'trecho', texto: 'Cartão sugerido: o que identifica' }] }
  }

  it('pesos somam 100 e seguem a especificação; a rubrica original continua igual', () => {
    assert.equal(Object.values(rub.PESOS_PRATICA).reduce((a, b) => a + b, 0), 100)
    assert.deepEqual(rub.PESOS_PRATICA, { exercicios: 20, gabaritos: 20, cobertura: 15, dificuldade: 10, transferencia: 10, flashcards: 10, solucoes: 10, calibracao: 5 })
    assert.deepEqual(rub.PESOS_BASE, { profundidade: 20, abrangencia: 20, progressao: 15, precisao: 15, exemplos: 10, calibracao: 10, pratica: 5, clareza: 5 })
    const t = rub.rubricaPraticaEmTexto()
    for (const k of rub.CRITERIOS_PRATICA) assert.ok(t.includes(rub.NOMES_PRATICA[k]))
    for (const k of rub.IDS_ATENCAO_PRATICA) assert.ok(t.includes(rub.ATENCAO_PRATICA[k]))
    assert.match(t, /eliminatório/)
  })

  it('ficha de prática com a especializada exige as duas rubricas e pontua cada uma separadamente', () => {
    const f = rub.fichaEmBranco({ amostra: 'A', cenario: 'terraform', operacao: 'pratica', dominio: 'engenharia', especializada: true })
    assert.equal(f.especializada!.rubrica, rub.RUBRICA_PRATICA_ID)
    preencher(f, 8)
    assert.deepEqual(rub.validarFicha(f, amostra), [])
    assert.equal(rub.pontuar(f).total, 80)
    assert.equal(rub.pontuarEspecializada(f.especializada!), 80)
    f.especializada!.criterios.flashcards = nota(0)
    assert.equal(rub.pontuarEspecializada(f.especializada!), 72)
    const incompleta = rub.fichaEmBranco({ amostra: 'A', cenario: 'terraform', operacao: 'pratica', dominio: 'engenharia', especializada: true })
    preencher(incompleta, 8)
    incompleta.especializada!.criterios.transferencia = { nota: null, justificativa: '', evidencias: [] }
    incompleta.especializada!.atencao.cartoesComoSugestao = { avaliacao: 'ok', evidencias: [] }
    const erros = rub.validarFicha(incompleta, amostra)
    assert.ok(erros.includes('especializada.transferencia: sem nota'))
    assert.ok(erros.some((e) => e.startsWith('especializada.cartoesComoSugestao')))
    assert.equal(rub.pontuarEspecializada(incompleta.especializada!), null)
    assert.throws(() => rub.fichaEmBranco({ amostra: 'A', cenario: 'terraform', operacao: 'aula', dominio: 'engenharia', especializada: true }), /só da operação pratica/)
  })

  it('pacote cego de prática traz a especializada; o export junta aula de referência, as duas rubricas e as notas', async () => {
    const { importarResposta } = await import('../lab/importar')
    const { exportarParaAvaliacao } = await import('../lab/exportar')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-r2c-'))
    fs.writeFileSync(path.join(dir, 'r.md'), amostra)
    fs.writeFileSync(path.join(dir, 'p.md'), 'PROMPT IGUAL')
    const { pasta } = importarResposta({ rodada: 'teste-r2c', cenario: 'terraform', operacao: 'pratica', arquivo: path.join(dir, 'r.md'), fonte: 'ChatGPT', modelo: 'x', prompt: path.join(dir, 'p.md') })
    fs.writeFileSync(path.join(pasta, 'aula-referencia.md'), '# Aula congelada\n\nConteúdo.')
    av.gerarPacoteCego('teste-r2c')
    const g = path.join(av.pastaCega('teste-r2c'), 'terraform__pratica')
    const ficha = JSON.parse(fs.readFileSync(path.join(g, 'ficha-A.json'), 'utf8')) as import('../lab/rubrica').Ficha
    assert.equal(ficha.especializada!.rubrica, rub.RUBRICA_PRATICA_ID)
    assert.match(fs.readFileSync(path.join(g, 'RUBRICA.md'), 'utf8'), /Rubrica especializada de prática/)
    const md = fs.readFileSync(exportarParaAvaliacao('teste-r2c', 'pratica', { notas: 'ACHADO PRELIMINAR X' }).arquivo, 'utf8')
    assert.match(md, /Aula de referência \(idêntica/)
    assert.match(md, /# Aula congelada/)
    assert.match(md, /## Rubrica original/)
    assert.match(md, /## Rubrica especializada de prática/)
    assert.match(md, /## Métricas e configurações/)
    assert.match(md, /ACHADO PRELIMINAR X/)
    assert.match(md, /## Limitações/)
  })
})

describe('laboratório R2C: avaliação externa registrada', () => {
  it('somas ponderadas da rubrica especializada conferem; avaliação assistida por IA, sem aprovação humana', async () => {
    const { lerAvaliacaoExterna } = await import('../lab/relatorio')
    const ext = lerAvaliacaoExterna('2026-11-27-r2c-material')!
    assert.equal(ext.tipoAvaliacao, 'externa assistida por IA')
    assert.equal(ext.aprovacaoHumanaIndependente, false)
    assert.match(ext.cegamento!, /parcial/)
    const por = (s: string): (typeof ext.notas)[number] => ext.notas.find((n) => n.execucao.endsWith(s))!
    assert.deepEqual(['sol-custom', 'sol-native', 'astra-custom', 'opus-custom'].map((s) => por(s).total), [89, 86, 89, 90])
    assert.deepEqual(['sol-custom', 'sol-native', 'astra-custom', 'opus-custom'].map((s) => por(s).especializada!.total), [89.5, 86, 85.5, 87])
    for (const n of ext.notas) {
      const e = n.especializada!
      assert.equal(e.rubrica, rub.RUBRICA_PRATICA_ID)
      assert.deepEqual(Object.keys(e.criterios), rub.CRITERIOS_PRATICA, `${n.execucao}: ordem dos critérios`)
      const esp = rub.especializadaEmBranco()
      for (const [k, v] of Object.entries(e.criterios)) esp.criterios[k as 'flashcards'] = { nota: v, justificativa: '', evidencias: [] }
      assert.equal(rub.pontuarEspecializada(esp), e.total, n.execucao)
    }
    assert.equal(ext.errosTecnicos.filter((e) => e.material).length, 0)
    assert.deepEqual(ext.errosTecnicos.map((e) => e.id), ['R2C-E01', 'R2C-E02', 'R2C-E03', 'R2C-E04', 'R2C-E05'])
    assert.ok(ext.errosTecnicos.every((e) => e.execucao === 'terraform__pratica__r2c-claude-opus-custom'))
    assert.equal(ext.semErroMaterial!.execucoes.length, 4)
    assert.deepEqual(ext.pendencias, [])
    assert.match(ext.fonteIntegral!.arquivo, /rickos-R2C-avaliacao-externa-integral\.md$/)
    const e02 = ext.errosTecnicos.find((e) => e.id === 'R2C-E02')!
    assert.equal(e02.trecho, 'Derivar as instâncias diretamente do catálogo e usar o código como chave:', 'o trecho registrado antes é preservado')
    assert.match(e02.textoIntegral!.divergencia, /não mudam/)
    assert.match(ext.decisoes!.candidatosProvisorios!.lessonAuthor, /astra/)
  })
})

describe('laboratório R2B pareada: só a serialização muda dentro de cada par', () => {
  it('pares B1/B2 (astra) e B3/B4 (sol): mesmo modelo, effort, ambiente, instruções-base, busca desabilitada', () => {
    const p = exp.PLANOS['r2b-pareada']
    assert.deepEqual(p.variantes, ['R2A-codex-astra-custom-sem-busca', 'R2B-codex-astra-custom', 'R2A-codex-sol-custom-sem-busca', 'R2B-codex-sol-custom'])
    for (const [md, js] of [[p.variantes[0], p.variantes[1]], [p.variantes[2], p.variantes[3]]]) {
      const a = exp.variante(md)
      const b = exp.variante(js)
      for (const k of ['motor', 'modelo', 'effort', 'ambiente', 'instrucoesBase', 'contexto'] as const) assert.equal(a[k], b[k], `${md}×${js}: ${k}`)
      assert.equal(a.buscaWeb, 'desabilitada')
      assert.equal(b.buscaWeb, 'desabilitada')
      assert.deepEqual([a.prompt, a.contrato, b.prompt, b.contrato], [exp.PROMPT_V1, 'markdown-livre', exp.PROMPT_V1_JSON, 'json-markdown'])
    }
    // a R2A executada continua com a busca no padrão do CLI
    assert.equal(exp.variante('R2A-codex-astra-custom').buscaWeb, 'padrao')
  })

  it('o texto enviado em cada par difere numa única linha: a instrução de serialização', async () => {
    const ctx = await import('../lab/contexto')
    const { contexto, cenario } = ctx.carregarContexto('terraform-r2')
    const opc = { contexto: { id: 'terraform-r2', dados: contexto } }
    const md = pr.montarPromptExperimental(cenario, 'aula', exp.PROMPT_V1, 'markdown-livre', opc).prompt.split('\n')
    const js = pr.montarPromptExperimental(cenario, 'aula', exp.PROMPT_V1_JSON, 'json-markdown', opc).prompt.split('\n')
    assert.equal(md.length, js.length)
    const dif = md.map((l, i) => (l !== js[i] ? i : -1)).filter((i) => i >= 0)
    assert.equal(dif.length, 1)
    assert.match(js[dif[0]], /conteudoMarkdown/)
    assert.match(md[dif[0]], /Markdown livre/)
  })
})

describe('laboratório R2B: inspeção do envelope JSON', () => {
  const schema = { type: 'object', additionalProperties: false, required: ['conteudoMarkdown'], properties: { conteudoMarkdown: { type: 'string' } } }
  const exec = (bruta: string, legivel: string, contrato = 'json-markdown'): import('../lab/envelope').InspecaoEnvelope => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-env-'))
    fs.writeFileSync(path.join(dir, 'resposta-bruta.txt'), bruta)
    fs.writeFileSync(path.join(dir, 'resposta.md'), `<!-- cabeçalho -->\n\n${legivel}`)
    fs.writeFileSync(path.join(dir, 'schema.json'), JSON.stringify(schema))
    fs.writeFileSync(path.join(dir, 'eventos-codex.jsonl'), '{"type":"turn.started"}\n{"type":"turn.completed"}\n')
    return envl.inspecionarExecucao(dir, { id: 'x', variante: { id: 'v', contrato }, status: 'ok', erro: null })
  }
  let envl: typeof import('../lab/envelope')
  before(async () => {
    envl = await import('../lab/envelope')
  })

  it('JSON válido e conforme: extração preservada (só aparo nas pontas), sem escapes nem truncamento', () => {
    const md = '# Aula\n\n```hcl\nx = "a"\n```\n\nFim.'
    const i = exec(JSON.stringify({ conteudoMarkdown: md }), md.trim() + '\n')
    assert.deepEqual(i.json, { valido: true, erro: null, conformeSchema: true, errosSchema: [] })
    assert.match(i.markdown.diferencaExtracao, /só espaços nas pontas/)
    assert.deepEqual(i.escape, { barraNLiteral: 0, aspasEscapadas: 0, unicodeEscapado: 0, barraDupla: 0 })
    assert.equal(i.truncamento.cercasBalanceadas, true)
    assert.equal(i.truncamento.fimDoTurno, true)
    assert.equal(i.execucaoCli.tentativas, 1)
  })

  it('detecta JSON inválido, campo extra, escape duplo e cerca aberta', () => {
    assert.equal(exec('{"conteudoMarkdown": "# A', '').json!.valido, false)
    const extra = exec(JSON.stringify({ conteudoMarkdown: '# A', titulo: 'x' }), '')
    assert.equal(extra.json!.conformeSchema, false)
    assert.ok(extra.json!.errosSchema.some((e) => e.includes('titulo')))
    const duplo = exec(JSON.stringify({ conteudoMarkdown: '# A\\n\\nTexto com \\"aspas\\"' }), '')
    assert.ok(duplo.escape.barraNLiteral >= 2 && duplo.escape.aspasEscapadas >= 2)
    const aberta = exec(JSON.stringify({ conteudoMarkdown: '# A\n\n```hcl\nx = 1' }), '')
    assert.equal(aberta.truncamento.cercasBalanceadas, false)
    assert.deepEqual(envl.validarContraSchema('a', schema), ['$: esperado object, veio string'])
  })

  it('Markdown livre entra como linha de base, sem análise de JSON', () => {
    const i = exec('# Aula\n\nTexto.', '# Aula\n\nTexto.\n', 'markdown-livre')
    assert.equal(i.json, null)
    assert.match(i.markdown.diferencaExtracao, /não se aplica/)
  })
})

describe('laboratório: importação de chat registra as diferenças de ambiente conhecidas', () => {
  it('não inventa modelo nem métricas', async () => {
    const { importarResposta, DIFERENCAS_CHAT_IMPORTADO } = await import('../lab/importar')
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-lab-imp-'))
    fs.writeFileSync(path.join(dir, 'a.md'), '# Aula')
    const { reg } = importarResposta({ rodada: 'teste-importar-dif', cenario: 'terraform', operacao: 'aula', arquivo: path.join(dir, 'a.md'), fonte: 'ChatGPT', modelo: 'desconhecido' })
    assert.deepEqual(reg.externa!.diferencasConhecidas, DIFERENCAS_CHAT_IMPORTADO)
    assert.equal(reg.efetivo.modelo, 'desconhecido')
    assert.equal(reg.metricas.tokensEntrada, null)
    assert.equal(reg.metricas.duracaoMs, null)
  })
})

describe('laboratório R2B pareada: avaliação externa registrada', () => {
  it('notas por amostra conferem com a chave cega e as somas; sem erro material; conclusões e pendências registradas', async () => {
    const { lerAvaliacaoExterna } = await import('../lab/relatorio')
    const ext = lerAvaliacaoExterna('2026-11-28-r2b-pareada')!
    const por = Object.fromEntries(ext.notas.map((n) => [n.amostra!, n]))
    assert.equal(por.A.execucao, 'terraform__aula__r2a-codex-sol-custom-sem-busca')
    assert.equal(por.B.execucao, 'terraform__aula__r2a-codex-astra-custom-sem-busca')
    assert.equal(por.C.execucao, 'terraform__aula__r2b-codex-astra-custom')
    assert.equal(por.D.execucao, 'terraform__aula__r2b-codex-sol-custom')
    assert.deepEqual(['A', 'B', 'C', 'D'].map((l) => por[l].total), [84.5, 92, 91, 88.5])
    assert.ok(por.A.total < ext.meta!)
    assert.equal(ext.errosTecnicos.length, 0)
    assert.equal(ext.aprovacaoHumanaIndependente, false)
    assert.ok(ext.conclusoes!.serializacao.some((c) => c.includes('não valida o schema complexo antigo')))
    assert.ok(ext.conclusoes!.buscaNaWeb.some((c) => c.includes('continua desabilitada')))
    assert.deepEqual(ext.pendencias, [])
    assert.match(ext.fonteIntegral!.arquivo, /rickos-R2B-avaliacao-externa-integral\.md$/)
  })

  it('os benchmarks controlados novos seguem com a busca desabilitada', () => {
    for (const id of [...exp.PLANOS['r2b-pareada'].variantes, ...exp.PLANOS['r2c-material'].variantes]) assert.equal(exp.variante(id).buscaWeb, 'desabilitada', id)
  })
})
