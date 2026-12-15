/**
 * Guardrail de escopo para agentes (Fase 3, entrega 3.8; docs/arquitetura/harness-de-agentes.md): uma tarefa de um
 * módulo só pode mudar arquivos desse módulo. Os caminhos saem do mapa de arquitetura (`scripts/arquitetura/mapa.ts`,
 * fonte única; os manifestos referenciam o módulo pelo mesmo id), mais as traduções que o manifesto declara
 * (`traducoes: [{ arquivo }]`, em `locales/<idioma>/<arquivo>.ts`). Qualquer outro arquivo (outro domínio, hub, shell, plataforma, sem dono) falha,
 * a menos que seja autorizado explicitamente na chamada, com o caminho exato ou uma pasta terminada em `/`.
 *
 *   npm run escopo -- <modulo> [--base <ref>] [--autorizar <caminho>]... [--json]
 *
 * Sem `--base`: o que está mudado no working tree (staged, unstaged e não rastreado). Com `--base`: também os
 * commits desde a base (`git diff <base>...HEAD`).
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { moduloDe, moduloPorId } from './mapa'

export interface ForaDoEscopo {
  arquivo: string
  /** Dono do arquivo no mapa ('sem dono' se nenhum) e a categoria dele. */
  dono: string
  categoria: string
}

/**
 * Arquivos de tradução que o manifesto do front do módulo declara (`traducoes: [{ arquivo }]`), lidos do texto do
 * `src/modules/*\/manifesto.ts(x)` com `id: '<modulo>'` (sem importar o front). Sem manifesto: o id do módulo.
 */
export function traducoesDoModulo(raiz: string, modulo: string): string[] {
  const dir = path.join(raiz, 'src/modules')
  for (const d of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
    for (const nome of ['manifesto.ts', 'manifesto.tsx']) {
      const f = path.join(dir, d, nome)
      if (!fs.existsSync(f)) continue
      const src = fs.readFileSync(f, 'utf8')
      if (!new RegExp(`\\bid:\\s*'${modulo}'`).test(src)) continue
      const arquivos = [...src.matchAll(/\{ arquivo: '([^']+)'/g)].map((m) => m[1])
      if (arquivos.length) return arquivos
    }
  }
  return [modulo]
}

const ehTraducao = (arquivos: readonly string[], f: string): boolean => arquivos.some((a) => new RegExp(`^(src|server)/i18n/locales/[^/]+/${a}\\.ts$`).test(f))

const autorizado = (f: string, autorizados: readonly string[]): boolean => autorizados.some((a) => (a.endsWith('/') ? f.startsWith(a) : f === a))

export function foraDoEscopo(modulo: string, arquivos: readonly string[], autorizados: readonly string[] = [], traducoes: readonly string[] = [modulo]): ForaDoEscopo[] {
  if (!moduloPorId(modulo)) throw new Error(`módulo desconhecido: ${modulo} (ver scripts/arquitetura/mapa.ts)`)
  return arquivos
    .filter((f) => moduloDe(f)?.id !== modulo && !ehTraducao(traducoes, f) && !autorizado(f, autorizados))
    .map((f) => {
      const m = moduloDe(f)
      return { arquivo: f, dono: m?.id ?? 'sem dono', categoria: m?.categoria ?? '-' }
    })
}

/** Arquivos mudados: working tree (staged, unstaged, não rastreados) e, com base, os commits desde ela. */
export function arquivosMudados(raiz: string, base?: string): string[] {
  const git = (...a: string[]): string[] => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' }).split('\n').filter(Boolean)
  const l = [...git('diff', '--name-only', 'HEAD'), ...git('diff', '--name-only', '--cached'), ...git('ls-files', '--others', '--exclude-standard')]
  if (base) l.push(...git('diff', '--name-only', `${base}...HEAD`))
  return [...new Set(l)].sort()
}

function main(): void {
  const args = process.argv.slice(2)
  const modulo = args.find((a, i) => !a.startsWith('--') && !['--base', '--autorizar'].includes(args[i - 1]))
  if (!modulo) {
    console.error('uso: npm run escopo -- <modulo> [--base <ref>] [--autorizar <caminho>]... [--json]')
    process.exit(2)
  }
  const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : undefined
  const autorizados = args.flatMap((a, i) => (args[i - 1] === '--autorizar' ? [a] : []))
  const raiz = path.resolve(__dirname, '../..')
  const mudados = arquivosMudados(raiz, base)
  const fora = foraDoEscopo(modulo, mudados, autorizados, traducoesDoModulo(raiz, modulo))
  if (args.includes('--json')) console.log(JSON.stringify({ modulo, mudados: mudados.length, fora }, null, 1))
  else if (!fora.length) console.log(`escopo ok: ${mudados.length} arquivo(s) mudado(s), todos do módulo ${modulo}${autorizados.length ? ' ou autorizados' : ''}`)
  else {
    console.log(`FORA DO ESCOPO do módulo ${modulo}: ${fora.length} de ${mudados.length} arquivo(s)`)
    for (const f of fora) console.log(`  ${f.arquivo}  (${f.categoria}: ${f.dono})`)
    console.log('Desfaça, ou, se a mudança é mesmo necessária, peça autorização e rode de novo com --autorizar <caminho>.')
  }
  process.exit(fora.length ? 1 : 0)
}

if (process.argv[1]?.endsWith('escopo.ts')) main()
