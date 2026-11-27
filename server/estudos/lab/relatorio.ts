import fs from 'fs'
import path from 'path'
import { lerFichas, pastaCega, type Chave } from './avaliacao'
import { contarBuscasWeb } from './leitura'
import type { Indicadores } from './indicadores'
import { gravar, lerRegistros, pastaRodada, type RegistroExecucao } from './registro'
import { DIR_LAB } from './cenarios'
import { ACHADOS, APLICAVEIS, CRITERIOS, CRITERIOS_PRATICA, IDS_ACHADOS, NOMES, pesosNormalizados, REGRA_ELIMINATORIA, type CriterioId, type CriterioPraticaId } from './rubrica'

/** Avaliação externa (ex.: ChatGPT) de uma rodada, versionada em ./avaliacoes/<rodada>.externa.json. */
export interface AvaliacaoExterna {
  formato: 'rickos-estudos-lab/avaliacao-externa/1'
  rodada: string
  avaliador: string
  natureza: string
  regra: string
  /** Nota ponderada mínima esperada (quando o avaliador fixou uma). */
  meta?: number
  /** `criterios` (quando informados) seguem a ordem e os pesos da rubrica original; o total tem de bater com a soma ponderada. */
  notas: {
    execucao: string
    /** Letra da amostra no pacote cego, quando a avaliação foi (parcialmente) cega. */
    amostra?: string
    total: number
    criterios?: Partial<Record<CriterioId, number>>
    /** Rubrica especializada de prática: critérios na ordem de CRITERIOS_PRATICA; o total tem de bater com a soma ponderada. */
    especializada?: { rubrica: string; total: number; criterios: Partial<Record<CriterioPraticaId, number>> }
    situacao?: string
    correcao?: string
  }[]
  errosTecnicos: {
    id?: string
    execucao: string
    descricao: string
    trecho: string
    correcao: string
    verificacao: string
    material: boolean
    propagacao?: string[]
    classificacao?: string
    /** Como o texto integral do avaliador cita o achado, quando difere do registro anterior (nada é trocado em silêncio). */
    textoIntegral?: { trecho: string; correcao: string; divergencia: string }
  }[]
  /** Afirmação do avaliador de que não encontrou erro material nestas execuções. */
  semErroMaterial?: { execucoes: string[]; nota: string }
  aulaDeReferencia?: { execucao: string; registro: string }
  /** Ex.: "externa assistida por IA". Nunca vira aprovação humana sem ação explícita do estudante. */
  tipoAvaliacao?: string
  aprovacaoHumanaIndependente?: boolean
  cegamento?: string
  /** O que o avaliador ainda não entregou (ex.: evidências por critério). */
  pendencias?: string[]
  /** Texto integral do avaliador (justificativas e evidências) e o registro estruturado conferido. */
  fonteIntegral?: { arquivo: string; sha256: string; registro: string; recebidaEm: string; resultado: string }
  decisoes?: { candidatosProvisorios?: Record<string, string>; nota?: string }
  /** Conclusões registradas da rodada, por tema (ex.: serializacao, buscaNaWeb). */
  conclusoes?: Record<string, string[]>
}

export function lerAvaliacaoExterna(rodada: string): AvaliacaoExterna | null {
  const arq = path.join(DIR_LAB, 'avaliacoes', `${rodada}.externa.json`)
  return fs.existsSync(arq) ? (JSON.parse(fs.readFileSync(arq, 'utf8')) as AvaliacaoExterna) : null
}

/**
 * Relatório comparativo de uma rodada (relatorio.md): configuração intencional × efetiva,
 * latência, tokens, contexto residual, indicadores automáticos (que não são nota), notas humanas e
 * do juiz SEPARADAS, e as diferenças inevitáveis entre motores. Sem `revelar`, as notas aparecem
 * só por letra (amostra cega).
 */
const fmtMs = (ms: number | null): string => (ms == null ? '—' : `${(ms / 1000).toFixed(1)} s`)
const fmtN = (n: number | null | undefined): string => (n == null ? '—' : n.toLocaleString('pt-BR'))

