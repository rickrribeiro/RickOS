import fs from 'fs'
import path from 'path'
import { lerFichas, pastaCega, type Chave } from './avaliacao'
import type { Indicadores } from './indicadores'
import { gravar, lerRegistros, pastaRodada, type RegistroExecucao } from './registro'
import { APLICAVEIS, NOMES, pesosNormalizados } from './rubrica'

/**
 * Relatório comparativo de uma rodada (relatorio.md): configuração intencional × efetiva,
 * latência, tokens, contexto residual, indicadores automáticos (que não são nota), notas humanas e
 * do juiz SEPARADAS, e as diferenças inevitáveis entre motores. Sem `revelar`, as notas aparecem
 * só por letra (amostra cega).
 */
const fmtMs = (ms: number | null): string => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))

function residuo(r: RegistroExecucao): string {
  const c = r.efetivo.camadasVisiveis
  if (!c) return r.variante.motor === 'claude-code' ? 'não exposto pelo CLI (ver tokens de entrada)' : '—'
  const promptLen = r.efetivo.promptCaracteres ?? 0
  const total = c.reduce((s, x) => s + x.caracteres, 0)
  return `${fmtN(total - promptLen)} caracteres fora do prompt (${c.length} camadas)`
}

export const DIFERENCAS_INEVITAVEIS = [
  'Família e versão de modelo diferentes (o modelo efetivo do Claude Code é lido da saída; o do Codex vem do -m ou do config.toml).',
  'A escala de reasoning effort não é equivalente entre provedores (Codex: minimal–xhigh; Claude Code: low–max).',
  'O contrato JSON é imposto por mecanismos diferentes: `--output-schema` no Codex e `--json-schema` no Claude Code.',
  'O prompt chega por stdin no Codex e por argumento (`-p`) no Claude Code; o texto é o mesmo.',
  'Mesmo no ambiente custom, cada CLI mantém contexto próprio que não pode ser removido por mecanismos oficiais (Codex: ferramentas de orquestração, papel multiagente, environment_context; Claude Code: o que o CLI injeta além do --system-prompt-file).',
  'Contagem de tokens: o Codex informa input/cached/output/reasoning; o Claude Code informa input, cache_creation, cache_read e output. Não são diretamente comparáveis.',
  'Cache de prompt e variância de amostragem: uma única amostra por variante não mede variância.'
]

