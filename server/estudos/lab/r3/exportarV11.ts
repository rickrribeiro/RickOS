import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { embaralhar, mascarar } from '../avaliacao'
import { carregarInstrucoesBase } from '../prompts'
import { gravar, lerRegistros, pastaRodada } from '../registro'
import { curriculoEmMarkdown, mapeamentoEmMarkdown, mapearParaLessonAuthor } from './apresentar'
import { unidadesEmOrdem, type Curriculo } from './contrato'
import { validacaoEmMarkdown } from './exportar'
import { fichaV11EmBranco, indicadoresEmMarkdown, indicadoresEstruturais } from './indicadoresV11'
import { lerManifestoDerivado } from './montar'
import { DIR_PACOTE_R3B_V11, lerDoPacote } from './pacote'
import { ancoras, CRITERIOS_ARQUITETO, NOMES_ARQUITETO, PESOS_ARQUITETO } from './rubrica'

/**
 * Pacotes do experimento V1 × V1.1 do Curriculum Architect:
 * - identificado: <rodada>/para-avaliacao-externa-v11.md — condições, hashes, os dois prompts efetivos
 *   e o diff, os quatro currículos (validação, indicadores estruturais, apresentação completa,
 *   mapeamento de uma aula), a rubrica original e as âncoras, a especificação do experimento, a R3A
 *   como histórico auxiliar, achados preliminares e limitações, JSON integral;
 * - cego: <rodada>/cego-v11/ — amostras A–D embaralhadas SEM motor nem versão do prompt (os dois
 *   prompts não entram: denunciariam a condição), currículos completos, validação e indicadores
 *   estruturais, rubrica e âncoras, fichas com a rubrica original + indicadores diagnósticos. A
 *   chave fica fora (<rodada>/chave-cego-v11.json).
 */
const bloco = (s: string, lang = 'markdown'): string => `~~~~${lang}\n${s.trim()}\n~~~~`
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))
const fmtMs = (ms: number | null | undefined): string => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)
const ler = (p: string): string | null => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null)
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')

function pedido(cego: boolean): string[] {
  return [
    '## O que eu quero de você',
    '',
    '1. Avalie cada currículo com a **rubrica original da R3A** (oito notas inteiras 0–10, evidência literal com caminho ou ausência concreta; 12 âncoras de Terraform; oito achados obrigatórios; eliminatórias). O resultado determinístico já está separado.',
    '2. Preencha os **indicadores diagnósticos** da ficha (`indicadoresV11`): para cada unidade, se ensina conhecimento essencial novo ou retomado, aplica conhecimento já ensinado ou diagnostica, e se o tipo declarado é coerente, incoerente ou incerto, com evidência. Não trate toda unidade com laboratório como workshop.',
    '3. Construa o rastreio conceito/competência → primeira unidade de ensino → dependência → aplicação → critério de domínio. Registre conhecimentos exigidos por workshop sem unidade anterior, aulas enciclopédicas, redundâncias, lacunas e a capacidade de handoff de **todas** as aulas para o Lesson Author.',
    '4. Métricas: conceitos essenciais introduzidos só em workshops; proporção de workshops com pré-requisito pedagógico ausente; cobertura suficiente por âncora; critérios verificáveis; taxa de handoff; erros funcionais. A contagem de aulas é só descritiva: mais aulas não é melhora.',
    '5. Critérios provisórios de sucesso da V1.1: 85 sem eliminatórias; menos falhas de roteamento sem perda material de cobertura; calibração e critérios de domínio preservados. Se só os rótulos mudarem ou o curso inflar sem melhora, é insucesso da intervenção. Nuvem concreta e ecossistema são avaliados à parte: não declare melhora se continuarem insuficientes.',
    `6. Uma amostra por condição não permite causalidade forte.${cego ? ' As amostras estão por letra, sem motor nem versão do prompt; os dois prompts e o diff estão só no pacote identificado.' : ''} Avaliação externa assistida por IA, sem aprovação humana independente.`,
    ''
  ]
}

