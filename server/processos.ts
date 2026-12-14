import { spawn } from 'child_process'

/**
 * Execução de programas externos (plataforma): programa + argumentos estruturados, SEM shell (nada de `-c`, `-ilc`,
 * expansão ou scripts de inicialização), ambiente mínimo explícito, diretório fixo, timeout obrigatório e saída
 * limitada. No POSIX o filho abre um grupo de processos próprio: timeout, estouro de saída e saída do servidor
 * matam o GRUPO (netos incluídos) enquanto o filho ainda está vivo. Depois que o filho termina, o grupo não é
 * mais tocado (o número poderia ser reutilizado por outro processo).
 */

export interface OpcoesDePrograma {
  cwd: string
  timeoutMs: number
  env: NodeJS.ProcessEnv
  /** Limite de stdout+stderr (bytes); passou, o grupo é morto. Padrão 32 MiB. */
  maxSaida?: number
}

export class FalhaDePrograma extends Error {
  constructor(
    message: string,
    public readonly tipo: 'nao-encontrado' | 'timeout' | 'saida-grande' | 'codigo' | 'erro',
    public readonly codigo: number | null = null,
    public readonly stderr = ''
  ) {
    super(message)
    this.name = 'FalhaDePrograma'
  }
}

const POSIX = process.platform !== 'win32'
const ativos = new Set<number>()
let ganchoDeSaida = false

function matarGrupo(pid: number): void {
  try {
    if (POSIX) process.kill(-pid, 'SIGKILL')
    else process.kill(pid, 'SIGKILL')
  } catch {
    /* já saiu */
  }
}

/** Variáveis herdadas por padrão (sem credenciais): o resto entra só se o chamador pedir pelo nome. */
const BASICAS = ['HOME', 'USER', 'LOGNAME', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TMPDIR', 'TZ', 'SystemRoot', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']

/** Ambiente mínimo: as básicas, mais `herdar` (por nome) do processo, mais `fixas`. */
export function ambienteMinimo(fixas: Record<string, string>, herdar: readonly string[] = []): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const k of [...BASICAS, ...herdar]) if (process.env[k] !== undefined) env[k] = process.env[k]
  return { ...env, ...fixas }
}

/** Processos de `executarPrograma` ainda vivos (para diagnóstico e testes). */
export const programasAtivos = (): number => ativos.size

export function executarPrograma(programa: string, args: readonly string[], o: OpcoesDePrograma): Promise<{ stdout: string; stderr: string }> {
  if (!(o.timeoutMs > 0)) return Promise.reject(new FalhaDePrograma('timeout obrigatório', 'erro'))
  if (!ganchoDeSaida) {
    ganchoDeSaida = true
    process.once('exit', () => {
      for (const pid of ativos) matarGrupo(pid)
    })
  }
  const max = o.maxSaida ?? 32 * 1024 * 1024
  return new Promise((resolve, reject) => {
    let child: ReturnType<typeof spawn>
    try {
      child = spawn(programa, [...args], { cwd: o.cwd, env: o.env, shell: false, detached: POSIX, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (e) {
      return reject(new FalhaDePrograma(e instanceof Error ? e.message : String(e), 'erro'))
    }
    const pid = child.pid
    if (pid) ativos.add(pid)
    const out: Buffer[] = []
    const err: Buffer[] = []
    let bytes = 0
    let fim = false
    const terminar = (f: () => void): void => {
      if (fim) return
      fim = true
      clearTimeout(timer)
      if (pid) ativos.delete(pid)
      f()
    }
    const timer = setTimeout(() => {
      if (pid) matarGrupo(pid)
      terminar(() => reject(new FalhaDePrograma(`${programa}: tempo esgotado (${o.timeoutMs} ms)`, 'timeout')))
    }, o.timeoutMs)
    const coletar = (lista: Buffer[]) => (d: Buffer) => {
      bytes += d.length
      if (bytes > max) {
        if (pid) matarGrupo(pid)
        terminar(() => reject(new FalhaDePrograma(`${programa}: saída grande demais`, 'saida-grande')))
        return
      }
      lista.push(d)
    }
    child.stdout!.on('data', coletar(out))
    child.stderr!.on('data', coletar(err))
    child.on('error', (e: NodeJS.ErrnoException) =>
      terminar(() => reject(new FalhaDePrograma(e.code === 'ENOENT' ? `${programa}: não encontrado` : e.message, e.code === 'ENOENT' ? 'nao-encontrado' : 'erro')))
    )
    child.on('close', (code) => {
      const stdout = Buffer.concat(out).toString('utf8')
      const stderr = Buffer.concat(err).toString('utf8')
      terminar(() => (code === 0 ? resolve({ stdout, stderr }) : reject(new FalhaDePrograma(stderr.trim() || `${programa}: código ${code}`, 'codigo', code, stderr))))
    })
  })
}
