import { spawn, type ChildProcess } from 'child_process'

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

/** Processos de `executarPrograma` e `iniciarPrograma` ainda vivos (para diagnóstico e testes). */
export const programasAtivos = (): number => ativos.size + vivos.size

function instalarGanchoDeSaida(): void {
  if (ganchoDeSaida) return
  ganchoDeSaida = true
  process.once('exit', () => {
    for (const pid of ativos) matarGrupo(pid)
    for (const p of vivos) p.matar()
  })
}

export function executarPrograma(programa: string, args: readonly string[], o: OpcoesDePrograma): Promise<{ stdout: string; stderr: string }> {
  if (!(o.timeoutMs > 0)) return Promise.reject(new FalhaDePrograma('timeout obrigatório', 'erro'))
  instalarGanchoDeSaida()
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

// ── Processos de longa duração (agentes: Claude Code, Codex, sessões do Prompt Runner) ───────────────────────────

export interface OpcoesDeInicio {
  cwd?: string
  env: NodeJS.ProcessEnv
  /** `pipe`: o chamador conversa pelo stdin (stream-json); `ignore`: sem entrada. */
  stdin: 'pipe' | 'ignore'
  /**
   * Tempo máximo (ms), OBRIGATÓRIO e explícito. 0 = sem limite, só para quem declara que é sessão interativa ou tarefa
   * longa que o usuário acompanha e pode cancelar (Prompt Runner, delegação com o limite configurável desligado).
   */
  timeoutMs: number
  /** Chamado uma vez quando o tempo esgota (antes de matar o grupo). */
  aoEsgotar?: () => void
  /** Espera entre o SIGTERM e o SIGKILL do grupo ao encerrar. Padrão 2 s. */
  gracaMs?: number
}

export interface ProcessoIniciado {
  readonly child: ChildProcess
  /** Pede para sair (SIGTERM no grupo) e força (SIGKILL no grupo) se não sair na graça. */
  encerrar(): void
  /** SIGKILL no grupo já. */
  matar(): void
  /** Resolve quando o processo principal sai. */
  readonly terminou: Promise<{ codigo: number | null; sinal: NodeJS.Signals | null }>
  readonly esgotou: () => boolean
}

const vivos = new Set<ProcessoIniciado>()

/**
 * Inicia um programa de longa duração com stdout/stderr em fluxo, sem shell (programa + args), ambiente dado pelo
 * chamador (use `ambienteMinimo`) e grupo de processos próprio no POSIX: encerrar, matar, timeout e a saída do servidor
 * atingem o grupo inteiro (ferramentas que o agente abriu, servidores MCP) enquanto o processo principal vive.
 * Programa inexistente rejeita com `FalhaDePrograma('nao-encontrado')`, sem tentar shell.
 */
export function iniciarPrograma(programa: string, args: readonly string[], o: OpcoesDeInicio): Promise<ProcessoIniciado> {
  if (!(o.timeoutMs >= 0)) return Promise.reject(new FalhaDePrograma('timeout obrigatório (0 = sem limite, explícito)', 'erro'))
  instalarGanchoDeSaida()
  return new Promise((resolve, reject) => {
    let child: ChildProcess
    try {
      child = spawn(programa, [...args], { cwd: o.cwd, env: o.env, shell: false, detached: POSIX, windowsHide: true, stdio: [o.stdin, 'pipe', 'pipe'] })
    } catch (e) {
      return reject(new FalhaDePrograma(e instanceof Error ? e.message : String(e), 'erro'))
    }
    const pid = child.pid
    let saiu = false
    let esgotou = false
    let timer: NodeJS.Timeout | null = null
    let forcar: NodeJS.Timeout | null = null
    const vivoAinda = (): boolean => !saiu && child.exitCode === null && child.signalCode === null
    const sinalizar = (sinal: NodeJS.Signals): void => {
      if (!pid || !vivoAinda()) return
      try {
        if (POSIX) process.kill(-pid, sinal)
        else child.kill(sinal)
      } catch {
        /* já saiu */
      }
    }
    const terminou = new Promise<{ codigo: number | null; sinal: NodeJS.Signals | null }>((res) =>
      child.once('exit', (codigo, sinal) => {
        saiu = true
        if (timer) clearTimeout(timer)
        if (forcar) clearTimeout(forcar)
        vivos.delete(p)
        res({ codigo, sinal })
      })
    )
    const p: ProcessoIniciado = {
      child,
      terminou,
      esgotou: () => esgotou,
      matar: () => sinalizar('SIGKILL'),
      encerrar: () => {
        if (!vivoAinda()) return
        sinalizar('SIGTERM')
        if (!forcar) {
          forcar = setTimeout(() => sinalizar('SIGKILL'), o.gracaMs ?? 2000)
          forcar.unref()
        }
      }
    }
    child.once('error', (e: NodeJS.ErrnoException) => {
      if (pid) return // erro depois de iniciar: o chamador vê pelo 'exit'/'close'
      reject(new FalhaDePrograma(e.code === 'ENOENT' ? `${programa}: não encontrado` : e.message, e.code === 'ENOENT' ? 'nao-encontrado' : 'erro'))
    })
    child.once('spawn', () => {
      vivos.add(p)
      if (o.timeoutMs > 0) {
        timer = setTimeout(() => {
          esgotou = true
          o.aoEsgotar?.()
          p.matar()
        }, o.timeoutMs)
      }
      resolve(p)
    })
  })
}

/** Desligamento do servidor: pede a todos os processos iniciados para sair e força quem ficar (grupo inteiro). */
export async function encerrarProgramasAtivos(gracaMs = 1500): Promise<void> {
  const lista = [...vivos]
  if (!lista.length) return
  for (const p of lista) p.encerrar()
  await Promise.race([Promise.all(lista.map((p) => p.terminou)), new Promise((r) => setTimeout(r, gracaMs))])
  for (const p of lista) p.matar()
}
