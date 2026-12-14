/**
 * Verificação por snapshot (Fase 6A.4): valida a ÁRVORE EXATA que vai virar commit (o index) ou que já é um commit,
 * nunca a worktree. O `verificar` comum olha a pasta de trabalho, que pode ter alterações não staged e rascunhos de
 * outros agentes; foi assim que um commit intermediário quebrado passou (Fase 5).
 *
 * Como:
 *  1. ÁRVORE: do index, por `write-tree` sobre uma CÓPIA do arquivo de index (o index real não é tocado); de um commit,
 *     `<rev>^{tree}`. A identidade do snapshot é (base, árvore): mudou um byte, é outro snapshot.
 *  2. MATERIALIZAÇÃO num mini-repositório descartável fora da worktree: `git init --template=` (sem hooks de modelo),
 *     objetos emprestados do repositório de origem (`objects/info/alternates`, só leitura), `read-tree` + `checkout-index`
 *     da árvore, `HEAD` = base. Dentro dele `git diff --cached` é exatamente a mudança validada, então `verificar.ts`,
 *     `escopo` e `check:privacy` rodam sem adaptação. Só entra o que está na árvore: nada não rastreado, ignorado ou
 *     unstaged. Hooks desligados (`core.hooksPath` vazio) e configuração global/sistema ignorada.
 *  3. DEPENDÊNCIAS: `node_modules` da origem por link simbólico, só se o lockfile do snapshot for o que está instalado
 *     (`node_modules/.package-lock.json`) e o package.json bater com o lockfile; senão, recusa antes de rodar.
 *  4. VERIFICAÇÕES dentro do snapshot, com pasta de dados temporária; cada uma num grupo de processos próprio.
 *  5. APROVAÇÃO gravada só com tudo ok, por (base, árvore), em `<git-dir>/rickos-snapshot/`. Antes de gravar, a árvore
 *     do index é recalculada: se mudou durante a validação, o resultado vale só para a árvore validada e é avisado.
 *  6. LIMPEZA: a pasta temporária é apagada no fim, em erro e em SIGINT/SIGTERM; pastas de execuções mortas por SIGKILL
 *     são removidas na próxima execução (pelo pid no nome, só as deste usuário).
 */
