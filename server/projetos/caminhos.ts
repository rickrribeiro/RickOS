import fs from 'fs'
import os from 'os'
import path from 'path'
import { dataDir } from '../config'
import { tt } from '../i18n'
import { CaminhoRecusado, absoluto, canonico, canonicoOuProjetado, contidoEm, diretorioCanonico } from '../arquivosSeguros'

/**
 * Autoridade dos caminhos de Projetos. Três momentos diferentes:
 *
 *  1. CADASTRO (`projects:create/update`, `setRepos`, `detectRepos`): o usuário aponta uma pasta. Cadastrar não dá
 *     acesso a qualquer lugar: recusa a raiz do disco, a pasta pessoal e os ancestrais dela, pastas de sistema e de
 *     credenciais/configuração (`~/.ssh`, `~/.claude*`, `~/Library`…) e qualquer coisa que se sobreponha ao diretório
 *     de dados do rickOS. Repositório de workspace é RELATIVO à pasta do projeto e fica dentro dela.
 *  2. USO POSTERIOR (roadmap, delegação, git, hook): o caminho gravado é resolvido de novo (canônico, symlinks
 *     seguidos) a cada uso e passa pelas mesmas regras; um symlink trocado depois do cadastro não leva a outro lugar.
 *  3. CAMINHO VINDO DO CLIENTE (`git:*` repoPath/worktreePath, `openPath`, `cwd` do hook): só vale se, canônico, for
 *     igual a um caminho conhecido (repositório/worktree do último scan) ou estiver dentro de um projeto cadastrado.
 *
 * Comparação sempre por caminho canônico (`arquivosSeguros.ts`), nunca por prefixo de texto.
 */

const HOME_SENSIVEIS = ['.ssh', '.gnupg', '.aws', '.azure', '.kube', '.docker', '.config', '.local/share', '.npmrc', '.netrc', '.codex', 'Library']
const SISTEMA = ['/System', '/usr', '/bin', '/sbin', '/etc', '/private/etc', '/Library', '/dev', '/proc', '/boot', '/Applications']

function home(): string {
  return canonicoOuProjetado(os.homedir())
}

/** Pastas que nenhum projeto pode ser, conter ou estar dentro (canônicas). */
function proibidas(): { dentro: string[]; sobreposicao: string[] } {
  const h = home()
  const dentro = [...HOME_SENSIVEIS.map((d) => path.join(h, d)), ...SISTEMA.map((d) => canonicoOuProjetado(d))]
  try {
    for (const n of fs.readdirSync(h)) if (n === '.claude' || n.startsWith('.claude-')) dentro.push(path.join(h, n))
  } catch {
    /* sem pasta pessoal legível */
  }
  if (process.platform === 'win32') for (const v of ['SystemRoot', 'ProgramFiles', 'ProgramFiles(x86)']) if (process.env[v]) dentro.push(canonicoOuProjetado(process.env[v]!))
  return { dentro, sobreposicao: [canonicoOuProjetado(dataDir())] }
}

/** Regras de pasta de projeto sobre um caminho já canônico (ou projetado). Lança CaminhoRecusado. */
function exigirPastaPermitida(c: string, original: string): void {
  const h = home()
  if (path.dirname(c) === c) throw new CaminhoRecusado('raiz do disco', original)
  // a pasta pessoal e os ancestrais dela (/, /Users, C:\Users…) dariam acesso a tudo
  if (contidoEm(c, h)) throw new CaminhoRecusado('pasta pessoal ou ancestral', original)
  const { dentro, sobreposicao } = proibidas()
  for (const p of dentro) if (contidoEm(p, c)) throw new CaminhoRecusado('pasta protegida', original)
  for (const p of sobreposicao) if (contidoEm(p, c) || contidoEm(c, p)) throw new CaminhoRecusado('dados do rickOS', original)
}

/**
 * Cadastro: normaliza e valida a pasta de um projeto. `null`/vazio = sem pasta. A pasta pode ainda não existir (o
 * usuário vai clonar depois); quando existe, as regras valem para o destino real dos symlinks.
 */
export function validarPastaDeCadastro(localPath: string | null | undefined): string | null {
  if (localPath == null || !localPath.trim()) return null
  const original = localPath.trim()
  absoluto(original)
  exigirPastaPermitida(canonicoOuProjetado(original), original)
  return original
}

/** Cadastro de um repositório de workspace: relativo à pasta do projeto, sem sair dela. Absoluto legado só se ficar dentro. */
export function validarRepoDoWorkspace(localPath: string | null, repoPath: string): string {
  const rel = (repoPath ?? '').trim() || '.'
  if (rel.includes('\0')) throw new CaminhoRecusado('caractere nulo')
  if (!localPath) {
    if (rel === '.') return rel
    throw new CaminhoRecusado('repositório sem pasta do projeto', rel)
  }
  const raiz = canonicoOuProjetado(localPath)
  const alvo = path.isAbsolute(rel) || rel.startsWith('~') ? canonicoOuProjetado(rel) : canonicoOuProjetado(path.join(absoluto(localPath), rel))
  if (!contidoEm(raiz, alvo)) throw new CaminhoRecusado('fora da pasta do projeto', rel)
  return rel
}

/** Uso posterior: a pasta do projeto, existente, canônica e ainda permitida. */
export function pastaDoProjeto(localPath: string | null | undefined): string {
  if (!localPath?.trim()) throw new CaminhoRecusado('projeto sem pasta')
  const c = diretorioCanonico(localPath.trim())
  exigirPastaPermitida(c, localPath)
  return c
}

/** Uso posterior de um repositório de workspace: dentro da pasta (canônica) do projeto, ou null. */
export function repoDentroDoProjeto(localPath: string | null, dir: string): string | null {
  try {
    const raiz = localPath ? canonicoOuProjetado(localPath) : null
    if (raiz) exigirPastaPermitida(raiz, localPath!)
    const alvo = canonicoOuProjetado(dir)
    if (raiz) return contidoEm(raiz, alvo) ? alvo : null
    exigirPastaPermitida(alvo, dir)
    return alvo
  } catch {
    return null
  }
}

/** Mesmo lugar no disco (canônico)? Caminho inexistente nunca é igual. */
export function mesmoCaminho(a: string, b: string): boolean {
  try {
    return canonico(a) === canonico(b)
  } catch {
    return false
  }
}

/** Mesma recusa, com mensagem para a interface (no idioma do usuário). */
export function traduzirRecusa(e: unknown): unknown {
  return e instanceof CaminhoRecusado ? new CaminhoRecusado(e.motivo, undefined, tt('services.caminhoRecusado', { motivo: e.motivo })) : e
}

/** Executa `fn` e devolve a recusa de caminho traduzida. */
export function comCaminhoTraduzido<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    throw traduzirRecusa(e)
  }
}

export { CaminhoRecusado }
