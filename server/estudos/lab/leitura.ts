/**
 * Versão LEGÍVEL (Markdown) de uma resposta, para comparação externa. A resposta bruta continua em
 * resposta-bruta.txt; aqui só se reorganiza o JSON sem cortar nada.
 */
export function respostaLegivel(bruta: string): { markdown: string; json: unknown | null } {
  const t = bruta.trim()
  let json: unknown = null
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      json = JSON.parse(t)
    } catch {
      json = null
    }
  }
  if (json == null) return { markdown: t + '\n', json: null }
  const env = envelopeMarkdown(json)
  if (env != null) return { markdown: env.trim() + '\n', json }
  return { markdown: jsonParaMarkdown(json, 2).trim() + '\n', json }
}

const ehVazio = (v: unknown): boolean => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && !v.length)

export function jsonParaMarkdown(v: unknown, nivel: number): string {
  if (v == null) return '_(vazio)_'
  if (typeof v === 'string') return v.trim()
  if (typeof v === 'number' || typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) {
    if (v.every((x) => typeof x !== 'object' || x == null)) return v.map((x) => `- ${String(x)}`).join('\n')
    return v.map((x, i) => `${'#'.repeat(Math.min(nivel, 6))} ${tituloItem(x, i)}\n\n${jsonParaMarkdown(x, nivel + 1)}`).join('\n\n')
  }
  const o = v as Record<string, unknown>
  return Object.entries(o)
    .map(([k, x]) => {
      if (ehVazio(x)) return `**${k}:** _(vazio)_`
      if (typeof x !== 'object') {
        const s = String(x)
        return s.includes('\n') || s.length > 160 ? `${'#'.repeat(Math.min(nivel, 6))} ${k}\n\n${s.trim()}` : `**${k}:** ${s}`
      }
      return `${'#'.repeat(Math.min(nivel, 6))} ${k}\n\n${jsonParaMarkdown(x, nivel + 1)}`
    })
    .join('\n\n')
}

function tituloItem(x: unknown, i: number): string {
  if (x && typeof x === 'object' && !Array.isArray(x)) {
    const o = x as Record<string, unknown>
    for (const k of ['titulo', 'title', 'nome', 'front', 'pergunta', 'enunciado']) if (typeof o[k] === 'string' && o[k]) return String(o[k]).slice(0, 120)
  }
  return `item ${i + 1}`
}

/**
 * Texto principal para indicadores/avaliação: o campo `resposta` (turno de aula) quando existe; num
 * JSON sem ele, a versão legível (Markdown sem escapes); em texto livre, a própria resposta.
 */
/** Contrato JSON mínimo (R2B): `{ "conteudoMarkdown": "…" }` → o próprio Markdown. */
export function envelopeMarkdown(json: unknown): string | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null
  const o = json as Record<string, unknown>
  return Object.keys(o).length === 1 && typeof o.conteudoMarkdown === 'string' ? o.conteudoMarkdown : null
}

export function textoPrincipal(bruta: string, json: unknown | null): string {
  const env = envelopeMarkdown(json)
  if (env != null) return env
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const o = json as Record<string, unknown>
    if (typeof o.resposta === 'string') return o.resposta
  }
  return json != null ? jsonParaMarkdown(json, 2) : bruta
}

/** Itens `web_search` concluídos nos eventos JSONL do `codex exec --json`. */
export function contarBuscasWeb(eventosJsonl: string): number {
  let n = 0
  for (const l of eventosJsonl.split('\n')) {
    if (!l.includes('web_search')) continue
    try {
      const e = JSON.parse(l) as { type?: string; item?: { type?: string } }
      if (e.type === 'item.completed' && e.item?.type === 'web_search') n++
    } catch {
      /* linha não-JSON */
    }
  }
  return n
}