function rubricaEAncoras(): string[] {
  const { texto, sha256 } = lerDoPacote('RUBRICAS-R3.md')
  const sec1 = texto.split('## 2. Âncoras de domínio')[0]
  const a = ancoras('terraform')
  return [
    '## Rubrica original da R3A e âncoras de Terraform (somente avaliação)',
    '',
    `Trechos do \`RUBRICAS-R3.md\` (SHA-256 \`${sha256}\`). Pesos: ${CRITERIOS_ARQUITETO.map((k) => `${NOMES_ARQUITETO[k]} ${PESOS_ARQUITETO[k]}`).join(' · ')} (nota = Σ nota × peso / 10).`,
    '',
    bloco(sec1),
    '',
    '### Âncoras de Terraform',
    '',
    ...a.itens.map((x, i) => `${i + 1}. ${x}`),
    '',
    ...a.notas.map((x) => `_${x}_`),
    ''
  ]
}

export function exportarV11(rodada: string, o: { notas?: string | null; semente?: string } = {}): { identificado: string; cego: string; chave: string } {
  const its = lerRegistros(rodada)
    .filter((r) => r.reg.operacao === 'curriculum-architect' && r.reg.status !== 'seco')
    .map((r) => {
      const json = ler(path.join(r.pasta, 'curriculo.json'))
      const v = ler(path.join(r.pasta, 'validacao.json'))
      return { ...r, json, curriculo: json ? (JSON.parse(json) as Curriculo) : null, validacao: v ? JSON.parse(v) : null, versao: r.reg.experimental?.template.includes('derivados/') ? 'V1.1' : 'V1' }
    })
  if (its.length !== 4) throw new Error(`Esperadas 4 execuções do arquiteto em ${rodada}; há ${its.length}.`)
  const pasta = pastaRodada(rodada)
  const man = lerManifestoDerivado('curriculum-architect-v1.1')
  const diff = lerDoPacote('diff-arquiteto-v1-v1.1.patch', DIR_PACOTE_R3B_V11)
  const espec = lerDoPacote('EXECUCAO-PROXIMA-ETAPA.md', DIR_PACOTE_R3B_V11)

  // ---------------- identificado ----------------
  const L: string[] = []
  L.push(`# Avaliação externa — rodada \`${rodada}\` · Curriculum Architect V1 × V1.1 (Terraform)`, '')
  L.push('Quatro currículos com o mesmo fixture Terraform da R3A, o mesmo schema, ambiente custom, effort medium e busca desabilitada. Dentro de cada motor, a única intervenção é o prompt: V1 (controle contemporâneo) × V1.1 (derivado recebido pronto). Nenhuma quota de aulas, nenhuma âncora no prompt.', '')
  L.push(...pedido(false))
  L.push('## Condições e métricas', '')
  L.push('| Execução | Prompt | Motor · modelo · effort | Duração | Tokens entrada (cache) → saída | Raciocínio | JSON | Schema | Semântica (erros/avisos) | Prompt (hash) |', '|---|---|---|---|---|---|---|---|---|---|')
  for (const i of its) {
    const r = i.reg
    const k = r.r3?.contrato
    L.push(`| \`${r.id}\` | ${i.versao} | ${r.variante.motor} · ${r.efetivo.modelo} · ${r.efetivo.effort} | ${fmtMs(r.metricas.duracaoMs)} | ${fmtN(r.metricas.tokensEntrada)} (${fmtN(r.metricas.tokensEntradaCache)}) → ${fmtN(r.metricas.tokensSaida)} | ${fmtN(r.metricas.tokensRaciocinio)} | ${k?.json.valido ? 'válido' : 'inválido'} | ${k?.estrutura.ok ? 'conforme' : `${k?.estrutura.erros} erro(s)`} | ${k?.semantica ? `${k.semantica.erros}/${k.semantica.avisos}` : '—'} | \`${r.efetivo.promptHash}\` |`)
  }
  L.push('')
  const v1 = lerDoPacote('prompts/curriculum-architect.v1.md')
  L.push(`- CLI ${[...new Set(its.map((i) => i.reg.efetivo.cli))].join(', ')}; ambiente custom (instruções-base neutras, MCP vazio, ferramentas/plugins/skills desligados), busca desabilitada; uma tentativa; timeout 45 min.`)
  L.push(`- V1: \`prompts/curriculum-architect.v1.md\` (SHA-256 \`${v1.sha256}\`), preservado. V1.1: \`derivados/curriculum-architect-v1.1/${man.arquivo}\` (SHA-256 \`${man.sha256}\`), cópia byte a byte do recebido; origem conferida; diff \`${man.diff?.arquivo}\` (\`${man.diff?.sha256}\`) confere com a diferença real (só o version do frontmatter, que não é enviado, e 7 linhas acrescentadas em "Como especificar cada unidade").`)
  L.push(`- Schema \`contratos/curriculum-architect.v1.schema.json\` (\`${lerDoPacote('contratos/curriculum-architect.v1.schema.json').sha256}\`), o mesmo nas quatro; fixture \`cenarios/terraform.json\` (\`${lerDoPacote('cenarios/terraform.json').sha256}\`).`)
  const hV1 = [...new Set(its.filter((i) => i.versao === 'V1').map((i) => i.reg.efetivo.promptHash))]
  const hV11 = [...new Set(its.filter((i) => i.versao === 'V1.1').map((i) => i.reg.efetivo.promptHash))]
  L.push(`- Prompts: V1 ${hV1.length === 1 ? `idêntico nos dois motores (\`${hV1[0]}\`, o mesmo da R3A)` : `**DIFERE** (${hV1.join(', ')})`}; V1.1 ${hV11.length === 1 ? `idêntico nos dois motores (\`${hV11[0]}\`)` : `**DIFERE** (${hV11.join(', ')})`}.`, '')
  L.push('### Instruções-base (ambiente custom)', '', bloco(carregarInstrucoesBase('neutra-v1').texto, 'text'), '')
  const pV1 = ler(path.join(its.find((i) => i.versao === 'V1')!.pasta, 'prompt.md')) ?? ''
  const pV11 = ler(path.join(its.find((i) => i.versao === 'V1.1')!.pasta, 'prompt.md')) ?? ''
  L.push('## Prompts efetivos', '', '### V1 (controle contemporâneo)', '', bloco(pV1), '', '### V1.1', '', bloco(pV11), '', '### Diff fornecido (V1 → V1.1)', '', bloco(diff.texto, 'diff'), '')
  L.push('## Especificação do experimento (pacote externo)', '', bloco(espec.texto), '')
  L.push('## Fixture', '', bloco(lerDoPacote('cenarios/terraform.json').texto, 'json'), '')
  L.push('## Currículos', '')
  for (const i of its) {
    L.push(`### \`${i.reg.id}\` — ${i.versao}`, '', `${i.reg.variante.rotulo} · status ${i.reg.status}${i.reg.erro ? `: ${i.reg.erro}` : ''}`, '')
    L.push('#### Validação determinística', '', validacaoEmMarkdown(i.validacao), '')
    if (i.curriculo && i.validacao?.estrutura.ok) {
      L.push('#### Indicadores estruturais (aproximações)', '', indicadoresEmMarkdown(indicadoresEstruturais(i.curriculo)), '')
      L.push('#### Currículo (apresentação legível completa)', '', curriculoEmMarkdown(i.curriculo, 4).replace(/^#### /, '##### '), '')
      const aula = unidadesEmOrdem(i.curriculo).find((x) => x.u.tipo === 'aula' && x.u.prioridade === 'essencial')
      if (aula) L.push(mapeamentoEmMarkdown(mapearParaLessonAuthor(i.curriculo, aula.u.id)).replace(/^### /, '#### '), '')
    } else L.push('_Sem apresentação legível (ver validação e apêndice)._', '')
  }
  L.push('## Histórico auxiliar: R3A (2026-11-28-r3a)', '', 'A R3A rodou o mesmo V1, fixture e configuração: Terraform · astra (D) 81 e Terraform · sol (C) 80 na avaliação externa. Os controles deste experimento são as duas chamadas V1 novas; a R3A é só histórico auxiliar (não é par do V1.1).', '')
  L.push(...rubricaEAncoras())
  L.push('## Achados preliminares do laboratório', '', o.notas?.trim() || '_Nenhum achado preliminar registrado nesta exportação._', '')
  L.push('## Limitações', '', '- Uma amostra por condição (2 motores × 2 versões): não estabelece causalidade forte nem estabilidade.', '- Medium, não high; nenhum outro tratamento simultâneo.', '- Os indicadores estruturais são aproximações por IDs; a classificação de papel e coerência de cada unidade é da leitura.', '- Nada foi executado; busca desabilitada.', '')
  L.push('## Apêndice — JSON integral', '')
  for (const i of its) L.push(`### \`${i.reg.id}\` — ${i.versao}`, '', bloco(i.json ? JSON.stringify(JSON.parse(i.json), null, 2) : ler(path.join(i.pasta, 'resposta-bruta.txt')) ?? '', i.json ? 'json' : 'text'), '')
  gravar(pasta, 'para-avaliacao-externa-v11.md', L.join('\n'))

  // ---------------- cego ----------------
  const dirC = path.join(pasta, 'cego-v11')
  if (fs.existsSync(path.join(dirC, 'fichas')) && fs.readdirSync(path.join(dirC, 'fichas')).some((x) => JSON.parse(fs.readFileSync(path.join(dirC, 'fichas', x), 'utf8')).total != null)) throw new Error('Há fichas cegas preenchidas: não regere o pacote cego por cima.')
  const ordem = embaralhar(its, `${o.semente ?? rodada}-v11`)
  const chave: Record<string, { execucao: string; variante: string; versao: string; rotulo: string }> = {}
  const C: string[] = []
  C.push('# Avaliação externa CEGA — Curriculum Architect (Terraform, quatro amostras)', '')
  C.push('Quatro currículos para o mesmo fixture e o mesmo schema, sem motor nem versão do prompt. Avalie todos com a mesma rubrica e os mesmos indicadores.', '')
  C.push(...pedido(true))
  C.push('## Fixture', '', bloco(lerDoPacote('cenarios/terraform.json').texto, 'json'), '')
  ordem.forEach((i, n) => {
    const X = 'ABCD'[n]
    chave[X] = { execucao: i.reg.id, variante: i.reg.variante.id, versao: i.versao, rotulo: i.reg.variante.rotulo }
    C.push(`## Amostra ${X}`, '', '### Validação determinística', '', validacaoEmMarkdown(i.validacao), '')
    if (i.curriculo && i.validacao?.estrutura.ok) {
      C.push('### Indicadores estruturais (aproximações)', '', indicadoresEmMarkdown(indicadoresEstruturais(i.curriculo)), '')
      C.push('### Currículo (apresentação legível completa)', '', mascarar(curriculoEmMarkdown(i.curriculo, 3).replace(/^### /, '#### ')), '')
      gravar(path.join(dirC, 'fichas'), `ficha-${X}.json`, fichaV11EmBranco(X, i.curriculo))
    }
    gravar(path.join(dirC, 'amostras'), `${X}.curriculo.json`, mascarar(i.json ?? ''))
  })
  C.push(...rubricaEAncoras())
  C.push('## Apêndice — JSON integral', '')
  for (const [X, k] of Object.entries(chave)) {
    const i = its.find((x) => x.reg.id === k.execucao)!
    C.push(`### Amostra ${X}`, '', bloco(mascarar(i.json ? JSON.stringify(JSON.parse(i.json), null, 2) : ''), 'json'), '')
  }
  gravar(dirC, 'para-avaliacao-cega-v11.md', C.join('\n'))
  gravar(pasta, 'chave-cego-v11.json', { geradoEm: new Date().toISOString(), semente: `${o.semente ?? rodada}-v11`, aviso: 'Não abrir antes de terminar a avaliação cega. Fica fora de cego-v11/.', amostras: chave })
  return { identificado: path.join(pasta, 'para-avaliacao-externa-v11.md'), cego: dirC, chave: path.join(pasta, 'chave-cego-v11.json') }
}

/** Resumo versionável do experimento (sem respostas). */
export function condicoesV11(rodada: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): string {
  const its = lerRegistros(rodada).filter((r) => r.reg.operacao === 'curriculum-architect' && r.reg.status !== 'seco')
  const man = lerManifestoDerivado('curriculum-architect-v1.1')
  const pres = path.join(pastaRodada(rodada), 'preservacao-execucoes.sha256')
  const nome = `${rodada}.condicoes.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/condicoes-rodada/1',
    rodada,
    nota: 'Experimento V1 × V1.1 do Curriculum Architect em Terraform: astra e sol custom medium, cada um com V1 (controle contemporâneo) e V1.1 (derivado recebido pronto). Mesmo fixture, schema, ambiente e busca desabilitada. Sem respostas aqui; execuções preservadas em somente leitura, fora do git.',
    v1: { arquivo: 'prompts/curriculum-architect.v1.md', sha256: lerDoPacote('prompts/curriculum-architect.v1.md').sha256 },
    v11: { arquivo: `derivados/curriculum-architect-v1.1/${man.arquivo}`, sha256: man.sha256, diff: man.diff },
    preservacaoSha256: fs.existsSync(pres) ? sha(fs.readFileSync(pres, 'utf8')) : null,
    execucoes: Object.fromEntries(
      its.map((i) => {
        const v = ler(path.join(i.pasta, 'validacao.json'))
        const json = ler(path.join(i.pasta, 'curriculo.json'))
        const c = json ? (JSON.parse(json) as Curriculo) : null
        const ind = c ? indicadoresEstruturais(c) : null
        return [
          i.reg.id,
          {
            variante: i.reg.variante.id,
            versaoPrompt: i.reg.experimental?.template.includes('derivados/') ? 'V1.1' : 'V1',
            status: i.reg.status,
            erro: i.reg.erro,
            cli: i.reg.efetivo.cli,
            modeloEfetivo: i.reg.efetivo.modelo,
            effort: i.reg.efetivo.effort,
            condicaoBuscaWeb: i.reg.efetivo.buscaWeb,
            buscasWeb: i.reg.metricas.buscasWeb ?? null,
            promptHash: i.reg.efetivo.promptHash,
            metricas: { duracaoMs: i.reg.metricas.duracaoMs, tokensEntrada: i.reg.metricas.tokensEntrada, tokensEntradaCache: i.reg.metricas.tokensEntradaCache, tokensSaida: i.reg.metricas.tokensSaida, tokensRaciocinio: i.reg.metricas.tokensRaciocinio },
            tentativas: 1,
            contrato: i.reg.r3?.contrato ?? null,
            contagensDescritivas: v ? JSON.parse(v).semantica?.contagens ?? null : null,
            indicadoresEstruturais: ind ? { essenciaisPrimeiroEmWorkshop: ind.essenciaisPrimeiroEmWorkshop, workshopsComCompetenciaSemAulaAnterior: `${ind.workshopsComCompetenciaSemAulaAnterior.length}/${ind.workshops.length}`, handoff: `${ind.handoff.mapeaveis}/${ind.handoff.aulas}` } : null,
            curriculoSha256: json ? sha(json) : null
          }
        ]
      })
    )
  })
  return path.join(dirAvaliacoes, nome)
}
