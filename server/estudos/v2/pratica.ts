import crypto from 'crypto'

/**
 * Parser ESTRITO e VERSIONADO da saída Markdown do Practice Designer V1 (prompt congelado). Lê a
 * estrutura de integração que o próprio prompt pede:
 *   ## Preparação e competências · ## Exercícios (### E-… — título) · ## Gabarito comentado
 *   (### E-…) · ## Flashcards sugeridos (### C-… com Categoria/Frente/Verso/Exemplo/Leitura/Contexto)
 *   · ## Lacunas e pontos a verificar (opcional)
 * Tokeniza por linha respeitando blocos de código cercados (``` e ~~~): um "## …" dentro de código
 * nunca é cabeçalho. O Markdown de cada item é preservado como veio (tabelas, código, listas).
 * Material inválido não é publicado. O resultado é derivado e reprodutível: mudar o parser muda
 * PARSER_PRATICA_VERSAO, e tentativas registram a versão e o hash do enunciado que viram.
 */
/** /2: o valor de um campo preserva o negrito que o abre (ex.: "**Verso:** **学校** …"). */
export const PARSER_PRATICA_VERSAO = 'pratica-md/2'

export interface ExercicioPratica {
  id: string
  titulo: string
  /** Enunciado visível (sem a pista). */
  enunciadoMarkdown: string
  /** Pista opcional, mostrada só por ação explícita (registra apoio). */
  pistaMarkdown: string | null
  /** Competência descrita pelo material (texto livre; NÃO é associação a critério). */
  competenciaDescrita: string | null
  gabaritoMarkdown: string
  enunciadoSha: string
}

export interface CartaoPratica {
  id: string
  categoria: string | null
  frente: string
  verso: string
  exemplo: string | null
  leitura: string | null
  contexto: string | null
}

export interface PraticaParseada {
  parser: string
  preparacaoMarkdown: string
  exercicios: ExercicioPratica[]
  cartoes: CartaoPratica[]
  semCartoesMotivo: string | null
  lacunasMarkdown: string | null
}

export type ResultadoParse = { ok: true; pratica: PraticaParseada; avisos: string[] } | { ok: false; erros: string[]; avisos: string[] }

interface Linha {
  texto: string
  emCodigo: boolean
}

