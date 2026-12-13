/**
 * Grafo de imports do repositório (arquivos .ts/.tsx rastreados pelo git em server/, src/, shared/, electron/,
 * scripts/). Só imports locais; pacotes do npm ficam de fora, exceto os de infraestrutura listados em
 * `PACOTES_DE_INFRA`, que viram arestas para "pkg:<nome>". Lê o código com o parser do TypeScript: distingue
 * `import type` (só tipos, some no build) de import de valor e de `import()` dinâmico.
 *
 * Resolução: a do próprio compilador (`ts.resolveModuleName`) com as opções do tsconfig de cada lado
 * (`tsconfig.web.json` para `src/`, `tsconfig.node.json` para o resto), então aliases (`paths`), `index`,
 * extensões `.js` e reexports (`export … from`, inclusive `export type`) valem como no `tsc`. Reexport é aresta do
 * arquivo que reexporta: um "barril" que expõe interno de outro domínio é violação no próprio barril.
 * Especificador local (relativo ou alias) que o compilador não resolve vira aresta `?nao-resolvido`; `import()` ou
 * `require()` com argumento que não é texto literal vira `?indeterminado` (o alvo não é determinável
 * estaticamente). As regras acusam os dois fora de testes.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

export type TipoAresta = 'valor' | 'tipo' | 'dinamico'
export interface Aresta {
  de: string
  para: string
  tipo: TipoAresta
  linha: number
  especificador: string
}

export const NAO_RESOLVIDO = '?nao-resolvido'
export const INDETERMINADO = '?indeterminado'

export const PACOTES_DE_INFRA = ['node:sqlite', 'sql.js', 'electron', 'better-sqlite3', 'child_process', 'node:child_process'] as const

const RAIZES = ['server/', 'src/', 'shared/', 'electron/', 'scripts/']

export function arquivosDoRepo(raiz: string): string[] {
  const saida = execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...RAIZES], { cwd: raiz, encoding: 'utf8' })
  return saida
    .split('\n')
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts') && fs.existsSync(path.join(raiz, f)))
    .sort()
}

/** Opções de compilação de cada lado (cache por raiz); repositório sintético sem tsconfig usa o alias `@/` → `src/`. */
const opcoesCache = new Map<string, { web: ts.CompilerOptions; node: ts.CompilerOptions }>()
function opcoes(raiz: string): { web: ts.CompilerOptions; node: ts.CompilerOptions } {
  let o = opcoesCache.get(raiz)
  if (!o) {
    const ler = (nome: string): ts.CompilerOptions => {
      const arq = path.join(raiz, nome)
      if (!fs.existsSync(arq)) return { moduleResolution: ts.ModuleResolutionKind.Bundler, module: ts.ModuleKind.ESNext, baseUrl: raiz, paths: { '@/*': ['src/*'] } }
      const cfg = ts.getParsedCommandLineOfConfigFile(arq, {}, { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => undefined })
      return cfg?.options ?? {}
    }
    o = { web: ler('tsconfig.web.json'), node: ler('tsconfig.node.json') }
    opcoesCache.set(raiz, o)
  }
  return o
}

/** Prefixos de alias (`paths`) das opções: o que começa com eles é import local, não pacote. */
const prefixosDeAlias = (op: ts.CompilerOptions): string[] => Object.keys(op.paths ?? {}).map((k) => k.replace(/\*$/, ''))

function resolver(raiz: string, de: string, esp: string, existentes: Set<string>): string | null | typeof NAO_RESOLVIDO {
  const lado = de.startsWith('src/') ? opcoes(raiz).web : opcoes(raiz).node
  const local = esp.startsWith('.') || esp.startsWith('/') || prefixosDeAlias(lado).some((p) => p && esp.startsWith(p))
  // asset (css, imagem, json, `?raw`…): o compilador não resolve; o arquivo tem de existir, e não é aresta de código
  const asset = esp.replace(/\?.*$/, '')
  if (local && /\.(css|svg|png|jpe?g|gif|webp|ico|json|md|txt|html|woff2?|wasm)$/.test(asset)) {
    const base = asset.startsWith('.') ? path.join(raiz, path.dirname(de), asset) : null
    return base && !fs.existsSync(base) ? NAO_RESOLVIDO : null
  }
  const r = ts.resolveModuleName(esp, path.join(raiz, de), lado, ts.sys).resolvedModule
  if (!r) return local ? NAO_RESOLVIDO : null
  if (r.isExternalLibraryImport) return null
  const rel = path.relative(raiz, r.resolvedFileName).split(path.sep).join('/')
  if (existentes.has(rel)) return rel
  // resolveu para algo do repositório fora do grafo (.d.ts, .json, arquivo não rastreado): não é aresta de código
  return rel.startsWith('..') && local ? NAO_RESOLVIDO : null
}

