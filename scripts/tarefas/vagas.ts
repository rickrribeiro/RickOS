/**
 * Coordenação de tarefas pesadas do rickOS entre sessões e worktrees (Fase 3, entrega 3.9).
 *
 * Vagas numeradas numa pasta comum a todas as worktrees do repositório (`pastaPadrao()`, ou RICKOS_TAREFAS_DIR). Cada vaga é um arquivo de trava com a MESMA implementação da trava de escritor único
 * do banco (`server/database/trava.ts`: O_EXCL, dono por token + pid + início do processo, retomada de trava
 * órfã sob mutex), mas em arquivos próprios: nunca o `.lock` do banco.
 *
 *  - tarefa comum (suíte completa, build): ocupa UMA vaga; até RICKOS_TAREFAS_LIMITE (padrão 2) ao mesmo tempo;
 *  - tarefa exclusiva (benchmark, empacotamento): ocupa TODAS as vagas, em ordem crescente (sem deadlock entre
 *    duas exclusivas: ambas disputam a vaga 0 primeiro);
 *  - subprocesso de uma tarefa que já tem vaga (RICKOS_TAREFA_VAGAS no ambiente) não pede outra: reentrância
 *    sem deadlock (ex.: `npm run test:sqljs` chama `npm test`).
 *
 * Só coordena quem usa este mecanismo (scripts do package.json que passam por `scripts/pesado.ts`): não limita
 * processos arbitrários do sistema.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { adquirirTrava, estadoDaTrava, ErroDeTrava, liberarTrava } from '../../server/database/trava'

export type Classe = 'comum' | 'exclusiva'

export interface Opcoes {
  classe: Classe
  descricao: string
  /** ms; 0 = sem espera (falha na hora se ocupado) */
  timeoutMs: number
  limite: number
  dir: string
  /** chamado a cada espera longa, com quem ocupa */
  aguardando?: (ocupantes: string[]) => void
  intervaloMs?: number
}

/**
 * `RICKOS_TAREFAS_REPO`: o repositório de ORIGEM quando o comando roda noutra pasta (snapshot de verificação,
 * scripts/snapshot/snapshot.ts): as vagas continuam as da origem, com a mesma conferência de dono da pasta.
 *
 * Pasta comum a todas as worktrees do repositório e gravável pelas sandboxes do Claude Code e do Codex
 * (verificado: o `.git` comum fica fora da área gravável do Codex; `/tmp` está dentro das duas):
 * `/tmp/rickos-tarefas-<uid>/<hash do git common dir>`. `/tmp` é compartilhado entre usuários, então a pasta
 * do usuário precisa ser dele, sem link simbólico e com modo 700 (`exigirPastaPropria`).
 */
export function pastaPadrao(cwd = process.env.RICKOS_TAREFAS_REPO ?? process.cwd()): string {
  if (process.env.RICKOS_TAREFAS_DIR) return path.resolve(process.env.RICKOS_TAREFAS_DIR)
  const comum = fs.realpathSync(execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd, encoding: 'utf8' }).trim())
  const base = process.platform === 'win32' ? os.tmpdir() : '/tmp'
  const usuario = typeof process.getuid === 'function' ? String(process.getuid()) : os.userInfo().username
  return path.join(base, `rickos-tarefas-${usuario}`, crypto.createHash('sha256').update(comum).digest('hex').slice(0, 16))
}

/**
 * Fila nomeada com UMA vaga (ex.: 'integracao': integrações de tarefas em série no mesmo repositório), ao lado das
 * vagas de tarefa pesada e com a mesma trava. Separada delas: uma integração segura a fila enquanto a validação dela
 * ocupa uma vaga pesada, sem deadlock.
 */
export const pastaDaFila = (nome: string, cwd?: string): string => path.join(pastaPadrao(cwd), `fila-${nome.replace(/[^a-z0-9-]/gi, '')}`)

