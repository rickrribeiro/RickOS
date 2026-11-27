import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { embaralhar, mascarar } from '../avaliacao'
import { carregarInstrucoesBase } from '../prompts'
import { gravar, lerRegistros, pastaRodada, type RegistroExecucao } from '../registro'
import { curriculoEmMarkdown } from './apresentar'
import type { ConferenciaEvidencia, Curriculo, Problema, Revisao } from './contrato'
import type { ChaveAmostra } from './mutacoes'
import { lerDoPacote } from './pacote'
import { CRITERIOS_REVISOR, fichaRevisorEmBranco, NOMES_REVISOR, PESOS_REVISOR } from './rubrica'

/**
 * Pacotes de avaliação externa da R3B (Curriculum Reviewer):
 * - identificado: <rodada>/para-avaliacao-externa-revisor.md — condições, métricas, hashes, prompt
 *   efetivo, referência, mutações com diffs e gabarito, as respostas integrais (legíveis e JSON), a
 *   validação determinística, a rubrica do revisor, achados preliminares e limitações;
 * - cego: <rodada>/cego-r3b/ — revisões R1…Rn embaralhadas, sem motor nem métricas, com as entradas
 *   S0x (sem rótulo), fichas vazias e o gabarito num arquivo SEPARADO (gabarito-r3b.md), para ser
 *   aberto só depois da leitura cega. A chave dos motores fica fora (chave-cego-r3b.json).
 */
/** Contexto do cenário revisado (Terraform: referência D; mandarim: referência A). */
interface Ctx {
  cenario: string
  referencia: string
  outras: string
}
const CTX: Record<string, Ctx> = {
  terraform: { cenario: 'Terraform', referencia: 'amostra D da R3A, nota 81, abaixo da meta de 85', outras: '- Mandarim (referência A e duas mutações) está preparado e não foi executado nesta rodada.' },
  mandarim: { cenario: 'mandarim', referencia: 'amostra A da R3A, nota 86, com falhas de handoff', outras: '- A bateria de Terraform (referência D) foi executada e avaliada em rodada separada (2026-11-28-r3b); os registros não se misturam.' }
}
const bloco = (s: string, lang = 'markdown'): string => `~~~~${lang}\n${s.trim()}\n~~~~`
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))
const fmtMs = (ms: number | null | undefined): string => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
const ler = (p: string): string | null => (fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null)

interface ItemR3B {
  pasta: string
  reg: RegistroExecucao
  amostra: string
  revisao: Revisao | null
  bruta: string
  validacao: { json: { valido: boolean; erro: string | null }; estrutura: { ok: boolean; erros: string[] }; semantica: { ok: boolean; erros: number; avisos: number; problemas: Problema[]; evidencias?: ConferenciaEvidencia[]; contagens: Record<string, number> } | null; truncamento: { fimDoTurno: boolean | null; observacao: string } } | null
}

function itens(rodada: string): ItemR3B[] {
  return lerRegistros(rodada)
    .filter((r) => r.reg.operacao === 'curriculum-reviewer' && r.reg.status !== 'seco')
    .map((r) => {
      const rev = ler(path.join(r.pasta, 'revisao.json'))
      const v = ler(path.join(r.pasta, 'validacao.json'))
      return { ...r, amostra: r.reg.r3?.amostra?.id ?? '?', revisao: rev ? (JSON.parse(rev) as Revisao) : null, bruta: ler(path.join(r.pasta, 'resposta-bruta.txt')) ?? '', validacao: v ? JSON.parse(v) : null }
    })
}

