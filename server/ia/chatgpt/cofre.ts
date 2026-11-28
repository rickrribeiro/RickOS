import crypto from 'crypto'
import { execFileSync } from 'child_process'
import { dataDir } from '../../config'

/**
 * Cofre do sistema para a CHAVE que cifra as credenciais do Sign in with ChatGPT.
 *
 * AES-GCM com a chave no mesmo diretório dos dados não protege contra o vazamento do diretório
 * inteiro (backup completo, cópia da pasta). A chave das credenciais SIWC fica fora do disco do app:
 *  - macOS: Keychain do usuário, pelo `security -i` (o segredo vai pelo stdin, nunca em argv/ps);
 *  - Linux: Secret Service (`secret-tool`, segredo pelo stdin);
 *  - sem cofre: fail-closed (a conexão é recusada), salvo opt-in explícito
 *    RICKOS_SIWC_CHAVE_EM_ARQUIVO=1 (usa a chave do app, com o risco documentado).
 * Funciona tanto no servidor embutido no Electron quanto no `npm start` (o safeStorage do Electron
 * só existiria no primeiro). O item é por diretório de dados (instâncias isoladas não se misturam).
 */
export interface Cofre {
  readonly descricao: string
  ler(): string | null
  gravar(valor: string): void
  apagar(): void
}

const SERVICO = 'rickOS · Sign in with ChatGPT'
const conta = (): string => `credenciais-${crypto.createHash('sha256').update(dataDir()).digest('hex').slice(0, 16)}`
const aspas = (s: string): string => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`

const keychain: Cofre = {
  descricao: 'Keychain do macOS',
  ler() {
    try {
      return execFileSync('security', ['find-generic-password', '-a', conta(), '-s', SERVICO, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
    } catch {
      return null
    }
  },
  gravar(valor) {
    execFileSync('security', ['-i'], { input: `add-generic-password -U -a ${aspas(conta())} -s ${aspas(SERVICO)} -w ${aspas(valor)}\n`, stdio: ['pipe', 'ignore', 'pipe'] })
    if (this.ler() !== valor) throw new Error('Keychain não confirmou a gravação')
  },
  apagar() {
    try {
      execFileSync('security', ['delete-generic-password', '-a', conta(), '-s', SERVICO], { stdio: 'ignore' })
    } catch {
      /* já não existia */
    }
  }
}

const secretService: Cofre = {
  descricao: 'Secret Service (secret-tool)',
  ler() {
    try {
      return execFileSync('secret-tool', ['lookup', 'service', SERVICO, 'account', conta()], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null
    } catch {
      return null
    }
  },
  gravar(valor) {
    execFileSync('secret-tool', ['store', '--label', SERVICO, 'service', SERVICO, 'account', conta()], { input: valor, stdio: ['pipe', 'ignore', 'pipe'] })
  },
  apagar() {
    try {
      execFileSync('secret-tool', ['clear', 'service', SERVICO, 'account', conta()], { stdio: 'ignore' })
    } catch {
      /* já não existia */
    }
  }
}

function disponivel(bin: string, args: string[]): boolean {
  try {
    execFileSync(bin, args, { stdio: 'ignore', timeout: 5000 })
    return true
  } catch {
    return false
  }
}

let cofreDeTeste: Cofre | null | undefined

/** Só testes: troca o cofre (null = simula "nenhum cofre disponível"). */
export function definirCofreDeTeste(c: Cofre | null | undefined): void {
  cofreDeTeste = c
}

/** O cofre desta máquina, ou null se não houver um utilizável. */
export function cofreDoSistema(): Cofre | null {
  if (cofreDeTeste !== undefined) return cofreDeTeste
  if (process.platform === 'darwin' && disponivel('security', ['list-keychains'])) return keychain
  if (process.platform === 'linux' && disponivel('secret-tool', ['--version'])) return secretService
  return null
}

export const chaveEmArquivoPermitida = (): boolean => process.env.RICKOS_SIWC_CHAVE_EM_ARQUIVO === '1'
