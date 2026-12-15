/**
 * Acoplamento de dados (Fase 3, entrega 3.6): quem lê e quem escreve cada tabela, por função, lendo o SQL literal
 * do código com o parser do TypeScript. Usa `propriedade.ts` (dono de cada tabela).
 *
 *   npx tsx scripts/arquitetura/dados.ts [--json <arquivo>]
 *
 * Detecta só SQL em literal (string/template) dentro de `server/`. Nome de tabela num `${x}` do template é resolvido
 * quando `x` é uma lista constante de textos do mesmo arquivo (`const L = ['a', ...OUTRA] as const`) ou a variável de um
 * `for (const x of L)` sobre ela (ex.: `PROJECT_REF_TABLES` em absorbProject): a instrução conta para cada tabela
 * da lista. Outras formas dinâmicas (concatenação, parâmetro de função) continuam invisíveis.
 */
import fs from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { arquivosDoRepo } from './grafo'
import { moduloDe } from './mapa'
import { TABELAS } from './propriedade'

const raiz = path.resolve(import.meta.dirname, '../..')
const RE_ESCRITA = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`]?(\w+)/gi
const RE_LEITURA = /\b(?:FROM|JOIN)\s+["`]?(\w+)/gi

export interface UsoDeFuncao {
  arquivo: string
  funcao: string
  linha: number
  modulo: string
  escreve: string[]
  le: string[]
  /** tabelas escritas dentro de um callback de tx() */
  escreveEmTx: string[]
}

