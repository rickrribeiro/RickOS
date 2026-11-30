import crypto from 'crypto'
import fs from 'fs'
import path from 'path'
import { dataDir } from '../config'
import { getDb, saveDb } from '../database/db'
import { tt } from '../i18n'
import { EntError } from './repo'

/**
 * Capas do Entretenimento: arquivos locais em `<dataDir>/entretenimento/capas/`, servidos pelo
 * próprio servidor em `/api/ent/capa/<arquivo>` (mesma origem no desktop e na web, com a sessão).
 * Nunca geradas por IA; nunca baixadas sozinhas. O nome é o hash do conteúdo: imutável e sem
 * caminho vindo do cliente.
 */

export const MAX_CAPA_BYTES = 5 * 1024 * 1024
export const MIN_LADO = 64
export const MAX_LADO = 6000

type Formato = { mime: string; ext: 'jpg' | 'png' | 'webp' | 'gif' }

const NOME_VALIDO = /^[a-f0-9]{24}\.(jpg|png|webp|gif)$/
const MIME: Record<Formato['ext'], string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' }

export function pastaCapas(): string {
  const d = path.join(dataDir(), 'entretenimento', 'capas')
  fs.mkdirSync(d, { recursive: true })
  return d
}

/** Formato pelo conteúdo (assinatura), nunca pela extensão ou pelo mime declarado. */
export function detectarFormato(b: Buffer): Formato | null {
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: MIME.png, ext: 'png' }
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: MIME.jpg, ext: 'jpg' }
  if (b.length >= 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { mime: MIME.webp, ext: 'webp' }
  if (b.length >= 6 && (b.toString('ascii', 0, 6) === 'GIF87a' || b.toString('ascii', 0, 6) === 'GIF89a')) return { mime: MIME.gif, ext: 'gif' }
  return null
}

/** Largura × altura lidas do cabeçalho (sem decodificar a imagem). null = cabeçalho ilegível. */
export function dimensoes(b: Buffer, ext: Formato['ext']): { w: number; h: number } | null {
  try {
    if (ext === 'png') return b.toString('ascii', 12, 16) === 'IHDR' ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null
    if (ext === 'gif') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) }
    if (ext === 'jpg') {
      let i = 2
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null
        const m = b[i + 1]
        if (m === 0xff) {
          i++
          continue
        }
        const len = b.readUInt16BE(i + 2)
        // SOF0–SOF15, exceto DHT (C4), JPG (C8) e DAC (CC)
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }
        i += 2 + len
      }
      return null
    }
    const chunk = b.toString('ascii', 12, 16)
    if (chunk === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff }
    if (chunk === 'VP8L') return { w: 1 + (((b[22] & 0x3f) << 8) | b[21]), h: 1 + (((b[24] & 0x0f) << 10) | (b[23] << 2) | ((b[22] & 0xc0) >> 6)) }
    if (chunk === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) }
    return null
  } catch {
    return null
  }
}

/** Valida tamanho, formato e resolução. Lança EntError com a mensagem para a UI. */
export function validarCapa(b: Buffer): Formato & { w: number; h: number } {
  if (!b.length) throw new EntError(tt('ent.erro.capaVazia'))
  if (b.length > MAX_CAPA_BYTES) throw new EntError(tt('ent.erro.capaGrande'))
  const f = detectarFormato(b)
  if (!f) throw new EntError(tt('ent.erro.capaFormato'))
  const d = dimensoes(b, f.ext)
  if (!d || !d.w || !d.h) throw new EntError(tt('ent.erro.capaIlegivel'))
  if (d.w < MIN_LADO || d.h < MIN_LADO || d.w > MAX_LADO || d.h > MAX_LADO) throw new EntError(tt('ent.erro.capaResolucao'))
  const r = d.w / d.h
  if (r < 0.2 || r > 5) throw new EntError(tt('ent.erro.capaProporcao'))
  return { ...f, ...d }
}

/** Arquivo de uma capa, só se o nome for um nome gerado por nós e o arquivo existir. */
export function arquivoDaCapa(nome: string): { file: string; mime: string } | null {
  if (!NOME_VALIDO.test(nome)) return null
  const file = path.join(pastaCapas(), nome)
  if (!fs.existsSync(file)) return null
  return { file, mime: MIME[nome.split('.').pop() as Formato['ext']] }
}

