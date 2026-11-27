import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { SCHEMA_AULA, SCHEMA_MASTERCLASS, SCHEMA_PACOTE } from '../../../shared/prompts/estudos/pedagogia/schemas'
import { blocoEstudante, blocoHistorico, blocoModulo, blocoPosicao, DIR_LAB, type CenarioCarregado, type Operacao } from './cenarios'

/**
 * Prompts EXPERIMENTAIS versionados (./prompts/<versao>/<operacao>.md, com frontmatter declarando as
 * variáveis) e contratos de saída. Os prompts de produção NÃO moram aqui: são capturados do fluxo
 * real (./producao.ts). As instruções ficam no template; os dados do estudante entram só pelas
 * variáveis, dentro de blocos delimitados.
 */
export const DIR_PROMPTS = path.join(DIR_LAB, 'prompts')
export const DIR_CONTRATOS = path.join(DIR_LAB, 'contratos')
export const DIR_INSTRUCOES_BASE = path.join(DIR_LAB, 'instrucoes-base')

export type Contrato = 'schema-producao' | 'markdown-livre' | 'curriculo-v0'
export const CONTRATOS: Contrato[] = ['schema-producao', 'markdown-livre', 'curriculo-v0']

export const hash = (s: string): string => crypto.createHash('sha256').update(s).digest('hex').slice(0, 12)

export interface Template {
  versao: string
  operacao: Operacao
  meta: Record<string, string | string[]>
  variaveis: string[]
  corpo: string
  arquivo: string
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

export function versoesDePrompt(): string[] {
  return fs.readdirSync(DIR_PROMPTS, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'avaliacao').map((d) => d.name).sort()
}

export function carregarTemplate(versao: string, operacao: Operacao): Template {
  if (!/^[a-z0-9.-]+$/i.test(versao)) throw new Error(`Versão de prompt inválida: ${versao}`)
  const arquivo = path.join(DIR_PROMPTS, versao, `${operacao}.md`)
  if (!fs.existsSync(arquivo)) throw new Error(`Prompt experimental inexistente: ${path.relative(DIR_LAB, arquivo)}`)
  const { meta, corpo } = lerFrontmatter(fs.readFileSync(arquivo, 'utf8'))
  const variaveis = Array.isArray(meta.variaveis) ? meta.variaveis : []
  const usadas = [...new Set([...corpo.matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1]))]
  const faltaDeclarar = usadas.filter((v) => !variaveis.includes(v))
  const naoUsadas = variaveis.filter((v) => !usadas.includes(v))
  if (faltaDeclarar.length || naoUsadas.length) throw new Error(`${path.relative(DIR_LAB, arquivo)}: variáveis não declaradas ${faltaDeclarar.join(', ') || '—'}; declaradas e não usadas ${naoUsadas.join(', ') || '—'}`)
  return { versao, operacao, meta, variaveis, corpo, arquivo }
}

export function renderizar(t: Template, vars: Record<string, string>): string {
  const falta = t.variaveis.filter((v) => typeof vars[v] !== 'string')
  if (falta.length) throw new Error(`Faltam variáveis para ${t.versao}/${t.operacao}: ${falta.join(', ')}`)
  const semFonte = [...t.corpo.matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1]).filter((k) => typeof vars[k] !== 'string')
  if (semFonte.length) throw new Error(`Variáveis sem valor em ${t.versao}/${t.operacao}: ${[...new Set(semFonte)].join(', ')}`)
  const out = t.corpo.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k])
  return out.trim() + '\n'
}

/** Schema de produção da operação (o mesmo que o app manda ao Codex). */
export function schemaDeProducao(op: Operacao): Record<string, unknown> {
  return (op === 'curriculo' ? SCHEMA_MASTERCLASS : op === 'pratica' ? SCHEMA_PACOTE : SCHEMA_AULA) as unknown as Record<string, unknown>
}

export function carregarContrato(contrato: Contrato, op: Operacao): { texto: string; schema: Record<string, unknown> | null } {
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
  versao: string
  arquivo: string
  prompt: string
  schema: Record<string, unknown> | null
  variaveis: Record<string, string>
}

/** Monta o prompt experimental de uma operação a partir do cenário (mesmo módulo de referência para todos). */
export function montarPromptExperimental(c: CenarioCarregado, op: Operacao, versao: string, contrato: Contrato): PromptMontadoLab {
  const t = carregarTemplate(versao, op)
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
  return { origem: 'experimental', versao, arquivo: t.arquivo, prompt: renderizar(t, variaveis), schema: k.schema, variaveis }
}
