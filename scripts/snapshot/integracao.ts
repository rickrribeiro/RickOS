/**
 * Integração serial do resultado de uma tarefa (Fase 6A.5, mínimo). Não cria nem gerencia worktrees: a tarefa roda
 * isolada no que já existe (worktree nativa do Claude Code, worktree do Prompt Runner/delegação em
 * `server/aiconv/git.ts`). Aqui só se integra o RESULTADO, um de cada vez:
 *
 *  1. FILA: uma integração por repositório (`pastaDaFila('integracao')`, mesma trava das vagas).
 *  2. MATERIALIZAR: o resultado vira um commit. Tarefa dada por pasta (worktree): HEAD dela + o que não foi
 *     commitado (rastreado e novo, respeitando .gitignore), por um index TEMPORÁRIO; a worktree da tarefa não é
 *     tocada. Tarefa dada por ref: o commit. O commit fica PRESERVADO em `refs/rickos/resultados/<nome>` (sobrevive à
 *     remoção da worktree ou da branch, até alguém apagar a ref).
 *  3. ESCOPO: arquivos mudados desde a base da tarefa; fora do permitido = recusa antes de integrar.
 *  4. INTEGRAR EM MEMÓRIA: alvo não andou desde a base → a árvore do resultado; andou → `git merge-tree
 *     --write-tree` (sem worktree, sem index). Conflito = recusa, com a lista. Commit integrado (pai = alvo) também
 *     preservado em `refs/rickos/integracoes/<nome>`.
 *  5. VALIDAR a árvore integrada pelo snapshot (6A.4), contra o alvo.
 *  6. APLICAR só com `aplicar: true` (autorização explícita de quem chama): fast-forward da branch do alvo, se ela
 *     ainda está no commit validado, com hooks desligados. Sem `aplicar`, nada muda na branch: o resultado diz o
 *     comando para aplicar.
 * Falha em qualquer passo: a branch do alvo não muda e o resultado da tarefa continua na ref preservada.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { adquirir, exigirPastaPropria, liberar, pastaDaFila } from '../tarefas/vagas'
import { ambienteGit, commitDe, validarSnapshot, type Relatorio, type Snapshot, type Verificacao } from './snapshot'

function git(cwd: string, args: string[], extra: NodeJS.ProcessEnv = {}): string {
  return execFileSync('git', args, { cwd, env: ambienteGit(extra), encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** git que pode "falhar" com saída útil (merge-tree com conflito sai com 1). */
function gitComCodigo(cwd: string, args: string[]): { codigo: number; saida: string } {
  try {
    return { codigo: 0, saida: git(cwd, args) }
  } catch (e) {
    const x = e as { status?: number; stdout?: string }
    return { codigo: x.status ?? 1, saida: String(x.stdout ?? '').trim() }
  }
}

