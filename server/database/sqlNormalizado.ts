// ── SQL normalizado: checksum e fingerprint que não mudam com reformatação ──────────────────────────────────────

/**
 * Remove comentários, junta espaços, tira espaço em volta de pontuação e o `;` final, e põe em minúsculas o que
 * está fora de literais de texto ('…'), que são preservados. Identificadores do SQLite não diferenciam maiúsculas.
 */
export function normalizarSql(sql: string): string {
  let out = ''
  let i = 0
  while (i < sql.length) {
    const c = sql[i]
    if (c === "'") {
      let j = i + 1
      while (j < sql.length && !(sql[j] === "'" && sql[j + 1] !== "'")) j += sql[j] === "'" ? 2 : 1
      out += sql.slice(i, j + 1)
      i = j + 1
    } else if (c === '-' && sql[i + 1] === '-') {
      while (i < sql.length && sql[i] !== '\n') i++
      out += ' '
    } else if (c === '/' && sql[i + 1] === '*') {
      const fim = sql.indexOf('*/', i + 2)
      i = fim < 0 ? sql.length : fim + 2
      out += ' '
    } else {
      out += /\s/.test(c) ? ' ' : c.toLowerCase()
      i++
    }
  }
  return protegerLiterais(out, (s) => s.replace(/ +/g, ' ').replace(/ ?([(),;=]) ?/g, '$1'))
    .trim()
    .replace(/;+$/, '')
}

/** Só o que está fora de literais '…'. */
export const foraDeLiterais = (s: string): string => s.split(/'(?:[^']|'')*'/g).join(' ')

/** Aplica `fn` só ao que está fora de literais '…'. */
function protegerLiterais(s: string, fn: (fora: string) => string): string {
  return s
    .split(/('(?:[^']|'')*')/g)
    .map((parte, i) => (i % 2 ? parte : fn(parte)))
    .join('')
}

