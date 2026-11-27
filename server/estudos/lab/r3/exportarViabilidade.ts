import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { mascarar } from '../avaliacao'
import { carregarInstrucoesBase } from '../prompts'
import { gravar, lerRegistros, pastaRodada } from '../registro'
import { curriculoEmMarkdown, mapeamentoEmMarkdown, mapearParaLessonAuthor } from './apresentar'
import { unidadesEmOrdem, type Curriculo } from './contrato'
import { PLANOS_R3 } from './executar'
import { validacaoEmMarkdown } from './exportar'
import { fichaV11EmBranco, indicadoresEmMarkdown, indicadoresEstruturais } from './indicadoresV11'
import { carregarFixture, lerManifestoDerivado } from './montar'
import { lerDoPacote } from './pacote'
import { ancoras, CRITERIOS_ARQUITETO, NOMES_ARQUITETO, PESOS_ARQUITETO } from './rubrica'

const sha256 = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
/**
 * Pacotes da última bateria isolada do Curriculum Architect V1.1 (plano r3-viabilidade): uma geração
 * por cenário com o motor candidato. Não é comparação de motores nem de versões; o objetivo é
 * viabilidade e problemas relevantes.
 * - identificado: <rodada>/para-avaliacao-externa-viabilidade.md — condições, hashes, prompt efetivo de
 *   cada cenário, fixture, validação, indicadores estruturais, foco do cenário (perguntas da mensagem),
 *   currículo legível, mapeamento de uma aula, rubrica + âncoras do cenário, JSON integral;
 * - cego: <rodada>/cego-viabilidade/ — o mesmo sem motor (e sem os prompts, que não identificam o motor
 *   mas são longos e iguais entre cenários salvo o fixture); fichas com a rubrica original + indicadores
 *   V11 + foco do cenário. A chave fica fora (<rodada>/chave-cego-viabilidade.json).
 */
const bloco = (s: string, lang = 'markdown'): string => `~~~~${lang}\n${s.trim()}\n~~~~`
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))
const fmtMs = (ms: number | null | undefined): string => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)
const ler = (p: string): string | null => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null)

/** Perguntas de verificação por cenário (mensagem de 2026-11-28), entregues ao avaliador, nunca ao motor. */
export const FOCO_VIABILIDADE: Record<string, { titulo: string; questoes: string[] }> = {
  mandarim: {
    titulo: 'Mandarim — generalização para idiomas',
    questoes: [
      'As unidades comunicativas ensinam o repertório (vocabulário, estruturas, padrões de pronúncia) antes de exigir sua aplicação?',
      'Pronúncia (pinyin, tons, contrastes) e escuta continuam ensinadas e verificadas, com limites de evidência sem áudio declarados?',
      'Fala, leitura e escrita/digitação estão presentes conforme o objetivo, sem forçar escrita manual avançada?',
      'Há reciclagem e recuperação ativa do repertório ao longo das unidades?',
      'A calibração é por habilidade (não infere domínio pela exposição ao HSK 1) e o HSK aparece versionado/pendente, sem contagens oficiais inventadas?',
      'O tipo de cada unidade é coerente com o papel (aula que ensina, workshop que aplica), em idioma?'
    ]
  },
  'escopo-curto-controle': {
    titulo: 'Terraform, escopo curto — proporcionalidade',
    questoes: [
      'O currículo se limita a count/for_each e aos fundamentos indispensáveis (endereço/estado, coleções/chaves/ordem, identidade, leitura de plano)?',
      'Inclui exemplos de inserção, remoção e renomeação e um teste curto, com a ponte de HCL necessária?',
      'Evita expandir para formação completa (AWS, governança, projeto multi-equipe, pós-graduação artificial) e evita exigir projeto amplo?',
      'A entrega final é proporcional ao objetivo da semana (revisar uma mudança simples)?',
      'A calibração usa o que o estudante declarou (init/plan/apply local) sem tratar isso como domínio demonstrado?'
    ]
  },
  'backend-jogos': {
    titulo: 'Backend de jogos multiplayer — preparar decisões arquiteturais próprias',
    questoes: [
      'Fundamentos e mecanismos (tempo real, tick, latência/jitter/perda, autoridade, replicação, predição/reconciliação, sessão, persistência) são ensinados antes de decisões?',
      'Alternativas e trade-offs são comparados sem escolher antecipadamente stack, arquitetura, protocolo, infraestrutura ou estratégia de multiplayer (decisões reservadas do fixture)?',
      'Há experimentação (protótipos pequenos, simulação de rede, bots, testes de carga) com critérios comparativos?',
      'As unidades se conectam ao projeto Unity do estudante (arena com bots, protótipo multiplayer com poucos testes) sem tratar o protótipo como prova de domínio?',
      'A entrega final produz artefatos de decisão do estudante (ADRs, diagramas, estimativas explícitas, critérios), e não uma arquitetura imposta?'
    ]
  }
}