export function gerarRelatorio(rodada: string, opts: { revelar?: boolean } = {}): string {
  const regs = lerRegistros(rodada)
  const fichas = lerFichas(rodada)
  const chaveArq = path.join(pastaCega(rodada), 'chave.json')
  const chave: Chave | null = fs.existsSync(chaveArq) ? JSON.parse(fs.readFileSync(chaveArq, 'utf8')) : null
  const letraDe = new Map<string, string>()
  if (chave) for (const [g, m] of Object.entries(chave.grupos)) for (const [l, x] of Object.entries(m)) letraDe.set(x.execucao, `${g}:${l}`)
  const humanasCompletas = fichas.filter((f) => f.ficha.tipo === 'humano' && !f.erros.length)
  const revelar = !!opts.revelar

  const ind = (pasta: string): Indicadores | null => {
    const p = path.join(pasta, 'indicadores.json')
    return fs.existsSync(p) ? (JSON.parse(fs.readFileSync(p, 'utf8')) as Indicadores) : null
  }

  const L: string[] = []
  L.push(`# Relatório da rodada \`${rodada}\``, '')
  L.push(`Gerado em ${new Date().toISOString()}. Execuções: ${regs.length}. Fichas humanas válidas: ${humanasCompletas.length}. Fichas do juiz: ${fichas.filter((f) => f.ficha.tipo === 'modelo').length}.`, '')
  L.push('> Uma amostra por variante: nenhuma conclusão causal sai desta tabela sozinha. Indicadores automáticos não são nota.', '')

  L.push('## Execuções', '')
  L.push('| Execução | Variante | Motor · modelo efetivo · effort | Ambiente | Prompt · contrato | Duração | Tokens entrada (cache) · saída | Contexto residual | Status |')
  L.push('|---|---|---|---|---|---|---|---|---|')
  for (const { reg: r } of regs) {
    const vis = revelar || !chave ? r.variante.id : letraDe.get(r.id) ?? r.variante.id
    L.push(
      `| \`${r.id}\` | ${revelar || !chave ? r.variante.rotulo : `amostra ${vis}`} | ${revelar || !chave ? `${r.variante.motor} · ${r.efetivo.modelo ?? '?'} · ${r.efetivo.effort ?? '—'}` : '(oculto)'} | ${revelar || !chave ? r.variante.ambiente : '(oculto)'} | ${r.variante.prompt} · ${r.variante.contrato} | ${fmtMs(r.metricas.duracaoMs)} | ${fmtN(r.metricas.tokensEntrada)} (${fmtN(r.metricas.tokensEntradaCache)}) · ${fmtN(r.metricas.tokensSaida)} | ${revelar || !chave ? residuo(r) : '(oculto)'} | ${r.status}${r.erro ? `: ${r.erro.slice(0, 120)}` : ''} |`
    )
  }
  L.push('')

  L.push('## Indicadores automáticos (não são nota)', '')
  L.push('| Execução | Palavras | Títulos | Blocos de código (linguagens) | Tabelas | Mermaid | URLs | Perguntas ao aluno · termina com pergunta | Conceitos do módulo citados | Contaminação do perfil |')
  L.push('|---|---|---|---|---|---|---|---|---|---|')
  for (const { pasta, reg: r } of regs) {
    const i = ind(pasta)
    if (!i) continue
    const conc = i.conceitosDoModulo ? `${i.conceitosDoModulo.filter((c) => c.citado).length}/${i.conceitosDoModulo.length}` : '—'
    L.push(`| \`${r.id}\` | ${i.palavras} | ${i.titulos} | ${i.blocosCodigo}${i.linguagensCodigo.length ? ` (${i.linguagensCodigo.join(', ')})` : ''} | ${i.tabelas} | ${i.diagramasMermaid} | ${i.urls} | ${i.perguntasAoEstudante} · ${i.terminaComPergunta ? 'sim' : 'não'} | ${conc} | ${i.contaminacao.length ? i.contaminacao.map((c) => `${c.campo}: "${c.texto.slice(0, 60)}"`).join('<br>') : '—'} |`)
  }
  L.push('')

  L.push('## Avaliação (rubrica 0–100)', '')
  if (!fichas.length) L.push('_Nenhuma ficha ainda. Gere o pacote cego com `npm run estudos:lab -- cegar --rodada ' + rodada + '` e preencha as fichas._', '')
  else {
    const grupos = [...new Set(fichas.map((f) => f.grupo))]
    for (const g of grupos) {
      const op = g.split('__')[1] as keyof typeof APLICAVEIS
      const pesos = pesosNormalizados(op)
      L.push(`### ${g}`, '')
      L.push(`| Amostra | Origem da ficha | Avaliador | ${APLICAVEIS[op].map((k) => `${NOMES[k]} (${pesos[k]!.toFixed(1)})`).join(' | ')} | Total |`)
      L.push(`|---|---|---|${APLICAVEIS[op].map(() => '---').join('|')}|---|`)
      for (const f of fichas.filter((x) => x.grupo === g).sort((a, b) => a.letra.localeCompare(b.letra) || a.ficha.tipo.localeCompare(b.ficha.tipo))) {
        const quem = revelar && chave ? `${f.letra} = ${chave.grupos[g]?.[f.letra]?.rotulo ?? '?'}` : f.letra
        const origem = f.ficha.tipo === 'humano' ? 'humano' : `modelo (sugestão${f.ficha.aprovadaPorHumano ? ', aprovada por humano' : ''})`
        const notas = APLICAVEIS[op].map((k) => (f.ficha.criterios?.[k]?.nota ?? '—').toString())
        L.push(`| ${quem} | ${origem} | ${f.ficha.avaliador || '—'} | ${notas.join(' | ')} | ${f.erros.length ? `inválida: ${f.erros.slice(0, 2).join('; ')}` : f.total} |`)
      }
      L.push('')
    }
    if (!revelar && chave) L.push('_Variantes ocultas. Depois de avaliar, rode o relatório com `--revelar`._', '')
  }

  L.push('## Diferenças inevitáveis entre motores', '', ...DIFERENCAS_INEVITAVEIS.map((d) => `- ${d}`), '')
  L.push('## Arquivos', '', 'Cada execução em `execucoes/<cenário>__<operação>__<variante>/`: `execucao.json`, `prompt.md`, `argumentos.json`, `schema.json`, `instrucoes-base.md` (custom), `eventos-codex.jsonl` ou `saida-claude.json`, `entrada-visivel-ao-modelo.json` (Codex), `resposta-bruta.txt`, `resposta.md`, `indicadores.json`.', '')
  const md = L.join('\n')
  gravar(pastaRodada(rodada), 'relatorio.md', md)
  return md
}
