/**
 * Templates V1 dos prompts externos do Learning Engine: frontmatter (`id`, `version`, `output`, mapa
 * `variables:`), blocos delimitados `<nome>…</nome>` e validação. Usado pelo gerador das fontes congeladas
 * (`gerarExternos.ts`), pelos testes e pelo laboratório (que reexporta daqui).
 */
const tirarAspas = (v: string): string => {
  const t = v.trim()
  return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1).replace(/\\"/g, '"') : t
}

/**
 * Frontmatter dos prompts V1: `chave: valor` e um mapa `variables:` com `  nome: "descrição"`.
 * Qualquer linha fora desse formato é erro (o arquivo não é corrigido aqui: ele é preservado como veio).
 */
export function lerFrontmatterV1(src: string): { meta: Record<string, string>; variaveis: Record<string, string>; corpo: string } {
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) throw new Error('prompt V1 sem frontmatter')
  const meta: Record<string, string> = {}
  const variaveis: Record<string, string> = {}
  let emVariaveis = false
  for (const l of m[1].split('\n')) {
    if (!l.trim()) continue
    const topo = l.match(/^([A-Za-z_][\w-]*):\s*(.*)$/)
    if (topo) {
      emVariaveis = topo[1] === 'variables' && !topo[2].trim()
      if (!emVariaveis) meta[topo[1]] = tirarAspas(topo[2])
      continue
    }
    const sub = l.match(/^\s+([A-Za-z_]\w*):\s*(.*)$/)
    if (sub && emVariaveis) {
      if (sub[1] in variaveis) throw new Error(`frontmatter: variável repetida ${sub[1]}`)
      variaveis[sub[1]] = tirarAspas(sub[2])
      continue
    }
    throw new Error(`frontmatter: linha não reconhecida: ${l}`)
  }
  return { meta, variaveis, corpo: src.slice(m[0].length) }
}

/** Blocos delimitados `<nome>\n…\n</nome>` do corpo, com as variáveis usadas dentro de cada um. */
export function blocosDelimitados(corpo: string): { nome: string; inicio: number; fim: number; variaveis: string[] }[] {
  // nomes de bloco em camelCase também (ex.: <trechoSelecionado> do Interactive Tutor V1)
  return [...corpo.matchAll(/^<([A-Za-z_][A-Za-z0-9_]*)>\n([\s\S]*?)\n<\/\1>$/gm)].map((b) => ({
    nome: b[1],
    inicio: b.index!,
    fim: b.index! + b[0].length,
    variaveis: [...b[2].matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1])
  }))
}

/** Erros de um template V1 (vazio = válido). */
export function validarTemplateV1(meta: Record<string, string>, descricoes: Record<string, string>, corpo: string): string[] {
  const e: string[] = []
  for (const k of ['id', 'version', 'output']) if (!meta[k]?.trim()) e.push(`frontmatter sem ${k}`)
  if (meta.output && meta.output !== 'markdown' && meta.output !== 'json') e.push(`output "${meta.output}" não suportado (esperado markdown ou json)`)
  for (const [k, d] of Object.entries(descricoes)) if (!d.trim()) e.push(`variável ${k} sem descrição`)
  const declaradas = Object.keys(descricoes)
  if (!declaradas.length) e.push('nenhuma variável declarada')
  const usos = [...corpo.matchAll(/\{\{(\w+)\}\}/g)]
  const usadas = [...new Set(usos.map((x) => x[1]))]
  const faltaDeclarar = usadas.filter((v) => !declaradas.includes(v))
  const naoUsadas = declaradas.filter((v) => !usadas.includes(v))
  if (faltaDeclarar.length) e.push(`variáveis usadas e não declaradas: ${faltaDeclarar.join(', ')}`)
  if (naoUsadas.length) e.push(`variáveis declaradas e não usadas: ${naoUsadas.join(', ')}`)
  const blocos = blocosDelimitados(corpo)
  for (const u of usos) if (!blocos.some((b) => u.index! > b.inicio && u.index! < b.fim)) e.push(`{{${u[1]}}} fora de um bloco delimitado (dados misturados às instruções)`)
  const repetidas = usadas.filter((v) => usos.filter((u) => u[1] === v).length > 1)
  if (repetidas.length) e.push(`variáveis usadas mais de uma vez: ${repetidas.join(', ')}`)
  return e
}
