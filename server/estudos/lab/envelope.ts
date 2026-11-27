import fs from 'fs'
import path from 'path'
import { gravar, lerRegistros, pastaRodada } from './registro'

/**
 * Inspeção do CONTRATO JSON mínimo (R2B: `{ "conteudoMarkdown": "…" }`) de cada execução de uma
 * rodada, a partir da resposta bruta (resposta-bruta.txt) e dos eventos do CLI. Não altera nenhum
 * arquivo das execuções: grava <rodada>/analise-envelope.json. As variantes Markdown entram como
 * linha de base dos mesmos indicadores (escapes, cercas, fim do texto).
 *
 * O que se mede:
 * - validade do JSON e conformidade com o schema da execução (schema.json);
 * - preservação do Markdown: o resposta.md (sem o cabeçalho de leitura) é o conteudoMarkdown inteiro?
 * - sinais de escaping problemático: sequências literais `\n`, `\"`, `\uXXXX` ou barras duplas no
 *   Markdown extraído (num Markdown legítimo elas são raras e aparecem, se aparecem, em código);
 * - sinais de truncamento: cercas de código desbalanceadas, último caractere, evento de fim do turno;
 * - tentativas e erros: o laboratório faz UMA tentativa por execução (sem retry); erros nos eventos.
 */
export interface InspecaoEnvelope {
  execucao: string
  variante: string
  contrato: string
  json: { valido: boolean | null; erro: string | null; conformeSchema: boolean | null; errosSchema: string[] } | null
  markdown: { caracteres: number; extracaoIdentica: boolean | null; diferencaExtracao: string }
  escape: { barraNLiteral: number; aspasEscapadas: number; unicodeEscapado: number; barraDupla: number }
  truncamento: { cercasDeCodigo: number; cercasBalanceadas: boolean; ultimaLinha: string; fimDoTurno: boolean | null }
  execucaoCli: { tentativas: number; eventosDeErro: number; status: string; erro: string | null }
}

type Schema = { type?: string; required?: string[]; additionalProperties?: boolean; properties?: Record<string, Schema> }

/** Validador mínimo para os schemas do laboratório (type, required, additionalProperties, properties). */
export function validarContraSchema(v: unknown, s: Schema, onde = '$'): string[] {
  const erros: string[] = []
  const tipo = v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v
  if (s.type && s.type !== tipo && !(s.type === 'integer' && Number.isInteger(v))) return [`${onde}: esperado ${s.type}, veio ${tipo}`]
  if (tipo === 'object') {
    const o = v as Record<string, unknown>
    for (const k of s.required ?? []) if (!(k in o)) erros.push(`${onde}: falta ${k}`)
    if (s.additionalProperties === false) for (const k of Object.keys(o)) if (!s.properties?.[k]) erros.push(`${onde}: campo não permitido ${k}`)
    for (const [k, ps] of Object.entries(s.properties ?? {})) if (k in o) erros.push(...validarContraSchema(o[k], ps, `${onde}.${k}`))
  }
  return erros
}

const conta = (s: string, re: RegExp): number => (s.match(re) ?? []).length

