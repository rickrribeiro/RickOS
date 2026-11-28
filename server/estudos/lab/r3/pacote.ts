import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { gravar } from '../registro'

/**
 * Pacote externo da R3 (`rickos-R3-curriculum-engine.zip`), espelhado byte a byte em ./pacote/ com o
 * SHA256SUMS original. Prompts, contratos, cenários, rubricas e especificação são externos e
 * imutáveis: o laboratório só os lê e confere a hash antes de cada uso. As avaliações integrais
 * (texto produzido por IA) entram pelo gravar() (redigir), e a hash é conferida depois: se a
 * redação mudasse algum byte, a importação falharia em vez de gravar outra coisa.
 */
export const DIR_R3 = __dirname
export const DIR_PACOTE = path.join(DIR_R3, 'pacote')
export const SHA256SUMS = 'SHA256SUMS'
/** Segundo pacote externo (avaliação da R3A e plano da R3B), recebido sem SHA256SUMS. */
export const DIR_PACOTE_R3A_AVALIACAO = path.join(DIR_R3, 'pacote-r3a-avaliacao')
/** Terceiro pacote (avaliação da R3B Terraform, V1.1 e especificação), recebido dentro do quarto. */
export const DIR_PACOTE_R3B_V11 = path.join(DIR_R3, 'pacote-r3b-avaliacao-v11')
/** Quarto pacote (avaliação da R3B mandarim + o terceiro, intacto, em pacote-anterior/). */
export const DIR_PACOTE_R3B_MANDARIM = path.join(DIR_R3, 'pacote-r3b-mandarim')
/** Quinto pacote (avaliação externa do experimento V1 × V1.1 em Terraform). */
export const DIR_PACOTE_R3_V11_AVALIACAO = path.join(DIR_R3, 'pacote-r3-v11-avaliacao')
/** Sexto pacote (avaliação da bateria de viabilidade, revisão técnica da integração e prompts/contratos novos). */
export const DIR_PACOTE_VIABILIDADE = path.join(DIR_R3, 'pacote-viabilidade-integracao')
/** Sétimo pacote (revisão F1–F4, gates F5/F7 e prompts/contratos do F8). */
export const DIR_PACOTE_F8 = path.join(DIR_R3, 'pacote-f8')
/** Oitavo pacote (calibração inicial antes do currículo: prompt, contrato e gates C1–C3). */
export const DIR_PACOTE_CALIBRACAO = path.join(DIR_R3, 'pacote-calibracao')
/** Nono pacote (masterclass vNext: renderizador, study-block, autoria externa, Architect 1.2 e Lesson Author 1.1 candidatos, aula de referência). */
export const DIR_PACOTE_MASTERCLASS = path.join(DIR_R3, 'pacote-masterclass-vnext')
/** Todo arquivo de texto do pacote passa pelo gravar() (conteúdo produzido fora do laboratório). */
export const gravarTextos = (a: string): boolean => TEXTO.test(a)

/** Arquivos que são material do AVALIADOR: nunca entram em prompt de motor avaliado. */
export const SOMENTE_AVALIADOR = ['RUBRICAS-R3.md', 'ESPECIFICACAO-R3.md', 'avaliacoes-pendentes/rickos-R2B-avaliacao-externa-integral.md', 'avaliacoes-pendentes/rickos-R2C-avaliacao-externa-integral.md']

const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex')

export interface EntradaSums {
  arquivo: string
  sha256: string
}

export function lerSums(texto: string): EntradaSums[] {
  return texto
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => {
      const m = l.match(/^([0-9a-f]{64})\s+\*?(.+)$/)
      if (!m) throw new Error(`SHA256SUMS: linha não reconhecida: ${l}`)
      if (m[2].includes('..') || path.isAbsolute(m[2])) throw new Error(`SHA256SUMS: caminho inválido: ${m[2]}`)
      return { arquivo: m[2].trim(), sha256: m[1] }
    })
}

export interface ConferenciaPacote {
  dir: string
  arquivos: { arquivo: string; esperado: string; obtido: string | null; ok: boolean; bytes: number | null }[]
  extras: string[]
  ok: boolean
}

/** Confere um diretório (o extraído ou o espelho) contra o SHA256SUMS que ele traz. */
export function conferirPacote(dir = DIR_PACOTE): ConferenciaPacote {
  const sums = path.join(dir, SHA256SUMS)
  if (!fs.existsSync(sums)) throw new Error(`Sem ${SHA256SUMS} em ${dir}.`)
  const lista = lerSums(fs.readFileSync(sums, 'utf8'))
  const arquivos = lista.map((e) => {
    const p = path.join(dir, e.arquivo)
    if (!fs.existsSync(p)) return { arquivo: e.arquivo, esperado: e.sha256, obtido: null, ok: false, bytes: null }
    const b = fs.readFileSync(p)
    const h = sha(b)
    return { arquivo: e.arquivo, esperado: e.sha256, obtido: h, ok: h === e.sha256, bytes: b.length }
  })
  const listados = new Set([SHA256SUMS, ...lista.map((e) => e.arquivo)])
  const extras = listarArquivos(dir).filter((f) => !listados.has(f))
  return { dir, arquivos, extras, ok: arquivos.every((a) => a.ok) && !extras.length }
}

