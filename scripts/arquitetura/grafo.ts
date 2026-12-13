/**
 * Grafo de imports do repositório (arquivos .ts/.tsx rastreados pelo git em server/, src/, shared/, electron/,
 * scripts/). Só imports locais (relativos e `@/`); pacotes do npm ficam de fora, exceto os de infraestrutura
 * listados em `PACOTES_DE_INFRA`, que viram arestas para "pkg:<nome>". Lê o código com o parser do TypeScript:
 * distingue `import type` (só tipos, some no build) de import de valor e de `import()` dinâmico.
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

export const PACOTES_DE_INFRA = ['node:sqlite', 'sql.js', 'electron', 'better-sqlite3', 'child_process', 'node:child_process'] as const

const RAIZES = ['server/', 'src/', 'shared/', 'electron/', 'scripts/']

export function arquivosDoRepo(raiz: string): string[] {
  const saida = execFileSync('git', ['ls-files', '-co', '--exclude-standard', ...RAIZES], { cwd: raiz, encoding: 'utf8' })
  return saida
    .split('\n')
    .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts') && fs.existsSync(path.join(raiz, f)))
    .sort()
}

function resolver(raiz: string, de: string, esp: string, existentes: Set<string>): string | null {
  let base: string
  if (esp.startsWith('@/')) base = 'src/' + esp.slice(2)
  else if (esp.startsWith('.')) base = path.posix.normalize(path.posix.join(path.posix.dirname(de), esp))
  else return null
  base = base.replace(/\.(js|mjs)$/, '')
  for (const c of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) if (existentes.has(c)) return c
  return null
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
    } else if (ts.isCallExpression(n) && n.arguments.length === 1 && ts.isStringLiteralLike(n.arguments[0])) {
      if (n.expression.kind === ts.SyntaxKind.ImportKeyword) out.push({ esp: n.arguments[0].text, tipo: 'dinamico', linha: linha(n) })
      else if (ts.isIdentifier(n.expression) && n.expression.text === 'require') out.push({ esp: n.arguments[0].text, tipo: 'valor', linha: linha(n) })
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
      const alvo = resolver(raiz, f, i.esp, existentes)
      if (alvo) arestas.push({ de: f, para: alvo, tipo: i.tipo, linha: i.linha, especificador: i.esp })
      else if ((PACOTES_DE_INFRA as readonly string[]).includes(i.esp)) arestas.push({ de: f, para: `pkg:${i.esp.replace(/^node:(?!sqlite)/, '')}`, tipo: i.tipo, linha: i.linha, especificador: i.esp })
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