import { execFileSync, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/** Ambiente das chamadas git do harness: sem configuração global/de sistema (hooksPath, fsmonitor, aliases…). */
export function ambienteGit(extra: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', ...extra }
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR']) if (!(k in extra)) delete env[k]
  return env
}

function git(cwd: string, args: string[], extra: NodeJS.ProcessEnv = {}): string {
  return execFileSync('git', args, { cwd, env: ambienteGit(extra), encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export class SnapshotRecusado extends Error {
  constructor(public readonly motivo: string) {
    super(motivo)
    this.name = 'SnapshotRecusado'
  }
}

/** Pasta do git desta worktree (onde ficam as aprovações). */
export const gitDirDe = (repo: string): string => git(repo, ['rev-parse', '--absolute-git-dir'])

/** Árvore do index ATUAL, sem tocar no index real (write-tree sobre uma cópia). */
export function arvoreDoIndex(repo: string): string {
  const gitDir = gitDirDe(repo)
  const copia = path.join(os.tmpdir(), `rickos-index-${process.pid}-${crypto.randomBytes(4).toString('hex')}`)
  try {
    const indexReal = path.join(gitDir, 'index')
    if (fs.existsSync(indexReal)) fs.copyFileSync(indexReal, copia)
    else git(repo, ['read-tree', '--empty'], { GIT_INDEX_FILE: copia })
    try {
      return git(repo, ['write-tree'], { GIT_INDEX_FILE: copia })
    } catch (e) {
      throw new SnapshotRecusado(`index sem árvore válida (conflito não resolvido?): ${String((e as { stderr?: string }).stderr ?? e).trim().slice(0, 200)}`)
    }
  } finally {
    fs.rmSync(copia, { force: true })
  }
}

export const arvoreDoCommit = (repo: string, rev: string): string => git(repo, ['rev-parse', `${rev}^{tree}`])
export const commitDe = (repo: string, rev: string): string => git(repo, ['rev-parse', `${rev}^{commit}`])

// ── pastas temporárias ─────────────────────────────────────────────────────────

/** Pasta-mãe dos snapshots deste usuário (fora de qualquer worktree). */
export function pastaDosSnapshots(): string {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'u'
  const dir = path.join(process.env.RICKOS_SNAPSHOT_DIR ?? os.tmpdir(), `rickos-snapshot-${uid}`)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

const vivo = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/** Remove pastas de snapshots cujo processo dono morreu (ex.: SIGKILL). Só pastas `<pid>-…` desta pasta-mãe. */
export function limparOrfaos(): string[] {
  const mae = pastaDosSnapshots()
  const removidas: string[] = []
  for (const n of fs.readdirSync(mae)) {
    const m = n.match(/^(\d+)-[0-9a-f]+$/)
    if (!m || Number(m[1]) === process.pid || vivo(Number(m[1]))) continue
    fs.rmSync(path.join(mae, n), { recursive: true, force: true })
    removidas.push(n)
  }
  return removidas
}

// ── materialização ─────────────────────────────────────────────────────────────

export interface Snapshot {
  /** Repositório de origem (worktree). */
  repo: string
  base: string
  arvore: string
  /** Mini-repositório com os arquivos da árvore (cwd das verificações). */
  dir: string
  /** Pasta temporária inteira (snapshot + dados). */
  tmp: string
  limpar(): void
}

export function materializar(repo: string, arvore: string, base: string): Snapshot {
  // nome <pid>-<hex>: limparOrfaos reconhece as pastas de execuções mortas
  const final = path.join(pastaDosSnapshots(), `${process.pid}-${crypto.randomBytes(6).toString('hex')}`)
  fs.mkdirSync(final, { mode: 0o700 })
  const dir = path.join(final, 'arvore')
  fs.mkdirSync(dir)
  fs.mkdirSync(path.join(final, 'dados'))
  const snap: Snapshot = {
    repo,
    base,
    arvore,
    dir,
    tmp: final,
    limpar: () => fs.rmSync(final, { recursive: true, force: true })
  }
  try {
    git(dir, ['init', '-q', '--template=', '-b', 'snapshot'])
    const objetos = path.resolve(repo, git(repo, ['rev-parse', '--git-path', 'objects']))
    fs.mkdirSync(path.join(dir, '.git', 'objects', 'info'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.git', 'objects', 'info', 'alternates'), objetos + '\n')
    const semHooks = path.join(dir, '.git', 'sem-hooks')
    fs.mkdirSync(semHooks)
    git(dir, ['config', 'core.hooksPath', semHooks])
    fs.mkdirSync(path.join(dir, '.git', 'info'), { recursive: true })
    fs.writeFileSync(path.join(dir, '.git', 'info', 'exclude'), '/node_modules\n')
    git(dir, ['read-tree', arvore])
    git(dir, ['checkout-index', '-a', '-f'])
    git(dir, ['update-ref', 'refs/heads/snapshot', base])
    git(dir, ['update-index', '-q', '--refresh'])
  } catch (e) {
    snap.limpar()
    throw e
  }
  return snap
}

// ── dependências ───────────────────────────────────────────────────────────────

interface Lock {
  packages?: Record<string, { version?: string; resolved?: string; integrity?: string; optional?: boolean; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }>
}

/**
 * O `node_modules` da origem serve para este snapshot? null = sim; senão, o motivo. Confere: package.json × raiz do
 * lockfile (dependências declaradas), e cada pacote instalado (`node_modules/.package-lock.json`) × lockfile do
 * snapshot (versão, origem, integridade), e nenhum pacote obrigatório do lockfile faltando.
 */
export function conferirDependencias(snapDir: string, nodeModules: string): string | null {
  const lerJson = <T>(f: string): T | null => {
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8')) as T
    } catch {
      return null
    }
  }
  const pkg = lerJson<Record<string, Record<string, string> | undefined>>(path.join(snapDir, 'package.json'))
  const lock = lerJson<Lock>(path.join(snapDir, 'package-lock.json'))
  const inst = lerJson<Lock>(path.join(nodeModules, '.package-lock.json'))
  if (!pkg || !lock?.packages) return 'snapshot sem package.json ou package-lock.json legível'
  if (!inst?.packages) return 'node_modules sem .package-lock.json (rode npm ci na origem)'
  const raiz = lock.packages[''] ?? {}
  for (const campo of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
    const a = JSON.stringify(Object.entries(pkg[campo] ?? {}).sort())
    const b = JSON.stringify(Object.entries(raiz[campo] ?? {}).sort())
    if (a !== b) return `package.json (${campo}) não bate com o package-lock.json do snapshot`
  }
  for (const [k, p] of Object.entries(inst.packages)) {
    const l = lock.packages[k]
    if (!l) return `instalado e fora do lockfile do snapshot: ${k}`
    if (l.version !== p.version || (l.integrity && p.integrity && l.integrity !== p.integrity) || (l.resolved && p.resolved && l.resolved !== p.resolved)) return `lockfile do snapshot difere do instalado em ${k}`
  }
  for (const [k, l] of Object.entries(lock.packages)) if (k && !l.optional && !inst.packages[k]) return `lockfile do snapshot pede ${k}, que não está instalado`
  return null
}

// ── verificações ───────────────────────────────────────────────────────────────

export interface Verificacao {
  nome: string
  cmd: string
  args: string[]
  env?: NodeJS.ProcessEnv
}

export interface ResultadoDeVerificacao {
  nome: string
  ok: boolean
  ms: number
  saida: string
}

let atual: { pid: number } | null = null

/** Mata o grupo da verificação em andamento (SIGINT/SIGTERM do harness). */
export function interromperAtual(): void {
  if (!atual) return
  try {
    process.kill(process.platform === 'win32' ? atual.pid : -atual.pid, 'SIGKILL')
  } catch {
    /* já saiu */
  }
}

export function rodarVerificacao(snap: Snapshot, v: Verificacao): Promise<ResultadoDeVerificacao> {
  const t = Date.now()
  return new Promise((resolve) => {
    const env = ambienteGit({ RICKOS_DATA_DIR: path.join(snap.tmp, 'dados'), ...v.env })
    const child = spawn(v.cmd, v.args, { cwd: snap.dir, env, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    if (child.pid) atual = { pid: child.pid }
    let saida = ''
    const junta = (d: Buffer): void => {
      saida += d.toString('utf8')
      if (saida.length > 4_000_000) saida = saida.slice(-2_000_000)
    }
    child.stdout.on('data', junta)
    child.stderr.on('data', junta)
    child.on('error', (e) => {
      atual = null
      resolve({ nome: v.nome, ok: false, ms: Date.now() - t, saida: String(e) })
    })
    child.on('close', (code) => {
      atual = null
      resolve({ nome: v.nome, ok: code === 0, ms: Date.now() - t, saida })
    })
  })
}

// ── aprovações ─────────────────────────────────────────────────────────────────

export interface Aprovacao {
  base: string
  arvore: string
  quando: string
  verificacoes: { nome: string; ms: number }[]
}

const pastaDeAprovacoes = (repo: string): string => path.join(gitDirDe(repo), 'rickos-snapshot')

export function registrarAprovacao(repo: string, a: Aprovacao): void {
  const dir = pastaDeAprovacoes(repo)
  fs.mkdirSync(dir, { recursive: true })
  const arq = path.join(dir, `${a.base}-${a.arvore}.json`)
  const tmp = `${arq}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(a, null, 2) + '\n')
  fs.renameSync(tmp, arq)
}

/** Aprovação existente para exatamente (base, árvore); nada é reaproveitado entre conteúdos diferentes. */
export function aprovacaoDe(repo: string, base: string, arvore: string): Aprovacao | null {
  try {
    const a = JSON.parse(fs.readFileSync(path.join(pastaDeAprovacoes(repo), `${base}-${arvore}.json`), 'utf8')) as Aprovacao
    return a.base === base && a.arvore === arvore ? a : null
  } catch {
    return null
  }
}

// ── fluxo ──────────────────────────────────────────────────────────────────────

export type Alvo = { tipo: 'index' } | { tipo: 'commit'; rev: string; base?: string }

export interface Relatorio {
  base: string
  arvore: string
  ok: boolean
  resultados: ResultadoDeVerificacao[]
  /** Só no alvo 'index': a árvore do index mudou enquanto validava (o resultado vale só para `arvore`). */
  indexMudou: boolean
  recusa?: string
}

export interface OpcoesDeValidacao {
  repo: string
  alvo: Alvo
  /** Verificações, montadas depois de materializar (recebem o snapshot). */
  verificacoes: (snap: Snapshot) => Verificacao[]
  /** `node_modules` a emprestar (padrão: o da origem). null = não emprestar. */
  nodeModules?: string | null
  /** Chamado com o snapshot pronto, antes das verificações (testes: simular concorrência). */
  aoMaterializar?: (snap: Snapshot) => void | Promise<void>
  log?: (m: string) => void
}

export async function validarSnapshot(o: OpcoesDeValidacao): Promise<Relatorio> {
  const log = o.log ?? (() => undefined)
  limparOrfaos()
  const base = o.alvo.tipo === 'index' ? commitDe(o.repo, 'HEAD') : commitDe(o.repo, o.alvo.base ?? `${o.alvo.rev}^`)
  const arvore = o.alvo.tipo === 'index' ? arvoreDoIndex(o.repo) : arvoreDoCommit(o.repo, o.alvo.rev)
  const rel: Relatorio = { base, arvore, ok: false, resultados: [], indexMudou: false }
  const snap = materializar(o.repo, arvore, base)
  const sair = (): void => {
    interromperAtual()
    snap.limpar()
  }
  const sinal = (s: NodeJS.Signals) => (): void => {
    sair()
    process.exit(s === 'SIGINT' ? 130 : 143)
  }
  const onInt = sinal('SIGINT')
  const onTerm = sinal('SIGTERM')
  process.on('SIGINT', onInt)
  process.on('SIGTERM', onTerm)
  try {
    log(`snapshot ${arvore.slice(0, 12)} (base ${base.slice(0, 12)}) em ${snap.dir}`)
    const nm = o.nodeModules === undefined ? path.join(o.repo, 'node_modules') : o.nodeModules
    if (nm) {
      const motivo = conferirDependencias(snap.dir, nm)
      if (motivo) {
        rel.recusa = `dependências: ${motivo}`
        return rel
      }
      fs.symlinkSync(nm, path.join(snap.dir, 'node_modules'), 'dir')
    }
    await o.aoMaterializar?.(snap)
    for (const v of o.verificacoes(snap)) {
      log(`▸ ${v.nome}…`)
      const r = await rodarVerificacao(snap, v)
      rel.resultados.push(r)
      log(`  ${r.ok ? 'ok' : 'FALHOU'} (${(r.ms / 1000).toFixed(1)} s)`)
      if (!r.ok) return rel
    }
    rel.ok = true
    registrarAprovacao(o.repo, { base, arvore, quando: new Date().toISOString(), verificacoes: rel.resultados.map((r) => ({ nome: r.nome, ms: r.ms })) })
    if (o.alvo.tipo === 'index') {
      const agora = arvoreDoIndex(o.repo)
      const headAgora = commitDe(o.repo, 'HEAD')
      rel.indexMudou = agora !== arvore || headAgora !== base
    }
    return rel
  } finally {
    process.off('SIGINT', onInt)
    process.off('SIGTERM', onTerm)
    sair()
  }
}