/** Condição de busca na web da execução e quantas buscas houve (dos eventos, quando o registro é anterior ao controle). */
export function buscaWebDe(pasta: string, r: RegistroExecucao): string {
  if (r.origem === 'externa') return 'desconhecida (importada)'
  const pol = r.efetivo.buscaWeb ?? (r.variante.motor === 'codex' ? 'padrao-do-cli' : 'sem-ferramentas')
  const ev = path.join(pasta, 'eventos-codex.jsonl')
  const n = r.metricas.buscasWeb ?? (fs.existsSync(ev) ? contarBuscasWeb(fs.readFileSync(ev, 'utf8')) : null)
  const rotulo = pol === 'desabilitada' ? 'desabilitada' : pol === 'sem-ferramentas' ? 'sem ferramentas' : 'habilitada (padrão do CLI)'
  return `${rotulo}${n != null && pol !== 'sem-ferramentas' ? ` · ${n} busca(s)` : ''}`
}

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
  L.push('| Execução | Variante | Motor · modelo efetivo · effort | Ambiente | Prompt · contrato | Busca na web | Duração | Tokens entrada (cache) · saída | Contexto residual | Status |')
  L.push('|---|---|---|---|---|---|---|---|---|---|')
  for (const { pasta, reg: r } of regs) {
    const vis = revelar || !chave ? r.variante.id : letraDe.get(r.id) ?? r.variante.id
    L.push(
      `| \`${r.id}\` | ${revelar || !chave ? r.variante.rotulo : `amostra ${vis}`} | ${revelar || !chave ? `${r.variante.motor} · ${r.efetivo.modelo ?? '?'} · ${r.efetivo.effort ?? '—'}` : '(oculto)'} | ${revelar || !chave ? r.variante.ambiente : '(oculto)'} | ${r.variante.prompt} · ${r.variante.contrato} | ${revelar || !chave ? buscaWebDe(pasta, r) : '(oculto)'} | ${fmtMs(r.metricas.duracaoMs)} | ${fmtN(r.metricas.tokensEntrada)} (${fmtN(r.metricas.tokensEntradaCache)}) · ${fmtN(r.metricas.tokensSaida)} | ${revelar || !chave ? residuo(r) : '(oculto)'} | ${r.status}${r.erro ? `: ${r.erro.slice(0, 120)}` : ''} |`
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
      const esp = op === 'pratica'
      L.push(`| Amostra | Origem da ficha | Avaliador | ${APLICAVEIS[op].map((k) => `${NOMES[k]} (${pesos[k]!.toFixed(1)})`).join(' | ')} | Total |${esp ? ' Prática especializada |' : ''} Eliminatória |`)
      L.push(`|---|---|---|${APLICAVEIS[op].map(() => '---').join('|')}|---|${esp ? '---|' : ''}---|`)
      for (const f of fichas.filter((x) => x.grupo === g).sort((a, b) => a.letra.localeCompare(b.letra) || a.ficha.tipo.localeCompare(b.ficha.tipo))) {
        const quem = revelar && chave ? `${f.letra} = ${chave.grupos[g]?.[f.letra]?.rotulo ?? '?'}` : f.letra
        const origem = f.ficha.tipo === 'humano' ? 'humano' : `modelo (sugestão${f.ficha.aprovadaPorHumano ? ', aprovada por humano' : ''})`
        const notas = APLICAVEIS[op].map((k) => (f.ficha.criterios?.[k]?.nota ?? '—').toString())
        const elim = f.eliminada ? `**reprovada**: ${f.ficha.achados!.errosTecnicos.filter((e) => e.material).map((e) => e.descricao.slice(0, 80)).join('; ')}` : f.ficha.achados ? 'nenhum erro material' : '—'
        L.push(`| ${quem} | ${origem} | ${f.ficha.avaliador || '—'} | ${notas.join(' | ')} | ${f.erros.length ? `inválida: ${f.erros.slice(0, 2).join('; ')}` : f.total} |${esp ? ` ${f.totalEspecializada ?? '—'} |` : ''} ${elim} |`)
      }
      L.push('')
      const comAchados = fichas.filter((x) => x.grupo === g && x.ficha.achados && !x.erros.length)
      if (comAchados.length) {
        L.push(`Achados (${g}):`, '')
        for (const f of comAchados) {
          const quem = revelar && chave ? `${f.letra} = ${chave.grupos[g]?.[f.letra]?.rotulo ?? '?'}` : f.letra
          L.push(`- **${quem}** (${f.ficha.tipo})`)
          for (const e of f.ficha.achados!.errosTecnicos) L.push(`  - Erro técnico${e.material ? ' MATERIAL' : ''}: ${e.descricao} Trecho: "${e.trecho}". Correção: ${e.correcao}. Confirmação: ${e.verificacao}`)
          for (const k of IDS_ACHADOS) {
            const o = f.ficha.achados!.observacoes[k]
            if (o?.avaliacao) L.push(`  - ${ACHADOS[k]}: ${o.avaliacao}`)
          }
        }
        L.push('')
      }
    }
    if (!revelar && chave) L.push('_Variantes ocultas. Depois de avaliar, rode o relatório com `--revelar`._', '')
  }

  const ext = lerAvaliacaoExterna(rodada)
  if (ext) {
    L.push('## Avaliação externa', '', `Avaliador: ${ext.avaliador}. ${ext.natureza}`, '', `> ${REGRA_ELIMINATORIA}`, '')
    if (ext.tipoAvaliacao) L.push(`Tipo: ${ext.tipoAvaliacao}. Aprovação humana independente: ${ext.aprovacaoHumanaIndependente ? 'sim' : 'não'}.${ext.cegamento ? ` Cegamento: ${ext.cegamento}.` : ''}`, '')
    if (ext.meta != null) L.push(`Meta: ${ext.meta}.`, '')
    const comEsp = ext.notas.some((n) => n.especializada)
    L.push(`| Execução | Notas por critério | Nota ponderada |${comEsp ? ' Prática especializada (critérios) | Total especializado |' : ''} Erros técnicos materiais | Situação |`, `|---|---|---|${comEsp ? '---|---|' : ''}---|---|`)
    for (const n of ext.notas) {
      const mats = ext.errosTecnicos.filter((e) => e.execucao === n.execucao && e.material)
      const crit = n.criterios ? `[${CRITERIOS.map((k) => n.criterios![k] ?? '—').join(', ')}]` : '—'
      const sit = mats.length ? `**reprovada (eliminatória)**: ${mats.map((e) => e.id ?? e.descricao.slice(0, 40)).join(', ')}` : n.situacao ?? 'sem erro material registrado'
      const esp = comEsp ? ` ${n.especializada ? `[${CRITERIOS_PRATICA.map((k) => n.especializada!.criterios[k] ?? '—').join(', ')}]` : '—'} | ${n.especializada?.total ?? '—'} |` : ''
      L.push(`| ${n.amostra ? `${n.amostra} · ` : ''}\`${n.execucao}\` | ${crit} | ${n.total}${ext.meta != null && n.total < ext.meta ? ' (abaixo da meta)' : ''} |${esp} ${mats.length || '—'} | ${sit} |`)
    }
    L.push('')
    if (ext.semErroMaterial) L.push(`_${ext.semErroMaterial.nota}_`, '')
    if (ext.pendencias?.length) L.push('Pendências da avaliação externa:', '', ...ext.pendencias.map((p) => `- ${p}`), '')
    if (ext.fonteIntegral) L.push(`Avaliação integral: \`${ext.fonteIntegral.arquivo}\` (SHA-256 \`${ext.fonteIntegral.sha256.slice(0, 12)}…\`), registrada em \`${ext.fonteIntegral.registro}\`. ${ext.fonteIntegral.resultado}`, '')
    for (const [tema, itens] of Object.entries(ext.conclusoes ?? {})) L.push(`Conclusões (${tema}):`, '', ...itens.map((c) => `- ${c}`), '')
    if (ext.decisoes?.candidatosProvisorios) L.push(`Candidatos provisórios: ${Object.entries(ext.decisoes.candidatosProvisorios).map(([k, v]) => `${k} = ${v}`).join('; ')}.${ext.decisoes.nota ? ` ${ext.decisoes.nota}` : ''}`, '')
    if (ext.aulaDeReferencia) L.push(`Aula de referência escolhida: \`${ext.aulaDeReferencia.execucao}\` (registro em \`${ext.aulaDeReferencia.registro}\`).`, '')
    for (const e of ext.errosTecnicos) {
      L.push(`- ${e.id ? `**${e.id}** · ` : ''}\`${e.execucao}\` — erro técnico ${e.material ? '**material**' : 'não material'}: ${e.descricao}`)
      L.push(`  - Trecho: "${e.trecho}"`, `  - Correção: ${e.correcao}`, `  - Confirmação: ${e.verificacao}`)
      if (e.propagacao?.length) L.push(`  - Propagação: ${e.propagacao.map((p) => `"${p}"`).join('; ')}`)
      if (e.classificacao) L.push(`  - Classificação: ${e.classificacao}`)
      if (e.textoIntegral) L.push(`  - Texto integral: trecho "${e.textoIntegral.trecho}". ${e.textoIntegral.divergencia}`)
    }
    L.push('')
  }

  L.push('## Diferenças inevitáveis entre motores', '', ...DIFERENCAS_INEVITAVEIS.map((d) => `- ${d}`), '')
  L.push('## Arquivos', '', 'Cada execução em `execucoes/<cenário>__<operação>__<variante>/`: `execucao.json`, `prompt.md`, `argumentos.json`, `schema.json`, `instrucoes-base.md` (custom), `variaveis.json` e `aula-referencia.md` (prompts V1), `eventos-codex.jsonl` ou `saida-claude.json`, `entrada-visivel-ao-modelo.json` (Codex), `resposta-bruta.txt`, `resposta.md`, `indicadores.json`. Tudo local, fora do git.', '')
  const md = L.join('\n')
  gravar(pastaRodada(rodada), 'relatorio.md', md)
  return md
}
