/**
 * Aula rica (formato `rickos-lesson-renderer/1`): lógica pura, sem React nem DOM, usada pelo
 * renderizador do front e pelos recortes do servidor.
 *
 *  - `study-block`: fence com UM objeto JSON (contrato `study-block.v1`). Validado à mão contra o
 *    schema congelado (sem lib), mais as regras que o schema não expressa (min < max, valores no
 *    intervalo) e um orçamento de tamanho. Nada é executado: os componentes só leem strings e
 *    inteiros.
 *  - Mermaid: só os tipos permitidos (flowchart/graph, sequence, state-v2, ER) e nenhuma diretiva,
 *    configuração, HTML, link, clique, classe ou estilo. Isso é a primeira barreira; o front ainda
 *    renderiza com `securityLevel: 'strict'` e sanitiza o SVG.
 *  - Realce de sintaxe por tokens (texto puro → classes), sem HTML.
 *  - `mdParaContexto`: o texto que vai para Practice Designer, Tutor e Technical Reviewer descreve
 *    os blocos em prosa; aulas sem study-block ficam byte a byte iguais (o hash de entrada não muda).
 */

// ── study-block ──────────────────────────────────────────────────────────────

export interface BlocoComparacao {
  version: 1
  type: 'comparison'
  title: string
  items: { title: string; points: string[] }[]
  fallback: string
}

export interface BlocoQuantidade {
  version: 1
  type: 'quantity-delta'
  title: string
  entityLabel: string
  currentLabel: string
  desiredLabel: string
  min: number
  max: number
  current: number
  desired: number
  increaseLabel: string
  preserveLabel: string
  decreaseLabel: string
  fallback: string
}

export type StudyBlock = BlocoComparacao | BlocoQuantidade

/** Orçamento de renderização (proteção, não quota pedagógica). */
export const LIMITES_AULA_RICA = {
  bytesStudyBlock: 8_000,
  studyBlocksPorAula: 12,
  mermaidPorAula: 15,
  caracteresMermaid: 6_000,
  linhasMermaid: 150,
  caracteresRealce: 20_000
} as const

export type ResultadoBloco = { ok: true; bloco: StudyBlock } | { ok: false; erro: string }

const ehObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 1 && v.length <= max
const int = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max

function soChaves(o: Record<string, unknown>, permitidas: string[], obrigatorias: string[]): string | null {
  for (const k of Object.keys(o)) if (!permitidas.includes(k)) return `campo não permitido: ${k}`
  for (const k of obrigatorias) if (!(k in o)) return `campo obrigatório ausente: ${k}`
  return null
}

const CAMPOS_COMPARACAO = ['version', 'type', 'title', 'items', 'fallback']
const CAMPOS_QUANTIDADE = ['version', 'type', 'title', 'entityLabel', 'currentLabel', 'desiredLabel', 'min', 'max', 'current', 'desired', 'increaseLabel', 'preserveLabel', 'decreaseLabel', 'fallback']

/** Valida o texto de uma fence `study-block` contra `study-block.v1.schema.json` + regras semânticas. */
export function validarStudyBlock(texto: string): ResultadoBloco {
  if (texto.length > LIMITES_AULA_RICA.bytesStudyBlock) return { ok: false, erro: 'bloco grande demais' }
  let v: unknown
  try {
    v = JSON.parse(texto)
  } catch {
    return { ok: false, erro: 'JSON inválido' }
  }
  if (!ehObj(v)) return { ok: false, erro: 'o bloco precisa ser um objeto' }
  if (v.version !== 1) return { ok: false, erro: 'version deve ser 1' }
  if (v.type === 'comparison') {
    const e = soChaves(v, CAMPOS_COMPARACAO, CAMPOS_COMPARACAO)
    if (e) return { ok: false, erro: e }
    if (!str(v.title, 160)) return { ok: false, erro: 'title inválido' }
    if (!str(v.fallback, 1000)) return { ok: false, erro: 'fallback inválido' }
    if (!Array.isArray(v.items) || v.items.length < 2 || v.items.length > 3) return { ok: false, erro: 'items deve ter de 2 a 3 colunas' }
    for (const it of v.items) {
      if (!ehObj(it)) return { ok: false, erro: 'item inválido' }
      const ei = soChaves(it, ['title', 'points'], ['title', 'points'])
      if (ei) return { ok: false, erro: ei }
      if (!str(it.title, 100)) return { ok: false, erro: 'título de item inválido' }
      if (!Array.isArray(it.points) || it.points.length < 1 || it.points.length > 6 || !it.points.every((p) => str(p, 300))) return { ok: false, erro: 'points deve ter de 1 a 6 textos' }
    }
    return { ok: true, bloco: v as unknown as BlocoComparacao }
  }
  if (v.type === 'quantity-delta') {
    const e = soChaves(v, CAMPOS_QUANTIDADE, CAMPOS_QUANTIDADE)
    if (e) return { ok: false, erro: e }
    if (!str(v.title, 160) || !str(v.fallback, 1000)) return { ok: false, erro: 'title/fallback inválido' }
    if (!str(v.entityLabel, 60)) return { ok: false, erro: 'entityLabel inválido' }
    for (const k of ['currentLabel', 'desiredLabel', 'increaseLabel', 'preserveLabel', 'decreaseLabel']) if (!str(v[k], 80)) return { ok: false, erro: `${k} inválido` }
    for (const k of ['min', 'max', 'current', 'desired']) if (!int(v[k], 0, 20)) return { ok: false, erro: `${k} deve ser inteiro de 0 a 20` }
    const { min, max, current, desired } = v as unknown as BlocoQuantidade
    if (!(min < max)) return { ok: false, erro: 'min deve ser menor que max' }
    if (current < min || current > max || desired < min || desired > max) return { ok: false, erro: 'current/desired fora de [min, max]' }
    return { ok: true, bloco: v as unknown as BlocoQuantidade }
  }
  return { ok: false, erro: 'type desconhecido' }
}

