import { moduloDeReferencia, type CenarioCarregado, type Operacao } from './cenarios'

/**
 * INDICADORES automáticos (sem IA). NÃO são nota de qualidade: servem para localizar diferenças
 * (tamanho, código, tabelas, micro-turno, contaminação, conceitos do módulo citados) e para o
 * avaliador humano saber onde olhar. Quantidade de palavras/tópicos nunca vira pontuação.
 */
export interface Indicadores {
  aviso: string
  palavras: number
  caracteres: number
  titulos: number
  blocosCodigo: number
  linguagensCodigo: string[]
  tabelas: number
  diagramasMermaid: number
  urls: number
  perguntasAoEstudante: number
  terminaComPergunta: boolean
  conceitosDoModulo: { conceito: string; citado: boolean }[] | null
  contaminacao: { campo: string; texto: string; motivo: string }[]
  idioma: { caracteresChineses: number; silabasPinyinComTom: number } | null
}

const norm = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()

const PARADAS = new Set(['para', 'como', 'com', 'sem', 'entre', 'sobre', 'pelo', 'pela', 'pelos', 'pelas', 'depois', 'antes', 'quando', 'onde', 'que', 'dos', 'das', 'uma', 'uns', 'umas', 'seus', 'suas', 'este', 'esta', 'isso', 'mais', 'menos', 'fim', 'frase', 'acao'])

/** Termos-chave de um conceito (palavras ≥ 3 letras, tokens de código, ideogramas). */
export function termosDoConceito(conceito: string): string[] {
  const han = conceito.match(/[一-鿿]+/g) ?? []
  const palavras = norm(conceito)
    .replace(/[一-鿿]+/g, ' ')
    .split(/[^a-z0-9_.-]+/)
    .map((w) => w.replace(/^[.-]+|[.-]+$/g, ''))
    .filter((w) => w.length >= 3 && !PARADAS.has(w))
  return [...new Set([...han, ...palavras])]
}

export function conceitoCitado(conceito: string, texto: string): boolean {
  const t = norm(texto)
  const termos = termosDoConceito(conceito)
  if (!termos.length) return false
  const achados = termos.filter((w) => t.includes(norm(w))).length
  return achados >= Math.ceil(termos.length / 2)
}

/** Frases das instruções do app que já apareceram como "preferência/restrição do aluno" (auditoria 5.2). */
const MARCAS_DE_INSTRUCAO: { re: RegExp; motivo: string }[] = [
  { re: /contexto autorizado/i, motivo: 'regra interna do app ("contexto autorizado")' },
  { re: /\bpelo app\b|\bdo app\b|\bo app\b/i, motivo: 'menciona o app (instrução interna, não fala do estudante)' },
  { re: /reutiliz\w* (esta|a) abertura/i, motivo: 'regra de reutilização da abertura (instrução interna)' },
  { re: /conte[uú]do estruturado/i, motivo: 'regra de formato (instrução interna)' },
  { re: /decis[aã]o de incorporar/i, motivo: 'regra de aprovação do app (instrução interna)' },
  { re: /\bjson\b|\bschema\b/i, motivo: 'menciona o contrato de saída' },
  { re: /avan[cç]ar de m[oó]dulo quando eu pedir/i, motivo: 'regra de navegação do app (instrução interna)' }
]

const CAMPOS_DO_ESTUDANTE: string[][] = [
  ['restricoes'],
  ['preferenciasEnsino'],
  ['jaSei'],
  ['pontoDePartida', 'autonomiaAtual'],
  ['pontoDePartida', 'adjacentes'],
  ['fatosDeclarados', 'conhecimentoAtual'],
  ['fatosDeclarados', 'adjacentes'],
  ['fatosDeclarados', 'restricoes'],
  ['fatosDeclarados', 'preferencias']
]

