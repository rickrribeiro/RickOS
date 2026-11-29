/**
 * Referências narrativas no texto das unidades (A08), resolvidas DETERMINISTICAMENTE na composição.
 *
 * O Phase Designer escreve o texto da fase com IDs LOCAIS ("U05", "U01–U02"), IDs de conhecimento ("K22") e de
 * marco ("M05"), que não existem no currículo publicado. A composição reescreve cada ocorrência resolvível numa
 * forma inteligível que preserva o token original, a partir do texto ORIGINAL da expansão (nunca de texto já
 * projetado):
 * - unidade local → ID global da MESMA fase de origem: "U215 (U05 da F15)"; com fase explícita no texto
 *   ("U05 da F04"), da fase citada; faixa → "U009–U010 (U01–U02 da F01)",
 *   ou a lista dos IDs quando a faixa deixou de ser contígua (por exemplo, por emenda);
 * - conhecimento do inventário aprovado → «nome» (K22, ensinado em U079 e U080): TODAS as unidades que o ensinam,
 *   nunca uma só escolhida arbitrariamente; sem unidade de ensino, só o nome;
 * - marco do mapa → "M05 (marco prático da F05: «…»)".
 * Não toca em: trechos entre crases (código, literais técnicos), tokens colados a outros caracteres (caminhos,
 * nomes de arquivo, identificadores), referências AMBÍGUAS (dígitos fora do padrão local, "U5", "U215" no texto
 * da fase) e referências INEXISTENTES: ficam intactas e geram aviso. Fases ("F02") já são IDs do currículo.
 * Nada vira pré-requisito: a resolução só muda texto; a proveniência (original → resolvido) vai para o manifesto.
 */
export type TipoReferencia = 'unidade-local' | 'intervalo-local' | 'conhecimento' | 'marco' | 'ambigua' | 'inexistente'

export interface Referencia {
  campo: string
  original: string
  resolvido: string | null
  tipo: TipoReferencia
  alvos: string[]
}

export interface ContextoReferencias {
  fase: string
  /** ID local → ID global, só da fase de origem do texto */
  ids: ReadonlyMap<string, string>
  /** IDs locais de OUTRA fase, usados só quando o texto qualifica explicitamente ("U05 da F04") */
  idsDe: (fase: string) => ReadonlyMap<string, string> | undefined
  conhecimentos: ReadonlyMap<string, { nome: string; ensino: string[] }>
  marcos: ReadonlyMap<string, { fase: string; descricao: string }>
}

const listar = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs[xs.length - 1]}`)
const num = (g: string): number => Number(g.slice(1))
const contiguos = (gs: string[]): boolean => gs.every((g, i) => i === 0 || num(g) === num(gs[i - 1]) + 1)
const curto = (s: string, max = 70): string => {
  const t = s.trim()
  if (t.length <= max) return t.replace(/[.;:]$/, '')
  const corte = t.slice(0, max)
  return `${corte.slice(0, corte.lastIndexOf(' ') > 20 ? corte.lastIndexOf(' ') : max).replace(/[,.;:]$/, '')}…`
}

// token isolado: não colado a letra, dígito, sublinhado, barra, ponto ou hífen que continue um identificador
// opcionalmente qualificado por fase explícita: "U05 da F04"
const TOKEN = /(?<![\w/\\.-])([UKM])(\d+)(?:\s*[–-]\s*U(\d+))?(?:\s+(?:de|da|do)\s+(F(?:\d{2}|[A-Z])))?(?![\w/\\]|[.-]\w)/g
// trechos que nunca são reescritos
const LITERAL = /(```[\s\S]*?```|`[^`\n]*`)/