export function usos(arquivos = arquivosDoRepo(raiz).filter((f) => f.startsWith('server/') && !/__tests__|\.test\.|\/locales\//.test(f))): UsoDeFuncao[] {
  const out: UsoDeFuncao[] = []
  for (const rel of arquivos) {
    const src = ts.createSourceFile(rel, fs.readFileSync(path.join(raiz, rel), 'utf8'), ts.ScriptTarget.Latest, true)
    const mod = moduloDe(rel)?.id ?? 'desconhecido'
    const porFuncao = new Map<ts.Node, UsoDeFuncao>()
    const dona = (n: ts.Node): { f: ts.Node | null; emTx: boolean } => {
      let f: ts.Node | null = null
      let emTx = false
      for (let p = n.parent; p; p = p.parent) {
        if (ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p) || ts.isArrowFunction(p) || ts.isFunctionExpression(p)) {
          if (p.parent && ts.isCallExpression(p.parent) && /(^|\.)tx$/.test(p.parent.expression.getText(src))) emTx = true
          if (ts.isFunctionDeclaration(p) || ts.isMethodDeclaration(p) || (p.parent && ts.isVariableDeclaration(p.parent) && p.parent.parent?.parent && ts.isVariableStatement(p.parent.parent.parent) && p.parent.parent.parent.parent === src)) f = p
        }
      }
      return { f, emTx }
    }
    const nome = (f: ts.Node | null): string => {
      if (!f) return '(módulo)'
      if ((ts.isFunctionDeclaration(f) || ts.isMethodDeclaration(f)) && f.name) return f.name.getText(src)
      if (f.parent && ts.isVariableDeclaration(f.parent)) return f.parent.name.getText(src)
      return '(anônima)'
    }
    // listas constantes de textos declaradas no arquivo: const L = ['a', 'b'] (com ou sem `as const`)
    const listas = new Map<string, string[]>()
    const coletarListas = (n: ts.Node): void => {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer && ts.getCombinedNodeFlags(n.parent) & ts.NodeFlags.Const) {
        let ini: ts.Expression = n.initializer
        while (ts.isAsExpression(ini) || ts.isParenthesizedExpression(ini) || ts.isSatisfiesExpression(ini)) ini = ini.expression
        if (ts.isArrayLiteralExpression(ini) && ini.elements.length) {
          // textos literais e `...OUTRA` (lista declarada antes no arquivo)
          const vals = ini.elements.map((e) => (ts.isStringLiteral(e) ? [e.text] : ts.isSpreadElement(e) && ts.isIdentifier(e.expression) ? listas.get(e.expression.text) : undefined))
          if (vals.every((x) => x)) listas.set(n.name.text, vals.flat() as string[])
        }
      }
      ts.forEachChild(n, coletarListas)
    }
    coletarListas(src)
    /** Valores possíveis de `${nome}` no ponto `n`: a lista, ou a lista do `for (const nome of LISTA)` que envolve `n`. */
    const valoresDe = (nome: string, n: ts.Node): string[] | null => {
      for (let p = n.parent; p; p = p.parent) {
        if (ts.isForOfStatement(p) && ts.isVariableDeclarationList(p.initializer) && p.initializer.declarations.some((d) => ts.isIdentifier(d.name) && d.name.text === nome)) {
          return ts.isIdentifier(p.expression) ? (listas.get(p.expression.text) ?? null) : null
        }
      }
      return listas.get(nome) ?? null
    }
    /** Texto do template com cada `${x}` resolvível trocado pelos valores possíveis (uma variante por valor). */
    const variantes = (n: ts.TemplateExpression): string[] => {
      let out = [n.getText(src)]
      for (const sp of n.templateSpans) {
        if (!ts.isIdentifier(sp.expression)) continue
        const vals = valoresDe(sp.expression.text, n)
        if (!vals) continue
        const marca = '${' + sp.expression.text + '}'
        out = out.flatMap((t) => vals.map((v) => t.split(marca).join(v)))
      }
      return out
    }
    const visitar = (n: ts.Node): void => {
      if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateExpression(n)) {
        const txt = ts.isTemplateExpression(n) ? variantes(n).join('\n') : n.text
        const esc = [...txt.matchAll(RE_ESCRITA)].map((m) => m[1]).filter((t) => t in TABELAS)
        const lei = [...txt.matchAll(RE_LEITURA)].map((m) => m[1]).filter((t) => t in TABELAS)
        if (esc.length || lei.length) {
          const { f, emTx } = dona(n)
          const u = porFuncao.get(f ?? src) ?? { arquivo: rel, funcao: nome(f), linha: src.getLineAndCharacterOfPosition((f ?? n).getStart(src)).line + 1, modulo: mod, escreve: [], le: [], escreveEmTx: [] }
          u.escreve.push(...esc)
          u.le.push(...lei)
          if (emTx) u.escreveEmTx.push(...esc)
          porFuncao.set(f ?? src, u)
        }
      }
      ts.forEachChild(n, visitar)
    }
    visitar(src)
    for (const u of porFuncao.values()) out.push({ ...u, escreve: [...new Set(u.escreve)].sort(), le: [...new Set(u.le)].sort(), escreveEmTx: [...new Set(u.escreveEmTx)].sort() })
  }
  return out
}

const dono = (t: string): string => TABELAS[t]?.dono ?? '?'
/** módulo que escreve pode escrever na tabela? (o dono; hubs e plataforma:banco são legado/infra) */
export function escritaAlheia(u: UsoDeFuncao): string[] {
  const m = moduloDe(u.arquivo)
  if (!m || m.categoria === 'hub' || m.id === 'plataforma:banco') return []
  return u.escreve.filter((t) => dono(t) !== u.modulo)
}

/**
 * Funções que escrevem em tabelas de mais de um dono, e se todas essas escritas estão dentro de um tx().
 * `server/database/db.ts` (schema, migrações, seeds) fica de fora: roda inteiro na transação de abertura
 * (`BEGIN IMMEDIATE` … `COMMIT` em abrirNativoComTrava), que o analisador não enxerga por não ser `tx()`.
 */
export function multiDominio(us: UsoDeFuncao[]): { arquivo: string; funcao: string; linha: number; donos: string[]; tabelas: string[]; emUmTx: boolean }[] {
  return us
    .filter((u) => u.arquivo !== 'server/database/db.ts' && new Set(u.escreve.map(dono)).size > 1)
    .map((u) => ({ arquivo: u.arquivo, funcao: u.funcao, linha: u.linha, donos: [...new Set(u.escreve.map(dono))].sort(), tabelas: u.escreve, emUmTx: u.escreve.every((t) => u.escreveEmTx.includes(t)) }))
}

