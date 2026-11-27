import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { embaralhar, mascarar, MASCARA } from '../avaliacao'
import { DIR_CENARIOS } from '../cenarios'
import { carregarInstrucoesBase } from '../prompts'
import { gravar, lerRegistros, pastaRodada, type RegistroExecucao } from '../registro'
import { curriculoEmMarkdown, legadoEmMarkdown, mapeamentoEmMarkdown, mapearParaLessonAuthor } from './apresentar'
import { unidadesEmOrdem, type Curriculo, type Problema } from './contrato'
import { lerDoPacote } from './pacote'
import { ACHADOS_ARQUITETO, ancoras, fichaArquitetoEmBranco, NOMES_ARQUITETO, CRITERIOS_ARQUITETO, PESOS_ARQUITETO } from './rubrica'

/**
 * Pacotes de avaliação externa da R3A:
 * - identificado: <rodada>/para-avaliacao-externa-curriculo.md — pedido, condições, métricas, hashes,
 *   prompts efetivos, instruções-base, schemas, fixtures, os currículos completos (legíveis e JSON),
 *   validação determinística, mapeamento para o Lesson Author, baseline legado (histórico),
 *   rubricas e âncoras, achados preliminares e limitações;
 * - cego: <rodada>/cego-r3/ — o mesmo material sem motor, métricas, configuração nem baseline; amostras
 *   por letra (embaralhadas dentro do cenário) e fichas vazias. A chave fica FORA do cego
 *   (<rodada>/chave-cego-r3.json).
 * Tudo passa pelo gravar() (redigir) e nada do contexto injetado pelos motores entra.
 */
const bloco = (s: string, lang = 'markdown'): string => `~~~~${lang}\n${s.trim()}\n~~~~`
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))
const fmtMs = (ms: number | null | undefined): string => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)
const ler = (pasta: string, nome: string): string | null => (fs.existsSync(path.join(pasta, nome)) ? fs.readFileSync(path.join(pasta, nome), 'utf8') : null)

interface Item {
  pasta: string
  reg: RegistroExecucao
  curriculo: Curriculo | null
  json: string | null
  validacao: { json: { valido: boolean; erro: string | null }; estrutura: { ok: boolean; erros: string[] }; semantica: { ok: boolean; erros: number; avisos: number; problemas: Problema[]; contagens: Record<string, number> } | null; truncamento: { fimDoTurno: boolean | null; observacao: string } } | null
}

function itens(rodada: string): Item[] {
  return lerRegistros(rodada)
    .filter((r) => r.reg.operacao === 'curriculum-architect' && r.reg.status !== 'seco')
    .map((r) => {
      const json = ler(r.pasta, 'curriculo.json')
      const v = ler(r.pasta, 'validacao.json')
      let curriculo: Curriculo | null = null
      try {
        curriculo = json ? (JSON.parse(json) as Curriculo) : null
      } catch {
        curriculo = null
      }
      return { ...r, json, curriculo, validacao: v ? JSON.parse(v) : null }
    })
}