function listarArquivos(dir: string, base = ''): string[] {
  const out: string[] = []
  for (const d of fs.readdirSync(path.join(dir, base), { withFileTypes: true })) {
    const rel = base ? `${base}/${d.name}` : d.name
    if (d.isDirectory()) out.push(...listarArquivos(dir, rel))
    else out.push(rel)
  }
  return out.sort()
}

/**
 * Importa o pacote extraído para o espelho. Recusa se a origem não bater com o SHA256SUMS dela, se
 * o espelho já existir com conteúdo diferente, ou se a redação alterar uma avaliação integral.
 */
/** Textos que entram pelo gravar() (com conferência de bytes); o resto é copiado como veio. */
const TEXTO = /\.(md|json|patch|diff|txt)$/i

export function importarPacote(origem: string, destino = DIR_PACOTE, porGravar: (arquivo: string) => boolean = (a) => a.startsWith('avaliacoes-pendentes/')): ConferenciaPacote {
  const c = conferirPacote(origem)
  if (!c.ok) throw new Error(`Pacote de origem não confere: ${c.arquivos.filter((a) => !a.ok).map((a) => a.arquivo).join(', ') || ''}${c.extras.length ? ` · arquivos fora do SHA256SUMS: ${c.extras.join(', ')}` : ''}`)
  if (fs.existsSync(path.join(destino, SHA256SUMS))) {
    const atual = conferirPacote(destino)
    if (atual.ok && fs.readFileSync(path.join(destino, SHA256SUMS), 'utf8') === fs.readFileSync(path.join(origem, SHA256SUMS), 'utf8')) return atual
    throw new Error('O espelho do pacote já existe e difere da origem. Um pacote novo vai numa pasta nova.')
  }
  for (const a of c.arquivos) {
    const de = path.join(origem, a.arquivo)
    const para = path.join(destino, a.arquivo)
    if (porGravar(a.arquivo)) gravar(path.dirname(para), path.basename(para), fs.readFileSync(de, 'utf8'))
    else {
      fs.mkdirSync(path.dirname(para), { recursive: true })
      fs.copyFileSync(de, para)
    }
  }
  fs.copyFileSync(path.join(origem, SHA256SUMS), path.join(destino, SHA256SUMS))
  const r = conferirPacote(destino)
  if (!r.ok) throw new Error(`Espelho não confere depois da cópia (a redação alterou algum arquivo?): ${r.arquivos.filter((a) => !a.ok).map((a) => a.arquivo).join(', ')}`)
  return r
}

/**
 * Importa um pacote externo que NÃO trouxe SHA256SUMS: calcula as hashes da origem no recebimento,
 * copia tudo pelo gravar() (são textos produzidos fora do laboratório, alguns por IA) e grava um
 * SHA256SUMS gerado no recebimento. Recusa se a redação mudar algum byte ou se o destino já existir
 * com outro conteúdo.
 */
export function importarPacoteSemSums(origem: string, destino: string): ConferenciaPacote {
  if (fs.existsSync(path.join(origem, SHA256SUMS))) throw new Error('A origem traz SHA256SUMS: use importarPacote.')
  const arquivos = listarArquivos(origem)
  const sums = arquivos.map((a) => `${sha(fs.readFileSync(path.join(origem, a)))}  ${a}`).join('\n') + '\n'
  if (fs.existsSync(path.join(destino, SHA256SUMS))) {
    if (fs.readFileSync(path.join(destino, SHA256SUMS), 'utf8') === sums && conferirPacote(destino).ok) return conferirPacote(destino)
    throw new Error('O espelho já existe e difere da origem. Um pacote novo vai numa pasta nova.')
  }
  for (const a of arquivos) gravar(path.dirname(path.join(destino, a)), path.basename(a), fs.readFileSync(path.join(origem, a), 'utf8'))
  fs.writeFileSync(path.join(destino, SHA256SUMS), sums)
  const r = conferirPacote(destino)
  if (!r.ok) throw new Error(`Espelho não confere depois da cópia (a redação alterou algum arquivo?): ${r.arquivos.filter((x) => !x.ok).map((x) => x.arquivo).join(', ')}`)
  return r
}

/** Lê um arquivo do espelho conferindo a hash do SHA256SUMS. */
export function lerDoPacote(arquivo: string, dir = DIR_PACOTE): { texto: string; sha256: string } {
  const e = lerSums(fs.readFileSync(path.join(dir, SHA256SUMS), 'utf8')).find((x) => x.arquivo === arquivo)
  if (!e) throw new Error(`${arquivo} não está no SHA256SUMS do pacote ${path.basename(dir)}.`)
  const b = fs.readFileSync(path.join(dir, arquivo))
  const h = sha(b)
  if (h !== e.sha256) throw new Error(`${arquivo} foi alterado (SHA-256 ${h.slice(0, 12)}…, pacote ${e.sha256.slice(0, 12)}…). O pacote externo é preservado como veio.`)
  return { texto: b.toString('utf8'), sha256: h }
}
