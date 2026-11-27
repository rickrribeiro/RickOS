import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { SCHEMA_AULA, SCHEMA_MASTERCLASS, SCHEMA_PACOTE } from '../../../shared/prompts/estudos/pedagogia/schemas'
import { blocoEstudante, blocoHistorico, blocoModulo, blocoPosicao, DIR_LAB, type CenarioCarregado, type Operacao } from './cenarios'
import { variaveisV1, type ContextoV1 } from './contexto'

/**
 * Prompts EXPERIMENTAIS versionados (./prompts/<versao>/<operacao>.md, com frontmatter declarando as
 * variáveis) e contratos de saída. Os prompts de produção NÃO moram aqui: são capturados do fluxo
 * real (./producao.ts). As instruções ficam no template; os dados do estudante entram só pelas
 * variáveis, dentro de blocos delimitados.
 */
export const DIR_PROMPTS = path.join(DIR_LAB, 'prompts')
export const DIR_CONTRATOS = path.join(DIR_LAB, 'contratos')
export const DIR_INSTRUCOES_BASE = path.join(DIR_LAB, 'instrucoes-base')

export type Contrato = 'schema-producao' | 'markdown-livre' | 'curriculo-v0' | 'json-markdown'
export const CONTRATOS: Contrato[] = ['schema-producao', 'markdown-livre', 'curriculo-v0', 'json-markdown']

export const hash = (s: string): string => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12)

export interface Template {
  /** v0 = rascunhos do laboratório (`variaveis: [...]`); v1 = prompts externos (`variables:` com descrição). */
  formato: 'v0' | 'v1'
  versao: string
  operacao: Operacao
  meta: Record<string, string | string[]>
  variaveis: string[]
  /** v1: descrição de cada variável, como declarada no frontmatter. */
  descricoes: Record<string, string>
  /** v1: nomes dos blocos delimitados (<nome>…</nome>) que recebem dados. */
  blocos: string[]
  corpo: string
  arquivo: string
  sha256: string
}

/** Frontmatter mínimo: `chave: valor` e `chave: [a, b]`. */
export function lerFrontmatter(src: string): { meta: Record<string, string | string[]>; corpo: string } {
  const m = src.match(/^---\n([\s\S]*?)\n---\n?/)
  if (!m) return { meta: {}, corpo: src }
  const meta: Record<string, string | string[]> = {}
  for (const l of m[1].split('\n')) {
    const kv = l.match(/^([a-zA-Z_]+):\s*(.*)$/)
    if (!kv) continue
    const v = kv[2].trim()
    meta[kv[1]] = v.startsWith('[') && v.endsWith(']') ? v.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean) : v
  }
  return { meta, corpo: src.slice(m[0].length) }
}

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

/** Manifesto de uma versão de prompts externos: operação → arquivo + SHA-256 do arquivo preservado. */
export interface ManifestoPrompts {
  origem: string
  recebidoEm: string
  operacoes: Partial<Record<Operacao, EntradaManifesto>>
}

export interface EntradaManifesto {
  arquivo: string
  sha256: string
  /** Versão derivada: de qual arquivo preservado ela saiu, com o diff registrado. */
  derivadoDe?: { versao: string; arquivo: string; sha256: string }
  diff?: { arquivo: string; sha256: string }
  mudanca?: string
}

export const sha256 = (s: string | Buffer): string => crypto.createHash('sha256').update(s).digest('hex')

export function lerManifesto(versao: string): ManifestoPrompts | null {
  const arq = path.join(DIR_PROMPTS, versao, 'manifesto.json')
  return fs.existsSync(arq) ? (JSON.parse(fs.readFileSync(arq, 'utf8')) as ManifestoPrompts) : null
}

/**
 * Escapa, nos DADOS interpolados, só o que poderia fechar ou abrir um bloco delimitado do template
 * (`</perfil_estudante>`, `<fontes_disponiveis>`…): o `<` vira `&lt;`. O resto (código com `<`,
 * heredocs, comparações) passa intacto. A interpolação é de passagem única: `{{x}}` dentro de um
 * dado não é reinterpretado.
 */
