import fs from 'fs'
import os from 'os'
import path from 'path'

/**
 * Caminhos e arquivos sob raízes autorizadas (plataforma). Regras:
 *  - caminho só é comparado depois de CANÔNICO (absoluto, `~` expandido, symlinks resolvidos por `realpath.native`,
 *    que no macOS também devolve a grafia real de maiúsculas/minúsculas); nada de prefixo de texto;
 *  - "dentro de" = `path.relative` sem `..` nem caminho absoluto (no Windows, `path.win32` já compara sem caixa e
 *    recusa outra unidade);
 *  - arquivo lido ou escrito é aberto UMA vez, com O_NOFOLLOW (o último componente não pode ser symlink) e
 *    O_NONBLOCK (FIFO não trava), conferido NO DESCRITOR (arquivo regular, um único link, mesmo dispositivo da raiz,
 *    dono = este usuário, tamanho) e lido/escrito pelo mesmo descritor; nunca se revalida pelo caminho depois.
 *
 * Limite conhecido: o Node não tem `openat`; a pasta-pai é conferida (canônica e dentro da raiz) imediatamente antes
 * do `open`. Trocar um componente intermediário por symlink nesse intervalo exige um processo local com os mesmos
 * privilégios do usuário (que já leria o arquivo diretamente). No Windows não há O_NOFOLLOW: o último componente é
 * conferido com `lstat` antes de abrir.
 */

export class CaminhoRecusado extends Error {
  constructor(public readonly motivo: string, caminho?: string, mensagem?: string) {
    super(mensagem ?? `caminho recusado (${motivo})${caminho ? `: ${path.basename(caminho)}` : ''}`)
    this.name = 'CaminhoRecusado'
  }
}

export function expandirHome(p: string): string {
  return p === '~' || p.startsWith('~/') || p.startsWith('~\\') ? path.join(os.homedir(), p.slice(1)) : p
}

/** Absoluto e normalizado, sem tocar no disco. Recusa relativo, vazio e NUL. */
export function absoluto(p: string): string {
  if (typeof p !== 'string' || !p.trim()) throw new CaminhoRecusado('vazio')
  if (p.includes('\0')) throw new CaminhoRecusado('caractere nulo')
  const e = expandirHome(p.trim())
  if (!path.isAbsolute(e)) throw new CaminhoRecusado('relativo', p)
  return path.resolve(e)
}

/** Caminho canônico de algo que EXISTE (lança CaminhoRecusado 'inexistente' se não existir). */
export function canonico(p: string): string {
  const a = absoluto(p)
  try {
    return fs.realpathSync.native(a)
  } catch {
    throw new CaminhoRecusado('inexistente', p)
  }
}

/** Canônico quando existe; senão, o canônico do ancestral existente mais próximo + o resto (para cadastro). */
export function canonicoOuProjetado(p: string): string {
  const a = absoluto(p)
  const resto: string[] = []
  let atual = a
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(atual), ...resto.reverse())
    } catch {
      const pai = path.dirname(atual)
      if (pai === atual) return a
      resto.push(path.basename(atual))
      atual = pai
    }
  }
}

/** `alvo` é a própria `raiz` ou está dentro dela. Os dois já devem ser canônicos. */
export function contidoEm(raiz: string, alvo: string): boolean {
  const rel = path.relative(raiz, alvo)
  // '..algo' é um filho legítimo; só '..' ou '../…' sai da raiz
  return rel === '' || (!path.isAbsolute(rel) && !/^\.\.([\\/]|$)/.test(rel))
}

/** Diretório existente, canônico. */
export function diretorioCanonico(p: string): string {
  const c = canonico(p)
  if (!fs.statSync(c).isDirectory()) throw new CaminhoRecusado('não é pasta', p)
  return c
}

const O_NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0
const O_NONBLOCK = fs.constants.O_NONBLOCK ?? 0