function linhas(md: string): Linha[] {
  const out: Linha[] = []
  let cerca: string | null = null
  for (const l of md.replace(/\r\n/g, '\n').split('\n')) {
    const m = l.match(/^\s{0,3}(`{3,}|~{3,})/)
    if (cerca) {
      out.push({ texto: l, emCodigo: true })
      if (m && m[1][0] === cerca[0] && m[1].length >= cerca.length && !l.trim().slice(m[1].length).trim()) cerca = null
      continue
    }
    if (m) {
      cerca = m[1]
      out.push({ texto: l, emCodigo: true })
      continue
    }
    out.push({ texto: l, emCodigo: false })
  }
  return out
}

const cab = (l: Linha, nivel: number): string | null => {
  if (l.emCodigo) return null
  const m = l.texto.match(new RegExp(`^${'#'.repeat(nivel)}\\s+(.+?)\\s*#*\\s*$`))
  return m ? m[1].trim() : null
}

const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

function secoes(ls: Linha[]): Map<string, Linha[]> {
  const out = new Map<string, Linha[]>()
  let atual: string | null = null
  for (const l of ls) {
    const h = cab(l, 2)
    if (h != null) {
      atual = norm(h)
      out.set(atual, [])
      continue
    }
    if (atual) out.get(atual)!.push(l)
  }
  return out
}

function itens(ls: Linha[], prefixo: 'E' | 'C'): { id: string; titulo: string; corpo: Linha[] }[] {
  const out: { id: string; titulo: string; corpo: Linha[] }[] = []
  for (const l of ls) {
    const h = cab(l, 3)
    if (h != null) {
      const m = h.match(new RegExp(`^(${prefixo}-[A-Za-z0-9._-]+)\\s*(?:[—–:-]\\s*(.*))?$`))
      if (m) {
        out.push({ id: m[1], titulo: (m[2] ?? '').trim(), corpo: [] })
        continue
      }
    }
    if (out.length) out[out.length - 1].corpo.push(l)
  }
  return out
}

const texto = (ls: Linha[]): string => ls.map((l) => l.texto).join('\n').trim()

/** "- **Campo:** valor", "**Campo** — valor" ou "Campo: valor" (fora de código), com continuação até o próximo campo. */
const ROTULO = /^\s*(?:[-*]\s+)?(?:\*\*|__)?([A-Za-zÀ-ÿ ]{3,40}?)(?:\s*\([^)]*\))?\s*(?:(?:\*\*|__)\s*)?(?::|—|–)\s*(?:\*\*|__)?\s*(.*)$/

function campos(ls: Linha[]): { campo: string; valor: string }[] {
  const out: { campo: string; valor: string }[] = []
  for (const l of ls) {
    const m = l.emCodigo ? null : l.texto.match(ROTULO)
    if (m) out.push({ campo: norm(m[1]), valor: m[2].trim() })
    else if (out.length) out[out.length - 1].valor = `${out[out.length - 1].valor}\n${l.texto}`.trim()
  }
  return out
}

export function parsePratica(md: string): ResultadoParse {
  const erros: string[] = []
  const avisos: string[] = []
  const ls = linhas(md)
  const sec = secoes(ls)
  const achar = (nome: string): Linha[] | undefined => [...sec.entries()].find(([k]) => k.startsWith(norm(nome)))?.[1]
  const prep = achar('Preparação e competências')
  const ex = achar('Exercícios')
  const gab = achar('Gabarito comentado')
  const fc = achar('Flashcards sugeridos')
  const lac = achar('Lacunas e pontos a verificar')
  for (const [n, s] of [['Preparação e competências', prep], ['Exercícios', ex], ['Gabarito comentado', gab], ['Flashcards sugeridos', fc]] as const) if (!s) erros.push(`seção obrigatória ausente: ${n}`)
  if (erros.length) return { ok: false, erros, avisos }
  const exs = itens(ex!, 'E')
  const gbs = itens(gab!, 'E')
  if (!exs.length) erros.push('nenhum exercício E-…')
  const dup = (xs: { id: string }[]): string[] => xs.map((x) => x.id).filter((x, i, a) => a.indexOf(x) !== i)
  for (const d of dup(exs)) erros.push(`exercício com ID repetido: ${d}`)
  for (const d of dup(gbs)) erros.push(`gabarito com ID repetido: ${d}`)
  const idsE = new Set(exs.map((x) => x.id))
  const idsG = new Set(gbs.map((x) => x.id))
  for (const i of idsE) if (!idsG.has(i)) erros.push(`exercício ${i} sem gabarito`)
  for (const i of idsG) if (!idsE.has(i)) erros.push(`gabarito ${i} sem exercício`)
  const exercicios: ExercicioPratica[] = exs.map((e) => {
    // pista: bloco iniciado por um rótulo "Pista…" (fora de código) até o fim do item
    const iPista = e.corpo.findIndex((l) => !l.emCodigo && /^\s*(?:[-*]\s+)?(?:\*\*|__)?Pista\b/i.test(l.texto))
    const visivel = iPista >= 0 ? e.corpo.slice(0, iPista) : e.corpo
    const pista = iPista >= 0 ? texto(e.corpo.slice(iPista)).replace(/^\s*(?:[-*]\s+)?(?:\*\*|__)?Pista[^:]*:(?:\*\*|__)?\s*/i, '') : null
    const comp = campos(visivel).find((c) => c.campo.startsWith('competencia'))?.valor ?? null
    const enunciadoMarkdown = texto(visivel)
    const g = gbs.find((x) => x.id === e.id)
    if (!enunciadoMarkdown) erros.push(`exercício ${e.id} sem enunciado`)
    if (g && !texto(g.corpo)) erros.push(`gabarito ${e.id} vazio`)
    return { id: e.id, titulo: e.titulo, enunciadoMarkdown, pistaMarkdown: pista || null, competenciaDescrita: comp, gabaritoMarkdown: g ? texto(g.corpo) : '', enunciadoSha: crypto.createHash('sha256').update(enunciadoMarkdown).digest('hex').slice(0, 16) }
  })
  const cs = itens(fc!, 'C')
  for (const d of dup(cs)) erros.push(`cartão com ID repetido: ${d}`)
  const cartoes: CartaoPratica[] = cs.map((c) => {
    const f = campos(c.corpo)
    const v = (n: string): string | null => f.find((x) => x.campo === n || x.campo.startsWith(n))?.valor || null
    const frente = v('frente')
    const verso = v('verso')
    if (!frente || !verso) erros.push(`cartão ${c.id} sem frente ou verso`)
    if (!v('categoria')) avisos.push(`cartão ${c.id} sem categoria`)
    return { id: c.id, categoria: v('categoria'), frente: frente ?? '', verso: verso ?? '', exemplo: v('exemplo'), leitura: v('leitura'), contexto: v('contexto') }
  })
  const semCartoesMotivo = !cs.length ? texto(fc!) || null : null
  if (!cs.length && !semCartoesMotivo) avisos.push('nenhum cartão e nenhuma explicação')
  if (erros.length) return { ok: false, erros, avisos }
  return { ok: true, avisos, pratica: { parser: PARSER_PRATICA_VERSAO, preparacaoMarkdown: texto(prep!), exercicios, cartoes, semCartoesMotivo, lacunasMarkdown: lac ? texto(lac) || null : null } }
}