/** Identidade de quem integra (config do usuário; só para o commit-tree, que não roda hooks). */
function identidade(cwd: string): NodeJS.ProcessEnv {
  const ler = (k: string): string | undefined => {
    try {
      return execFileSync('git', ['config', k], { cwd, encoding: 'utf8' }).trim() || undefined
    } catch {
      return undefined
    }
  }
  const nome = process.env.GIT_AUTHOR_NAME ?? ler('user.name') ?? 'rickOS'
  const email = process.env.GIT_AUTHOR_EMAIL ?? ler('user.email') ?? 'rickos@localhost.invalid'
  return { GIT_AUTHOR_NAME: nome, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: process.env.GIT_COMMITTER_NAME ?? nome, GIT_COMMITTER_EMAIL: process.env.GIT_COMMITTER_EMAIL ?? email }
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tarefa'
const carimbo = (): string => new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')

/** Resultado de uma worktree de tarefa: HEAD + não commitado, por index temporário (a worktree não muda). */
export function materializarDaWorktree(worktree: string, repo: string, nome: string): string {
  const head = git(worktree, ['rev-parse', 'HEAD'])
  const gitDir = git(worktree, ['rev-parse', '--absolute-git-dir'])
  const temp = path.join(os.tmpdir(), `rickos-integracao-index-${process.pid}-${Date.now()}`)
  try {
    if (fs.existsSync(path.join(gitDir, 'index'))) fs.copyFileSync(path.join(gitDir, 'index'), temp)
    // `add -A` com a configuração do USUÁRIO (sem ambienteGit): o excludesFile global dele (ex.: .env, .DS_Store)
    // tem que continuar valendo, senão um arquivo ignorado só globalmente entraria no resultado. `add` não roda hooks.
    execFileSync('git', ['add', '-A'], { cwd: worktree, env: { ...process.env, GIT_INDEX_FILE: temp, GIT_OPTIONAL_LOCKS: '0' }, stdio: 'ignore' })
    const arvore = git(worktree, ['write-tree'], { GIT_INDEX_FILE: temp })
    if (arvore === git(worktree, ['rev-parse', 'HEAD^{tree}'])) return head
    return git(repo, ['commit-tree', arvore, '-p', head, '-m', `rickOS: alterações não commitadas da tarefa ${nome}`], identidade(repo))
  } finally {
    fs.rmSync(temp, { force: true })
  }
}

export type EstadoDeIntegracao = 'integravel' | 'aplicado' | 'conflito' | 'fora-do-escopo' | 'falhou-validacao' | 'recusado' | 'alvo-mudou'

export interface ResultadoDeIntegracao {
  estado: EstadoDeIntegracao
  /** Commit com o resultado da tarefa (preservado em `refResultado`). */
  resultado: string
  refResultado: string
  base: string
  alvo: string
  arquivos: string[]
  integrado?: string
  refIntegrado?: string
  conflitos?: string[]
  fora?: string[]
  relatorio?: Relatorio
  /** Como aplicar, quando integrável e não aplicado. */
  comoAplicar?: string
}

export interface PedidoDeIntegracao {
  /** Worktree de integração (a branch que recebe). */
  repo: string
  /** Pasta da worktree da tarefa, ou ref/commit do resultado. */
  tarefa: string
  /** Nome curto (refs e mensagem). */
  nome: string
  /** Base da tarefa (padrão: merge-base entre o resultado e o alvo). */
  base?: string
  /** Arquivos permitidos: devolve o motivo quando um arquivo está fora (ex.: escopo do módulo). */
  foraDoPermitido?: (arquivos: string[]) => string[]
  verificacoes: (snap: Snapshot) => Verificacao[]
  nodeModules?: string | null
  /** Autorização explícita para fazer fast-forward da branch do alvo. */
  aplicar?: boolean
  mensagem?: string
  /** Testes: chamado durante a validação (ex.: simular outro commit no alvo). */
  aoValidar?: (snap: Snapshot) => void | Promise<void>
  timeoutFilaMs?: number
}

/** Fila dentro do processo: a trava de arquivo é reentrante no mesmo processo (é a do banco), então duas
 *  integrações do mesmo processo (ex.: o servidor) se enfileiram aqui antes de disputar a trava entre processos. */
const filasLocais = new Map<string, Promise<unknown>>()

export async function integrarTarefa(p: PedidoDeIntegracao): Promise<ResultadoDeIntegracao> {
  const fila = pastaDaFila('integracao', p.repo)
  const anterior = filasLocais.get(fila) ?? Promise.resolve()
  const minha = anterior.catch(() => undefined).then(async () => {
    exigirPastaPropria(fila)
    const vagas = await adquirir({ classe: 'comum', descricao: `integrar ${p.nome}`, timeoutMs: p.timeoutFilaMs ?? 30 * 60_000, limite: 1, dir: fila })
    try {
      return await integrarNaFila(p)
    } finally {
      liberar(fila, vagas)
    }
  })
  filasLocais.set(fila, minha)
  try {
    return await minha
  } finally {
    if (filasLocais.get(fila) === minha) filasLocais.delete(fila)
  }
}

async function integrarNaFila(p: PedidoDeIntegracao): Promise<ResultadoDeIntegracao> {
  const nome = slug(p.nome)
  const alvo = commitDe(p.repo, 'HEAD')
  const ehPasta = fs.existsSync(p.tarefa) && fs.statSync(p.tarefa).isDirectory()
  const resultado = ehPasta ? materializarDaWorktree(p.tarefa, p.repo, nome) : commitDe(p.repo, p.tarefa)
  const refResultado = `refs/rickos/resultados/${nome}-${carimbo()}`
  git(p.repo, ['update-ref', refResultado, resultado])
  const base = p.base ? commitDe(p.repo, p.base) : git(p.repo, ['merge-base', alvo, resultado])
  const arquivos = git(p.repo, ['diff', '--name-only', base, resultado]).split('\n').filter(Boolean)
  const r: ResultadoDeIntegracao = { estado: 'recusado', resultado, refResultado, base, alvo, arquivos }

  const fora = p.foraDoPermitido?.(arquivos) ?? []
  if (fora.length) return { ...r, estado: 'fora-do-escopo', fora }

  let arvore: string
  if (base === alvo) arvore = git(p.repo, ['rev-parse', `${resultado}^{tree}`])
  else {
    const m = gitComCodigo(p.repo, ['merge-tree', '--write-tree', '--name-only', '--no-messages', `--merge-base=${base}`, alvo, resultado])
    const [primeira, ...resto] = m.saida.split('\n')
    if (m.codigo !== 0) return { ...r, estado: 'conflito', conflitos: [...new Set(resto.filter(Boolean))] }
    arvore = primeira.trim()
  }
  const integrado = git(p.repo, ['commit-tree', arvore, '-p', alvo, '-m', p.mensagem ?? `Integra a tarefa ${nome}`], identidade(p.repo))
  const refIntegrado = `refs/rickos/integracoes/${nome}-${carimbo()}`
  git(p.repo, ['update-ref', refIntegrado, integrado])

  const relatorio = await validarSnapshot({ repo: p.repo, alvo: { tipo: 'commit', rev: integrado, base: alvo }, verificacoes: p.verificacoes, nodeModules: p.nodeModules, aoMaterializar: p.aoValidar })
  const com = { ...r, integrado, refIntegrado, relatorio }
  if (!relatorio.ok) return { ...com, estado: relatorio.recusa ? 'recusado' : 'falhou-validacao' }
  if (!p.aplicar) return { ...com, estado: 'integravel', comoAplicar: `git merge --ff-only ${integrado}` }

  // aplicar: só se a branch ainda está no alvo validado
  if (commitDe(p.repo, 'HEAD') !== alvo) return { ...com, estado: 'alvo-mudou' }
  const semHooks = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-sem-hooks-'))
  try {
    git(p.repo, ['-c', `core.hooksPath=${semHooks}`, 'merge', '--ff-only', '--quiet', integrado])
  } catch (e) {
    return { ...com, estado: 'recusado', conflitos: [String((e as { stderr?: string }).stderr ?? e).trim().slice(0, 300)] }
  } finally {
    fs.rmSync(semHooks, { recursive: true, force: true })
  }
  return { ...com, estado: 'aplicado' }
}