function abrirConferido(raiz: string, caminho: string, flags: number, maxBytes: number, criar: boolean): { fd: number; tamanho: number } {
  const raizC = diretorioCanonico(raiz)
  const alvo = absoluto(caminho)
  const pasta = canonico(path.dirname(alvo))
  if (!contidoEm(raizC, pasta)) throw new CaminhoRecusado('fora da raiz autorizada', caminho)
  const final = path.join(pasta, path.basename(alvo))
  if (!O_NOFOLLOW) {
    // Windows: sem O_NOFOLLOW, o último componente é conferido antes de abrir
    try {
      if (fs.lstatSync(final).isSymbolicLink()) throw new CaminhoRecusado('link simbólico', caminho)
    } catch (e) {
      if (e instanceof CaminhoRecusado || !criar) throw e instanceof CaminhoRecusado ? e : new CaminhoRecusado('inexistente', caminho)
    }
  }
  let fd: number
  try {
    fd = fs.openSync(final, flags | O_NOFOLLOW | O_NONBLOCK, 0o644)
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    throw new CaminhoRecusado(code === 'ELOOP' || code === 'EMLINK' ? 'link simbólico' : code === 'ENOENT' ? 'inexistente' : code === 'EEXIST' ? 'já existe' : `não abriu (${code})`, caminho)
  }
  try {
    const st = fs.fstatSync(fd)
    if (!st.isFile()) throw new CaminhoRecusado('não é arquivo regular', caminho)
    if (st.nlink !== 1) throw new CaminhoRecusado('arquivo com mais de um link', caminho)
    if (st.dev !== fs.statSync(raizC).dev) throw new CaminhoRecusado('outro dispositivo', caminho)
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw new CaminhoRecusado('dono diferente', caminho)
    if (st.size > maxBytes) throw new CaminhoRecusado('grande demais', caminho)
    return { fd, tamanho: st.size }
  } catch (e) {
    fs.closeSync(fd)
    throw e
  }
}

/** Lê um arquivo regular dentro de `raiz` (inteiro, até `maxBytes`). */
export function lerArquivoContido(raiz: string, caminho: string, maxBytes: number): string {
  const { fd, tamanho } = abrirConferido(raiz, caminho, fs.constants.O_RDONLY, maxBytes, false)
  try {
    const buf = Buffer.alloc(tamanho)
    let lido = 0
    while (lido < tamanho) {
      const n = fs.readSync(fd, buf, lido, tamanho - lido, lido)
      if (n <= 0) break
      lido += n
    }
    return buf.subarray(0, lido).toString('utf8')
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Lê o começo e o fim de um arquivo regular dentro de `raiz` (arquivos grandes, como transcripts): até `cabeca`
 * bytes do início e `cauda` do fim, pelo mesmo descritor. `inteiro` diz se o arquivo coube nos dois trechos.
 */
export function lerPontasDoArquivoContido(raiz: string, caminho: string, cabeca: number, cauda: number, maxBytes: number): { cabeca: string; cauda: string; inteiro: boolean } {
  const { fd, tamanho } = abrirConferido(raiz, caminho, fs.constants.O_RDONLY, maxBytes, false)
  const trecho = (inicio: number, n: number): string => {
    const buf = Buffer.alloc(n)
    const lido = fs.readSync(fd, buf, 0, n, inicio)
    return buf.subarray(0, lido).toString('utf8')
  }
  try {
    if (tamanho <= cabeca + cauda) return { cabeca: trecho(0, tamanho), cauda: '', inteiro: true }
    return { cabeca: trecho(0, cabeca), cauda: trecho(tamanho - cauda, cauda), inteiro: false }
  } finally {
    fs.closeSync(fd)
  }
}

/**
 * Escreve um arquivo regular dentro de `raiz`. `criar: 'nunca'` exige que exista (e o substitui pelo mesmo
 * descritor); `'so-novo'` exige que NÃO exista (O_EXCL).
 */
export function escreverArquivoContido(raiz: string, caminho: string, conteudo: string, criar: 'nunca' | 'so-novo', maxBytes = 16 * 1024 * 1024): void {
  const dados = Buffer.from(conteudo, 'utf8')
  if (dados.length > maxBytes) throw new CaminhoRecusado('grande demais', caminho)
  const flags = criar === 'so-novo' ? fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL : fs.constants.O_RDWR
  const { fd } = abrirConferido(raiz, caminho, flags, Number.MAX_SAFE_INTEGER, criar === 'so-novo')
  try {
    fs.ftruncateSync(fd, 0)
    let escrito = 0
    while (escrito < dados.length) escrito += fs.writeSync(fd, dados, escrito, dados.length - escrito, escrito)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}