/** Imports de um arquivo (especificador cru, tipo, linha). */
export function importsDe(nome: string, texto: string): { esp: string; tipo: TipoAresta; linha: number }[] {
  const src = ts.createSourceFile(nome, texto, ts.ScriptTarget.Latest, true, nome.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const out: { esp: string; tipo: TipoAresta; linha: number }[] = []
  const linha = (n: ts.Node): number => src.getLineAndCharacterOfPosition(n.getStart(src)).line + 1
  const visitar = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const c = n.importClause
      const soTipo = !!c && (c.isTypeOnly || (!c.name && !!c.namedBindings && ts.isNamedImports(c.namedBindings) && c.namedBindings.elements.length > 0 && c.namedBindings.elements.every((e) => e.isTypeOnly)))
      out.push({ esp: n.moduleSpecifier.text, tipo: soTipo ? 'tipo' : 'valor', linha: linha(n) })
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier && ts.isStringLiteral(n.moduleSpecifier)) {
      out.push({ esp: n.moduleSpecifier.text, tipo: n.isTypeOnly ? 'tipo' : 'valor', linha: linha(n) })
    } else if (ts.isCallExpression(n) && (n.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(n.expression) && n.expression.text === 'require'))) {
      const dinamico = n.expression.kind === ts.SyntaxKind.ImportKeyword
      const arg = n.arguments[0]
      if (arg && ts.isStringLiteralLike(arg)) out.push({ esp: arg.text, tipo: dinamico ? 'dinamico' : 'valor', linha: linha(n) })
      else out.push({ esp: INDETERMINADO, tipo: dinamico ? 'dinamico' : 'valor', linha: linha(n) })
    } else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference) && ts.isStringLiteral(n.moduleReference.expression)) {
      out.push({ esp: n.moduleReference.expression.text, tipo: n.isTypeOnly ? 'tipo' : 'valor', linha: linha(n) })
    } else if (ts.isImportTypeNode(n) && ts.isLiteralTypeNode(n.argument) && ts.isStringLiteral(n.argument.literal)) {
      out.push({ esp: n.argument.literal.text, tipo: 'tipo', linha: linha(n) })
    }
    ts.forEachChild(n, visitar)
  }
  visitar(src)
  return out
}

export function construirGrafo(raiz: string, arquivos = arquivosDoRepo(raiz)): Aresta[] {
  const existentes = new Set(arquivos)
  const arestas: Aresta[] = []
  for (const f of arquivos) {
    for (const i of importsDe(f, fs.readFileSync(path.join(raiz, f), 'utf8'))) {
      if (i.esp === INDETERMINADO) {
        arestas.push({ de: f, para: INDETERMINADO, tipo: i.tipo, linha: i.linha, especificador: '' })
        continue
      }
      if ((PACOTES_DE_INFRA as readonly string[]).includes(i.esp)) {
        arestas.push({ de: f, para: `pkg:${i.esp.replace(/^node:(?!sqlite)/, '')}`, tipo: i.tipo, linha: i.linha, especificador: i.esp })
        continue
      }
      const alvo = resolver(raiz, f, i.esp, existentes)
      if (alvo) arestas.push({ de: f, para: alvo, tipo: i.tipo, linha: i.linha, especificador: i.esp })
    }
  }
  return arestas
}

/** Componentes fortemente conexos com mais de um nó (Tarjan iterativo). */
export function ciclos(nos: string[], arestas: { de: string; para: string }[]): string[][] {
  const adj = new Map<string, string[]>()
  for (const n of nos) adj.set(n, [])
  for (const a of arestas) if (adj.has(a.de) && adj.has(a.para)) adj.get(a.de)!.push(a.para)
  let indice = 0
  const idx = new Map<string, number>()
  const low = new Map<string, number>()
  const pilha: string[] = []
  const naPilha = new Set<string>()
  const res: string[][] = []
  for (const inicio of nos) {
    if (idx.has(inicio)) continue
    const trabalho: [string, number][] = [[inicio, 0]]
    while (trabalho.length) {
      const topo = trabalho[trabalho.length - 1]
      const [v, i] = topo
      if (i === 0) {
        idx.set(v, indice)
        low.set(v, indice++)
        pilha.push(v)
        naPilha.add(v)
      }
      const viz = adj.get(v)!
      if (i < viz.length) {
        topo[1]++
        const w = viz[i]
        if (!idx.has(w)) trabalho.push([w, 0])
        else if (naPilha.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!))
        continue
      }
      trabalho.pop()
      if (trabalho.length) {
        const pai = trabalho[trabalho.length - 1][0]
        low.set(pai, Math.min(low.get(pai)!, low.get(v)!))
      }
      if (low.get(v) === idx.get(v)) {
        const comp: string[] = []
        let w: string
        do {
          w = pilha.pop()!
          naPilha.delete(w)
          comp.push(w)
        } while (w !== v)
        if (comp.length > 1) res.push(comp.sort())
      }
    }
  }
  return res.sort((a, b) => b.length - a.length || a[0].localeCompare(b[0]))
}
