/**
 * Trava de escritor único do banco (`<banco canônico>.lock`), obrigatória em qualquer ambiente.
 *
 * O sql.js mantém o banco em memória e não deixa o arquivo aberto: `lsof` não prova que não há escritor. A trava
 * é a única coordenação entre processos (servidor standalone, Electron embutido em Development, scripts).
 *
 *  - Aquisição exclusiva (O_EXCL) ANTES de ler o banco; o segundo processo falha sem tocar em nada.
 *  - Dono identificado por um token aleatório (não só pelo pid) + pid + hora de início do processo: um pid
 *    reaproveitado por outro programa não é confundido com o dono.
 *  - Trava de processo morto (ou de pid reaproveitado) é retomada sob um mutex (`.lock.retomada`), para que dois
 *    processos não retomem a mesma trava ao mesmo tempo. Trava ilegível, de outra máquina ou de processo vivo
 *    de idade incerta: recusa (decisão humana).
 *  - Só o dono remove a própria trava.
 *  - Caminho canônico (realpath): links simbólicos e caminhos equivalentes dão a mesma trava.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const FORMATO_TRAVA = 2

export interface ConteudoTrava {
  formato: number
  pid: number
  /** Hora de início do processo dono, como o `ps` a informa (null se não deu para ler). */
  inicio: string | null
  token: string
  host: string
  arquivo: string
  desde: string
}

export type SituacaoTrava = 'livre' | 'propria' | 'ativa' | 'orfa' | 'indeterminada'

export interface EstadoTrava {
  situacao: SituacaoTrava
  detalhe: string
  conteudo: ConteudoTrava | null
}

export interface Sonda {
  /** O processo existe? (EPERM conta como vivo: existe, só não é nosso.) */
  vivo(pid: number): boolean
  /** Hora de início do processo, ou null se não for possível saber. */
  inicio(pid: number): string | null
}

const sondaPadrao: Sonda = {
  vivo(pid) {
    try {
      process.kill(pid, 0)
      return true
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'EPERM'
    }
  },
  inicio(pid) {
    try {
      const out = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim()
      return out || null
    } catch {
      return null
    }
  }
}
let sonda: Sonda = sondaPadrao
/** Só testes: troca a forma de sondar processos. */
export function usarSonda(s: Sonda | null): void {
  sonda = s ?? sondaPadrao
  meuInicio = undefined
}

let meuInicio: string | null | undefined
const inicioProprio = (): string | null => (meuInicio === undefined ? (meuInicio = sonda.inicio(process.pid)) : meuInicio)

export class ErroDeTrava extends Error {
  constructor(mensagem: string) {
    super(`[rickOS] ${mensagem}`)
    this.name = 'ErroDeTrava'
  }
}

/** Caminho canônico do banco (resolve links na pasta e no próprio arquivo). */
export function arquivoCanonico(arquivo: string): string {
  const abs = path.resolve(arquivo)
  try {
    return fs.realpathSync(abs)
  } catch {
    try {
      return path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs))
    } catch {
      return abs
    }
  }
}
export const caminhoDaTrava = (arquivo: string): string => `${arquivoCanonico(arquivo)}.lock`