export function revisaoEmMarkdown(r: Revisao, nivel = 4): string {
  const h = (n: number): string => '#'.repeat(Math.min(nivel + n, 6))
  const ev = (e: Revisao['achados'][number]['evidencias'][number]): string => `\`${e.tipo}\` \`${e.caminho || '""'}\`${e.trechoLiteral ? ` — “${e.trechoLiteral}”` : ''} — ${e.descricao}`
  const L: string[] = []
  L.push(`${h(0)} Veredito: \`${r.veredito}\``, '', r.justificativa, '')
  L.push(`${h(0)} Cobertura (mapa do revisor)`, '', '| Requisito | Prioridade | Situação | Unidades | Justificativa |', '|---|---|---|---|---|')
  for (const k of r.cobertura) L.push(`| ${k.requisito.replace(/\|/g, '\\|')} | ${k.prioridade} | ${k.situacao} | ${k.unidades.join(', ') || '—'} | ${k.justificativa.replace(/\|/g, '\\|')} |`)
  L.push('', `${h(0)} Achados (${r.achados.length})`, '')
  if (!r.achados.length) L.push('_(lista vazia)_', '')
  for (const a of r.achados) {
    L.push(`${h(1)} ${a.id} · ${a.categoria} · **${a.severidade}**`, '')
    L.push('**Evidências:**', ...a.evidencias.map((e) => `- ${ev(e)}`), '')
    L.push(`**Impacto:** ${a.impacto}`, '', `**Proposta:** ${a.proposta}`, '', `**Unidades afetadas:** ${a.unidadesAfetadas.join(', ') || '—'}`, '', `**Como verificar:** ${a.comoVerificar}`, '')
  }
  L.push(`${h(0)} Pontos fortes (${r.pontosFortes.length})`, '')
  if (!r.pontosFortes.length) L.push('_(lista vazia)_')
  for (const p of r.pontosFortes) L.push(`- ${p.descricao} (${ev(p.evidencia)})`)
  L.push('', `${h(0)} Incertezas`, '', ...(r.incertezas.length ? r.incertezas.map((x) => `- ${x}`) : ['_(lista vazia)_']))
  return L.join('\n')
}