export function escaparDados(valor: string, blocos: string[]): { texto: string; trocas: number } {
  if (!blocos.length) return { texto: valor, trocas: 0 }
  let trocas = 0
  const re = new RegExp(`<(\\s*\\/?\\s*(?:${blocos.join('|')})\\b)`, 'gi')
  const texto = valor.replace(re, (_m, resto: string) => {
    trocas++
    return `&lt;${resto}`
  })
  return { texto, trocas }
}

export function versoesDePrompt(): string[] {
  return fs.readdirSync(DIR_PROMPTS, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'avaliacao').map((d) => d.name).sort()
}

export function carregarTemplate(versao: string, operacao: Operacao): Template {
  if (!/^[a-z0-9.-]+$/i.test(versao)) throw new Error(`Versão de prompt inválida: ${versao}`)
  const manifesto = lerManifesto(versao)
  if (manifesto) {
    const ent = manifesto.operacoes[operacao]
    if (!ent) throw new Error(`A versão ${versao} não tem prompt para a operação ${operacao} (tem: ${Object.keys(manifesto.operacoes).join(', ')}).`)
    const arquivo = path.join(DIR_PROMPTS, versao, ent.arquivo)
    const bruto = fs.readFileSync(arquivo)
    const h = sha256(bruto)
    if (h !== ent.sha256) throw new Error(`${path.relative(DIR_LAB, arquivo)} foi alterado (SHA-256 ${h.slice(0, 12)}…, manifesto ${ent.sha256.slice(0, 12)}…). Prompts externos são preservados como vieram.`)
    if (ent.derivadoDe) {
      const orig = path.join(DIR_PROMPTS, ent.derivadoDe.versao, ent.derivadoDe.arquivo)
      if (!fs.existsSync(orig) || sha256(fs.readFileSync(orig)) !== ent.derivadoDe.sha256) throw new Error(`${path.relative(DIR_LAB, arquivo)}: o arquivo de origem (${ent.derivadoDe.versao}/${ent.derivadoDe.arquivo}) não bate com o SHA-256 registrado.`)
      const dif = ent.diff ? path.join(DIR_PROMPTS, versao, ent.diff.arquivo) : null
      if (!dif || !fs.existsSync(dif) || sha256(fs.readFileSync(dif)) !== ent.diff!.sha256) throw new Error(`${path.relative(DIR_LAB, arquivo)}: versão derivada sem o diff registrado (ou diff alterado).`)
    }
    const { meta, variaveis: descricoes, corpo } = lerFrontmatterV1(bruto.toString('utf8'))
    const erros = validarTemplateV1(meta, descricoes, corpo)
    if (erros.length) throw new Error(`${path.relative(DIR_LAB, arquivo)}:\n- ${erros.join('\n- ')}`)
    return { formato: 'v1', versao, operacao, meta, variaveis: Object.keys(descricoes), descricoes, blocos: blocosDelimitados(corpo).map((b) => b.nome), corpo, arquivo, sha256: h }
  }
  const arquivo = path.join(DIR_PROMPTS, versao, `${operacao}.md`)
  if (!fs.existsSync(arquivo)) throw new Error(`Prompt experimental inexistente: ${path.relative(DIR_LAB, arquivo)}`)
  const bruto = fs.readFileSync(arquivo, 'utf8')
  const { meta, corpo } = lerFrontmatter(bruto)
  const variaveis = Array.isArray(meta.variaveis) ? meta.variaveis : []
  const usadas = [...new Set([...corpo.matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1]))]
  const faltaDeclarar = usadas.filter((v) => !variaveis.includes(v))
  const naoUsadas = variaveis.filter((v) => !usadas.includes(v))
  if (faltaDeclarar.length || naoUsadas.length) throw new Error(`${path.relative(DIR_LAB, arquivo)}: variáveis não declaradas ${faltaDeclarar.join(', ') || '—'}; declaradas e não usadas ${naoUsadas.join(', ') || '—'}`)
  return { formato: 'v0', versao, operacao, meta, variaveis, descricoes: {}, blocos: [], corpo, arquivo, sha256: sha256(bruto) }
}

