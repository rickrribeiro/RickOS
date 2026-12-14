/**
 * Registro de erros em runtime (Fase 7.1, docs/operacao/erros-em-runtime.md): formato da linha JSONL, sanitização e
 * fingerprint. Puro (sem Node nem DOM): o front reduz o erro antes de enviar e o servidor refaz tudo, porque o que
 * chega do front é não confiável.
 *
 * Privacidade em camadas, nesta ordem (a última é só complemento):
 *  1. lista fechada de campos: nome da classe, código, mensagem, pilha e UMA causa. Nada de argumentos, payload,
 *     propriedades extras do erro (headers, response, config) nem objetos aninhados;
 *  2. pilha reduzida a referências de código (`função @ server/x.ts:12:3`): o que não é código do projeto ou de
 *     dependência vira `<externo>`; caminho absoluto, host e query string nunca entram;
 *  3. código só no formato de código estável (`SQLITE_BUSY`, `ENOENT`, 404); módulo e operação só identificadores;
 *  4. limites de tamanho em cada campo e na linha inteira;
 *  5. redação da mensagem (credenciais `chave=valor`, URLs, e-mails, caminhos, tokens longos, números longos e
 *     texto entre aspas que não seja um identificador).
 */

export const VERSAO_DO_FORMATO = 1
export const ORIGENS = ['frontend', 'backend', 'integracao', 'job'] as const
export type OrigemDoErro = (typeof ORIGENS)[number]

export const LIMITES = {
  mensagem: 300,
  quadros: 12,
  quadro: 200,
  /** Linha JSONL inteira (bytes UTF-8); acima disso a pilha é descartada e a mensagem encurtada. */
  linha: 8 * 1024
} as const

export interface ErroReduzido {
  classe: string
  codigo: string | null
  mensagem: string
  pilha: string[]
}

export interface RegistroDeErro extends ErroReduzido {
  v: typeof VERSAO_DO_FORMATO
  em: string
  versao: string
  commit: string | null
  origem: OrigemDoErro
  modulo: string
  operacao: string
  categoria: string
  causa: Omit<ErroReduzido, 'pilha'> | null
  fp: string
  /** Ocorrências iguais descartadas pelo limite de frequência desde a linha anterior deste fingerprint. */
  suprimidas?: number
}

const RE_MODULO = /^[a-z0-9][a-z0-9._-]{0,39}$/
const RE_OPERACAO = /^[A-Za-z0-9][A-Za-z0-9:._/-]{0,79}$/
const RE_CATEGORIA = /^[a-z][a-z0-9-]{0,39}$/
const RE_CLASSE = /^[A-Za-z_$][A-Za-z0-9_$]{0,59}$/
const RE_CODIGO = /^(?:[A-Z][A-Z0-9_]{1,39}|-?\d{1,6}|ERR_[A-Z0-9_]{1,40})$/

export const identificadorValido = {
  modulo: (s: unknown): s is string => typeof s === 'string' && RE_MODULO.test(s),
  operacao: (s: unknown): s is string => typeof s === 'string' && RE_OPERACAO.test(s),
  categoria: (s: unknown): s is string => typeof s === 'string' && RE_CATEGORIA.test(s)
}

/** Remove caracteres de controle e invisíveis (inclusive os de direção de texto) e colapsa espaços. */
function limparTexto(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim()
}

const CHAVES_SENSIVEIS = '(?:authorization|auth|bearer|token|access[_-]?token|refresh[_-]?token|id[_-]?token|api[_-]?key|apikey|key|secret|client[_-]?secret|password|passwd|senha|cookie|set-cookie|session|sessao|credential|credencial|signature|sig)'

/**
 * Redação da mensagem. Complemento das outras camadas (ver o topo), nunca a única proteção: o que sobra é curto,
 * sem aspas longas, sem caminhos e sem nada com cara de identificador opaco.
 */