/** Cria (ou confere) a pasta: dona = este usuário, não é link simbólico, sem acesso de outros. */
export function exigirPastaPropria(dir: string): void {
  for (const p of [path.dirname(dir), dir]) {
    fs.mkdirSync(p, { recursive: true, mode: 0o700 })
    const st = fs.lstatSync(p)
    if (st.isSymbolicLink() || !st.isDirectory()) throw new Error(`pasta de coordenação ${p} não é um diretório comum (link simbólico?)`)
    if (typeof process.getuid === 'function' && st.uid !== process.getuid()) throw new Error(`pasta de coordenação ${p} pertence a outro usuário`)
    if (process.platform !== 'win32' && (st.mode & 0o077) !== 0) fs.chmodSync(p, 0o700)
  }
}

export const limitePadrao = (): number => {
  const n = Number(process.env.RICKOS_TAREFAS_LIMITE ?? 2)
  return Number.isInteger(n) && n >= 1 && n <= 16 ? n : 2
}

const vaga = (dir: string, i: number): string => path.join(dir, `vaga-${i}`)
const info = (dir: string, i: number): string => `${vaga(dir, i)}.info.json`

/** Quem ocupa cada vaga (para a mensagem de espera e para `scripts/pesado.ts --estado`). */
export function ocupantes(dir: string, limite: number): string[] {
  const out: string[] = []
  for (let i = 0; i < limite; i++) {
    const e = estadoDaTrava(vaga(dir, i))
    if (e.situacao === 'livre') continue
    let desc = ''
    try {
      const j = JSON.parse(fs.readFileSync(info(dir, i), 'utf8')) as { descricao: string; cwd: string }
      desc = ` ${j.descricao} (${path.basename(j.cwd)})`
    } catch {
      /* sem info: só o pid */
    }
    out.push(`vaga ${i}: ${e.situacao}, ${e.detalhe}${desc}`)
  }
  return out
}

function tentar(dir: string, i: number): boolean {
  try {
    adquirirTrava(vaga(dir, i))
    return true
  } catch (e) {
    if (e instanceof ErroDeTrava) return false
    throw e
  }
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class TempoEsgotado extends Error {}

/** Adquire as vagas da classe; devolve os índices. Lança TempoEsgotado se não conseguir a tempo. */
export async function adquirir(o: Opcoes): Promise<number[]> {
  if (!process.env.RICKOS_TAREFAS_DIR) exigirPastaPropria(o.dir)
  else fs.mkdirSync(o.dir, { recursive: true, mode: 0o700 })
  const inicio = Date.now()
  let ultimoAviso = 0
  const minhas: number[] = []
  for (;;) {
    if (o.classe === 'comum') {
      for (let i = 0; i < o.limite && !minhas.length; i++) if (tentar(o.dir, i)) minhas.push(i)
    } else {
      // exclusiva: em ordem crescente, guardando o que já pegou (ninguém pega uma vaga maior sem as menores)
      while (minhas.length < o.limite && tentar(o.dir, minhas.length)) minhas.push(minhas.length)
    }
    if ((o.classe === 'comum' && minhas.length === 1) || minhas.length === o.limite) break
    if (Date.now() - inicio >= o.timeoutMs) {
      for (const i of minhas) liberarTrava(vaga(o.dir, i))
      throw new TempoEsgotado(`sem vaga depois de ${Math.round((Date.now() - inicio) / 1000)} s; ocupantes:\n  ${ocupantes(o.dir, o.limite).join('\n  ') || '(nenhum: vagas liberadas agora)'}`)
    }
    if (Date.now() - ultimoAviso >= (o.intervaloMs ?? 15_000)) {
      ultimoAviso = Date.now()
      o.aguardando?.(ocupantes(o.dir, o.limite))
    }
    await dormir(250 + Math.floor(Math.random() * 250))
  }
  for (const i of minhas) fs.writeFileSync(info(o.dir, i), JSON.stringify({ descricao: o.descricao, cwd: process.cwd(), pid: process.pid, desde: new Date().toISOString() }), { mode: 0o600 })
  return minhas
}

export function liberar(dir: string, vagas: number[]): void {
  for (const i of vagas) {
    fs.rmSync(info(dir, i), { force: true })
    liberarTrava(vaga(dir, i))
  }
}