/** Chaves estrangeiras entre tabelas de donos diferentes (schema.ts e companhia). */
export function fksEntreDominios(): { tabela: string; referencia: string; de: string; para: string; acao: string }[] {
  const out: { tabela: string; referencia: string; de: string; para: string; acao: string }[] = []
  const fontes = ['server/database/schema.ts', 'server/database/schemaPlanejamento.ts', 'server/database/db.ts', 'server/links/migracao.ts']
  for (const f of fontes) {
    const txt = fs.readFileSync(path.join(raiz, f), 'utf8')
    for (const m of txt.matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)\s*\(([\s\S]*?)\n\s*\)\s*;?/g)) {
      for (const r of m[2].matchAll(/REFERENCES\s+(\w+)(?:\s*\([^)]*\))?([^,\n]*)/g)) {
        const [t, alvo] = [m[1], r[1]]
        if (dono(t) !== dono(alvo) && t in TABELAS && alvo in TABELAS) out.push({ tabela: t, referencia: alvo, de: dono(t), para: dono(alvo), acao: (r[2].match(/ON DELETE (CASCADE|SET NULL|RESTRICT|NO ACTION)/i)?.[1] ?? 'sem ação (NO ACTION)').toUpperCase() })
      }
    }
    for (const m of txt.matchAll(/ALTER TABLE\s+(\w+)\s+ADD COLUMN\s+\w+[^;'`]*REFERENCES\s+(\w+)([^;'`]*)/g)) {
      if (dono(m[1]) !== dono(m[2]) && m[1] in TABELAS && m[2] in TABELAS) out.push({ tabela: m[1], referencia: m[2], de: dono(m[1]), para: dono(m[2]), acao: (m[3].match(/ON DELETE (CASCADE|SET NULL)/i)?.[1] ?? 'NO ACTION').toUpperCase() })
    }
  }
  const vistos = new Set<string>()
  return out.filter((x) => !vistos.has(`${x.tabela}>${x.referencia}`) && vistos.add(`${x.tabela}>${x.referencia}`))
}

/** Violações de propriedade de dados, como chaves estáveis para a baseline (`baseline-dados.json`). */
export function violacoesDeDados(us = usos()): string[] {
  const out = new Set<string>()
  for (const u of us) for (const t of escritaAlheia(u)) out.add(`escrita-em-tabela-alheia | ${u.arquivo}#${u.funcao} -> ${t} (${dono(t)})`)
  for (const m of multiDominio(us)) if (!m.emUmTx) out.add(`multidominio-fora-de-tx | ${m.arquivo}#${m.funcao} -> ${m.donos.join('+')}`)
  return [...out].sort()
}

if (process.argv[1]?.endsWith('dados.ts')) {
  const us = usos()
  const r = {
    escritaAlheia: us.flatMap((u) => escritaAlheia(u).map((t) => ({ arquivo: u.arquivo, funcao: u.funcao, linha: u.linha, modulo: u.modulo, tabela: t, dono: dono(t) }))),
    leituraAlheia: us.flatMap((u) => (moduloDe(u.arquivo)?.categoria === 'hub' ? [] : u.le.filter((t) => dono(t) !== u.modulo && !dono(t).startsWith('plataforma')).map((t) => ({ arquivo: u.arquivo, funcao: u.funcao, modulo: u.modulo, tabela: t, dono: dono(t) })))),
    multiDominio: multiDominio(us),
    fks: fksEntreDominios(),
  }
  const i = process.argv.indexOf('--json')
  if (i > 0) fs.writeFileSync(process.argv[i + 1], JSON.stringify(r, null, 2))
  else console.log(JSON.stringify(r, null, 2))
}