export function renderizar(t: Template, vars: Record<string, string>): string {
  const falta = t.variaveis.filter((v) => typeof vars[v] !== 'string')
  if (falta.length) throw new Error(`Faltam variáveis para ${t.versao}/${t.operacao}: ${falta.join(', ')}`)
  const semFonte = [...t.corpo.matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1]).filter((k) => typeof vars[k] !== 'string')
  if (semFonte.length) throw new Error(`Variáveis sem valor em ${t.versao}/${t.operacao}: ${[...new Set(semFonte)].join(', ')}`)
  if (t.formato === 'v1') {
    const vazias = t.variaveis.filter((v) => !vars[v].trim())
    if (vazias.length) throw new Error(`Variáveis vazias em ${t.versao}/${t.operacao}: ${vazias.join(', ')}. Represente a ausência explicitamente ([ausente: …]); não deixe em branco nem invente.`)
    const out = t.corpo.replace(/\{\{(\w+)\}\}/g, (_, k: string) => escaparDados(vars[k], t.blocos).texto)
    return out.trim() + '\n'
  }
  const out = t.corpo.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k])
  return out.trim() + '\n'
}

/** Schema de produção da operação (o mesmo que o app manda ao Codex). */
export function schemaDeProducao(op: Operacao): Record<string, unknown> {
  return (op === 'curriculo' ? SCHEMA_MASTERCLASS : op === 'pratica' ? SCHEMA_PACOTE : SCHEMA_AULA) as unknown as Record<string, unknown>
}

export function carregarContrato(contrato: Contrato, op: Operacao): { texto: string; schema: Record<string, unknown> | null } {
  if (contrato === 'json-markdown') {
    const schema = JSON.parse(fs.readFileSync(path.join(DIR_CONTRATOS, 'json-markdown.schema.json'), 'utf8')) as Record<string, unknown>
    delete schema.$comment
    return { texto: 'Responda somente com um JSON válido que siga o JSON Schema fornecido ao motor: o campo "conteudoMarkdown" contém o documento inteiro em Markdown.', schema }
  }
  if (contrato === 'markdown-livre') return { texto: fs.readFileSync(path.join(DIR_CONTRATOS, 'markdown-livre.md'), 'utf8').trim(), schema: null }
  if (contrato === 'curriculo-v0') {
    if (op !== 'curriculo') throw new Error('O contrato curriculo-v0 só vale para a operação curriculo.')
    const schema = JSON.parse(fs.readFileSync(path.join(DIR_CONTRATOS, 'curriculo-v0.schema.json'), 'utf8')) as Record<string, unknown>
    delete schema.$comment
    return { texto: 'Responda somente com um JSON válido que siga o JSON Schema fornecido ao motor.', schema }
  }
  return { texto: 'Responda somente com um JSON válido que siga o JSON Schema fornecido ao motor (o mesmo contrato da produção).', schema: schemaDeProducao(op) }
}

export function carregarInstrucoesBase(nome: string): { texto: string; arquivo: string } {
  if (!/^[a-z0-9.-]+$/i.test(nome)) throw new Error(`Instruções-base inválidas: ${nome}`)
  const arquivo = path.join(DIR_INSTRUCOES_BASE, `${nome}.md`)
  if (!fs.existsSync(arquivo)) throw new Error(`Instruções-base inexistentes: ${nome}`)
  return { texto: fs.readFileSync(arquivo, 'utf8'), arquivo }
}

