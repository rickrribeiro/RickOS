import { carregarCenario, type Operacao } from './cenarios'
import { lerRegistros, lerResposta, pastaRodada, gravar } from './registro'
import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { envelopeEmTexto, type InspecaoEnvelope } from './envelope'
import type { Indicadores } from './indicadores'
import { buscaWebDe, DIFERENCAS_INEVITAVEIS } from './relatorio'
import { ACHADOS, ATENCAO_PRATICA, IDS_ACHADOS, IDS_ATENCAO_PRATICA, REGRA_ELIMINATORIA, rubricaEmTexto, rubricaPraticaEmTexto } from './rubrica'

/**
 * Pacote para avaliação EXTERNA (ex.: colar no ChatGPT): pedido de avaliação, a aula de referência
 * (quando a operação usa uma, uma vez se idêntica), o prompt enviado (uma vez, se idêntico entre as
 * variantes), métricas e configurações, as respostas integrais por variante, a rubrica original com
 * os achados, a rubrica especializada (prática), indicadores automáticos, achados preliminares do
 * laboratório (`notas`, opcional) e limitações. Fica em <rodada>/para-avaliacao-externa-<operação>.md,
 * passa por gravar() (redigir) e NÃO inclui o contexto injetado pelos motores (entrada visível,
 * eventos, argumentos).
 */
const bloco = (s: string, lang = 'markdown'): string => `~~~~${lang}\n${s.trim()}\n~~~~`
const sha = (s: string): string => crypto.createHash('sha256').update(s).digest('hex')
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))

