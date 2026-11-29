/**
 * Compatibilidade de um JSON Schema com a saída estruturada ESTRITA do executor (Codex
 * `--output-schema`): raiz objeto; todo objeto com `additionalProperties: false` e `required` igual
 * a todas as propriedades; só palavras-chave do subconjunto suportado. Não altera o schema: só
 * lista o que precisaria de adaptação de representação (registrada, nunca silenciosa).
 */
const SUPORTADAS = new Set(['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'anyOf', 'description', '$comment'])

export interface ProblemaSchema {
  caminho: string
  problema: string
}

export function conferirSchemaEstrito(s: Record<string, unknown>): ProblemaSchema[] {
  const out: ProblemaSchema[] = []
  if (s.type !== 'object') out.push({ caminho: '(raiz)', problema: 'a raiz precisa ser um objeto' })
  const visitar = (n: Record<string, unknown>, onde: string): void => {
    for (const k of Object.keys(n)) if (!SUPORTADAS.has(k)) out.push({ caminho: onde, problema: `palavra-chave fora do subconjunto: ${k}` })
    const tipos = Array.isArray(n.type) ? (n.type as string[]) : n.type ? [n.type as string] : []
    if (tipos.includes('object') || n.properties) {
      const props = Object.keys((n.properties as Record<string, unknown>) ?? {})
      if (n.additionalProperties !== false) out.push({ caminho: onde, problema: 'objeto sem additionalProperties: false' })
      const req = (n.required as string[]) ?? []
      const faltam = props.filter((p) => !req.includes(p))
      if (faltam.length) out.push({ caminho: onde, problema: `propriedades fora de required: ${faltam.join(', ')}` })
      for (const p of props) visitar((n.properties as Record<string, Record<string, unknown>>)[p], `${onde}/properties/${p}`)
    }
    if (n.items) visitar(n.items as Record<string, unknown>, `${onde}/items`)
    if (Array.isArray(n.anyOf)) (n.anyOf as Record<string, unknown>[]).forEach((x, i) => visitar(x, `${onde}/anyOf/${i}`))
  }
  visitar(s, '')
  return out
}