export function sinaisDeEscape(md: string): InspecaoEnvelope['escape'] {
  return { barraNLiteral: conta(md, /\\n/g), aspasEscapadas: conta(md, /\\"/g), unicodeEscapado: conta(md, /\\u[0-9a-fA-F]{4}/g), barraDupla: conta(md, /\\\\/g) }
}

export function sinaisDeTruncamento(md: string, eventos: string | null): InspecaoEnvelope['truncamento'] {
  const cercas = md.split('\n').filter((l) => /^\s*(```|~~~)/.test(l)).length
  const ultima = md.trim().split('\n').pop() ?? ''
  let fim: boolean | null = null
  if (eventos != null) fim = eventos.split('\n').some((l) => l.includes('"turn.completed"'))
  return { cercasDeCodigo: cercas, cercasBalanceadas: cercas % 2 === 0, ultimaLinha: ultima.slice(-160), fimDoTurno: fim }
}

export function inspecionarExecucao(pasta: string, reg: { id: string; variante: { id: string; contrato: string }; status: string; erro: string | null }): InspecaoEnvelope {
  const ler = (f: string): string | null => (fs.existsSync(path.join(pasta, f)) ? fs.readFileSync(path.join(pasta, f), 'utf8') : null)
  const bruta = ler('resposta-bruta.txt') ?? ''
  const legivel = (ler('resposta.md') ?? '').replace(/^<!--[\s\S]*?-->\n*/, '')
  const eventos = ler('eventos-codex.jsonl')
  const schemaTxt = ler('schema.json')
  const ehJson = reg.variante.contrato !== 'markdown-livre'
  let json: InspecaoEnvelope['json'] = null
  let md = bruta
  let extracaoIdentica: boolean | null = null
  let diferenca = 'não se aplica (Markdown livre: o resposta.md é a resposta bruta)'
  if (ehJson) {
    let parsed: unknown = null
    let erro: string | null = null
    try {
      parsed = JSON.parse(bruta)
    } catch (e) {
      erro = (e as Error).message
    }
    const errosSchema = erro == null && schemaTxt ? validarContraSchema(parsed, JSON.parse(schemaTxt) as Schema) : []
    json = { valido: erro == null, erro, conformeSchema: erro == null && schemaTxt ? errosSchema.length === 0 : null, errosSchema }
    const conteudo = erro == null && parsed && typeof parsed === 'object' && typeof (parsed as Record<string, unknown>).conteudoMarkdown === 'string' ? ((parsed as Record<string, unknown>).conteudoMarkdown as string) : null
    if (conteudo != null) {
      md = conteudo
      extracaoIdentica = legivel === conteudo
      diferenca = extracaoIdentica ? 'nenhuma' : legivel === conteudo.trim() + '\n' ? 'só espaços nas pontas (o resposta.md apara o início e o fim e termina com uma quebra de linha)' : 'conteúdo diferente'
    } else diferenca = 'sem conteudoMarkdown extraível'
  }
  return {
    execucao: reg.id,
    variante: reg.variante.id,
    contrato: reg.variante.contrato,
    json,
    markdown: { caracteres: md.length, extracaoIdentica, diferencaExtracao: diferenca },
    escape: sinaisDeEscape(md),
    truncamento: sinaisDeTruncamento(md, eventos),
    execucaoCli: { tentativas: 1, eventosDeErro: eventos ? eventos.split('\n').filter((l) => /"type":\s*"(error|turn\.failed)"/.test(l)).length : 0, status: reg.status, erro: reg.erro }
  }
}

export function inspecionarRodada(rodada: string): { arquivo: string; itens: InspecaoEnvelope[] } {
  const itens = lerRegistros(rodada)
    .filter((r) => r.reg.origem !== 'externa')
    .map((r) => inspecionarExecucao(r.pasta, r.reg))
  const conteudo = {
    formato: 'rickos-estudos-lab/analise-envelope/1',
    rodada,
    geradoEm: new Date().toISOString(),
    nota: 'Uma tentativa por execução: o laboratório não repete chamadas. Sinais de escape e truncamento são heurísticos; as variantes Markdown servem de linha de base.',
    itens
  }
  gravar(pastaRodada(rodada), 'analise-envelope.json', conteudo)
  return { arquivo: path.join(pastaRodada(rodada), 'analise-envelope.json'), itens }
}

/** Tabela Markdown da análise (para o relatório e o pacote externo). */
export function envelopeEmTexto(itens: InspecaoEnvelope[]): string {
  const s = (b: boolean | null | undefined): string => (b == null ? '—' : b ? 'sim' : 'não')
  return [
    '| Resposta | Contrato | JSON válido | Conforme o schema | Markdown extraído (caracteres) | Extração preservada | `\\n` literal · `\\"` · `\\u` · `\\\\` | Cercas balanceadas | Fim do turno | Tentativas · erros |',
    '|---|---|---|---|---|---|---|---|---|---|',
    ...itens.map(
      (i) =>
        `| ${i.variante} | ${i.contrato} | ${s(i.json?.valido)} | ${s(i.json?.conformeSchema)}${i.json?.errosSchema.length ? ` (${i.json.errosSchema.join('; ')})` : ''} | ${i.markdown.caracteres.toLocaleString('pt-BR')} | ${i.json ? i.markdown.diferencaExtracao : '—'} | ${i.escape.barraNLiteral} · ${i.escape.aspasEscapadas} · ${i.escape.unicodeEscapado} · ${i.escape.barraDupla} | ${s(i.truncamento.cercasBalanceadas)} (${i.truncamento.cercasDeCodigo}) | ${s(i.truncamento.fimDoTurno)} | ${i.execucaoCli.tentativas} · ${i.execucaoCli.eventosDeErro} |`
    )
  ].join('\n')
}