/** Cálculo fixo do quantity-delta (o modelo não fornece fórmula). */
export function calcularDelta(atual: number, desejado: number): { aumentar: number; preservar: number; diminuir: number } {
  return { aumentar: Math.max(0, desejado - atual), preservar: Math.min(atual, desejado), diminuir: Math.max(0, atual - desejado) }
}

// ── Mermaid ──────────────────────────────────────────────────────────────────

export type TipoMermaid = 'flowchart' | 'sequence' | 'state' | 'er'
export type ResultadoMermaid = { ok: true; tipo: TipoMermaid } | { ok: false; erro: string }

const CABECALHOS: [RegExp, TipoMermaid][] = [
  [/^(flowchart|graph)\s+(TD|TB|BT|LR|RL)\s*$/, 'flowchart'],
  [/^sequenceDiagram\s*$/, 'sequence'],
  [/^stateDiagram-v2\s*$/, 'state'],
  [/^erDiagram\s*$/, 'er']
]

/** Construções proibidas no fonte (antes mesmo de chegar ao Mermaid). */
const PROIBIDOS: [RegExp, string][] = [
  [/%%\s*\{/, 'diretiva/init'],
  [/^\s*---\s*$/m, 'frontmatter de configuração'],
  [/<\s*\/?\s*[a-z!]/i, 'HTML'],
  [/&#|&[a-z]+;/i, 'entidade HTML'],
  [/\b(?:javascript|data|vbscript)\s*:/i, 'URL ativa'],
  [/\bhttps?:\/\/|\bwww\./i, 'link externo'],
  [/^\s*(?:click|href|callback|call|link|links)\b/im, 'clique/link'],
  [/^\s*(?:style|classDef|class|linkStyle|cssClass)\b/im, 'estilo/classe'],
  [/:::/, 'classe inline'],
  [/\bfa:fa-|\bicon\s*:/i, 'ícone externo'],
  [/^\s*accTitle|^\s*accDescr/im, 'diretiva de acessibilidade']
]

/** Primeira barreira: tipo permitido, tamanho e nenhuma construção ativa. */
export function validarMermaid(fonte: string): ResultadoMermaid {
  const texto = fonte.replace(/\r\n/g, '\n').trim()
  if (!texto) return { ok: false, erro: 'diagrama vazio' }
  if (texto.length > LIMITES_AULA_RICA.caracteresMermaid) return { ok: false, erro: 'diagrama grande demais' }
  if (texto.split('\n').length > LIMITES_AULA_RICA.linhasMermaid) return { ok: false, erro: 'linhas demais' }
  const primeira = texto.split('\n').find((l) => l.trim() && !/^\s*%%/.test(l))?.trim() ?? ''
  const tipo = CABECALHOS.find(([re]) => re.test(primeira))?.[1]
  if (!tipo) return { ok: false, erro: 'tipo de diagrama não permitido' }
  for (const [re, nome] of PROIBIDOS) if (re.test(texto)) return { ok: false, erro: `construção não permitida: ${nome}` }
  return { ok: true, tipo }
}

// ── Realce de sintaxe ────────────────────────────────────────────────────────

export type TipoToken = 'txt' | 'kw' | 'str' | 'num' | 'com' | 'fn' | 'attr' | 'type' | 'var' | 'add' | 'del' | 'meta' | 'punct'
export interface Token {
  t: TipoToken
  v: string
}

export type LinguagemRealce = 'hcl' | 'typescript' | 'python' | 'bash' | 'yaml' | 'json' | 'diff' | 'text'

const ALIAS: Record<string, LinguagemRealce> = {
  hcl: 'hcl', terraform: 'hcl', tf: 'hcl', tfvars: 'hcl',
  typescript: 'typescript', ts: 'typescript', tsx: 'typescript', javascript: 'typescript', js: 'typescript', jsx: 'typescript',
  python: 'python', py: 'python',
  bash: 'bash', sh: 'bash', shell: 'bash', zsh: 'bash', console: 'bash', shellsession: 'bash',
  yaml: 'yaml', yml: 'yaml',
  json: 'json', jsonc: 'json',
  diff: 'diff', patch: 'diff',
  text: 'text', txt: 'text', plaintext: 'text', plain: 'text', output: 'text'
}

/** Nome exibido no cabeçalho do bloco (a linguagem declarada, normalizada) e a gramática usada. */
export function linguagemDoBloco(info: string): { rotulo: string; gramatica: LinguagemRealce } {
  const bruto = (info.trim().split(/\s+/)[0] ?? '').toLowerCase().replace(/[^a-z0-9+#._-]/g, '').slice(0, 24)
  const gramatica = ALIAS[bruto] ?? 'text'
  const rotulos: Record<LinguagemRealce, string> = { hcl: 'HCL', typescript: bruto === 'javascript' || bruto === 'js' ? 'JavaScript' : 'TypeScript', python: 'Python', bash: 'Shell', yaml: 'YAML', json: 'JSON', diff: 'Diff', text: bruto && !ALIAS[bruto] ? bruto : 'Texto' }
  return { rotulo: rotulos[gramatica], gramatica }
}

type Regra = [TipoToken, RegExp]

const palavras = (ws: string): RegExp => new RegExp(`\\b(?:${ws.trim().split(/\s+/).join('|')})\\b`, 'y')

const GRAMATICAS: Record<Exclude<LinguagemRealce, 'diff' | 'text'>, Regra[]> = {
  hcl: [
    ['com', /#[^\n]*|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
    ['str', /<<-?\s*([A-Z_]+)\n[\s\S]*?\n\s*\1|"(?:[^"\\\n]|\\.)*"?/y],
    ['num', /\b\d+(?:\.\d+)?\b/y],
    ['kw', palavras('resource data variable output locals module provider terraform backend required_providers required_version for_each count depends_on lifecycle dynamic moved import removed check for in if else true false null each self var local path')],
    ['type', palavras('string number bool list map object set tuple any')],
    ['attr', /[A-Za-z_][\w-]*(?=\s*=(?!=))/y],
    ['fn', /[A-Za-z_][\w]*(?=\()/y],
    ['punct', /[{}[\]()=,.:?<>!+\-*/%]+/y]
  ],
  typescript: [
    ['com', /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/y],
    ['str', /'(?:[^'\\\n]|\\.)*'?|"(?:[^"\\\n]|\\.)*"?|`(?:[^`\\]|\\.)*`?/y],
    ['num', /\b\d+(?:\.\d+)?\b/y],
    ['kw', palavras('const let var function return if else for while do switch case break continue await async import from export default class new type interface extends implements true false null undefined of in typeof instanceof throw try catch finally this as readonly public private protected static enum void yield')],
    ['type', palavras('string number boolean unknown any never Promise Record Array')],
    ['fn', /[A-Za-z_$][\w$]*(?=\()/y],
    ['punct', /[{}[\]();,.:?<>=!+\-*/%&|^~]+/y]
  ],
  python: [
    ['com', /#[^\n]*/y],
    ['str', /(?:[rbfu]{1,2})?(?:"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|"(?:[^"\\\n]|\\.)*"?|'(?:[^'\\\n]|\\.)*'?)/y],
    ['num', /\b\d+(?:\.\d+)?\b/y],
    ['kw', palavras('def class return if elif else for while import from as with try except finally raise True False None lambda in is not and or pass yield async await global nonlocal break continue assert del')],
    ['fn', /[A-Za-z_]\w*(?=\()/y],
    ['punct', /[{}[\]();,.:<>=!+\-*/%&|^~@]+/y]
  ],
  bash: [
    ['com', /(?:^|(?<=\s))#[^\n]*/y],
    ['str', /'[^']*'?|"(?:[^"\\]|\\.)*"?/y],
    ['var', /\$\{[^}\n]*\}?|\$[A-Za-z_]\w*|\$[0-9@#?*!$-]/y],
    ['kw', palavras('if then else elif fi for while until do done case esac function in export local return set unset source')],
    ['fn', /(?:^|(?<=[\n;|&]\s*)|(?<=^\$\s))[A-Za-z_][\w.-]*/my],
    ['attr', /--?[A-Za-z][\w-]*/y],
    ['num', /\b\d+\b/y],
    ['punct', /[|&;<>(){}=\\]+/y]
  ],
  yaml: [
    ['com', /#[^\n]*/y],
    ['attr', /[A-Za-z_][\w.-]*(?=\s*:(?:\s|$))/y],
    ['str', /'[^'\n]*'?|"(?:[^"\\\n]|\\.)*"?/y],
    ['kw', palavras('true false null yes no on off')],
    ['num', /\b\d+(?:\.\d+)?\b/y],
    ['punct', /[-:[\]{},|>&*!]+/y]
  ],
  json: [
    ['attr', /"(?:[^"\\\n]|\\.)*"(?=\s*:)/y],
    ['str', /"(?:[^"\\\n]|\\.)*"?/y],
    ['num', /-?\b\d+(?:\.\d+)?(?:[eE][+-]?\d+)?\b/y],
    ['kw', palavras('true false null')],
    ['punct', /[{}[\],:]+/y]
  ]
}

function juntar(tokens: Token[]): Token[] {
  const out: Token[] = []
  for (const tk of tokens) {
    const ult = out[out.length - 1]
    if (ult && ult.t === tk.t) ult.v += tk.v
    else out.push({ ...tk })
  }
  return out
}

/** Tokeniza o código para realce. Código grande demais ou linguagem sem gramática → texto puro. */
export function realcar(codigo: string, gramatica: LinguagemRealce): Token[] {
  if (!codigo) return []
  if (codigo.length > LIMITES_AULA_RICA.caracteresRealce || gramatica === 'text') return [{ t: 'txt', v: codigo }]
  if (gramatica === 'diff') {
    return codigo.split(/(?<=\n)/).map((l) => ({ t: /^\+(?!\+\+)/.test(l) ? 'add' : /^-(?!--)/.test(l) ? 'del' : /^(@@|\+\+\+|---|diff |index )/.test(l) ? 'meta' : 'txt', v: l }) as Token)
  }
  const regras = GRAMATICAS[gramatica]
  const out: Token[] = []
  let i = 0
  while (i < codigo.length) {
    let casou = false
    for (const [t, re] of regras) {
      re.lastIndex = i
      const m = re.exec(codigo)
      if (m && m.index === i && m[0].length > 0) {
        out.push({ t, v: m[0] })
        i += m[0].length
        casou = true
        break
      }
    }
    if (!casou) {
      // avança até o próximo caractere que pode começar um token (palavra inteira de uma vez)
      const m = /[A-Za-z_$][\w$-]*|\s+|./y
      m.lastIndex = i
      const r = m.exec(codigo)!
      out.push({ t: 'txt', v: r[0] })
      i += r[0].length
    }
  }
  return juntar(out)
}

// ── Callouts ─────────────────────────────────────────────────────────────────

export type TipoCallout = 'note' | 'tip' | 'important' | 'warning' | 'example'

/** `[!NOTE]` (com título opcional na mesma linha) → tipo; qualquer outra coisa é citação comum. */
export function calloutDaLinha(linha: string): { tipo: TipoCallout; titulo: string | null } | null {
  const m = /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|EXAMPLE)\]\s*(.*)$/i.exec(linha)
  if (!m) return null
  return { tipo: m[1].toLowerCase() as TipoCallout, titulo: m[2].trim() || null }
}

// ── Texto para outras chamadas de IA ─────────────────────────────────────────

function blocoEmTexto(b: StudyBlock): string {
  if (b.type === 'comparison') {
    const cols = b.items.map((it) => `- ${it.title}: ${it.points.join('; ')}`).join('\n')
    return `[Comparação visual: ${b.title}]\n${cols}\nConclusão: ${b.fallback}`
  }
  return `[Exploração interativa: ${b.title}] ${b.currentLabel} = ${b.current} ${b.entityLabel}; ${b.desiredLabel} = ${b.desired} (intervalo ${b.min}–${b.max}). O aplicativo calcula ${b.increaseLabel.toLowerCase()} = max(0, desejado − atual), ${b.preserveLabel.toLowerCase()} = min(atual, desejado) e ${b.decreaseLabel.toLowerCase()} = max(0, atual − desejado). ${b.fallback}`
}

/**
 * Markdown da aula como as outras chamadas de IA devem lê-lo: cada `study-block` válido vira uma
 * descrição em texto; inválido fica como está. Mermaid continua como fence (já é texto).
 * Sem study-block, devolve exatamente a mesma string.
 */
export function mdParaContexto(md: string): string {
  if (!/^```+\s*study-block\b/m.test(md)) return md
  return md.replace(/^(`{3,})\s*study-block[^\n]*\n([\s\S]*?)\n\1[ \t]*$/gm, (todo, _f: string, corpo: string) => {
    const r = validarStudyBlock(corpo.trim())
    return r.ok ? blocoEmTexto(r.bloco) : todo
  })
}