export function exportarParaAvaliacao(rodada: string, operacao: Operacao, opts: { notas?: string | null } = {}): { arquivo: string; respostas: number } {
  const regs = lerRegistros(rodada).filter((r) => r.reg.operacao === operacao && (r.reg.status === 'ok' || r.reg.status === 'importada'))
  if (!regs.length) throw new Error(`Nenhuma resposta de ${operacao} na rodada ${rodada}.`)
  const c = carregarCenario(regs[0].reg.cenario)
  const prompts = new Map<string, string>()
  const aulas = new Map<string, string>()
  for (const r of regs) {
    const p = path.join(r.pasta, 'prompt.md')
    if (fs.existsSync(p)) prompts.set(r.reg.efetivo.promptHash ?? r.reg.id, fs.readFileSync(p, 'utf8'))
    const a = path.join(r.pasta, 'aula-referencia.md')
    if (fs.existsSync(a)) {
      const t = fs.readFileSync(a, 'utf8')
      aulas.set(sha(t), t)
    }
  }
  const pratica = operacao === 'pratica'
  const L: string[] = []
  L.push(`# Avaliação externa — rodada \`${rodada}\` · ${operacao}`, '')
  L.push(`Sou o desenvolvedor de um app pessoal de estudos. Abaixo estão respostas de diferentes motores ao MESMO prompt, com o mesmo contexto e escopo${aulas.size === 1 ? ' e a MESMA aula de referência' : ''}.`, '')
  L.push('## O que eu quero de você', '')
  L.push(
    `1. Avalie cada resposta com a rubrica original (no fim)${pratica ? ' E com a rubrica especializada de prática' : ''}: nota inteira 0–10 por critério, com um trecho LITERAL como evidência (ou uma ausência concreta). Quantidade de palavras não é evidência.`,
    `2. Registre os achados de cada resposta: erros técnicos (trecho literal, correção, como você confirmou, se é material) e ${IDS_ACHADOS.map((k) => ACHADOS[k].toLowerCase()).join('; ')}.`,
    ...(pratica ? [`3. Observe especialmente: ${IDS_ATENCAO_PRATICA.map((k) => ATENCAO_PRATICA[k].toLowerCase()).join('; ')}.`] : []),
    `${pratica ? 4 : 3}. ${REGRA_ELIMINATORIA}`,
    `${pratica ? 5 : 4}. Diga o que é hipótese a testar e o que você afirma. Uma amostra por variante não permite conclusão causal.`,
    ''
  )
  if (aulas.size === 1) {
    const [[h, t]] = [...aulas.entries()]
    L.push('## Aula de referência (idêntica para todas as respostas)', '', `SHA-256 \`${h}\`, ${fmtN(t.length)} caracteres. É o conteúdo do bloco \`aula_referencia\` do prompt; aparece aqui separada para facilitar a leitura.`, '', bloco(t), '')
  } else if (aulas.size > 1) L.push('_ATENÇÃO: as aulas de referência diferem entre as respostas (a comparação não é controlada)._', '')
  if (prompts.size === 1) L.push('## Prompt enviado (idêntico para todas as respostas)', '', bloco([...prompts.values()][0]), '')
  else if (prompts.size > 1) {
    // Cada prompt distinto aparece UMA vez, com as respostas que o receberam e as linhas que o diferenciam do primeiro.
    const [h0, p0] = [...prompts.entries()][0]
    L.push('## Prompts enviados', '', `Há ${prompts.size} prompts distintos. Cada um aparece uma vez, com as respostas que o receberam e as linhas que mudam em relação ao prompt \`${h0}\`.`, '')
    for (const [h, p] of prompts) {
      const quem = regs.filter((r) => (r.reg.efetivo.promptHash ?? r.reg.id) === h).map((r) => r.reg.variante.id)
      L.push(`### Prompt \`${h}\` (${fmtN(p.length)} caracteres) — ${quem.join(', ')}`, '')
      if (h !== h0) {
        const a = p0.split('\n')
        const b = p.split('\n')
        const dif = b.map((l, i) => (l !== a[i] ? i : -1)).filter((i) => i >= 0)
        if (a.length === b.length && dif.length) L.push(`Difere do prompt \`${h0}\` só ${dif.length === 1 ? 'na linha' : 'nas linhas'} ${dif.map((i) => i + 1).join(', ')}:`, '', ...dif.flatMap((i) => [`- antes: ${a[i]}`, `- depois: ${b[i]}`]), '')
      }
      L.push(bloco(p), '')
    }
  }

  L.push('## Métricas e configurações', '')
  L.push('| Resposta | Motor · modelo efetivo · effort | Ambiente | Prompt (hash) | Busca na web | Duração | Tokens entrada (cache) → saída | Raciocínio |', '|---|---|---|---|---|---|---|---|')
  for (const { pasta, reg: r } of regs) {
    const m = r.metricas
    L.push(`| ${r.variante.id} | ${r.origem === 'externa' ? r.variante.rotulo : `${r.variante.motor} · ${r.efetivo.modelo ?? '?'} · ${r.efetivo.effort ?? '—'}`} | ${r.variante.ambiente} | ${r.variante.prompt} (\`${r.efetivo.promptHash ?? '—'}\`) | ${buscaWebDe(pasta, r)} | ${m.duracaoMs == null ? '—' : `${(m.duracaoMs / 1000).toFixed(1)} s`} | ${fmtN(m.tokensEntrada)} (${fmtN(m.tokensEntradaCache)}) → ${fmtN(m.tokensSaida)} | ${fmtN(m.tokensRaciocinio)} |`)
  }
  L.push('', '"custom" = instruções-base neutras, sem MCP, skills nem ferramentas opcionais; o Claude Code roda sem nenhuma ferramenta. Tokens de raciocínio 0 informados pelo Codex não provam ausência de raciocínio.', '')

  for (const { pasta, reg } of regs) {
    const desc = reg.origem === 'externa' ? reg.variante.rotulo : `${reg.variante.rotulo} — modelo efetivo: ${reg.efetivo.modelo ?? '?'}, effort ${reg.efetivo.effort ?? '—'}`
    L.push(`## Resposta — ${reg.variante.id}`, '', desc, '')
    if (prompts.size > 1) L.push(`Prompt: \`${reg.efetivo.promptHash ?? '—'}\`${reg.variante.contrato === 'json-markdown' ? '. A resposta veio no envelope JSON {conteudoMarkdown}; abaixo está só a aula extraída (a resposta bruta fica em resposta-bruta.txt).' : '.'}`, '')
    L.push(bloco(lerResposta(pasta).replace(/^<!--[\s\S]*?-->\n*/, '')), '')
  }

  const env = path.join(pastaRodada(rodada), 'analise-envelope.json')
  if (fs.existsSync(env) && regs.some((r) => r.reg.variante.contrato === 'json-markdown')) {
    const itens = (JSON.parse(fs.readFileSync(env, 'utf8')) as { itens: InspecaoEnvelope[] }).itens.filter((i) => regs.some((r) => r.reg.id === i.execucao))
    L.push('## Contrato JSON (avaliado à parte; não entra na nota pedagógica)', '', 'As variantes Markdown servem de linha de base para os sinais de escape e truncamento. Uma tentativa por execução (sem retry).', '', envelopeEmTexto(itens), '')
  }
  L.push('## Rubrica original', '', bloco(rubricaEmTexto(c.dominio, operacao), 'text'), '')
  if (pratica) L.push('## Rubrica especializada de prática', '', bloco(rubricaPraticaEmTexto(), 'text'), '')

  L.push('## Indicadores automáticos (não são nota)', '')
  L.push('| Resposta | Palavras | Títulos | Blocos de código | Tabelas | Perguntas ao aluno · termina com pergunta | Conceitos do módulo citados | Contaminação do perfil |', '|---|---|---|---|---|---|---|---|')
  for (const { pasta, reg } of regs) {
    const p = path.join(pasta, 'indicadores.json')
    if (!fs.existsSync(p)) continue
    const i = JSON.parse(fs.readFileSync(p, 'utf8')) as Indicadores
    const conc = i.conceitosDoModulo ? `${i.conceitosDoModulo.filter((x) => x.citado).length}/${i.conceitosDoModulo.length}` : '—'
    L.push(`| ${reg.variante.id} | ${i.palavras} | ${i.titulos} | ${i.blocosCodigo} | ${i.tabelas} | ${i.perguntasAoEstudante} · ${i.terminaComPergunta ? 'sim' : 'não'} | ${conc} | ${i.contaminacao.length ? i.contaminacao.map((x) => x.campo).join(', ') : '—'} |`)
  }
  L.push('')
  if (opts.notas?.trim()) L.push('## Achados preliminares do laboratório (não são avaliação)', '', opts.notas.trim(), '')
  L.push('## Limitações', '', '- Uma amostra por variante: nada aqui mede variância.', '- Nenhum código das respostas foi executado; a conferência técnica do laboratório é por leitura.', ...DIFERENCAS_INEVITAVEIS.map((d) => `- ${d}`), '')
  const nome = `para-avaliacao-externa-${operacao}.md`
  gravar(pastaRodada(rodada), nome, L.join('\n'))
  return { arquivo: path.join(pastaRodada(rodada), nome), respostas: regs.length }
}
