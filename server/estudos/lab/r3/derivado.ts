import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { lerFrontmatterV1 } from '../prompts'
import { gravar } from '../registro'
import type { OperacaoR3 } from './contrato'
import { DIR_DERIVADOS, type ManifestoDerivado } from './montar'
import { diffLinhas } from './mutacoes'
import { lerDoPacote } from './pacote'

/**
 * Importa uma versão DERIVADA de um template externo (ex.: Curriculum Architect V1.1) recebida pronta:
 * o arquivo e o diff são copiados sem alterar bytes (pelo gravar, com conferência), e o laboratório
 * confere que o diff fornecido descreve exatamente a diferença entre a origem (V1, no pacote) e a
 * versão derivada. Também classifica onde a mudança acontece (frontmatter × corpo; só acréscimos ou
 * remoções/trocas no corpo). Nada é escrito pelo laboratório no texto do prompt.
 */
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')

/** Linhas +/− de um diff unificado (sem cabeçalhos ---/+++/@@). */
export function linhasDoDiff(diff: string): { mais: string[]; menos: string[] } {
  const mais: string[] = []
  const menos: string[] = []
  for (const l of diff.split('\n')) {
    if (l.startsWith('+++') || l.startsWith('---') || l.startsWith('@@')) continue
    if (l.startsWith('+')) mais.push(l.slice(1))
    else if (l.startsWith('-')) menos.push(l.slice(1))
  }
  return { mais, menos }
}

/** Linhas acrescentadas e removidas de a → b (LCS). */
export function diferenca(a: string, b: string): { mais: string[]; menos: string[] } {
  const d = diffLinhas(a, b)
  const mais: string[] = []
  const menos: string[] = []
  for (const l of d.split('\n')) {
    const m = l.match(/^([+-])\s*\d+ ([\s\S]*)$/)
    if (m) (m[1] === '+' ? mais : menos).push(m[2])
  }
  return { mais, menos }
}

const multiset = (l: string[]): string => [...l].sort().join('\n')

export interface ConferenciaDerivado {
  versao: string
  arquivo: string
  sha256: string
  origem: { arquivo: string; sha256: string }
  diff: { arquivo: string; sha256: string; confere: boolean; detalhe: string } | null
  frontmatter: { origem: Record<string, string>; derivado: Record<string, string>; mudou: string[] }
  corpo: { linhasAcrescentadas: number; linhasRemovidas: number; soAcrescimos: boolean; removidas: string[] }
  variaveisIguais: boolean
}

export function conferirDerivado(origemTexto: string, derivadoTexto: string, diffTexto: string | null): Omit<ConferenciaDerivado, 'versao' | 'arquivo' | 'sha256' | 'origem' | 'diff'> & { diffConfere: boolean | null; diffDetalhe: string } {
  const fo = lerFrontmatterV1(origemTexto)
  const fd = lerFrontmatterV1(derivadoTexto)
  const mudou = [...new Set([...Object.keys(fo.meta), ...Object.keys(fd.meta)])].filter((k) => fo.meta[k] !== fd.meta[k])
  const variaveisIguais = JSON.stringify(fo.variaveis) === JSON.stringify(fd.variaveis)
  const corpo = diferenca(fo.corpo, fd.corpo)
  let diffConfere: boolean | null = null
  let diffDetalhe = 'sem diff fornecido'
  if (diffTexto != null) {
    const dado = linhasDoDiff(diffTexto)
    const real = diferenca(origemTexto, derivadoTexto)
    diffConfere = multiset(dado.mais) === multiset(real.mais) && multiset(dado.menos) === multiset(real.menos)
    diffDetalhe = diffConfere
      ? `o diff fornecido descreve exatamente a diferença (${real.mais.length} linha(s) acrescentada(s), ${real.menos.length} removida(s))`
      : `o diff fornecido (+${dado.mais.length}/−${dado.menos.length}) não corresponde à diferença real (+${real.mais.length}/−${real.menos.length})`
  }
  return {
    frontmatter: { origem: fo.meta, derivado: fd.meta, mudou },
    corpo: { linhasAcrescentadas: corpo.mais.length, linhasRemovidas: corpo.menos.length, soAcrescimos: corpo.menos.filter((l) => l.trim()).length === 0, removidas: corpo.menos },
    variaveisIguais,
    diffConfere,
    diffDetalhe
  }
}

export function importarDerivado(o: { versao: string; operacao: OperacaoR3; arquivo: string; diff: string | null; origemNoPacote: string; procedencia: string; mudanca: string }): ConferenciaDerivado {
  const dir = path.join(DIR_DERIVADOS, o.versao)
  if (fs.existsSync(path.join(dir, 'manifesto.json'))) throw new Error(`A versão ${o.versao} já foi importada; uma versão nova vai numa pasta nova.`)
  const origem = lerDoPacote(o.origemNoPacote)
  const texto = fs.readFileSync(o.arquivo, 'utf8')
  const diffTexto = o.diff ? fs.readFileSync(o.diff, 'utf8') : null
  const c = conferirDerivado(origem.texto, texto, diffTexto)
  if (c.diffConfere === false) throw new Error(`Diff divergente: ${c.diffDetalhe}. Nada foi importado.`)
  const nome = path.basename(o.arquivo)
  gravar(dir, nome, texto)
  if (fs.readFileSync(path.join(dir, nome), 'utf8') !== texto) throw new Error('A redação alterou o prompt derivado; nada deve mudar.')
  let diffReg: ManifestoDerivado['diff'] = null
  if (o.diff && diffTexto != null) {
    const dn = path.basename(o.diff)
    gravar(dir, dn, diffTexto)
    if (fs.readFileSync(path.join(dir, dn), 'utf8') !== diffTexto) throw new Error('A redação alterou o diff.')
    diffReg = { arquivo: dn, sha256: sha(diffTexto) }
  }
  const m: ManifestoDerivado = {
    versao: o.versao,
    operacao: o.operacao,
    origem: o.procedencia,
    recebidoEm: new Date().toISOString().slice(0, 10),
    arquivo: nome,
    sha256: sha(texto),
    derivadoDe: { arquivo: o.origemNoPacote, sha256: origem.sha256 },
    diff: diffReg,
    mudanca: o.mudanca
  }
  gravar(dir, 'manifesto.json', m)
  gravar(dir, 'conferencia.json', { ...c, geradoEm: new Date().toISOString() })
  return { versao: o.versao, arquivo: nome, sha256: m.sha256, origem: m.derivadoDe, diff: diffReg ? { ...diffReg, confere: c.diffConfere === true, detalhe: c.diffDetalhe } : null, frontmatter: c.frontmatter, corpo: c.corpo, variaveisIguais: c.variaveisIguais }
}
