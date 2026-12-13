/**
 * Runtime Node suportado (Fase 2 complementar, entrega A).
 *
 * O servidor usa o SQLite embutido no Node (`node:sqlite`), então a versão do Node faz parte do contrato do build:
 * `engines.node` do package.json, `.nvmrc`, o target do esbuild e esta verificação dizem a mesma coisa. Fora da
 * faixa o processo recusa iniciar com uma mensagem explícita (em vez de falhar depois, no meio de uma operação).
 *
 * Num release, `build-info.json` registra o Node do build (`node`, `modules` = ABI). Rodar com outro ABI também é
 * recusado: o release foi instalado (npm ci) e verificado com aquele runtime.
 */
import { createRequire } from 'node:module'
import type { InfoBuild } from './build'

/** Faixa suportada: Node 24 a partir de 24.15 (node:sqlite em "release candidate", sem flag e sem aviso). */
export const NODE_SUPORTADO = { minimo: '24.15.0', major: 24 } as const
/** O mesmo que `engines.node` do package.json (o teste de runtime confere que os dois não divergem). */
export const FAIXA_ENGINES = `>=${NODE_SUPORTADO.minimo} <${NODE_SUPORTADO.major + 1}`

const partes = (v: string): number[] => v.replace(/^v/, '').split('.').map((n) => Number.parseInt(n, 10) || 0)

export function versaoSuportada(versao: string): boolean {
  const [ma, mi, pa] = partes(versao)
  const [, mmi, mpa] = partes(NODE_SUPORTADO.minimo)
  return ma === NODE_SUPORTADO.major && (mi > mmi || (mi === mmi && pa >= mpa))
}

export interface RuntimeAtual {
  versao: string
  modules: string
  execPath: string
  sqlite: string | null
}

export function runtimeAtual(): RuntimeAtual {
  return { versao: process.versions.node, modules: process.versions.modules, execPath: process.execPath, sqlite: process.versions.sqlite ?? null }
}

/** Problemas do runtime (vazio = compatível). `build` = o que o release registrou no build-info.json. */
export function problemasDoRuntime(rt: RuntimeAtual = runtimeAtual(), build?: Pick<InfoBuild, 'origem'> & { node?: string | null; modules?: string | null }, temSqlite = sqliteDisponivel): string[] {
  const p: string[] = []
  if (!versaoSuportada(rt.versao)) p.push(`Node ${rt.versao} (${rt.execPath}) fora da faixa suportada ${FAIXA_ENGINES}`)
  else if (!temSqlite()) p.push(`Node ${rt.versao} sem o módulo node:sqlite`)
  if (build?.origem === 'release' && build.modules && build.modules !== rt.modules)
    p.push(`o release foi construído com Node ${build.node ?? '?'} (ABI ${build.modules}) e está rodando com Node ${rt.versao} (ABI ${rt.modules})`)
  return p
}

function sqliteDisponivel(): boolean {
  try {
    createRequire(__filename)('node:sqlite')
    return true
  } catch {
    return false
  }
}

export class ErroDeRuntime extends Error {
  constructor(problemas: string[]) {
    super(
      `[rickOS] runtime incompatível: ${problemas.join('; ')}. Use Node ${FAIXA_ENGINES} (\`nvm use\` no checkout; no Stable, ver docs/operacao/stable.md, "Runtime Node").`
    )
    this.name = 'ErroDeRuntime'
  }
}

/** Recusa iniciar fora do runtime suportado. Chamado no início do servidor e dos utilitários que abrem o banco. */
export function exigirRuntime(build?: Parameters<typeof problemasDoRuntime>[1]): void {
  const p = problemasDoRuntime(runtimeAtual(), build)
  if (p.length) throw new ErroDeRuntime(p)
}