export function redigirMensagem(bruta: string, limite: number = LIMITES.mensagem): string {
  let s = limparTexto(bruta.slice(0, 4 * limite))
  // credenciais em forma de chave/valor (inclusive JSON: "token":"x")
  s = s.replace(new RegExp(`(["']?)${CHAVES_SENSIVEIS}\\1(\\s*[:=]\\s*)(["']?)[^\\s"',;}&]+\\3`, 'gi'), (_m, q: string, sep: string) => `${q}<chave>${q}${sep.includes(':') ? ':' : '='}<redigido>`)
  s = s.replace(/\bBearer\s+\S+/gi, 'Bearer <redigido>')
  // URLs (qualquer esquema) e e-mails
  s = s.replace(/\b[a-z][a-z0-9+.-]{1,15}:\/\/[^\s"'<>)]+/gi, '<url>')
  s = s.replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, '<email>')
  // caminhos absolutos (Unix, ~ e Windows) e relativos com 2+ pastas fora do código
  s = s.replace(/(?:~|\b[A-Za-z]:)?(?:[\\/][^\s\\/"'<>:|?*]+){2,}[\\/]?/g, '<caminho>')
  // texto entre aspas: só fica se for um identificador curto (nome de propriedade, de coluna, de canal)
  s = s.replace(/(["'`])([^"'`]*)\1/g, (_m, q: string, dentro: string) => (/^[A-Za-z_$][\w$.:-]{0,40}$/.test(dentro) ? `${q}${dentro}${q}` : `${q}<texto>${q}`))
  // identificadores opacos: uuid, hex longo, tokens longos, números longos (telefone, conta, cartão)
  s = s.replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<id>')
  s = s.replace(/\b[0-9a-f]{16,}\b/gi, '<hex>')
  s = s.replace(/[A-Za-z0-9+/_=-]{24,}/g, '<token>')
  s = s.replace(/\+?\d[\d .-]{4,}\d/g, '<n>')
  s = s.replace(/\s+/g, ' ').trim()
  return s.length > limite ? `${s.slice(0, limite - 1)}…` : s
}

const MARCADORES = ['server/', 'src/', 'shared/', 'electron/', 'scripts/', 'dist-server/', 'dist-electron/', 'node_modules/', 'assets/']

/** Local de um quadro da pilha → referência de código, ou `<externo>`. */
function localDoQuadro(local: string): string {
  let l = local.trim().replace(/^\(|\)$/g, '')
  if (l.startsWith('node:')) return /^node:[a-z_/]{1,40}(:\d+){0,2}$/.test(l) ? l : '<externo>'
  l = l.replace(/^(?:file|https?|webpack|app):\/+[^/]*/i, '').replace(/[?#][^:]*(?=:\d+(:\d+)?$)/, '').replace(/\\/g, '/')
  const m = /:(\d+)(?::(\d+))?$/.exec(l)
  const pos = m ? m[0] : ''
  const arq = m ? l.slice(0, -pos.length) : l
  let melhor = -1
  for (const mk of MARCADORES) {
    const i = arq.lastIndexOf(`/${mk}`)
    const j = arq.startsWith(mk) ? 0 : i >= 0 ? i + 1 : -1
    if (j >= 0 && (melhor < 0 || j < melhor)) melhor = j
  }
  if (melhor < 0) return '<externo>'
  let ref = arq.slice(melhor)
  // dependência: só o pacote e o arquivo (sem a árvore até ele)
  const nm = ref.lastIndexOf('node_modules/')
  if (nm >= 0) ref = ref.slice(nm)
  if (!/^[A-Za-z0-9_@./+-]{1,160}$/.test(ref) || ref.includes('..')) return '<externo>'
  return `${ref}${pos}`
}

/** Pilha (V8, Safari/Firefox) → até `LIMITES.quadros` referências `função @ arquivo:linha:coluna`. */
export function reduzirPilha(pilha: unknown): string[] {
  if (typeof pilha !== 'string') return []
  const quadros: string[] = []
  for (const linha of pilha.slice(0, 16_000).split('\n')) {
    const t = linha.trim()
    let fn: string | null = null
    let local: string | null = null
    let m = /^at (?:async )?(.*?) \((.*)\)$/.exec(t)
    if (m) [fn, local] = [m[1], m[2]]
    else if ((m = /^at (?:async )?(\S+)$/.exec(t))) local = m[1]
    else if ((m = /^([^@\s]*)@(.+)$/.exec(t))) [fn, local] = [m[1], m[2]]
    if (local === null) continue
    const nome = fn && /^[\w$.<>[\]\s-]{1,80}$/.test(fn) ? fn.replace(/\s+/g, ' ') : '<anônima>'
    const q = `${nome} @ ${localDoQuadro(local)}`.slice(0, LIMITES.quadro)
    quadros.push(q)
    if (quadros.length >= LIMITES.quadros) break
  }
  return quadros
}

function codigoDe(e: unknown): string | null {
  const c = (e as { code?: unknown } | null)?.code
  if (typeof c === 'number' && Number.isInteger(c)) return RE_CODIGO.test(String(c)) ? String(c) : null
  return typeof c === 'string' && RE_CODIGO.test(c) ? c : null
}

function classeDe(e: unknown): string {
  if (e instanceof Error) {
    const n = typeof e.name === 'string' && RE_CLASSE.test(e.name) ? e.name : e.constructor?.name
    return typeof n === 'string' && RE_CLASSE.test(n) ? n : 'Error'
  }
  if (e === null) return 'null'
  const t = typeof e
  return t === 'object' ? 'Objeto' : t
}

function mensagemBruta(e: unknown): string {
  if (e instanceof Error) return typeof e.message === 'string' ? e.message : ''
  if (typeof e === 'string') return e
  if (typeof e === 'number' || typeof e === 'boolean') return String(e)
  // objeto lançado: nunca serializado (pode ser um payload inteiro)
  return ''
}

/** Erro qualquer → campos permitidos, já sanitizados. Nunca lança. */
export function reduzirErro(e: unknown): ErroReduzido & { causa: Omit<ErroReduzido, 'pilha'> | null } {
  try {
    const causaBruta = e instanceof Error ? (e as { cause?: unknown }).cause : undefined
    const causa = causaBruta === undefined || causaBruta === e ? null : { classe: classeDe(causaBruta), codigo: codigoDe(causaBruta), mensagem: redigirMensagem(mensagemBruta(causaBruta), 160) }
    return {
      classe: classeDe(e),
      codigo: codigoDe(e),
      mensagem: redigirMensagem(mensagemBruta(e)),
      pilha: e instanceof Error ? reduzirPilha(e.stack) : [],
      causa
    }
  } catch {
    return { classe: 'desconhecida', codigo: null, mensagem: '', pilha: [], causa: null }
  }
}

/** Mensagem sem nenhum valor dinâmico (para o fingerprint): números, ids e textos viram marcadores. */
export function moldeDaMensagem(m: string): string {
  return m
    .replace(/<[a-z]+>/g, '<v>')
    .replace(/(["'`])[^"'`]*\1/g, '<v>')
    .replace(/\d+/g, '<v>')
    .replace(/(<v>[\s.,:/-]*)+/g, '<v> ')
    .trim()
    .slice(0, 160)
}

/** Quadro sem linha/coluna e sem o hash do build (`assets/index-a1b2c3.js` → `assets/index.js`). */
function quadroEstavel(q: string): string {
  return q.replace(/:\d+(:\d+)?$/, '').replace(/-[A-Za-z0-9_]{6,}(\.m?js)$/, '$1')
}

/** Arquivo minificado do front: nome de função muda a cada build, então só o arquivo entra no fingerprint. */
const minificado = (q: string): boolean => / @ assets\//.test(q)

/**
 * Fingerprint: o que identifica O MESMO defeito entre ocorrências e versões. Entra: origem, módulo, operação,
 * classe, código, molde da mensagem (sem valores) e os 5 primeiros quadros do projeto (sem linha/coluna, que mudam a
 * cada edição). Duas falhas com a mesma mensagem genérica em lugares diferentes do código ficam separadas.
 */
export function fingerprint(r: Pick<RegistroDeErro, 'origem' | 'modulo' | 'operacao' | 'classe' | 'codigo' | 'mensagem' | 'pilha'>): string {
  const quadros = r.pilha
    .filter((q) => !q.endsWith('<externo>') && !q.includes(' @ node_modules/') && !q.includes(' @ node:'))
    .slice(0, 5)
    .map((q) => (minificado(q) ? quadroEstavel(q.replace(/^.* @ /, '')) : quadroEstavel(q)))
  const base = [r.origem, r.modulo, r.operacao, r.classe, r.codigo ?? '', moldeDaMensagem(r.mensagem), ...quadros].join('\n')
  return fnv1a64(base)
}

/** FNV-1a de 64 bits em hex (síncrono e igual no front e no servidor; não é segurança, só agrupamento). */
export function fnv1a64(s: string): string {
  let h = 0xcbf29ce484222325n
  const p = 0x100000001b3n
  const bytes = new TextEncoder().encode(s)
  for (const b of bytes) {
    h ^= BigInt(b)
    h = (h * p) & 0xffffffffffffffffn
  }
  return h.toString(16).padStart(16, '0')
}

/** Confere uma linha lida do disco (nunca confia no arquivo: pode estar truncada ou adulterada). */
export function registroValido(x: unknown): x is RegistroDeErro {
  if (!x || typeof x !== 'object') return false
  const r = x as Record<string, unknown>
  const textoAte = (v: unknown, n: number): boolean => typeof v === 'string' && v.length <= n
  return (
    r.v === VERSAO_DO_FORMATO &&
    typeof r.em === 'string' &&
    !Number.isNaN(Date.parse(r.em)) &&
    textoAte(r.versao, 40) &&
    (r.commit === null || textoAte(r.commit, 40)) &&
    (ORIGENS as readonly string[]).includes(r.origem as string) &&
    identificadorValido.modulo(r.modulo) &&
    identificadorValido.operacao(r.operacao) &&
    identificadorValido.categoria(r.categoria) &&
    textoAte(r.classe, 60) &&
    (r.codigo === null || textoAte(r.codigo, 46)) &&
    textoAte(r.mensagem, LIMITES.mensagem) &&
    Array.isArray(r.pilha) &&
    r.pilha.length <= LIMITES.quadros &&
    r.pilha.every((q) => textoAte(q, LIMITES.quadro)) &&
    (r.causa === null ||
      (!!r.causa && typeof r.causa === 'object' && textoAte((r.causa as Record<string, unknown>).classe, 60) && textoAte((r.causa as Record<string, unknown>).mensagem, 160))) &&
    typeof r.fp === 'string' &&
    /^[0-9a-f]{16}$/.test(r.fp) &&
    (r.suprimidas === undefined || (Number.isInteger(r.suprimidas) && (r.suprimidas as number) >= 0))
  )
}