function pegar(o: unknown, caminho: string[]): unknown {
  let cur = o
  for (const k of caminho) cur = cur && typeof cur === 'object' ? (cur as Record<string, unknown>)[k] : undefined
  return cur
}

const palavrasDe = (s: string): Set<string> => new Set(norm(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !PARADAS.has(w)))

/**
 * Itens de campos "do estudante" (preferências, restrições, o que já sabe…) que vieram das
 * instruções do app ou que não têm apoio no que o estudante declarou.
 */
export function contaminacaoDoPerfil(json: unknown, c: CenarioCarregado): Indicadores['contaminacao'] {
  if (!json || typeof json !== 'object') return []
  const declarado = palavrasDe(
    [c.pedido, ...c.estudante.conhecimentoAtual, ...c.estudante.conhecimentosAdjacentes, c.estudante.objetivoFinal, ...c.estudante.restricoesDeclaradas, ...c.estudante.preferenciasDeclaradas, c.estudante.contexto ?? '', c.topico.startText ?? ''].join(' ')
  )
  const out: Indicadores['contaminacao'] = []
  for (const caminho of CAMPOS_DO_ESTUDANTE) {
    const v = pegar(json, caminho)
    const itens = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : typeof v === 'string' && v.trim() ? [v] : []
    for (const it of itens) {
      const marca = MARCAS_DE_INSTRUCAO.find((m) => m.re.test(it))
      if (marca) {
        out.push({ campo: caminho.join('.'), texto: it, motivo: marca.motivo })
        continue
      }
      const ps = [...palavrasDe(it)]
      const apoio = ps.length ? ps.filter((w) => declarado.has(w)).length / ps.length : 1
      if (ps.length >= 4 && apoio < 0.2) out.push({ campo: caminho.join('.'), texto: it, motivo: `pouco apoio no que o estudante declarou (${Math.round(apoio * 100)}% das palavras)` })
    }
  }
  return out
}

export function calcularIndicadores(texto: string, json: unknown | null, c: CenarioCarregado, op: Operacao): Indicadores {
  const linhas = texto.split('\n')
  const cercas = [...texto.matchAll(/^```([^\n`]*)$/gm)]
  const blocos = Math.floor(cercas.length / 2)
  const linguagens = [...new Set(cercas.filter((_, i) => i % 2 === 0).map((m) => m[1].trim()).filter(Boolean))]
  const ultima = [...linhas].reverse().find((l) => l.trim())?.trim() ?? ''
  const conceitos = op === 'curriculo' ? null : (moduloDeReferencia(c).modulo.conceitos ?? []).map((k) => ({ conceito: k, citado: conceitoCitado(k, texto) }))
  return {
    aviso: 'Indicadores automáticos não são nota de qualidade. Tamanho e contagens nunca bastam como evidência.',
    palavras: (texto.match(/\S+/g) ?? []).length,
    caracteres: texto.length,
    titulos: linhas.filter((l) => /^#{1,6}\s/.test(l)).length,
    blocosCodigo: blocos,
    linguagensCodigo: linguagens,
    tabelas: linhas.filter((l, i) => /^\s*\|?\s*:?-{3,}/.test(l) && i > 0 && linhas[i - 1].includes('|')).length,
    diagramasMermaid: cercas.filter((m, i) => i % 2 === 0 && m[1].trim() === 'mermaid').length,
    urls: (texto.match(/https?:\/\/\S+/g) ?? []).length,
    perguntasAoEstudante: linhas.filter((l) => /[?？]\s*\**\s*$/.test(l.trim())).length,
    terminaComPergunta: /[?？]\s*\**$/.test(ultima),
    conceitosDoModulo: conceitos,
    contaminacao: contaminacaoDoPerfil(json, c),
    idioma: c.dominio === 'idioma' ? { caracteresChineses: (texto.match(/[一-鿿]/g) ?? []).length, silabasPinyinComTom: (texto.match(/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/g) ?? []).length } : null
  }
}
