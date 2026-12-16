/**
 * Integração mínima com o restic (criptografia, deduplicação, retenção e verificação são dele; nada de
 * primitivas próprias). Só o que o rickOS usa: version, init (explícito), backup, snapshots, check, restore,
 * forget e copy (cópia para o repositório remoto, ver servico.ts).
 *
 * Senha: NUNCA em argumentos nem em RESTIC_PASSWORD. Duas fontes: um arquivo 600 (RESTIC_PASSWORD_FILE) ou um
 * comando (RESTIC_PASSWORD_COMMAND), por exemplo o Keychain do macOS:
 *   security find-generic-password -s <servico> -a <conta> -w
 * Erros devolvidos ao app são sanitizados (sem caminho do repositório, sem nada que pareça segredo).
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'

export type FonteDaSenha = { tipo: 'arquivo'; caminho: string } | { tipo: 'keychain'; servico: string; conta: string }

export interface ConfigRestic {
  /** Executável (caminho absoluto ou nome no PATH). */
  binario: string
  repositorio: string
  senha: FonteDaSenha
  /** Tempo máximo de uma chamada (ms). */
  limiteMs?: number
}

export class ErroRestic extends Error {
  constructor(
    mensagem: string,
    readonly codigo: number | null,
    readonly tipo: 'senha' | 'repositorio-ausente' | 'bloqueado' | 'tempo' | 'executavel' | 'falha'
  ) {
    super(mensagem)
    this.name = 'ErroRestic'
  }
}

const SEGURO = /^[\w.@ -]+$/

/** Variáveis da senha (RESTIC_PASSWORD_* ou, com prefixo FROM_, as do repositório de origem de um copy/init). */
function senhaNoAmbiente(env: NodeJS.ProcessEnv, senha: FonteDaSenha, prefixo: '' | 'FROM_'): void {
  if (senha.tipo === 'arquivo') {
    const st = fs.statSync(senha.caminho)
    if ((st.mode & 0o077) !== 0) throw new ErroRestic('o arquivo da senha do backup está acessível a outros usuários (use chmod 600)', null, 'senha')
    env[`RESTIC_${prefixo}PASSWORD_FILE`] = senha.caminho
  } else {
    if (!SEGURO.test(senha.servico) || !SEGURO.test(senha.conta)) throw new ErroRestic('serviço/conta do Keychain com caracteres não permitidos', null, 'senha')
    // o restic divide o comando em argumentos (sem shell): valores validados acima
    env[`RESTIC_${prefixo}PASSWORD_COMMAND`] = `/usr/bin/security find-generic-password -s ${senha.servico} -a ${senha.conta} -w`
  }
}

/**
 * Variáveis de ambiente do processo restic: só o necessário (nada do ambiente do servidor vaza). `origem`: o
 * repositório de onde um `copy`/`init --copy-chunker-params` lê (RESTIC_FROM_*). PATH e HOME seguem porque um
 * repositório `rclone:` precisa do executável do rclone e da configuração dele (~/.config/rclone).
 */
export function ambienteRestic(c: ConfigRestic, origem?: ConfigRestic): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { PATH: process.env.PATH ?? '/usr/bin:/bin', HOME: process.env.HOME ?? '', RESTIC_REPOSITORY: c.repositorio, RESTIC_PROGRESS_FPS: '0' }
  senhaNoAmbiente(env, c.senha, '')
  if (origem) {
    env.RESTIC_FROM_REPOSITORY = origem.repositorio
    senhaNoAmbiente(env, origem.senha, 'FROM_')
  }
  return env
}

/** Tira do texto o caminho do repositório e qualquer coisa que pareça segredo; limita o tamanho. */
export function sanitizar(texto: string, c: Pick<ConfigRestic, 'repositorio'>): string {
  let t = texto.split(c.repositorio).join('<REPOSITORIO>')
  t = t.replace(/(password|senha|secret|token|key)[^\n]*/gi, '$1 <omitido>')
  return t.trim().split('\n').slice(-6).join('\n').slice(0, 600)
}

function classificar(stderr: string, codigo: number | null): ErroRestic['tipo'] {
  // códigos do restic ≥ 0.17: 10 = repositório não existe, 11 = trava, 12 = senha errada
  if (codigo === 12 || /wrong password|no key found/i.test(stderr)) return 'senha'
  if (codigo === 10 || /repository does not exist|unable to open config file|Is there a repository/i.test(stderr)) return 'repositorio-ausente'
  if (codigo === 11 || /unable to create lock|repository is already locked/i.test(stderr)) return 'bloqueado'
  return 'falha'
}

export interface SaidaRestic {
  stdout: string
  stderr: string
}

