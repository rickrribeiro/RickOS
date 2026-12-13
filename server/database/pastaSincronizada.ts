/**
 * Pasta de dados gerenciada por sincronizador (fechamento da Fase 2b).
 *
 * Em WAL o banco são três arquivos que só fazem sentido juntos (`timetracker.db`, `-wal`, `-shm`) e o `-shm` é
 * memória compartilhada local. Um sincronizador (iCloud Drive, Mesa e Documentos no iCloud, Dropbox, Google
 * Drive, OneDrive, Box…) copia cada arquivo no seu ritmo, pode subir o `.db` sem o `-wal`, baixar uma versão
 * antiga por cima, criar "conflito" ou tirar o arquivo do disco (otimizar armazenamento). Essas pastas ficam em
 * APFS/NTFS/ext4 locais, então a recusa por tipo de sistema de arquivos (nativo.ts) não as pega.
 *
 * Detecção em camadas, sempre sobre o caminho CANÔNICO (realpath do primeiro ancestral que existe: links
 * simbólicos e `..` resolvidos; comparação sem diferenciar maiúsculas no macOS e no Windows):
 *   1. caminhos conhecidos de sincronizadores (macOS: ~/Library/Mobile Documents, ~/Library/CloudStorage;
 *      pastas clássicas Dropbox/Google Drive/OneDrive/Box na pasta pessoal; Windows: %OneDrive*%);
 *   2. macOS: Mesa/Documentos no iCloud ligados (preferências do Finder) e a pasta dentro de ~/Desktop ou
 *      ~/Documents;
 *   3. macOS: qualquer ancestral com atributo estendido de File Provider (`com.apple.fileprovider…`,
 *      `com.apple.file-provider-domain-id`): o sinal genérico de pasta gerenciada pelo sistema.
 *
 * Limitação: não dá para reconhecer todo sincronizador de terceiros (Syncthing, Resilio, scripts, rsync agendado,
 * pastas configuradas em outro lugar). A recusa cobre os conhecidos; o resto é responsabilidade de quem escolhe a
 * pasta (documentado em docs/operacao/persistencia.md).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface AmbienteDeDeteccao {
  plataforma: NodeJS.Platform
  home: string
  env: NodeJS.ProcessEnv
  /** realpath; lança se não existe. */
  realpath: (p: string) => string
  /** Nomes dos atributos estendidos de uma pasta (macOS); [] se não houver ou não der para ler. */
  atributos: (p: string) => string[]
  /** Preferências do Finder: Mesa e Documentos no iCloud. */
  icloudMesaDocumentos: () => boolean
}

export interface PastaSincronizada {
  sincronizador: string
  motivo: string
}

/** Caminho canônico de `p`, mesmo que ele ainda não exista (resolve o primeiro ancestral existente). */
export function caminhoCanonico(p: string, realpath: (p: string) => string, P: path.PlatformPath = path): string {
  const abs = P.resolve(p)
  const resto: string[] = []
  let atual = abs
  for (;;) {
    try {
      return P.join(realpath(atual), ...resto.reverse())
    } catch {
      const pai = P.dirname(atual)
      if (pai === atual) return abs
      resto.push(P.basename(atual))
      atual = pai
    }
  }
}

const dentro = (p: string, base: string, semCaixa: boolean, P: path.PlatformPath): boolean => {
  const a = semCaixa ? p.toLowerCase() : p
  const b = (semCaixa ? base.toLowerCase() : base).replace(/[\\/]+$/, '')
  return a === b || a.startsWith(b + P.sep)
}

/** Sincronizadores conhecidos por caminho (relativos à pasta pessoal). */
const CONHECIDOS: { rel: string; nome: string }[] = [
  { rel: 'Library/Mobile Documents', nome: 'iCloud Drive' },
  { rel: 'Library/CloudStorage', nome: 'File Provider (Dropbox, Google Drive, OneDrive, Box…)' },
  { rel: 'Dropbox', nome: 'Dropbox' },
  { rel: 'Google Drive', nome: 'Google Drive' },
  { rel: 'GoogleDrive', nome: 'Google Drive' },
  { rel: 'My Drive', nome: 'Google Drive' },
  { rel: 'OneDrive', nome: 'OneDrive' },
  { rel: 'Box', nome: 'Box' },
  { rel: 'Box Sync', nome: 'Box' },
  { rel: 'pCloud Drive', nome: 'pCloud' },
  { rel: 'MEGA', nome: 'MEGA' },
  { rel: 'Nextcloud', nome: 'Nextcloud' },
  { rel: 'ownCloud', nome: 'ownCloud' }
]