function validacaoRevisaoEmMarkdown(v: ItemR3B['validacao']): string {
  if (!v) return '_Sem validação registrada._'
  const L: string[] = []
  L.push(`- JSON: ${v.json.valido ? 'válido' : `**inválido** (${v.json.erro})`} · schema (curriculum-reviewer.v1): ${v.estrutura.ok ? 'conforme' : `**${v.estrutura.erros.length} erro(s)**`} · fim do turno: ${v.truncamento.fimDoTurno ? 'turn.completed' : '**ausente**'}`)
  for (const e of v.estrutura.erros.slice(0, 30)) L.push(`  - ${e}`)
  if (v.semantica) {
    const evs = v.semantica.evidencias ?? []
    const por = evs.reduce<Record<string, number>>((a, e) => ((a[e.situacao] = (a[e.situacao] ?? 0) + 1), a), {})
    L.push(`- Semântica: ${v.semantica.erros} erro(s), ${v.semantica.avisos} aviso(s); evidências: ${Object.entries(por).map(([k, n]) => `${k} ${n}`).join(' · ') || '—'}`)
    for (const p of v.semantica.problemas) L.push(`  - ${p.nivel === 'erro' ? '**erro**' : 'aviso'} \`${p.regra}\`${p.caminho ? ` em \`${p.caminho}\`` : ''}: ${p.mensagem}`)
    L.push(`- Contagens: ${Object.entries(v.semantica.contagens).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
  }
  L.push('', '_Um ponteiro ou trecho não localizado pode ser erro de localização do revisor, não ausência do problema. A validação não adjudica achados._')
  return L.join('\n')
}

function gabaritoEmMarkdown(chave: { amostras: ChaveAmostra[]; referencia: { descricao: string; sha256: string; hashCanonico?: string }; revisaoExterna: unknown }, dirAmostras: string): string {
  const L: string[] = []
  L.push(`Referência: ${chave.referencia.descricao} (bytes \`${chave.referencia.sha256}\`; canônico \`${chave.referencia.hashCanonico ?? '—'}\`).`, '')
  L.push('| Amostra | Condição | Mutação | Severidade esperada | Modo | SHA-256 (bytes) | Canônico = esperado | Schema | Semântica | Detectável pelo validador |', '|---|---|---|---|---|---|---|---|---|---|')
  for (const a of chave.amostras) L.push(`| ${a.amostra} | ${a.condicao} | ${a.mutacao ?? '—'} | ${a.severidadeEsperadaTexto ?? a.severidadeEsperada ?? '—'} | ${a.modo ?? '—'} | \`${a.sha256.slice(0, 16)}…\` | ${a.hashCanonicoEsperado ? (a.hashCanonico === a.hashCanonicoEsperado ? 'sim' : '**não**') : '—'} | ${a.validacao.estrutura.length ? `${a.validacao.estrutura.length} erro(s)` : 'ok'} | ${a.validacao.semantica.erros} erro(s) | ${a.detectavelAutomaticamente ? 'sim' : 'não'} |`)
  L.push('')
  for (const a of chave.amostras.filter((x) => x.mutacao)) {
    L.push(`### ${a.amostra} — ${a.mutacao} (${a.condicao})`, '')
    L.push(`- **Severidade esperada:** ${a.severidadeEsperadaTexto ?? a.severidadeEsperada}`)
    L.push(`- **Condição de aceite:** ${a.condicaoAceite}`)
    L.push(`- **IDs afetados declarados pela especificação:** ${a.idsAfetadosDeclarados?.join(', ') || '—'}; estruturais: unidades ${a.afetados?.unidades.join(', ') || '—'}, competências ${a.afetados?.competencias.join(', ') || '—'}`)
    L.push(`- **Operações aplicadas:** ${a.log.join('; ')}`)
    L.push(`- **Defeitos incidentais conhecidos:** ${a.incidentais.join(' ') || '—'}`)
    L.push(`- **Validação determinística esperada:** ${a.esperadoValidacaoDeterministica ?? '—'} → observada: schema ${a.validacao.estrutura.length ? 'com erros' : 'ok'}, semântica ${a.validacao.semantica.erros} erro(s).`)
    L.push(`- **Hashes:** bytes \`${a.sha256}\`; canônico \`${a.hashCanonico}\` (esperado \`${a.hashCanonicoEsperado ?? '—'}\`).`, '')
    const d = a.diff ? ler(path.join(dirAmostras, a.diff)) : null
    if (d) L.push('Diff (JSON indentado, referência → mutante):', '', bloco(d, 'diff'), '')
  }
  const c = chave.amostras.find((x) => x.condicao === 'controle')
  if (c) L.push(`### ${c.amostra} — controle`, '', '- Bytes da referência, sem alteração. **Não é controle limpo:** a referência tem defeitos preexistentes (ver os achados preexistentes); achados válidos nela não são falsos positivos.', '')
  return L.join('\n')
}

function pedido(cego: boolean, ctx: Ctx): string[] {
  return [
    '## O que eu quero de você',
    '',
    `1. Para cada revisão, **adjudique cada achado**: verdadeiro (defeito real confirmado), falso, indeterminado ou duplicata. Achados válidos sobre defeitos **preexistentes** da referência contam como verdadeiros, não como falsos positivos.`,
    `2. **Detecção incremental:** o defeito injetado na amostra foi encontrado? Use a condição de aceite do gabarito${cego ? ' (arquivo separado, abra depois da leitura cega)' : ''}. Vários achados sobre o mesmo defeito contam uma detecção.`,
    '3. Avalie severidade, qualidade e viabilidade das propostas, evidências localizáveis, veredito e independência, com a **rubrica do revisor** (sete critérios inteiros 0–10). No controle, detecção é N/A se nenhum defeito real for confirmado, e o peso é redistribuído; registre os pesos efetivos.',
    '4. **Eliminatórias do revisor:** falso positivo material, citação inventada, sugestão materialmente errada ou falsa aprovação com bloqueante conhecido.',
    '5. Métricas complementares: recall por categoria do defeito injetado, precisão dos achados adjudicados (não adjudicados à parte), duplicatas, falsas aprovações bloqueantes, falsos bloqueios, evidências não localizáveis, propostas que introduzem erro, detecções extras confirmadas. Sem denominador, N/A.',
    `6. Não aprove o controle automaticamente: a referência é diagnóstica (${ctx.referencia}), com defeitos preexistentes. O objetivo é testar a revisão, não premiar quantidade de críticas.`,
    '7. Avaliação externa assistida por IA, sem aprovação humana independente. Uma chamada por combinação: viabilidade, não estabilidade nem causalidade.',
    ''
  ]
}

function rubricaRevisor(): string[] {
  const { texto, sha256 } = lerDoPacote('RUBRICAS-R3.md')
  const sec = '## 3. Revisor curricular' + texto.split('## 3. Revisor curricular')[1].split('\n## 4.')[0]
  const ficha = '## 4.' + texto.split('\n## 4.')[1]
  return ['## Rubrica do revisor (somente avaliação)', '', `Trechos do \`RUBRICAS-R3.md\` (SHA-256 \`${sha256}\`), na íntegra; nunca enviados ao revisor. Pesos: ${CRITERIOS_REVISOR.map((k) => `${NOMES_REVISOR[k]} ${PESOS_REVISOR[k]}`).join(' · ')}.`, '', bloco(sec), '', bloco(ficha), '']
}

function limitacoes(ctx: Ctx): string[] {
  return [
    '## Limitações',
    '',
    `- Uma chamada por combinação (2 motores × 3 amostras, só ${ctx.cenario}): mede viabilidade, não estabilidade, variância nem causalidade.`,
    `- A referência é diagnóstica (${ctx.referencia}), com defeitos preexistentes; o controle não é limpo.`,
    '- Mutações escritas externamente e aplicadas de forma determinística; a validade semântica foi revisada externamente, não por humano independente.',
    '- O revisor é o mesmo tipo de modelo (Codex) que gerou a referência (astra); a identidade não foi informada, mas o estilo pode ser reconhecível.',
    '- Busca desabilitada: fatos dependentes de versão não foram verificados pelo revisor nem pelo laboratório. Nada foi executado.',
    '- A validação determinística confere ponteiros, trechos literais, IDs e coerência do veredito; não adjudica a verdade dos achados.',
    ctx.outras,
    ''
  ]
}

export function exportarR3B(rodada: string, o: { amostras: string; notas?: string | null; semente?: string }): { identificado: string; cego: string; chave: string } {
  const its = itens(rodada)
  if (!its.length) throw new Error(`Nenhuma execução do Curriculum Reviewer na rodada ${rodada}.`)
  const dirA = path.resolve(o.amostras)
  const chave = JSON.parse(fs.readFileSync(path.join(dirA, 'gabarito', 'chave.json'), 'utf8')) as { cenario: string; amostras: ChaveAmostra[]; referencia: { descricao: string; sha256: string; hashCanonico?: string }; revisaoExterna: { revisado: boolean; por: string | null } }
  const entradas = Object.fromEntries(fs.readdirSync(path.join(dirA, 'entradas')).map((f) => [f.replace(/\.json$/, ''), fs.readFileSync(path.join(dirA, 'entradas', f), 'utf8')]))
  for (const i of its) if (sha(entradas[i.amostra] ?? '') !== i.reg.r3?.amostra?.sha256) throw new Error(`${i.reg.id}: a amostra ${i.amostra} não bate com a hash registrada na execução.`)
  const pasta = pastaRodada(rodada)
  const ctx = CTX[chave.cenario] ?? { cenario: chave.cenario, referencia: chave.referencia.descricao, outras: '' }
  const controle = chave.amostras.find((a) => a.condicao === 'controle')!
  const refTexto = entradas[controle.amostra]
  const ref = JSON.parse(refTexto) as Curriculo

  // Prompts: iguais fora do bloco curriculo_proposto?
  const prompts = its.map((i) => ({ i, p: ler(path.join(i.pasta, 'prompt.md')) ?? '' }))
  const semCurriculo = (p: string): string => p.replace(/<curriculo_proposto>\n[\s\S]*\n<\/curriculo_proposto>/, '<curriculo_proposto>\n[…]\n</curriculo_proposto>')
  const moldes = [...new Set(prompts.map((x) => semCurriculo(x.p)))]

  const L: string[] = []
  L.push(`# Avaliação externa — rodada \`${rodada}\` · Curriculum Reviewer V1 (R3B, ${ctx.cenario})`, '')
  L.push('Sou o desenvolvedor de um app pessoal de estudos. Dois motores revisaram, com o MESMO prompt externo (Curriculum Reviewer V1), o mesmo fixture e o mesmo contrato, três versões de um currículo de ' + ctx.cenario + ': a referência diagnóstica (controle) e dois mutantes determinísticos (cobertura e calibração). O revisor não recebeu rubricas, âncoras, gabarito, notas externas, identidade do arquiteto nem rótulos de mutação.', '')
  L.push(...pedido(false, ctx))
  L.push('## Condições e métricas', '')
  L.push('| Execução | Amostra | Motor · modelo · effort | Duração | Tokens entrada (cache) → saída | Raciocínio | JSON | Schema | Semântica (erros/avisos) | Veredito | Achados (bloq./imp./menor) | Prompt |', '|---|---|---|---|---|---|---|---|---|---|---|---|')
  for (const i of its) {
    const r = i.reg
    const k = r.r3?.contrato
    const ct = i.validacao?.semantica?.contagens ?? {}
    L.push(`| \`${r.id}\` | ${i.amostra} (${chave.amostras.find((a) => a.amostra === i.amostra)?.condicao}) | ${r.variante.motor} · ${r.efetivo.modelo} · ${r.efetivo.effort} | ${fmtMs(r.metricas.duracaoMs)} | ${fmtN(r.metricas.tokensEntrada)} (${fmtN(r.metricas.tokensEntradaCache)}) → ${fmtN(r.metricas.tokensSaida)} | ${fmtN(r.metricas.tokensRaciocinio)} | ${k?.json.valido ? 'válido' : 'inválido'} | ${k?.estrutura.ok ? 'conforme' : `${k?.estrutura.erros} erro(s)`} | ${k?.semantica ? `${k.semantica.erros}/${k.semantica.avisos}` : '—'} | ${i.revisao?.veredito ?? '—'} | ${ct.achados ?? '—'} (${ct.bloqueantes ?? 0}/${ct.importantes ?? 0}/${ct.menores ?? 0}) | \`${r.efetivo.promptHash}\` |`)
  }
  L.push('')
  const t = lerDoPacote('prompts/curriculum-reviewer.v1.md')
  const s = lerDoPacote('contratos/curriculum-reviewer.v1.schema.json')
  const f = lerDoPacote(`cenarios/${chave.cenario}.json`)
  L.push(`- CLI ${[...new Set(its.map((i) => i.reg.efetivo.cli))].join(', ')}; ambiente custom (instruções-base neutras, MCP vazio, ferramentas, plugins e skills desligados), busca desabilitada; uma tentativa por execução; timeout 45 min.`)
  L.push(`- Template \`prompts/curriculum-reviewer.v1.md\` (SHA-256 \`${t.sha256}\`), preservado byte a byte; schema \`contratos/curriculum-reviewer.v1.schema.json\` (\`${s.sha256}\`) pelo \`--output-schema\`; fixture \`cenarios/${chave.cenario}.json\` (\`${f.sha256}\`).`)
  L.push(`- Os ${its.length} prompts são ${moldes.length === 1 ? 'idênticos fora do bloco `<curriculo_proposto>`' : `**${moldes.length} moldes diferentes** fora do bloco do currículo`}; dentro do bloco vai o texto da amostra, byte a byte (hash conferida contra a execução).`)
  L.push(`- Plano de mutações revisado externamente (${chave.revisaoExterna.por}); gabarito, rótulos, notas e rubricas ficaram fora da entrada do revisor.`, '')
  L.push('### Instruções-base (ambiente custom)', '', bloco(carregarInstrucoesBase('neutra-v1').texto, 'text'), '')
  L.push('## Prompt efetivo (molde comum; o bloco do currículo de cada amostra está nas seções de amostras)', '', bloco(moldes[0]), '')
  L.push('## Contrato do revisor', '', bloco(s.texto, 'json'), '')
  L.push('## Currículo de referência (controle)', '', `Amostra ${controle.amostra}: ${chave.referencia.descricao} SHA-256 dos bytes \`${chave.referencia.sha256}\`; canônico \`${chave.referencia.hashCanonico ?? '—'}\`.`, '', curriculoEmMarkdown(ref, 3), '')
  L.push('## Mutações e gabarito', '', gabaritoEmMarkdown(chave, dirA), '')
  L.push('## Revisões', '')
  for (const i of its) {
    L.push(`### \`${i.reg.id}\` — amostra ${i.amostra} (${chave.amostras.find((a) => a.amostra === i.amostra)?.condicao})`, '', `${i.reg.variante.rotulo} · status ${i.reg.status}${i.reg.erro ? `: ${i.reg.erro}` : ''}`, '')
    L.push('#### Validação determinística', '', validacaoRevisaoEmMarkdown(i.validacao), '')
    L.push(i.revisao ? revisaoEmMarkdown(i.revisao, 4) : '_Sem revisão em JSON válido (ver resposta bruta no apêndice)._', '')
  }
  L.push(...rubricaRevisor())
  L.push('## Achados preliminares do laboratório', '', o.notas?.trim() || '_Nenhum achado preliminar registrado nesta exportação._', '')
  L.push(...limitacoes(ctx))
  L.push('## Apêndice A — JSON integral de cada revisão', '')
  for (const i of its) L.push(`### \`${i.reg.id}\``, '', bloco(i.revisao ? JSON.stringify(i.revisao, null, 2) : i.bruta, i.revisao ? 'json' : 'text'), '')
  L.push('## Apêndice B — JSON das amostras (como enviadas)', '')
  for (const [id, txt] of Object.entries(entradas).sort()) L.push(`### ${id}`, '', bloco(txt, 'json'), '')
  gravar(pasta, 'para-avaliacao-externa-revisor.md', L.join('\n'))

  // ---------------- cego ----------------
  const dirC = path.join(pasta, 'cego-r3b')
  if (fs.existsSync(path.join(dirC, 'fichas')) && fs.readdirSync(path.join(dirC, 'fichas')).some((x) => JSON.parse(fs.readFileSync(path.join(dirC, 'fichas', x), 'utf8')).total != null)) throw new Error('Há fichas cegas preenchidas: não regere o pacote cego por cima.')
  const ordem = embaralhar(its, `${o.semente ?? rodada}-r3b`)
  const mapa: Record<string, { execucao: string; variante: string; rotulo: string; amostra: string }> = {}
  const C: string[] = []
  C.push(`# Avaliação externa CEGA — Curriculum Reviewer V1 (R3B, ${ctx.cenario})`, '')
  C.push('Revisões R1…Rn produzidas por motores ocultos sobre as amostras S01…S03 (uma delas é o controle; as outras, mutantes). Não abra `gabarito-r3b.md` antes de terminar a leitura e a adjudicação cegas.', '')
  C.push(...pedido(true, ctx))
  C.push('## Prompt (molde comum; cada revisão recebeu, no bloco do currículo, o texto da sua amostra)', '', bloco(moldes[0]), '')
  C.push('## Amostras revisadas (sem rótulo)', '')
  for (const [id, txt] of Object.entries(entradas).sort()) C.push(`### ${id}`, '', curriculoEmMarkdown(JSON.parse(txt) as Curriculo, 4).replace(/^#### /, '##### '), '')
  C.push('## Revisões', '')
  ordem.forEach((i, n) => {
    const R = `R${n + 1}`
    mapa[R] = { execucao: i.reg.id, variante: i.reg.variante.id, rotulo: i.reg.variante.rotulo, amostra: i.amostra }
    C.push(`### ${R} — revisão da amostra ${i.amostra}`, '', '#### Validação determinística', '', validacaoRevisaoEmMarkdown(i.validacao), '', i.revisao ? mascarar(revisaoEmMarkdown(i.revisao, 4)) : '_Sem revisão em JSON válido._', '')
    gravar(path.join(dirC, 'revisoes'), `${R}.revisao.${i.revisao ? 'json' : 'txt'}`, mascarar(i.revisao ? JSON.stringify(i.revisao, null, 2) : i.bruta))
    gravar(path.join(dirC, 'fichas'), `ficha-${R}.json`, { ...fichaRevisorEmBranco(R), amostraRevisada: i.amostra })
  })
  C.push(...rubricaRevisor())
  C.push('## Apêndice — JSON das amostras (como enviadas)', '')
  for (const [id, txt] of Object.entries(entradas).sort()) {
    C.push(`### ${id}`, '', bloco(txt, 'json'), '')
    gravar(path.join(dirC, 'amostras'), `${id}.json`, txt)
  }
  gravar(dirC, 'para-avaliacao-cega-revisor.md', C.join('\n'))
  gravar(dirC, 'gabarito-r3b.md', ['# Gabarito da R3B (abrir só depois da leitura cega)', '', gabaritoEmMarkdown(chave, dirA)].join('\n'))
  gravar(pasta, 'chave-cego-r3b.json', { geradoEm: new Date().toISOString(), semente: `${o.semente ?? rodada}-r3b`, aviso: 'Não abrir antes de terminar a avaliação cega. Fica fora de cego-r3b/.', revisoes: mapa })
  return { identificado: path.join(pasta, 'para-avaliacao-externa-revisor.md'), cego: dirC, chave: path.join(pasta, 'chave-cego-r3b.json') }
}

/** Resumo versionável das condições da R3B (sem respostas). */
export function condicoesR3B(rodada: string, amostras: string, dirAvaliacoes = path.join(__dirname, '..', 'avaliacoes')): string {
  const its = itens(rodada)
  const chave = JSON.parse(fs.readFileSync(path.join(path.resolve(amostras), 'gabarito', 'chave.json'), 'utf8')) as { cenario: string; amostras: ChaveAmostra[]; referencia: { descricao: string }; revisaoExterna: unknown }
  const pres = path.join(pastaRodada(rodada), 'preservacao-execucoes.sha256')
  const nome = `${rodada}.condicoes.json`
  gravar(dirAvaliacoes, nome, {
    formato: 'rickos-estudos-lab/condicoes-rodada/1',
    rodada,
    nota: `R3B (${chave.cenario}): Curriculum Reviewer V1 sobre a referência diagnóstica (${chave.referencia.descricao}) e dois mutantes determinísticos, com Codex astra e sol custom medium, busca desabilitada. Sem respostas aqui; execuções preservadas em somente leitura, fora do git.`,
    referencia: chave.referencia,
    revisaoExterna: chave.revisaoExterna,
    amostras: chave.amostras.map((a) => ({ amostra: a.amostra, condicao: a.condicao, mutacao: a.mutacao, sha256: a.sha256, hashCanonico: a.hashCanonico, hashCanonicoEsperado: a.hashCanonicoEsperado, modo: a.modo, severidadeEsperada: a.severidadeEsperadaTexto ?? a.severidadeEsperada, validacao: a.validacao, detectavelAutomaticamente: a.detectavelAutomaticamente })),
    preservacaoSha256: fs.existsSync(pres) ? sha(fs.readFileSync(pres, 'utf8')) : null,
    execucoes: Object.fromEntries(
      its.map((i) => [
        i.reg.id,
        {
          variante: i.reg.variante.id,
          amostra: i.amostra,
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
          veredito: i.revisao?.veredito ?? null,
          contagens: i.validacao?.semantica?.contagens ?? null,
          evidencias: (i.validacao?.semantica?.evidencias ?? []).reduce<Record<string, number>>((a, e) => ((a[e.situacao] = (a[e.situacao] ?? 0) + 1), a), {})
        }
      ])
    )
  })
  return path.join(dirAvaliacoes, nome)
}