/** Roda o restic com a configuração dada. Lança ErroRestic (mensagem já sanitizada) se o código de saída ≠ 0. */
export function restic(c: ConfigRestic, args: string[], opts: { cwd?: string; origem?: ConfigRestic } = {}): Promise<SaidaRestic> {
  const env = ambienteRestic(c, opts.origem)
  return new Promise((resolve, reject) => {
    let stdout = ''
    let stderr = ''
    let filho: ReturnType<typeof spawn>
    try {
      filho = spawn(c.binario, args, { env, cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch {
      reject(new ErroRestic('não foi possível executar o restic', null, 'executavel'))
      return
    }
    const limite = setTimeout(() => {
      filho.kill('SIGTERM')
      setTimeout(() => filho.kill('SIGKILL'), 5000).unref()
      reject(new ErroRestic(`o restic passou do tempo limite (${Math.round((c.limiteMs ?? 0) / 1000)} s) e foi interrompido`, null, 'tempo'))
    }, c.limiteMs ?? 2 * 60 * 60 * 1000)
    filho.stdout!.on('data', (b: Buffer) => (stdout += b.toString()))
    filho.stderr!.on('data', (b: Buffer) => (stderr += b.toString()))
    filho.on('error', (e: NodeJS.ErrnoException) => {
      clearTimeout(limite)
      reject(new ErroRestic(e.code === 'ENOENT' ? 'restic não encontrado (instale-o ou configure o caminho do executável)' : 'falha ao executar o restic', null, 'executavel'))
    })
    filho.on('close', (codigo) => {
      clearTimeout(limite)
      if (codigo === 0) resolve({ stdout, stderr })
      else reject(new ErroRestic(`restic ${args[0]} falhou (código ${codigo}): ${sanitizar(opts.origem ? sanitizar(stderr, opts.origem) : stderr, c)}`, codigo, classificar(stderr, codigo)))
    })
  })
}

export interface SnapshotRestic {
  id: string
  short_id?: string
  time: string
  tags?: string[]
  paths: string[]
}

export async function versao(c: ConfigRestic): Promise<string> {
  const r = await restic(c, ['version'])
  return r.stdout.trim().split('\n')[0]
}

/** Inicializa um repositório NOVO (operação explícita; o backup nunca inicializa sozinho). */
export async function inicializar(c: ConfigRestic): Promise<void> {
  await restic(c, ['init'])
}

/**
 * Inicializa o repositório REMOTO com os parâmetros de fragmentação do local (`--copy-chunker-params`): sem isso o
 * `copy` funciona, mas não deduplica entre os dois e reenvia tudo.
 */
export async function inicializarCopia(origem: ConfigRestic, destino: ConfigRestic): Promise<void> {
  await restic(destino, ['init', '--copy-chunker-params'], { origem })
}

/** Copia para `destino` os snapshots `rickos` de `origem` que ainda não estão lá (o restic pula os já copiados). */
export async function copiar(origem: ConfigRestic, destino: ConfigRestic): Promise<void> {
  await restic(destino, ['copy', '--tag', 'rickos'], { origem })
}

export async function snapshots(c: ConfigRestic, tags: string[] = []): Promise<SnapshotRestic[]> {
  const r = await restic(c, ['snapshots', '--json', ...tags.flatMap((t) => ['--tag', t])])
  return JSON.parse(r.stdout || '[]') as SnapshotRestic[]
}

export interface ResumoBackup {
  snapshotId: string
  arquivosProcessados: number
  bytesProcessados: number
}

/** Envia a pasta `origem` (inteira) como um snapshot com as tags dadas; devolve o resumo do próprio restic. */
export async function enviar(c: ConfigRestic, origem: string, tags: string[]): Promise<ResumoBackup> {
  const r = await restic(c, ['backup', '--json', '--host', 'rickos', ...tags.flatMap((t) => ['--tag', t]), '.'], { cwd: origem })
  const resumo = r.stdout
    .split('\n')
    .map((l) => {
      try {
        return JSON.parse(l) as { message_type?: string; snapshot_id?: string; total_files_processed?: number; total_bytes_processed?: number }
      } catch {
        return null
      }
    })
    .find((j) => j?.message_type === 'summary')
  if (!resumo?.snapshot_id) throw new ErroRestic('o restic terminou sem informar o snapshot criado', 0, 'falha')
  return { snapshotId: resumo.snapshot_id, arquivosProcessados: resumo.total_files_processed ?? 0, bytesProcessados: resumo.total_bytes_processed ?? 0 }
}

export async function verificar(c: ConfigRestic, lerDados = false): Promise<void> {
  await restic(c, ['check', ...(lerDados ? ['--read-data'] : [])])
}

export async function restaurar(c: ConfigRestic, snapshot: string, alvo: string): Promise<void> {
  await restic(c, ['restore', snapshot, '--target', alvo])
}

export interface Retencao {
  diarios: number
  semanais: number
  mensais: number
}

/**
 * Retenção pela política do restic. Snapshots com a tag `preservar` (pré-migração, pré-operação destrutiva)
 * nunca são removidos por ela; o mais recente sempre fica (--keep-last 1).
 */
export async function aplicarRetencao(c: ConfigRestic, r: Retencao): Promise<void> {
  await restic(c, ['forget', '--tag', 'rickos', '--keep-tag', 'preservar', '--keep-last', '1', '--keep-daily', String(r.diarios), '--keep-weekly', String(r.semanais), '--keep-monthly', String(r.mensais), '--prune'])
}
