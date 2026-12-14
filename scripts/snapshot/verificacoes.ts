import { execFileSync } from 'node:child_process'
import path from 'node:path'
import type { Snapshot, Verificacao } from './snapshot'

export interface OpcoesDasVerificacoes {
  escopo?: string
  autorizados?: string[]
  motor?: string
  semLint?: boolean
  semPrivacidade?: boolean
}

/** Arquivos da mudança validada (dentro do snapshot, `git diff --cached` = base → árvore). */
export function alteradosNoSnapshot(snap: Snapshot): string[] {
  return execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { cwd: snap.dir, encoding: 'utf8' }).split('\n').filter(Boolean)
}

/**
 * Verificações do rickOS dentro de um snapshot (verificar:snapshot e integração de tarefas): verificar.ts (typechecks,
 * ratchet contra a base, arquitetura e guardrails, testes relacionados; escopo antes, se pedido) numa vaga de tarefa
 * pesada da ORIGEM, eslint dos arquivos alterados (só erros) e check:privacy da mudança.
 */
export function verificacoesPadrao(snap: Snapshot, repoDeOrigem: string, o: OpcoesDasVerificacoes = {}): Verificacao[] {
  const node = process.execPath
  const tsx = path.join(snap.dir, 'node_modules/.bin/tsx')
  const verificar = [tsx, 'scripts/verificar.ts']
  if (o.escopo) verificar.push('--escopo', o.escopo, ...(o.autorizados ?? []).flatMap((a) => ['--autorizar', a]))
  if (o.motor === 'sqljs') verificar.push('--motor', 'sqljs')
  const v: Verificacao[] = [
    {
      nome: 'verificar (typecheck, ratchet, arquitetura, relacionados)',
      cmd: node,
      args: ['--import', 'tsx', path.join(repoDeOrigem, 'scripts/pesado.ts'), '--descricao', 'verificar:snapshot', '--', ...verificar],
      // a vaga é a da ORIGEM (o snapshot é outra pasta e teria outra fila): scripts/tarefas/vagas.ts
      env: { RICKOS_TAREFAS_REPO: repoDeOrigem }
    }
  ]
  const lintaveis = alteradosNoSnapshot(snap).filter((f) => /\.(ts|tsx|mjs|js)$/.test(f))
  if (!o.semLint && lintaveis.length) v.push({ nome: `eslint (${lintaveis.length} arquivo(s))`, cmd: path.join(snap.dir, 'node_modules/.bin/eslint'), args: ['--no-warn-ignored', ...lintaveis] })
  if (!o.semPrivacidade) v.push({ nome: 'check:privacy', cmd: node, args: ['scripts/checar-privacidade.mjs'] })
  return v
}