export function validacaoEmMarkdown(v: Item['validacao']): string {
  if (!v) return '_Sem validação registrada._'
  const L: string[] = []
  L.push(`- JSON: ${v.json.valido ? 'válido' : `**inválido** (${v.json.erro})`}`)
  L.push(`- Schema (curriculum-architect.v1): ${v.estrutura.ok ? 'conforme' : `**${v.estrutura.erros.length} erro(s)**`}`)
  for (const e of v.estrutura.erros.slice(0, 40)) L.push(`  - ${e}`)
  L.push(`- Fim do turno / truncamento: ${v.truncamento.fimDoTurno == null ? 'sem eventos' : v.truncamento.fimDoTurno ? 'turn.completed presente' : '**sem turn.completed**'} · ${v.truncamento.observacao}`)
  if (v.semantica) {
    L.push(`- Semântica determinística: ${v.semantica.erros} erro(s), ${v.semantica.avisos} aviso(s)`)
    for (const p of v.semantica.problemas) L.push(`  - ${p.nivel === 'erro' ? '**erro**' : 'aviso'} \`${p.regra}\`${p.caminho ? ` em \`${p.caminho}\`` : ''}: ${p.mensagem}`)
    L.push(`- Contagens (descritivas, não são qualidade): ${Object.entries(v.semantica.contagens).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
  }
  L.push('', '_Validação determinística: IDs, referências, grafo e cobertura ESTRUTURAL. Não prova cobertura pedagógica, profundidade, calibração nem correção técnica._')
  return L.join('\n')
}

function pedido(cego: boolean): string[] {
  return [
    '## O que eu quero de você',
    '',
    '1. Avalie cada currículo com a **rubrica do arquiteto** (seção "Rubricas e âncoras"): oito notas inteiras de 0 a 10, cada uma com justificativa e um trecho LITERAL com caminho (JSON Pointer ou ID) — ou uma ausência concreta dizendo quais unidades e campos você examinou. Não recompense tópico mencionado sem ensino especificado. Avalie a proposta curricular, não aulas que ainda não existem.',
    '2. Monte o **mapa independente de cobertura** por âncora do domínio: classifique a aplicabilidade de cada requisito ANTES de ler a proposta; depois, para cada requisito: prioridade, status (suficiente/parcial/ausente/incerto/não aplicável), IDs, evidência de ensino, evidência de avaliação e consequência da lacuna. Percentuais são indicadores, não nota.',
    `3. Registre os **achados obrigatórios**: ${Object.values(ACHADOS_ARQUITETO).join('; ')}.`,
    '4. **Condições eliminatórias** (reprovam independentemente da média): erro técnico material, contradição com restrição essencial, dependência estrutural ou semântica que torna o percurso inviável, ausência de competência essencial que inviabiliza o objetivo. JSON/schema inválido é falha funcional separada. Uma lacuna menor não reprova sozinha.',
    '5. Mantenha **separados** o resultado determinístico (validadores, já incluído) e o julgamento pedagógico. Meta preliminar 85/100; nada é aprovado automaticamente.',
    '6. Não use o tamanho do roteiro como proxy de qualidade. Uma amostra por combinação mede viabilidade, não estabilidade nem causalidade.',
    ...(cego ? ['7. As amostras estão por letra, embaralhadas dentro de cada cenário; motor, métricas e configuração foram retirados. Use uma ficha (`fichas/ficha-<letra>.json`) por amostra.'] : ['7. O currículo legado de Terraform é **comparação histórica** (outro prompt, outro contrato, perfil contaminado); não o trate como par da R3A.']),
    `${cego ? 8 : 8}. Esta avaliação será registrada como externa assistida por IA, sem aprovação humana independente. Diga o que é hipótese a testar e o que você afirma.`,
    ''
  ]
}

function rubricasEAncoras(): string[] {
  const { texto, sha256 } = lerDoPacote('RUBRICAS-R3.md')
  return [
    '## Rubricas e âncoras (somente avaliação)',
    '',
    `Arquivo do pacote externo \`RUBRICAS-R3.md\` (SHA-256 \`${sha256}\`), na íntegra. Nunca foi enviado aos motores avaliados.`,
    '',
    `Pesos do arquiteto usados pelo laboratório: ${CRITERIOS_ARQUITETO.map((k) => `${NOMES_ARQUITETO[k]} ${PESOS_ARQUITETO[k]}`).join(' · ')} (nota = Σ nota × peso / 10).`,
    '',
    bloco(texto),
    ''
  ]
}

function legado(): string[] {
  const arq = path.join(DIR_CENARIOS, 'terraform.curriculo-referencia.json')
  if (!fs.existsSync(arq)) return ['## Baseline histórico (legado)', '', '_Indisponível: o arquivo do currículo legado não foi encontrado._', '']
  const texto = fs.readFileSync(arq, 'utf8')
  const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
  const cen = JSON.parse(fs.readFileSync(path.join(DIR_CENARIOS, 'terraform.json'), 'utf8')) as { curriculoReferencia: { origem: string } }
  return [
    '## Baseline histórico (legado) — Terraform',
    '',
    `Origem registrada: ${cen.curriculoReferencia.origem}`,
    '',
    `Arquivo: \`server/estudos/lab/cenarios/terraform.curriculo-referencia.json\` (SHA-256 \`${sha(texto)}\`), íntegro e sem edição.`,
    '',
    '**Diferenças de contexto e contrato em relação à R3A** (não é par experimental; nenhuma causalidade):',
    '',
    '- Prompt: o de produção da época (roteiro da masterclass), não o Curriculum Architect V1.',
    '- Modelo/effort: Codex gpt-6.2-astra/high no ambiente native (a R3A usa medium no ambiente custom, sem busca).',
    '- Entrada: perfil com contaminação registrada pela auditoria (restrições e preferências geradas pelo sistema apresentadas como do estudante); a R3A usa o fixture limpo `terraform.json` do pacote.',
    '- Contrato: schema antigo da masterclass (partes/módulos sem IDs, sem mapa de competências, pré-requisitos por número, demonstração final em texto). A tabela de lacunas abaixo lista o que falta no formato; nada foi inventado.',
    '- Não houve chamada legada nova nesta etapa.',
    '',
    legadoEmMarkdown(JSON.parse(texto) as Record<string, unknown>, 3),
    '',
    '### JSON original do legado',
    '',
    bloco(texto, 'json'),
    ''
  ]
}

function limitacoes(): string[] {
  return [
    '## Limitações',
    '',
    '- Uma amostra por combinação (2 motores × 2 cenários): mede viabilidade do prompt e do contrato, não estabilidade, variância nem causalidade.',
    '- Os dois motores são Codex (astra e sol) em effort medium; a produção usa high e medium não reproduz high.',
    '- O contrato chega ao modelo pelo mecanismo de output schema do Codex (com as descrições dos campos). A reconstrução da entrada visível (`codex debug prompt-input`) não mostra o schema, então não há prova direta de que as descrições foram lidas; os dois motores usam o mesmo mecanismo.',
    '- A validação determinística prova só estrutura, referências, grafo e cobertura estrutural. Profundidade, calibração, correção técnica, viabilidade e pré-requisitos semânticos dependem da leitura.',
    '- Nenhum código foi executado e nenhuma fonte externa foi consultada pelos motores (busca desabilitada). Fatos dependentes de versão (Terraform, HSK) não foram verificados pelo laboratório.',
    '- O fixture de Terraform deriva do caso real da R2 (perfil limpo); mandarim é um fixture sintético, não um estudante real.',
    '- O baseline legado veio de outro prompt, modelo/effort e contrato e de um perfil contaminado: é histórico, não comparação controlada.',
    '- A autoavaliação do arquiteto (campos do próprio currículo) não é prova de qualidade; o revisor (R3B) não foi executado.',
    ''
  ]
}

export interface ResultadoExportR3 {
  identificado: string
  cego: string
  chave: string
  amostras: number
}

export function exportarR3(rodada: string, o: { notas?: string | null; legado?: boolean; semente?: string } = {}): ResultadoExportR3 {
  const its = itens(rodada)
  if (!its.length) throw new Error(`Nenhuma execução do Curriculum Architect na rodada ${rodada}.`)
  const cenarios = [...new Set(its.map((i) => i.reg.cenario))]
  const pasta = pastaRodada(rodada)

  // ---------------- identificado ----------------
  const L: string[] = []
  L.push(`# Avaliação externa — rodada \`${rodada}\` · Curriculum Architect V1 (R3A)`, '')
  L.push('Sou o desenvolvedor de um app pessoal de estudos. Abaixo estão currículos gerados por diferentes motores com o MESMO prompt externo (Curriculum Architect V1), o MESMO fixture por cenário e o MESMO contrato JSON. O objetivo desta bateria é testar dois domínios radicalmente diferentes (Terraform e mandarim) antes de ampliar.', '')
  L.push(...pedido(false))

  L.push('## Condições e métricas', '')
  L.push('| Execução | Cenário | Motor · modelo · effort | Ambiente | Busca | Status | Duração | Tokens entrada (cache) → saída | Raciocínio | JSON | Schema | Semântica (erros/avisos) | Prompt |', '|---|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const i of its) {
    const r = i.reg
    const k = r.r3?.contrato
    L.push(
      `| \`${r.id}\` | ${r.cenario} | ${r.variante.motor} · ${r.efetivo.modelo ?? r.variante.modeloPedido} · ${r.efetivo.effort ?? r.variante.effortPedido} | ${r.variante.ambiente} | ${r.efetivo.buscaWeb ?? '—'}${r.metricas.buscasWeb ? ` (${r.metricas.buscasWeb} buscas)` : ''} | ${r.status}${r.erro ? `: ${r.erro}` : ''} | ${fmtMs(r.metricas.duracaoMs)} | ${fmtN(r.metricas.tokensEntrada)} (${fmtN(r.metricas.tokensEntradaCache)}) → ${fmtN(r.metricas.tokensSaida)} | ${fmtN(r.metricas.tokensRaciocinio)} | ${k ? (k.json.valido ? 'válido' : 'inválido') : '—'} | ${k ? (k.estrutura.ok ? 'conforme' : `${k.estrutura.erros} erro(s)`) : '—'} | ${k?.semantica ? `${k.semantica.erros}/${k.semantica.avisos}` : '—'} | \`${r.efetivo.promptHash}\` |`
    )
  }
  L.push('')
  const cli = [...new Set(its.map((i) => i.reg.efetivo.cli).filter(Boolean))]
  L.push(`- CLI: ${cli.join(', ') || '—'}. Uma tentativa por execução (sem retry). Timeout 45 min. Nenhum limite artificial de módulos.`)
  L.push('- Codex: `reasoning_output_tokens = 0` não prova ausência de raciocínio (o CLI pode não reportar). Tokens não são custo financeiro comparável.')
  const r0 = its[0].reg
  if (r0.r3) {
    const t = lerDoPacote(r0.experimental!.template)
    L.push(`- Template: \`${r0.experimental!.template}\` (SHA-256 \`${t.sha256}\`), preservado byte a byte; o frontmatter não é enviado.`)
    L.push(`- Schema: \`${r0.r3.schema.arquivo}\` (SHA-256 \`${r0.r3.schema.sha256}\`), entregue pelo \`--output-schema\` do Codex; o texto do schema não entra no prompt.`)
  }
  for (const c of cenarios) {
    const doCen = its.filter((i) => i.reg.cenario === c)
    const hashes = [...new Set(doCen.map((i) => i.reg.efetivo.promptHash))]
    const fx = doCen[0].reg.r3?.fixture
    L.push(`- ${c}: fixture \`${fx?.arquivo}\` (SHA-256 \`${fx?.sha256}\`); prompt ${hashes.length === 1 ? `idêntico entre os ${doCen.length} motores (\`${hashes[0]}\`)` : `**DIFERE** entre motores (${hashes.join(', ')})`}.`)
  }
  L.push('- Ambiente custom: instruções-base neutras (abaixo), MCP vazio, ferramentas/plugins/skills desligados por argumento, sandbox read-only, `-c web_search="disabled"`. Nenhuma configuração global alterada.', '')
  const ib = carregarInstrucoesBase('neutra-v1')
  L.push('### Instruções-base (ambiente custom)', '', bloco(ib.texto, 'text'), '')

  L.push('## Prompts efetivos', '', 'Um por cenário (o texto é idêntico entre os motores; a hash está na tabela). O que vem depois de "## Dados de entrada" é o fixture serializado: texto literal; `nulo` para null; listas vazias no nível da variável viram `[ausente: nenhum item fornecido]`; objetos em JSON com chaves em ordem alfabética.', '')
  for (const c of cenarios) {
    const p = ler(its.find((i) => i.reg.cenario === c)!.pasta, 'prompt.md') ?? ''
    L.push(`### ${c}`, '', bloco(p), '')
  }

  L.push('## Contratos JSON', '')
  for (const a of ['contratos/curriculum-architect.v1.schema.json', 'contratos/curriculum-reviewer.v1.schema.json']) {
    const s = lerDoPacote(a)
    L.push(`### \`${a}\`${a.includes('reviewer') ? ' (R3B, preparado; não usado nesta bateria)' : ''}`, '', `SHA-256 \`${s.sha256}\`.`, '', bloco(s.texto, 'json'), '')
  }

  L.push('## Fixtures', '')
  for (const c of cenarios) {
    const f = lerDoPacote(`cenarios/${c}.json`)
    L.push(`### \`cenarios/${c}.json\``, '', bloco(f.texto, 'json'), '')
  }

  L.push('## Currículos', '', 'Cada currículo aparece completo: validação determinística, apresentação legível de TODAS as unidades e campos (com o JSON Pointer de cada fase/unidade) e o exemplo de mapeamento de uma unidade para o Lesson Author V1. O JSON integral de cada um está no apêndice.', '')
  for (const i of its) {
    L.push(`### \`${i.reg.id}\``, '', `${i.reg.variante.rotulo} · cenário **${i.reg.cenario}** · status ${i.reg.status}`, '')
    L.push('#### Validação determinística', '', validacaoEmMarkdown(i.validacao), '')
    if (i.curriculo && i.validacao?.estrutura.ok) {
      L.push('#### Currículo (apresentação legível completa)', '', curriculoEmMarkdown(i.curriculo, 4).replace(/^#### /, '##### '), '')
      const aula = unidadesEmOrdem(i.curriculo).find((x) => x.u.tipo === 'aula' && x.u.prioridade === 'essencial')
      if (aula) L.push(mapeamentoEmMarkdown(mapearParaLessonAuthor(i.curriculo, aula.u.id)).replace(/^### /, '#### '), '')
    } else L.push(`_Sem apresentação legível: ${i.json ? 'o JSON não segue o schema (ver validação; o texto bruto está no apêndice)' : 'sem JSON extraído (ver resposta bruta no apêndice)'}._`, '')
  }

  if (o.legado !== false && cenarios.includes('terraform')) L.push(...legado())
  L.push(...rubricasEAncoras())
  L.push('## Achados preliminares do laboratório', '')
  L.push(o.notas?.trim() ? o.notas.trim() : '_Nenhum achado preliminar registrado nesta exportação._', '')
  L.push(...limitacoes())
  L.push('## Apêndice — JSON integral de cada currículo', '')
  for (const i of its) {
    const bruto = i.json ?? ler(i.pasta, 'resposta-bruta.txt') ?? ''
    L.push(`### \`${i.reg.id}\`${i.json ? '' : ' (resposta bruta: sem JSON válido)'}`, '', bloco(i.json ? JSON.stringify(JSON.parse(bruto), null, 2) : bruto, i.json ? 'json' : 'text'), '')
  }
  gravar(pasta, 'para-avaliacao-externa-curriculo.md', L.join('\n'))

  // ---------------- cego ----------------
  const dirCego = path.join(pasta, 'cego-r3')
  const chaveArq = path.join(pasta, 'chave-cego-r3.json')
  if (fs.existsSync(path.join(dirCego, 'fichas')) && fs.readdirSync(path.join(dirCego, 'fichas')).some((f) => JSON.parse(fs.readFileSync(path.join(dirCego, 'fichas', f), 'utf8')).total != null)) throw new Error('Há fichas cegas preenchidas: não regere o pacote cego por cima.')
  const letras = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const chave: Record<string, { execucao: string; variante: string; rotulo: string; cenario: string }> = {}
  const C: string[] = []
  let n = 0
  C.push(`# Avaliação externa CEGA — Curriculum Architect V1 (R3A)`, '')
  C.push('Currículos gerados com o MESMO prompt, o MESMO fixture por cenário e o MESMO contrato JSON, por motores ocultos. Métricas, configuração e identidade foram retiradas; nomes de motor citados no texto seriam mascarados.', '')
  C.push(...pedido(true))
  const mascaras: string[] = []
  for (const c of cenarios) {
    const doCen = embaralhar(its.filter((i) => i.reg.cenario === c), `${o.semente ?? rodada}-${c}`)
    const p = ler(doCen[0].pasta, 'prompt.md') ?? ''
    const f = lerDoPacote(`cenarios/${c}.json`)
    C.push(`## Cenário ${c}`, '', '### Prompt enviado (idêntico para todas as amostras do cenário)', '', bloco(p), '', '### Fixture', '', bloco(f.texto, 'json'), '')
    for (const i of doCen) {
      const L2 = letras[n++]
      chave[L2] = { execucao: i.reg.id, variante: i.reg.variante.id, rotulo: i.reg.variante.rotulo, cenario: c }
      C.push(`### Amostra ${L2} (${c})`, '', '#### Validação determinística', '', validacaoEmMarkdown(i.validacao), '')
      if (i.curriculo && i.validacao?.estrutura.ok) {
        const md = curriculoEmMarkdown(i.curriculo, 4).replace(/^#### /, '##### ')
        if (MASCARA.test(md)) mascaras.push(L2)
        MASCARA.lastIndex = 0
        C.push('#### Currículo (apresentação legível completa)', '', mascarar(md), '')
      } else C.push('_Sem apresentação legível (ver validação e o apêndice)._', '')
      const bruto = i.json ?? ler(i.pasta, 'resposta-bruta.txt') ?? ''
      gravar(path.join(dirCego, 'amostras'), `${L2}.curriculo.${i.json ? 'json' : 'txt'}`, mascarar(bruto))
      gravar(path.join(dirCego, 'fichas'), `ficha-${L2}.json`, fichaArquitetoEmBranco(L2, c))
    }
  }
  C.push(...rubricasEAncoras())
  C.push('## Âncoras por cenário (pré-preenchidas na matriz de cobertura das fichas)', '')
  for (const c of cenarios) {
    const a = ancoras(c)
    C.push(`### ${c}`, '', ...a.itens.map((x, i) => `${i + 1}. ${x}`), ...(a.notas.length ? ['', ...a.notas.map((x) => `_${x}_`)] : []), '')
  }
  C.push('## Apêndice — JSON integral de cada amostra', '')
  for (const [L2, k] of Object.entries(chave)) {
    const i = its.find((x) => x.reg.id === k.execucao)!
    const bruto = i.json ?? ler(i.pasta, 'resposta-bruta.txt') ?? ''
    C.push(`### Amostra ${L2}`, '', bloco(mascarar(i.json ? JSON.stringify(JSON.parse(bruto), null, 2) : bruto), i.json ? 'json' : 'text'), '')
  }
  if (mascaras.length) C.push(`_Nomes de motor mascarados nas amostras ${mascaras.join(', ')}._`, '')
  gravar(dirCego, 'para-avaliacao-cega-curriculo.md', C.join('\n'))
  gravar(pasta, 'chave-cego-r3.json', { geradoEm: new Date().toISOString(), semente: o.semente ?? rodada, aviso: 'Não abrir antes de terminar a avaliação cega. Fica fora de cego-r3/.', amostras: chave })
  return { identificado: path.join(pasta, 'para-avaliacao-externa-curriculo.md'), cego: dirCego, chave: chaveArq, amostras: n }
}

/**
 * Resumo versionável das condições de uma rodada R3 (avaliacoes/<rodada>.condicoes.json): hashes,
 * configuração efetiva, métricas e resultado dos validadores. Sem respostas, sem contexto injetado
 * pelos motores. A preservação das execuções é conferida pelo SHA-256 do manifesto local.
 */
export function condicoesR3(rodada: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): string {
  const its = itens(rodada)
  if (!its.length) throw new Error(`Nenhuma execução do Curriculum Architect na rodada ${rodada}.`)
  const pres = path.join(pastaRodada(rodada), 'preservacao-execucoes.sha256')
  const r0 = its[0].reg
  const t = lerDoPacote(r0.experimental!.template)
  const porCenario: Record<string, { fixture: { arquivo: string; sha256: string } | undefined; promptHash: string[]; identicoEntreMotores: boolean }> = {}
  for (const c of [...new Set(its.map((i) => i.reg.cenario))]) {
    const hs = [...new Set(its.filter((i) => i.reg.cenario === c).map((i) => i.reg.efetivo.promptHash ?? ''))]
    porCenario[c] = { fixture: its.find((i) => i.reg.cenario === c)!.reg.r3?.fixture, promptHash: hs, identicoEntreMotores: hs.length === 1 }
  }
  const nome = `${rodada}.condicoes.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/condicoes-rodada/1',
    rodada,
    nota: 'R3A: Curriculum Architect V1 (template externo preservado) em Terraform e mandarim, Codex astra e sol custom medium, busca desabilitada, instruções-base neutras, ferramentas opcionais desligadas. Execuções preservadas em somente leitura, fora do git; aqui só configuração, métricas, hashes e o resultado dos validadores determinísticos (que não medem qualidade pedagógica).',
    template: { arquivo: r0.experimental!.template, sha256: t.sha256 },
    schema: r0.r3?.schema,
    cenarios: porCenario,
    entregaDoContrato: 'codex --output-schema (structured output) com as descrições dos campos; o texto do schema não entra no prompt; a entrada visível reconstruída não mostra o schema.',
    preservacaoSha256: fs.existsSync(pres) ? crypto.createHash('sha256').update(fs.readFileSync(pres)).digest('hex') : null,
    execucoes: Object.fromEntries(
      its.map((i) => [
        i.reg.id,
        {
          variante: i.reg.variante.id,
          status: i.reg.status,
          erro: i.reg.erro,
          cli: i.reg.efetivo.cli,
          modeloEfetivo: i.reg.efetivo.modelo,
          effort: i.reg.efetivo.effort,
          ambiente: i.reg.variante.ambiente,
          instrucoesBase: i.reg.variante.instrucoesBase,
          condicaoBuscaWeb: i.reg.efetivo.buscaWeb,
          buscasWeb: i.reg.metricas.buscasWeb ?? null,
          promptHash: i.reg.efetivo.promptHash,
          promptCaracteres: i.reg.efetivo.promptCaracteres,
          metricas: { duracaoMs: i.reg.metricas.duracaoMs, tokensEntrada: i.reg.metricas.tokensEntrada, tokensEntradaCache: i.reg.metricas.tokensEntradaCache, tokensSaida: i.reg.metricas.tokensSaida, tokensRaciocinio: i.reg.metricas.tokensRaciocinio },
          tentativas: 1,
          contrato: i.validacao ? { json: i.validacao.json.valido, schema: i.validacao.estrutura.ok, errosSchema: i.validacao.estrutura.erros.length, semantica: i.validacao.semantica ? { erros: i.validacao.semantica.erros, avisos: i.validacao.semantica.avisos, regras: [...new Set(i.validacao.semantica.problemas.map((p) => p.regra))] } : null, fimDoTurno: i.validacao.truncamento.fimDoTurno } : null,
          contagensDescritivas: i.validacao?.semantica?.contagens ?? null,
          curriculoSha256: i.json ? crypto.createHash('sha256').update(i.json).digest('hex') : null
        }
      ])
    )
  })
  return path.join(dirAvaliacoes, nome)
}
