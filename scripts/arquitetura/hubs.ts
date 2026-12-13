/**
 * Ratchet dos hubs legados (docs/arquitetura/README.md › Ratchet). Mede o que PASSA pelos hubs, por nome, e não o
 * tamanho em linhas (que premiaria compactar código): cada responsabilidade vira uma entrada estável
 * "<medida> | <hub> | <nome>":
 *
 *  - `canal`   canal RPC registrado em `server/rpc.ts` (`ipcMain.handle('<ns>:<ação>')`) ou chamado em
 *              `src/api/createApi.ts` (`'<ns>:<ação>'`): canal novo vai no contrato e no manifesto do módulo;
 *  - `export`  função/constante/tipo exportado por `server/rpc.ts`, `server/database/queries.ts` ou `src/types/`:
 *              função ou tipo novo vai no módulo dono;
 *  - `tabela`  tabela citada no SQL de `queries.ts`/`rpc.ts` ou criada em `schema.ts`: tabela nova num hub é
 *              responsabilidade de dados nova (vai numa migração do módulo, com dono).
 *
 * Entrada nova = violação (o teste `arquitetura-hubs` falha; o ratchet barra o aumento da baseline). Entrada que
 * sumiu = apague a linha (a baseline só desce). Mover código dentro do hub não muda nada; renomear muda.
 * O catálogo de IA (`hub:catalogoIa`) fica de fora: ele cresce por regra (toda chamada de IA entra nele).
 *
 *   npx tsx scripts/arquitetura/hubs.ts            mostra a contagem por hub e medida
 *   npx tsx scripts/arquitetura/hubs.ts --gravar   regrava a baseline (só para REMOVER entradas mortas)
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'

export const BASELINE_HUBS = 'scripts/arquitetura/baseline-hubs.json'

const ler = (raiz: string, f: string): string => fs.readFileSync(path.join(raiz, f), 'utf8')
const fonte = (f: string, texto: string): ts.SourceFile => ts.createSourceFile(f, texto, ts.ScriptTarget.Latest, true, f.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)

/** Nomes exportados no nível do arquivo (declarações com `export` e `export { … }` locais). */
export function exportados(f: string, texto: string): string[] {
  const out: string[] = []
  for (const n of fonte(f, texto).statements) {
    const exp = ts.canHaveModifiers(n) && ts.getModifiers(n)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
    if (exp && (ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isEnumDeclaration(n)) && n.name) out.push(n.name.text)
    else if (exp && ts.isVariableStatement(n)) {
      for (const d of n.declarationList.declarations) if (ts.isIdentifier(d.name)) out.push(d.name.text)
    } else if (ts.isExportDeclaration(n) && n.exportClause && ts.isNamedExports(n.exportClause)) for (const e of n.exportClause.elements) out.push(e.name.text)
  }
  return out
}

/** Textos literais do arquivo (strings e templates, sem as substituições). */
function literais(f: string, texto: string): string[] {
  const out: string[] = []
  const visitar = (n: ts.Node): void => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) out.push(n.text)
    else if (ts.isTemplateExpression(n)) out.push(n.head.text, ...n.templateSpans.map((s) => s.literal.text))
    ts.forEachChild(n, visitar)
  }
  visitar(fonte(f, texto))
  return out
}

/** Tabelas citadas em SQL (FROM/JOIN/INTO/UPDATE/TABLE), em minúsculas; ignora pseudo-tabelas do SQLite. */
export function tabelasCitadas(textos: string[]): string[] {
  const out = new Set<string>()
  const re = /\b(?:from|join|into|update|table(?:\s+if\s+not\s+exists)?)\s+["`[]?([a-z_][a-z0-9_]*)/gi
  for (const t of textos) {
    if (!/\b(select|insert|update|delete|create|replace)\b/i.test(t)) continue
    for (const m of t.matchAll(re)) {
      const nome = m[1].toLowerCase()
      if (!/^(sqlite_|pragma_)/.test(nome) && !['select', 'set', 'where', 'values', 'json_each', 'of', 'on', 'conflict', 'excluded'].includes(nome)) out.add(nome)
    }
  }
  return [...out]
}

/** Canais `<ns>:<ação>` registrados com `ipcMain.handle` (rpc.ts) ou citados como texto (createApi.ts). */
function canaisRegistrados(f: string, texto: string): string[] {
  const out: string[] = []
  const visitar = (n: ts.Node): void => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression) && n.expression.name.text === 'handle' && n.arguments[0] && ts.isStringLiteralLike(n.arguments[0])) out.push(n.arguments[0].text)
    ts.forEachChild(n, visitar)
  }
  visitar(fonte(f, texto))
  return out
}
const canaisCitados = (f: string, texto: string): string[] => literais(f, texto).filter((s) => /^[a-z][a-zA-Z]*:[a-zA-Z][\w-]*$/.test(s))

const arquivosEm = (raiz: string, dir: string): string[] =>
  fs.existsSync(path.join(raiz, dir)) ? fs.readdirSync(path.join(raiz, dir)).filter((f) => /\.tsx?$/.test(f)).map((f) => `${dir}${f}`).sort() : []

/** Entradas atuais, ordenadas e sem repetição. */
export function medirHubs(raiz: string): string[] {
  const e = new Set<string>()
  const add = (medida: string, hub: string, nomes: string[]): void => nomes.forEach((n) => e.add(`${medida} | ${hub} | ${n}`))
  const rpc = 'server/rpc.ts'
  const queries = 'server/database/queries.ts'
  const api = 'src/api/createApi.ts'
  if (fs.existsSync(path.join(raiz, rpc))) {
    const t = ler(raiz, rpc)
    add('canal', 'rpc', canaisRegistrados(rpc, t))
    add('export', 'rpc', exportados(rpc, t))
    add('tabela', 'rpc', tabelasCitadas(literais(rpc, t)))
  }
  if (fs.existsSync(path.join(raiz, queries))) {
    const t = ler(raiz, queries)
    add('export', 'queries', exportados(queries, t))
    add('tabela', 'queries', tabelasCitadas(literais(queries, t)))
  }
  if (fs.existsSync(path.join(raiz, api))) add('canal', 'api', canaisCitados(api, ler(raiz, api)))
  for (const f of arquivosEm(raiz, 'src/types/')) add('export', 'tipos', exportados(f, ler(raiz, f)))
  for (const f of ['server/database/schema.ts', 'server/database/schemaPlanejamento.ts']) if (fs.existsSync(path.join(raiz, f))) add('tabela', 'schema', tabelasCitadas(literais(f, ler(raiz, f)).filter((s) => /create\s+table/i.test(s))))
  return [...e].sort()
}

if (process.argv[1]?.endsWith('hubs.ts')) {
  const raiz = path.resolve(import.meta.dirname, '../..')
  const atuais = medirHubs(raiz)
  if (process.argv.includes('--gravar')) {
    fs.writeFileSync(path.join(raiz, BASELINE_HUBS), JSON.stringify(atuais, null, 2) + '\n')
    console.log(`${BASELINE_HUBS}: ${atuais.length} entradas`)
  } else {
    const cont = new Map<string, number>()
    for (const k of atuais) {
      const [medida, hub] = k.split(' | ')
      cont.set(`${hub} ${medida}`, (cont.get(`${hub} ${medida}`) ?? 0) + 1)
    }
    for (const [k, n] of [...cont].sort()) console.log(`${k}: ${n}`)
  }
}