const ATRIBUTO_FILE_PROVIDER = /^com\.apple\.(fileprovider|file-provider)/i

export function detectarPastaSincronizada(dir: string, amb: AmbienteDeDeteccao): PastaSincronizada | null {
  const semCaixa = amb.plataforma === 'darwin' || amb.plataforma === 'win32'
  const P = amb.plataforma === 'win32' ? path.win32 : path.posix
  const canon = caminhoCanonico(dir, amb.realpath, P)
  const home = caminhoCanonico(amb.home, amb.realpath, P)
  const candidatos = [...new Set([P.resolve(dir), canon])]

  // 1. caminhos conhecidos (inclusive "OneDrive - Empresa", "Dropbox (Pessoal)")
  for (const c of candidatos) {
    for (const k of CONHECIDOS) {
      const base = P.join(home, k.rel)
      if (dentro(c, base, semCaixa, P)) return { sincronizador: k.nome, motivo: `está dentro de ${base}` }
      const rel = P.relative(home, c)
      const primeiro = rel.split(/[\\/]/)[0] ?? ''
      if (!rel.startsWith('..') && primeiro.toLowerCase().startsWith(`${k.rel.toLowerCase()} `) && !k.rel.includes('/'))
        return { sincronizador: k.nome, motivo: `está dentro de ${P.join(home, primeiro)}` }
    }
    if (amb.plataforma === 'win32') {
      for (const v of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) {
        const base = amb.env[v]
        if (base && dentro(c, base, true, P)) return { sincronizador: 'OneDrive', motivo: `está dentro de %${v}% (${base})` }
      }
    }
  }

  if (amb.plataforma !== 'darwin') return null

  // 2. Mesa e Documentos no iCloud
  if (amb.icloudMesaDocumentos()) {
    for (const pasta of ['Desktop', 'Documents']) {
      const base = P.join(home, pasta)
      if (candidatos.some((c) => dentro(c, base, true, P))) return { sincronizador: 'iCloud (Mesa e Documentos)', motivo: `${base} é sincronizada pelo iCloud` }
    }
  }

  // 3. ancestral gerenciado por File Provider
  let atual = canon
  for (;;) {
    const attrs = amb.atributos(atual)
    if (attrs.some((a) => ATRIBUTO_FILE_PROVIDER.test(a))) return { sincronizador: 'File Provider do macOS', motivo: `${atual} é gerenciada por um provedor de arquivos` }
    const pai = P.dirname(atual)
    if (pai === atual) return null
    atual = pai
  }
}

/** Ambiente real deste processo (macOS consulta xattr e as preferências do Finder). */
export function ambienteReal(): AmbienteDeDeteccao {
  return {
    plataforma: process.platform,
    home: os.homedir(),
    env: process.env,
    realpath: (p) => fs.realpathSync.native(p),
    atributos: (p) => {
      if (process.platform !== 'darwin') return []
      try {
        return execFileSync('/usr/bin/xattr', [p], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] })
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
      } catch {
        return []
      }
    },
    icloudMesaDocumentos: () => {
      if (process.platform !== 'darwin') return false
      try {
        return execFileSync('/usr/bin/defaults', ['read', 'com.apple.finder', 'FXICloudDriveDesktop'], { encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim() === '1'
      } catch {
        return false
      }
    }
  }
}

const verificadas = new Map<string, PastaSincronizada | null>()

/** Recusa abrir o banco ativo numa pasta sincronizada conhecida (resultado guardado por pasta no ambiente real). */
export function exigirPastaNaoSincronizada(dir: string, amb?: AmbienteDeDeteccao): void {
  let s: PastaSincronizada | null
  if (amb) s = detectarPastaSincronizada(dir, amb)
  else {
    const chave = path.resolve(dir)
    if (!verificadas.has(chave)) verificadas.set(chave, detectarPastaSincronizada(dir, ambienteReal()))
    s = verificadas.get(chave)!
  }
  if (s)
    throw new Error(
      `[rickOS] a pasta de dados ${s.motivo} (${s.sincronizador}). Em WAL o banco são três arquivos que precisam ficar juntos e locais; ` +
        'um sincronizador pode separá-los ou trazer uma versão antiga. Mova a pasta de dados para fora da pasta sincronizada (o padrão é seguro).'
    )
}
