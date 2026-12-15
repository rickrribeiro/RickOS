// ── SQL normalizado: checksum e fingerprint que não mudam com reformatação ──────────────────────────────────────

/** Trecho entre aspas: literal de texto ('…') ou identificador ("…", `…`, […]). Copiado sem nenhuma alteração. */
const ASPAS: Record<string, string> = { "'": "'", '"': '"', '`': '`', '[': ']' }

/** Divide o SQL em trechos de código (comentários já trocados por espaço) e trechos entre aspas, na ordem. */
function trechos(sql: string): { aspas: boolean; texto: string }[] {
  const out: { aspas: boolean; texto: string }[] = []
  let codigo = ''
  let i = 0
  while (i < sql.length) {
    const c = sql[i]
    const fecha = ASPAS[c]
    if (fecha) {
      // aspas dobradas ('' "" ``) são escape dentro do trecho; […] não tem escape
      let j = i + 1
      while (j < sql.length && !(sql[j] === fecha && !(fecha !== ']' && sql[j + 1] === fecha))) j += fecha !== ']' && sql[j] === fecha ? 2 : 1
      out.push({ aspas: false, texto: codigo }, { aspas: true, texto: sql.slice(i, j + 1) })
      codigo = ''
      i = j + 1
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++
      codigo += ' '
    } else if (c === '/' && sql[i + 1] === '*') {
      const fim = sql.indexOf('*/', i + 2)
      i = fim < 0 ? sql.length : fim + 2
      codigo += ' '
    } else {
      codigo += c
      i++
    }
  }
  out.push({ aspas: false, texto: codigo })
  return out.filter((t) => t.texto)
}

/**
 * Normalização conservadora: só o que nunca muda o significado. Fora de aspas: comentários viram espaço, espaços
 * se juntam, some o espaço em volta de `(`, `)`, `,` e `;`, letras vão para minúsculas (palavras-chave e
 * identificadores sem aspas não diferenciam maiúsculas no SQLite) e sai o `;` final. Entre aspas ('…', "…", `…`,
 * […]) NADA muda: em "…" o SQLite aceita até literal de texto, e espaços e maiúsculas ali são significativos.
 * Na dúvida, prefere tratar como alteração (checksum diferente) a aceitar mudança de significado como formatação.
 */
export function normalizarSql(sql: string): string {
  return trechos(sql)
    .map((t) => (t.aspas ? t.texto : t.texto.replace(/\s+/g, ' ').replace(/ ?([(),;]) ?/g, '$1').toLowerCase()))
    .join('')
    .trim()
    .replace(/;+$/, '')
}

/** Só o que está fora de aspas (literais e identificadores), com cada trecho entre aspas trocado por espaço. */
export const foraDeLiterais = (s: string): string =>
  trechos(s)
    .map((t) => (t.aspas ? ' ' : t.texto))
    .join('')