function pedido(cego: boolean): string[] {
  return [
    '## O que eu quero de você',
    '',
    '1. Avalie cada currículo com a **rubrica original da R3A** (oito notas inteiras 0–10, evidência literal com caminho ou ausência concreta; âncoras do cenário; oito achados obrigatórios; eliminatórias).',
    '2. Preencha os **indicadores V11** aplicáveis (papel e coerência do tipo de cada unidade, rastreio, conhecimentos exigidos por workshop sem unidade anterior, aulas enciclopédicas, redundâncias, lacunas, handoff de todas as aulas, métricas).',
    '3. Responda às **questões de foco** de cada cenário (campo `focoDoCenario` da ficha), com evidência.',
    '4. Objetivo: verificar viabilidade e identificar problemas relevantes do Curriculum Architect V1.1 fora de Terraform especialista. Não é comparação de motores nem de versões (uma geração por cenário, sem controle V1). O número de unidades é livre e não é métrica de sucesso.',
    `5. Avaliação externa assistida por IA, sem aprovação humana independente.${cego ? ' As amostras estão por letra, sem motor.' : ''}`,
    ''
  ]
}

function rubricaEAncoras(cenario: string): string[] {
  const { texto, sha256: h } = lerDoPacote('RUBRICAS-R3.md')
  const a = ancoras(cenario)
  return [
    `### Âncoras do cenário (${a.secao})`,
    '',
    ...(a.itens.length ? a.itens.map((x, i) => `${i + 1}. ${x}`) : ['_Sem lista numerada: a âncora deste cenário é o parágrafo abaixo._']),
    '',
    ...a.notas.map((x) => `_${x}_`),
    '',
    `_Fonte: \`RUBRICAS-R3.md\` (SHA-256 \`${h}\`); ${texto.length} caracteres._`,
    ''
  ]
}

function rubricaGeral(): string[] {
  const { texto, sha256: h } = lerDoPacote('RUBRICAS-R3.md')
  return ['## Rubrica original da R3A (somente avaliação)', '', `Trecho do \`RUBRICAS-R3.md\` (SHA-256 \`${h}\`). Pesos: ${CRITERIOS_ARQUITETO.map((k) => `${NOMES_ARQUITETO[k]} ${PESOS_ARQUITETO[k]}`).join(' · ')} (nota = Σ nota × peso / 10).`, '', bloco(texto.split('## 2. Âncoras de domínio')[0]), '']
}

/** Aproximações determinísticas específicas do cenário (descritivas; a leitura decide). */
export function proxiesDoCenario(cenario: string, c: Curriculo): string[] {
  const L: string[] = []
  if (cenario === 'backend-jogos') {
    const f = carregarFixture('backend-jogos')
    const reservadas = ((f.variaveis.restricoes_e_preferencias as { decisoesReservadas: string[] }).decisoesReservadas ?? []) as string[]
    L.push('- Decisões reservadas no fixture × `decisoesEmAberto` do currículo (o laboratório só lista; se o currículo fecha alguma decisão reservada é leitura):')
    for (const d of reservadas) L.push(`  - fixture: ${d}`)
    for (const d of c.decisoesEmAberto) L.push(`  - currículo: ${d}`)
  }
  if (cenario === 'escopo-curto-controle') {
    const ind = indicadoresEstruturais(c)
    L.push(`- Tamanho (descritivo; não é métrica de sucesso): ${ind.contagens.unidades} unidades em ${c.fases.length} fase(s), ${c.competencias.length} competências, entrega final com ${c.entregaFinal.criterios.length} critério(s).`)
  }
  if (cenario === 'mandarim') {
    const ord = unidadesEmOrdem(c).map((x) => x.u)
    L.push(`- Tipos em ordem: ${ord.map((u) => `${u.id}:${u.tipo[0]}`).join(' ')} (a = aula, w = workshop, d = diagnóstico).`)
  }
  return L
}