function resolverToken(t: { original: string; prefixo: string; d1: string; d2: string | undefined; qualificador: string | undefined }, ctx: ContextoReferencias, campo: string): Referencia {
  const { original, prefixo, d1, d2, qualificador } = t
  const ref = (tipo: TipoReferencia, resolvido: string | null, alvos: string[] = []): Referencia => ({ campo, original, resolvido, tipo, alvos })
  // K e M são globais: o qualificador de fase, se houver, continua no texto depois da forma resolvida
  const sufixo = qualificador ? original.slice(original.search(/\s+(?:de|da|do)\s+F/)) : ''
  if (prefixo === 'U') {
    if (d1.length !== 2 || (d2 !== undefined && d2.length !== 2)) return ref('ambigua', null)
    const fase = qualificador ?? ctx.fase
    const ids = qualificador ? (qualificador === ctx.fase ? ctx.ids : ctx.idsDe(qualificador)) : ctx.ids
    if (!ids) return ref('ambigua', null)
    const rotulo = qualificador ? original : `${original} da ${fase}`
    if (d2 === undefined) {
      const g = ids.get(`U${d1}`)
      return g ? ref('unidade-local', `${g} (${rotulo})`, [g]) : ref('inexistente', null)
    }
    const a = Number(d1)
    const b = Number(d2)
    if (b <= a || b - a > 40) return ref('ambigua', null)
    const gs: string[] = []
    for (let i = a; i <= b; i++) {
      const g = ids.get(`U${String(i).padStart(2, '0')}`)
      if (!g) return ref('inexistente', null)
      gs.push(g)
    }
    const alvo = contiguos(gs) ? `${gs[0]}–${gs[gs.length - 1]}` : listar(gs)
    return ref('intervalo-local', `${alvo} (${rotulo})`, gs)
  }
  if (d2 !== undefined) return ref('ambigua', null)
  if (prefixo === 'K') {
    if (d1.length < 2) return ref('ambigua', null)
    const k = ctx.conhecimentos.get(`K${d1}`)
    if (!k) return ref('inexistente', null)
    return ref('conhecimento', `«${k.nome}» (K${d1}${k.ensino.length ? `, ensinado em ${listar(k.ensino)}` : ''})${sufixo}`, [`K${d1}`])
  }
  if (d1.length < 2) return ref('ambigua', null)
  const mk = ctx.marcos.get(`M${d1}`)
  return mk ? ref('marco', `M${d1} (marco prático da ${mk.fase}: «${curto(mk.descricao)}»)${sufixo}`, [`M${d1}`]) : ref('inexistente', null)
}

/** Resolve as referências de UM texto original. Mesmo texto e contexto → mesma saída. */
export function resolverTexto(texto: string, ctx: ContextoReferencias, campo: string): { texto: string; referencias: Referencia[] } {
  const referencias: Referencia[] = []
  const partes = texto.split(LITERAL)
  const saida = partes.map((p, i) => {
    if (i % 2 === 1) return p // trecho literal: intacto
    return p.replace(TOKEN, (original: string, prefixo: string, d1: string, d2: string | undefined, qualificador: string | undefined) => {
      const r = resolverToken({ original, prefixo, d1, d2, qualificador }, ctx, campo)
      referencias.push(r)
      return r.resolvido ?? r.original
    })
  })
  return { texto: saida.join(''), referencias }
}

const CAMPOS_TEXTO = ['titulo', 'perguntaCentral', 'relacoes', 'limitesEscopo', 'exemplo', 'atividade', 'perguntaDiagnostica'] as const
const CAMPOS_LISTA = ['objetivos', 'conceitos', 'criteriosDominio', 'preRequisitosExternos'] as const

/**
 * Resolve os campos narrativos de uma unidade a partir do ORIGINAL da expansão e os grava na unidade projetada.
 * `ignorar`: campos que a projeção derivou (não vêm do texto do autor) e por isso não são tocados.
 */
export function resolverUnidade<T extends object>(origem: object, projetada: T, ctx: ContextoReferencias, ignorar: readonly string[] = []): { unidade: T; referencias: Referencia[] } {
  const original = origem as Record<string, unknown>
  const referencias: Referencia[] = []
  const unidade = { ...projetada } as Record<string, unknown>
  for (const c of CAMPOS_TEXTO) {
    if (ignorar.includes(c) || typeof original[c] !== 'string') continue
    const r = resolverTexto(original[c] as string, ctx, c)
    unidade[c] = r.texto
    referencias.push(...r.referencias)
  }
  for (const c of CAMPOS_LISTA) {
    if (ignorar.includes(c) || !Array.isArray(original[c])) continue
    unidade[c] = (original[c] as unknown[]).map((v, i) => {
      if (typeof v !== 'string') return v
      const r = resolverTexto(v, ctx, `${c}/${i}`)
      referencias.push(...r.referencias)
      return r.texto
    })
  }
  return { unidade: unidade as T, referencias }
}
