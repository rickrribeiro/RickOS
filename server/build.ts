/**
 * Identidade do build que está rodando e a regra "Stable só roda artefato de release".
 *
 * Um release (scripts/stable/preparar.mjs) grava `build-info.json` na raiz do artefato, ao lado de dist-server/:
 *   { formato: 1, origem: 'release', versao, commit, construidoEm, schema, node, modules, sqlite }
 * Rodando do checkout (tsx, dev:web, npm start sem release) não há esse arquivo: origem = 'checkout'.
 */
import fs from 'node:fs'
import path from 'node:path'
import { ErroDeAmbiente } from './ambiente'

export interface InfoBuild {
  origem: 'release' | 'checkout'
  versao: string
  commit: string | null
  construidoEm: string | null
  /** Versão de schema que o build suporta (versaoAlvo() quando o release foi gerado: VERSAO_LEGADA + migrações de módulo). */
  schema: number | null
  /** Node do build (process.version) e ABI (process.versions.modules); null em checkout ou release antigo. */
  node: string | null
  modules: string | null
}

/** Onde procurar o build-info.json: ao lado do script principal (dist-server/main.js → raiz do release). */
export function lerInfoBuild(scriptPrincipal = process.argv[1] ?? ''): InfoBuild {
  const candidatos = scriptPrincipal ? [path.join(path.dirname(scriptPrincipal), '..', 'build-info.json')] : []
  for (const c of candidatos) {
    try {
      const j = JSON.parse(fs.readFileSync(c, 'utf8')) as Partial<InfoBuild> & { formato?: number }
      if (j.formato === 1 && j.origem === 'release' && typeof j.versao === 'string')
        return {
          origem: 'release',
          versao: j.versao,
          commit: j.commit ?? null,
          construidoEm: j.construidoEm ?? null,
          schema: typeof j.schema === 'number' ? j.schema : null,
          node: typeof j.node === 'string' ? j.node : null,
          modules: typeof j.modules === 'string' ? j.modules : null
        }
    } catch {
      /* sem build-info: checkout */
    }
  }
  return { origem: 'checkout', versao: 'dev', commit: null, construidoEm: null, schema: null, node: null, modules: null }
}

let cache: InfoBuild | null = null
export const infoBuild = (): InfoBuild => (cache ??= lerInfoBuild())

/**
 * Stable não executa código da árvore de desenvolvimento: exige um artefato de release (build-info.json),
 * script principal já compilado (.js) e nenhum modo de recarga (watch/tsx).
 */
export function exigirArtefatoDeRelease(info: InfoBuild = infoBuild(), proc: { argv: string[]; execArgv: string[] } = process): void {
  const principal = proc.argv[1] ?? ''
  const recarga = proc.execArgv.some((a) => /--watch|tsx/.test(a)) || proc.argv.some((a) => a === 'watch') || /\.(ts|mts|cts)$/.test(principal)
  if (info.origem !== 'release') throw new ErroDeAmbiente('Stable só roda um artefato de release (build-info.json ausente): prepare-o com scripts/stable/preparar.mjs; nunca rode o Stable a partir do checkout.')
  if (recarga) throw new ErroDeAmbiente('Stable não roda com tsx/watch nem a partir de fontes .ts.')
}
