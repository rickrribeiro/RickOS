import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { canonico, contidoEm } from '../arquivosSeguros'

/**
 * Arquivos JSONL dos erros em runtime (Fase 7.1, docs/operacao/erros-em-runtime.md). Uma pasta só,
 * `<pasta de dados>/logs/erros/` (fora do repositório; `logs/` já fica fora do backup e com permissão 0700):
 *
 *   atual.jsonl                 arquivo ATIVO: só recebe linhas (O_APPEND, uma escrita por linha); nunca é lido pela
 *                               análise nem apagado; vira lote fechado por rotação (rename atômico)
 *   lote-<data>-<pid>-<r>.jsonl lotes FECHADOS: lidos pela análise, reescritos só pela limpeza, apagados pela retenção
 *   analise.json                estado da análise em curso (lote congelado + grupos concluídos)
 *   .tmp-*                      reescrita em andamento da limpeza (sobra de interrupção é apagada depois de 1 h)
 *
 * Nada fora dessa pasta é lido, reescrito ou apagado: todo arquivo tocado tem o nome num dos formatos acima, é
 * conferido com lstat (regular, não symlink, um link só) e o caminho canônico tem que estar dentro da pasta.
 */

export const LIMITES_DE_DISCO = {
  /** Arquivo ativo acima disso é fechado (rotação). */
  arquivoBytes: 5 * 1024 * 1024,
  /** Soma de ativo + lotes: acima disso, os lotes mais antigos são apagados. */
  totalBytes: 50 * 1024 * 1024,
  /** Lote (e registro) mais velho que isso é apagado, analisado ou não. */
  retencaoMs: 14 * 24 * 3600_000,
  /** Arquivo ativo com a primeira linha mais velha que isso é fechado. */
  idadeDoAtivoMs: 24 * 3600_000,
  /** Sobra de reescrita interrompida. */
  temporarioMs: 3600_000
} as const

export const ATIVO = 'atual.jsonl'
export const ESTADO_DA_ANALISE = 'analise.json'
export const RE_LOTE = /^lote-\d{8}T\d{6}Z-\d{1,10}-[0-9a-f]{6}\.jsonl$/
const RE_TEMPORARIO = /^\.tmp-[0-9a-f]{12}$/

/** Pasta dos logs de erro (criada 0700 se faltar), canônica. `dataDir` é passado para não acoplar à config. */
export function pastaDeErros(dataDir: string): string {
  const p = path.join(dataDir, 'logs', 'erros')
  fs.mkdirSync(p, { recursive: true, mode: 0o700 })
  return canonico(p)
}

/** Arquivo comum da própria pasta (nome já conferido pelo chamador). Symlink, pasta, FIFO e hardlink: não. */
export function arquivoProprio(pasta: string, nome: string): fs.Stats | null {
  if (nome !== path.basename(nome) || nome.includes('\0')) return null
  const alvo = path.join(pasta, nome)
  let st: fs.Stats
  try {
    st = fs.lstatSync(alvo)
  } catch {
    return null
  }
  if (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1) return null
  if (!contidoEm(pasta, path.dirname(alvo))) return null
  return st
}

export function nomeDeLote(agora = new Date()): string {
  const d = agora.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
  return `lote-${d}-${process.pid}-${randomBytes(3).toString('hex')}.jsonl`
}

export function nomeTemporario(): string {
  return `.tmp-${randomBytes(6).toString('hex')}`
}

export interface LoteFechado {
  nome: string
  bytes: number
  mtimeMs: number
}

/** Lotes fechados, do mais antigo para o mais novo. */
export function listarLotes(pasta: string): LoteFechado[] {
  let nomes: string[]
  try {
    nomes = fs.readdirSync(pasta)
  } catch {
    return []
  }
  const lotes: LoteFechado[] = []
  for (const nome of nomes) {
    if (!RE_LOTE.test(nome)) continue
    const st = arquivoProprio(pasta, nome)
    if (st) lotes.push({ nome, bytes: st.size, mtimeMs: st.mtimeMs })
  }
  return lotes.sort((a, b) => a.nome.localeCompare(b.nome))
}