const TABELA = { obra: 'ent_works', franquia: 'ent_franchises' } as const
export type AlvoCapa = keyof typeof TABELA

function referencias(db: Awaited<ReturnType<typeof getDb>>, nome: string): number {
  const st = db.prepare('SELECT (SELECT COUNT(*) FROM ent_works WHERE cover = ?) + (SELECT COUNT(*) FROM ent_franchises WHERE cover = ?) AS n')
  try {
    st.bind([nome, nome])
    st.step()
    return Number(st.getAsObject().n ?? 0)
  } finally {
    st.free()
  }
}

function apagarSeOrfa(db: Awaited<ReturnType<typeof getDb>>, nome: string | null): void {
  if (!nome || !NOME_VALIDO.test(nome) || referencias(db, nome) > 0) return
  try {
    fs.unlinkSync(path.join(pastaCapas(), nome))
  } catch {
    /* já não existe */
  }
}

function alvoValido(alvo: unknown, id: unknown): { tabela: string; id: number } {
  const tabela = TABELA[alvo as AlvoCapa]
  const n = Number(id)
  if (!tabela || !Number.isInteger(n) || n <= 0) throw new EntError(tt('ent.erro.idInvalido'))
  return { tabela, id: n }
}

function capaAtual(db: Awaited<ReturnType<typeof getDb>>, tabela: string, id: number): string | null {
  const st = db.prepare(`SELECT cover FROM ${tabela} WHERE id = ?`)
  try {
    st.bind([id])
    if (!st.step()) throw new EntError(tt(tabela === 'ent_works' ? 'ent.erro.obraNaoEncontrada' : 'ent.erro.franquiaNaoEncontrada'), 'not_found')
    return (st.getAsObject().cover as string) ?? null
  } finally {
    st.free()
  }
}

/** Livros não têm capa nesta versão. */
function semCapa(db: Awaited<ReturnType<typeof getDb>>, id: number): boolean {
  const st = db.prepare('SELECT kind FROM ent_works WHERE id = ?')
  try {
    st.bind([id])
    return st.step() && st.getAsObject().kind === 'livro'
  } finally {
    st.free()
  }
}

/** Define (ou substitui) a capa de uma obra/franquia com os bytes enviados pelo usuário. */
export async function definirCapa(alvo: AlvoCapa, id: number, base64: string): Promise<string> {
  const a = alvoValido(alvo, id)
  if (alvo === 'obra' && semCapa(await getDb(), a.id)) throw new EntError(tt('ent.erro.livroSemCapa'))
  if (typeof base64 !== 'string' || !base64) throw new EntError(tt('ent.erro.capaVazia'))
  const bytes = Buffer.from(base64.replace(/^data:[^,]*,/, ''), 'base64')
  const f = validarCapa(bytes)
  const nome = `${crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 24)}.${f.ext}`
  const db = await getDb()
  const anterior = capaAtual(db, a.tabela, a.id)
  const file = path.join(pastaCapas(), nome)
  if (!fs.existsSync(file)) fs.writeFileSync(file, bytes)
  db.run(`UPDATE ${a.tabela} SET cover = ?, updatedAt = ? WHERE id = ?`, [nome, new Date().toISOString(), a.id])
  if (anterior !== nome) apagarSeOrfa(db, anterior)
  saveDb()
  return nome
}

export async function removerCapa(alvo: AlvoCapa, id: number): Promise<void> {
  const a = alvoValido(alvo, id)
  const db = await getDb()
  const anterior = capaAtual(db, a.tabela, a.id)
  db.run(`UPDATE ${a.tabela} SET cover = NULL, updatedAt = ? WHERE id = ?`, [new Date().toISOString(), a.id])
  apagarSeOrfa(db, anterior)
  saveDb()
}

/** Depois de excluir obra/franquia: apaga o arquivo se ninguém mais usa. */
export async function limparCapa(nome: string | null): Promise<void> {
  if (!nome) return
  apagarSeOrfa(await getDb(), nome)
}