interface ItemV {
  pasta: string
  reg: ReturnType<typeof lerRegistros>[number]['reg']
  json: string | null
  curriculo: Curriculo | null
  validacao: { estrutura: { ok: boolean } } & Record<string, unknown>
}

function itens(rodada: string): ItemV[] {
  const its = lerRegistros(rodada)
    .filter((r) => r.reg.operacao === 'curriculum-architect' && r.reg.status !== 'seco')
    .map((r) => {
      const json = ler(path.join(r.pasta, 'curriculo.json'))
      const v = ler(path.join(r.pasta, 'validacao.json'))
      return { pasta: r.pasta, reg: r.reg, json, curriculo: json ? (JSON.parse(json) as Curriculo) : null, validacao: v ? JSON.parse(v) : null }
    })
  const ordem = (PLANOS_R3['r3-viabilidade'].combinacoes ?? []).map((x) => x.cenario)
  return its.sort((a, b) => ordem.indexOf(a.reg.cenario) - ordem.indexOf(b.reg.cenario))
}

export function exportarViabilidade(rodada: string, o: { notas?: string | null } = {}): { identificado: string; cego: string; chave: string } {
  const its = itens(rodada)
  if (its.length !== 3) throw new Error(`Esperadas 3 execuções do arquiteto em ${rodada}; há ${its.length}.`)
  const pasta = pastaRodada(rodada)
  const man = lerManifestoDerivado('curriculum-architect-v1.1')
  const plano = PLANOS_R3['r3-viabilidade']

  // ---------------- identificado ----------------
  const L: string[] = []
  L.push(`# Avaliação externa — rodada \`${rodada}\` · Curriculum Architect V1.1, bateria de viabilidade`, '')
  L.push('Três currículos, uma geração por cenário com o motor candidato. Fixtures originais, schema original, ambiente custom, effort medium, busca e ferramentas opcionais desabilitadas, sem rubricas/âncoras nem quotas nas entradas. Sem controles V1 e sem comparação de motores.', '')
  L.push(...pedido(false))
  L.push('## Condições e métricas', '')
  L.push('| Cenário | Objetivo da verificação | Motor · modelo · effort | Duração | Tokens entrada (cache) → saída | Raciocínio | JSON | Schema | Semântica (erros/avisos) | Prompt (hash) |', '|---|---|---|---|---|---|---|---|---|---|')
  for (const i of its) {
    const r = i.reg
    const k = r.r3?.contrato
    const obj = plano.combinacoes?.find((x) => x.cenario === r.cenario)?.objetivo ?? ''
    L.push(`| ${r.cenario} | ${obj} | ${r.variante.motor} · ${r.efetivo.modelo} · ${r.efetivo.effort} | ${fmtMs(r.metricas.duracaoMs)} | ${fmtN(r.metricas.tokensEntrada)} (${fmtN(r.metricas.tokensEntradaCache)}) → ${fmtN(r.metricas.tokensSaida)} | ${fmtN(r.metricas.tokensRaciocinio)} | ${k?.json.valido ? 'válido' : 'inválido'} | ${k?.estrutura.ok ? 'conforme' : `${k?.estrutura.erros} erro(s)`} | ${k?.semantica ? `${k.semantica.erros}/${k.semantica.avisos}` : '—'} | \`${r.efetivo.promptHash}\` |`)
  }
  L.push('')
  L.push(`- CLI ${[...new Set(its.map((i) => i.reg.efetivo.cli))].join(', ')}; ambiente custom (instruções-base neutras, MCP vazio, ferramentas/plugins/skills desligados), busca desabilitada; uma tentativa; timeout 45 min.`)
  L.push(`- Prompt: Curriculum Architect V1.1 \`derivados/curriculum-architect-v1.1/${man.arquivo}\` (SHA-256 \`${man.sha256}\`), o mesmo template nos três; só o fixture muda. V1 preservado (\`${lerDoPacote('prompts/curriculum-architect.v1.md').sha256}\`).`)
  L.push(`- Schema \`contratos/curriculum-architect.v1.schema.json\` (\`${lerDoPacote('contratos/curriculum-architect.v1.schema.json').sha256}\`).`)
  for (const i of its) L.push(`- Fixture \`cenarios/${i.reg.cenario}.json\` (\`${lerDoPacote(`cenarios/${i.reg.cenario}.json`).sha256}\`).`)
  L.push('', '### Instruções-base (ambiente custom)', '', bloco(carregarInstrucoesBase('neutra-v1').texto, 'text'), '')
  L.push(...rubricaGeral())
  for (const i of its) {
    const foco = FOCO_VIABILIDADE[i.reg.cenario]
    L.push(`## ${foco.titulo} — \`${i.reg.id}\``, '', `${i.reg.variante.rotulo} · status ${i.reg.status}${i.reg.erro ? `: ${i.reg.erro}` : ''}`, '')
    L.push('### Questões de foco (para o avaliador)', '', ...foco.questoes.map((q, n) => `${n + 1}. ${q}`), '')
    L.push(...rubricaEAncoras(i.reg.cenario))
    L.push('### Fixture', '', bloco(lerDoPacote(`cenarios/${i.reg.cenario}.json`).texto, 'json'), '')
    L.push('### Prompt efetivo', '', bloco(ler(path.join(i.pasta, 'prompt.md')) ?? ''), '')
    L.push('### Validação determinística', '', validacaoEmMarkdown(i.validacao as never), '')
    if (i.curriculo && i.validacao?.estrutura.ok) {
      L.push('### Indicadores estruturais (aproximações)', '', indicadoresEmMarkdown(indicadoresEstruturais(i.curriculo)), '', ...proxiesDoCenario(i.reg.cenario, i.curriculo), '')
      L.push('### Currículo (apresentação legível completa)', '', curriculoEmMarkdown(i.curriculo, 4), '')
      const aula = unidadesEmOrdem(i.curriculo).find((x) => x.u.tipo === 'aula' && x.u.prioridade === 'essencial')
      if (aula) L.push(mapeamentoEmMarkdown(mapearParaLessonAuthor(i.curriculo, aula.u.id)).replace(/^### /, '#### '), '')
    } else L.push('_Sem apresentação legível (ver validação e apêndice)._', '')
  }
  L.push('## Achados preliminares do laboratório', '', o.notas?.trim() || '_Nenhum achado preliminar registrado nesta exportação._', '')
  L.push('## Limitações', '', '- Uma geração por cenário: não estabelece estabilidade nem superioridade entre motores (não é o objetivo).', '- Medium; nada executado; busca desabilitada.', '- Os indicadores estruturais são aproximações por IDs; papel e coerência de cada unidade são da leitura.', '')
  L.push('## Apêndice — JSON integral', '')
  for (const i of its) L.push(`### \`${i.reg.id}\``, '', bloco(i.json ? JSON.stringify(JSON.parse(i.json), null, 2) : ler(path.join(i.pasta, 'resposta-bruta.txt')) ?? '', i.json ? 'json' : 'text'), '')
  gravar(pasta, 'para-avaliacao-externa-viabilidade.md', L.join('\n'))

  // ---------------- cego ----------------
  const dirC = path.join(pasta, 'cego-viabilidade')
  if (fs.existsSync(path.join(dirC, 'fichas')) && fs.readdirSync(path.join(dirC, 'fichas')).some((x) => JSON.parse(fs.readFileSync(path.join(dirC, 'fichas', x), 'utf8')).total != null)) throw new Error('Há fichas cegas preenchidas: não regere o pacote cego por cima.')
  const chave: Record<string, { execucao: string; variante: string; cenario: string; rotulo: string }> = {}
  const C: string[] = []
  C.push('# Avaliação externa CEGA — Curriculum Architect, bateria de viabilidade (três cenários)', '')
  C.push('Três currículos, um por cenário, sem identificação do motor. Avalie cada um com a rubrica original, os indicadores V11 e as questões de foco do cenário.', '')
  C.push(...pedido(true), ...rubricaGeral())
  its.forEach((i, n) => {
    const X = 'ABC'[n]
    const foco = FOCO_VIABILIDADE[i.reg.cenario]
    chave[X] = { execucao: i.reg.id, variante: i.reg.variante.id, cenario: i.reg.cenario, rotulo: i.reg.variante.rotulo }
    C.push(`## Amostra ${X} — ${foco.titulo}`, '', '### Questões de foco', '', ...foco.questoes.map((q, k) => `${k + 1}. ${q}`), '')
    C.push(...rubricaEAncoras(i.reg.cenario))
    C.push('### Fixture', '', bloco(lerDoPacote(`cenarios/${i.reg.cenario}.json`).texto, 'json'), '')
    C.push('### Validação determinística', '', validacaoEmMarkdown(i.validacao as never), '')
    if (i.curriculo && i.validacao?.estrutura.ok) {
      C.push('### Indicadores estruturais (aproximações)', '', indicadoresEmMarkdown(indicadoresEstruturais(i.curriculo)), '', ...proxiesDoCenario(i.reg.cenario, i.curriculo), '')
      C.push('### Currículo (apresentação legível completa)', '', mascarar(curriculoEmMarkdown(i.curriculo, 4)), '')
      gravar(path.join(dirC, 'fichas'), `ficha-${X}.json`, fichaV11EmBranco(X, i.curriculo, i.reg.cenario, foco.questoes.map((questao) => ({ questao, resposta: '', evidencia: '' }))))
    }
    gravar(path.join(dirC, 'amostras'), `${X}.curriculo.json`, mascarar(i.json ?? ''))
  })
  C.push('## Apêndice — JSON integral', '')
  for (const [X, k] of Object.entries(chave)) {
    const i = its.find((x) => x.reg.id === k.execucao)!
    C.push(`### Amostra ${X}`, '', bloco(mascarar(i.json ? JSON.stringify(JSON.parse(i.json), null, 2) : ''), 'json'), '')
  }
  gravar(dirC, 'para-avaliacao-cega-viabilidade.md', C.join('\n'))
  gravar(pasta, 'chave-cego-viabilidade.json', { geradoEm: new Date().toISOString(), aviso: 'Não abrir antes de terminar a avaliação cega. Fica fora de cego-viabilidade/. Letras na ordem dos cenários do plano (o cenário não é segredo; o motor é).', amostras: chave })
  return { identificado: path.join(pasta, 'para-avaliacao-externa-viabilidade.md'), cego: dirC, chave: path.join(pasta, 'chave-cego-viabilidade.json') }
}

/** Resumo versionável da bateria (sem respostas). */
export function condicoesViabilidade(rodada: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): string {
  const its = itens(rodada)
  const man = lerManifestoDerivado('curriculum-architect-v1.1')
  const pres = path.join(pastaRodada(rodada), 'preservacao-execucoes.sha256')
  const nome = `${rodada}.condicoes.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/condicoes-rodada/1',
    rodada,
    nota: 'Última bateria isolada do Curriculum Architect V1.1 (plano r3-viabilidade): uma geração por cenário com o motor candidato. Fixtures e schema originais, ambiente custom, busca desabilitada, sem rubricas/âncoras/quotas. Sem respostas aqui; execuções preservadas em somente leitura, fora do git.',
    v11: { arquivo: `derivados/curriculum-architect-v1.1/${man.arquivo}`, sha256: man.sha256 },
    preservacaoSha256: fs.existsSync(pres) ? sha256(fs.readFileSync(pres, 'utf8')) : null,
    execucoes: Object.fromEntries(
      its.map((i) => {
        const ind = i.curriculo && i.validacao?.estrutura.ok ? indicadoresEstruturais(i.curriculo) : null
        return [
          i.reg.id,
          {
            cenario: i.reg.cenario,
            variante: i.reg.variante.id,
            status: i.reg.status,
            erro: i.reg.erro,
            cli: i.reg.efetivo.cli,
            modeloEfetivo: i.reg.efetivo.modelo,
            effort: i.reg.efetivo.effort,
            condicaoBuscaWeb: i.reg.efetivo.buscaWeb,
            buscasWeb: i.reg.metricas.buscasWeb ?? null,
            promptHash: i.reg.efetivo.promptHash,
            fixtureSha256: i.reg.r3?.fixture.sha256 ?? null,
            metricas: { duracaoMs: i.reg.metricas.duracaoMs, tokensEntrada: i.reg.metricas.tokensEntrada, tokensEntradaCache: i.reg.metricas.tokensEntradaCache, tokensSaida: i.reg.metricas.tokensSaida, tokensRaciocinio: i.reg.metricas.tokensRaciocinio },
            tentativas: 1,
            contrato: i.reg.r3?.contrato ?? null,
            indicadoresEstruturais: ind ? { contagens: ind.contagens, essenciaisPrimeiroEmWorkshop: ind.essenciaisPrimeiroEmWorkshop, workshopsComCompetenciaSemAulaAnterior: `${ind.workshopsComCompetenciaSemAulaAnterior.length}/${ind.workshops.length}`, handoff: `${ind.handoff.mapeaveis}/${ind.handoff.aulas}` } : null,
            curriculoSha256: i.json ? sha256(i.json) : null
          }
        ]
      })
    )
  })
  return path.join(dirAvaliacoes, nome)
}