function ler(trava: string): { bruto: string; conteudo: ConteudoTrava | null } | null {
  let bruto: string
  try {
    bruto = fs.readFileSync(trava, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
  try {
    const c = JSON.parse(bruto) as Partial<ConteudoTrava>
    const pid = Number(c.pid)
    if (!Number.isInteger(pid) || pid <= 0) return { bruto, conteudo: null }
    // formato 1 (até a Fase 0): só pid e desde
    return { bruto, conteudo: { formato: Number(c.formato) || 1, pid, inicio: c.inicio ?? null, token: c.token ?? '', host: c.host ?? '', arquivo: c.arquivo ?? '', desde: c.desde ?? '' } }
  } catch {
    return { bruto, conteudo: null }
  }
}

let meuToken: string | null = null
/** Travas deste processo (caminho → token), liberadas na saída. */
const minhas = new Map<string, string>()

function classificar(lido: { conteudo: ConteudoTrava | null } | null): EstadoTrava {
  if (!lido) return { situacao: 'livre', detalhe: 'sem trava', conteudo: null }
  const c = lido.conteudo
  if (!c) return { situacao: 'indeterminada', detalhe: 'arquivo de trava ilegível', conteudo: null }
  if (c.token && [...minhas.values()].includes(c.token)) return { situacao: 'propria', detalhe: `pid ${c.pid} (este processo)`, conteudo: c }
  // pid deste processo sem o nosso token: resto de outra abertura (nenhum outro processo vivo tem este pid)
  if (c.pid === process.pid && (!c.host || c.host === os.hostname())) return { situacao: 'orfa', detalhe: `pid ${c.pid} é este processo, mas a trava não é desta abertura`, conteudo: c }
  if (c.host && c.host !== os.hostname()) return { situacao: 'indeterminada', detalhe: `trava de outra máquina (${c.host}), pid ${c.pid}`, conteudo: c }
  if (!sonda.vivo(c.pid)) return { situacao: 'orfa', detalhe: `pid ${c.pid} não existe mais`, conteudo: c }
  if (c.inicio) {
    const atual = sonda.inicio(c.pid)
    if (atual && atual !== c.inicio) return { situacao: 'orfa', detalhe: `pid ${c.pid} foi reaproveitado por outro processo`, conteudo: c }
    if (!atual) return { situacao: 'indeterminada', detalhe: `pid ${c.pid} vivo, sem como confirmar o início`, conteudo: c }
  }
  return { situacao: 'ativa', detalhe: `pid ${c.pid}${c.desde ? ` desde ${c.desde}` : ''}`, conteudo: c }
}

/** Estado da trava de um banco, sem alterar nada. */
export function estadoDaTrava(arquivo: string): EstadoTrava {
  return classificar(ler(caminhoDaTrava(arquivo)))
}

function criar(trava: string, arquivo: string): string {
  meuToken ??= crypto.randomBytes(16).toString('hex')
  const c: ConteudoTrava = { formato: FORMATO_TRAVA, pid: process.pid, inicio: inicioProprio(), token: meuToken, host: os.hostname(), arquivo, desde: new Date().toISOString() }
  const fd = fs.openSync(trava, 'wx', 0o600)
  try {
    fs.writeSync(fd, JSON.stringify(c))
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  return meuToken
}

/** Retoma uma trava órfã sob o mutex `.retomada`: só remove se ainda for exatamente a trava que classificamos. */
function retomar(trava: string, arquivo: string, bruto: string): void {
  const mutex = `${trava}.retomada`
  let fd: number
  try {
    fd = fs.openSync(mutex, 'wx', 0o600)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    const dono = Number(fs.readFileSync(mutex, 'utf8').trim())
    if (Number.isInteger(dono) && dono > 0 && sonda.vivo(dono)) throw new ErroDeTrava(`Outro processo (pid ${dono}) está retomando a trava de ${arquivo}; tente de novo.`)
    fs.rmSync(mutex, { force: true }) // mutex de processo morto
    return retomar(trava, arquivo, bruto)
  }
  try {
    fs.writeSync(fd, String(process.pid))
    fs.closeSync(fd)
    const agora = ler(trava)
    if (agora && agora.bruto !== bruto) throw new ErroDeTrava(`A trava de ${arquivo} mudou durante a retomada (outro processo a pegou); nada foi lido nem gravado.`)
    if (agora) fs.rmSync(trava)
    minhas.set(trava, criar(trava, arquivo))
  } finally {
    fs.rmSync(mutex, { force: true })
  }
}

let liberarNaSaida = false

/**
 * Adquire a trava de escrita do banco ANTES de qualquer leitura. Idempotente para o próprio dono.
 * Recusa (ErroDeTrava) se outro processo vivo a detém ou se a situação é indeterminada.
 */
export function adquirirTrava(arquivo: string): void {
  const canon = arquivoCanonico(arquivo)
  const trava = `${canon}.lock`
  for (let tentativa = 0; tentativa < 5; tentativa++) {
    try {
      minhas.set(trava, criar(trava, canon))
      break
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e
    }
    const lido = ler(trava)
    if (!lido) continue // sumiu entre o EEXIST e a leitura: tenta criar de novo
    const est = classificar(lido)
    if (est.situacao === 'propria') return
    if (est.situacao === 'ativa') throw new ErroDeTrava(`Outro processo (${est.detalhe}) já escreve neste banco (${canon}). Pare-o antes de abrir; nada foi lido nem gravado.`)
    if (est.situacao === 'indeterminada') {
      // conteúdo ilegível pode ser uma trava sendo escrita agora: espera um pouco antes de desistir
      if (!est.conteudo && tentativa < 4) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25)
        continue
      }
      throw new ErroDeTrava(`Trava de escrita em situação indeterminada (${est.detalhe}) em ${trava}. Confira que nenhum rickOS usa este banco e remova a trava à mão; nada foi lido nem gravado.`)
    }
    retomar(trava, canon, lido.bruto)
    console.warn(`[rickOS] trava órfã retomada (${est.detalhe}).`)
    break
  }
  if (!minhas.has(trava)) throw new ErroDeTrava(`Não foi possível adquirir a trava de ${canon}.`)
  if (!liberarNaSaida) {
    liberarNaSaida = true
    process.once('exit', () => {
      for (const t of [...minhas.keys()]) liberarTravaPorCaminho(t)
    })
  }
}

/** Garante que este processo ainda detém a trava (antes de cada gravação). */
export function exigirTrava(arquivo: string): void {
  const trava = caminhoDaTrava(arquivo)
  const token = minhas.get(trava)
  const lido = ler(trava)
  if (!token || !lido?.conteudo || lido.conteudo.token !== token) {
    throw new ErroDeTrava(`este processo não detém mais a trava de escrita do banco (${lido?.conteudo ? `pid ${lido.conteudo.pid}` : 'trava ausente'}); nada foi gravado`)
  }
}

function liberarTravaPorCaminho(trava: string): void {
  const token = minhas.get(trava)
  minhas.delete(trava)
  if (!token) return
  try {
    if (ler(trava)?.conteudo?.token === token) fs.rmSync(trava, { force: true })
  } catch {
    /* melhor esforço: trava de processo morto é retomada na próxima abertura */
  }
}

/** Libera a trava, só se for deste processo (nunca remove a de outro). */
export function liberarTrava(arquivo: string): void {
  liberarTravaPorCaminho(caminhoDaTrava(arquivo))
}

export const detemTrava = (arquivo: string): boolean => minhas.has(caminhoDaTrava(arquivo))