export interface PromptMontadoLab {
  origem: 'experimental'
  formato: 'v0' | 'v1'
  versao: string
  arquivo: string
  /** SHA-256 do arquivo do template (V1: o mesmo do manifesto). */
  templateSha256: string
  prompt: string
  schema: Record<string, unknown> | null
  variaveis: Record<string, string>
  /** Contexto estruturado usado (V1), ex.: terraform-r2. */
  contexto: string | null
  /** Quantos delimitadores de bloco foram escapados nos dados interpolados. */
  escapes: number
  /** O texto do contrato entrou no prompt? (V1: nunca; o contrato JSON, se houver, vai só ao motor.) */
  contratoNoPrompt: boolean
  observacoes: string[]
}

export interface OpcoesMontagem {
  contexto?: { id: string; dados: ContextoV1 } | null
  aulaReferencia?: string | null
}

/** Monta o prompt experimental de uma operação a partir do cenário (mesmo módulo de referência para todos). */
export function montarPromptExperimental(c: CenarioCarregado, op: Operacao, versao: string, contrato: Contrato, o: OpcoesMontagem = {}): PromptMontadoLab {
  const t = carregarTemplate(versao, op)
  if (t.formato === 'v1') {
    if (!o.contexto) throw new Error(`O prompt ${versao}/${op} usa o contexto estruturado: informe o contexto (ex.: ${c.id}-r2).`)
    const esperado: Contrato = t.meta.output === 'json' ? 'json-markdown' : 'markdown-livre'
    if (contrato !== esperado) throw new Error(`O prompt ${versao} declara output ${t.meta.output}: use o contrato ${esperado} (não ${contrato}). Contrato e instrução de serialização nunca se contradizem.`)
    const todas = variaveisV1(o.contexto.dados, op, { aulaReferencia: o.aulaReferencia })
    if (t.variaveis.includes('aula_referencia') && !todas.aula_referencia) throw new Error('Este prompt exige a aula de referência congelada (--aula-referencia <arquivo.md>): todos os motores recebem a mesma.')
    const semFonte = t.variaveis.filter((v) => !(v in todas))
    if (semFonte.length) throw new Error(`Variáveis sem fonte no contexto: ${semFonte.join(', ')}`)
    const variaveis = Object.fromEntries(t.variaveis.map((v) => [v, todas[v]])) as Record<string, string>
    const escapes = t.variaveis.reduce((n, v) => n + escaparDados(variaveis[v], t.blocos).trocas, 0)
    const k = contrato === 'json-markdown' ? carregarContrato(contrato, op) : { texto: '', schema: null }
    const observacoes = contrato === 'json-markdown' ? [`Prompt derivado (${versao}): a própria instrução pede o JSON {conteudoMarkdown}, e o schema do motor exige o mesmo campo.`] : []
    return { origem: 'experimental', formato: 'v1', versao, arquivo: t.arquivo, templateSha256: t.sha256, prompt: renderizar(t, variaveis), schema: k.schema, variaveis, contexto: o.contexto.id, escapes, contratoNoPrompt: false, observacoes }
  }
  if (contrato === 'json-markdown') throw new Error('O contrato json-markdown só se aplica aos prompts V1.')
  const k = carregarContrato(contrato, op)
  const todas: Record<string, string> = {
    dados_estudante: blocoEstudante(c),
    modulo_referencia: blocoModulo(c),
    posicao_no_curriculo: blocoPosicao(c),
    historico: blocoHistorico(c),
    mensagem: c.turnoTutor.mensagem.trim(),
    contrato_saida: k.texto
  }
  const variaveis = Object.fromEntries(t.variaveis.map((v) => [v, todas[v] ?? ''])) as Record<string, string>
  for (const v of t.variaveis) if (!(v in todas)) throw new Error(`Variável sem fonte no cenário: ${v}`)
  return { origem: 'experimental', formato: 'v0', versao, arquivo: t.arquivo, templateSha256: t.sha256, prompt: renderizar(t, variaveis), schema: k.schema, variaveis, contexto: null, escapes: 0, contratoNoPrompt: t.variaveis.includes('contrato_saida'), observacoes: [] }
}