/**
 * Fecha o arquivo ativo (rename para um lote novo). Devolve o nome do lote ou null se não havia nada a fechar.
 * Duas rotações simultâneas (servidor + CLI): o segundo rename falha com ENOENT e é ignorado. Um processo que abriu
 * o ativo um instante antes do rename termina a linha dele no lote: nada se perde (a limpeza preserva o que passar
 * do tamanho lido na análise).
 */
export function fecharAtivo(pasta: string, agora = new Date()): string | null {
  const st = arquivoProprio(pasta, ATIVO)
  if (!st || st.size === 0) return null
  const nome = nomeDeLote(agora)
  try {
    fs.renameSync(path.join(pasta, ATIVO), path.join(pasta, nome))
    return nome
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** `em` da primeira linha do ativo (lê só o começo do arquivo). */
function inicioDoAtivo(pasta: string): number | null {
  let fd: number | null = null
  try {
    fd = fs.openSync(path.join(pasta, ATIVO), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0))
    const buf = Buffer.alloc(256)
    const n = fs.readSync(fd, buf, 0, 256, 0)
    const m = /"em":"([^"]{10,40})"/.exec(buf.subarray(0, n).toString('utf8'))
    const t = m ? Date.parse(m[1]) : NaN
    return Number.isNaN(t) ? null : t
  } catch {
    return null
  } finally {
    if (fd !== null) fs.closeSync(fd)
  }
}

export interface ResultadoDaRetencao {
  fechado: string | null
  apagados: string[]
}

/**
 * Mantém a pasta dentro dos limites, mesmo que a análise nunca rode: fecha o ativo grande ou velho, apaga lotes
 * mais velhos que a retenção (analisados ou não), apaga os lotes mais antigos enquanto o total passar do limite e
 * remove sobras de reescrita interrompida. Nunca apaga o arquivo ativo nem nada fora dos formatos da pasta.
 */
export function aplicarRetencao(pasta: string, agora = Date.now()): ResultadoDaRetencao {
  const apagados: string[] = []
  let fechado: string | null = null
  const ativo = arquivoProprio(pasta, ATIVO)
  if (ativo && ativo.size > 0) {
    const inicio = inicioDoAtivo(pasta)
    if (ativo.size >= LIMITES_DE_DISCO.arquivoBytes || (inicio !== null && agora - inicio > LIMITES_DE_DISCO.idadeDoAtivoMs)) fechado = fecharAtivo(pasta, new Date(agora))
  }
  const apagar = (nome: string): void => {
    if (!RE_LOTE.test(nome) && !RE_TEMPORARIO.test(nome)) return
    if (!arquivoProprio(pasta, nome)) return
    try {
      fs.unlinkSync(path.join(pasta, nome))
      apagados.push(nome)
    } catch {
      // já apagado por outro processo
    }
  }
  try {
    for (const nome of fs.readdirSync(pasta)) {
      if (!RE_TEMPORARIO.test(nome)) continue
      const st = arquivoProprio(pasta, nome)
      if (st && agora - st.mtimeMs > LIMITES_DE_DISCO.temporarioMs) apagar(nome)
    }
  } catch {
    // pasta sumiu: nada a manter
  }
  let lotes = listarLotes(pasta)
  for (const l of lotes) if (agora - l.mtimeMs > LIMITES_DE_DISCO.retencaoMs) apagar(l.nome)
  lotes = listarLotes(pasta)
  let total = lotes.reduce((s, l) => s + l.bytes, 0) + (arquivoProprio(pasta, ATIVO)?.size ?? 0)
  for (const l of lotes) {
    if (total <= LIMITES_DE_DISCO.totalBytes) break
    apagar(l.nome)
    total -= l.bytes
  }
  return { fechado, apagados }
}
