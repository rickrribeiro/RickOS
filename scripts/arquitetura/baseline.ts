/**
 * Baseline arquitetural reproduzível (Fase 3, entrega 3.1). Só lê o repositório (código e histórico git);
 * nunca abre banco nem pasta de dados.
 *
 *   npx tsx scripts/arquitetura/baseline.ts [--dias 60] [--json <arquivo fora do repo>]
 *
 * Mede: arquivos/linhas por módulo e categoria; grafo de imports (valor × tipo × dinâmico); imports entre
 * módulos; ciclos (arquivo e módulo); dependências de infraestrutura (driver, electron, child_process); tabelas
 * citadas por mais de um módulo; hubs mais alterados; co-alteração domínio × hubs; arquivos por commit de
 * feature; trechos duplicados entre arquivos. Tempos de teste/typecheck/build e bundle: ver docs/arquitetura.
 *
 * Três acoplamentos, medidos separadamente: contenção de arquivo (dois módulos editam o mesmo arquivo: churn
 * e co-alteração dos hubs), acoplamento de código (imports) e acoplamento de dados (tabelas). Co-alteração
 * sozinha não prova acoplamento: um hub de registro muda junto com tudo sem que os domínios dependam entre si.
 */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { arquivosDoRepo, ciclos, construirGrafo } from './grafo'
import { moduloDe, MODULOS } from './mapa'

const raiz = path.resolve(import.meta.dirname, '../..')
const arg = (n: string, p: string): string => {
  const i = process.argv.indexOf(n)
  return i > 0 ? (process.argv[i + 1] ?? p) : p
}
const DIAS = Number(arg('--dias', '60'))
const HUBS = [
  'server/database/schema.ts', 'server/database/db.ts', 'server/database/queries.ts', 'server/rpc.ts', 'src/types/index.ts',
  'src/api/createApi.ts', 'src/App.tsx', 'src/navigation.ts', 'shared/prompts/catalogo.ts', 'server/ia/__tests__/guardrails.test.ts',
  'src/i18n/locales/pt-BR/settings.ts', 'src/i18n/locales/pt-BR/common.ts', 'src/i18n/locales/pt-BR/index.ts', 'server/i18n/pt-BR.ts',
  'src/icons/packs/default.ts', 'server/events.ts', 'CLAUDE.md', 'package.json',
]

export function medir(): Record<string, unknown> {
  const arquivos = arquivosDoRepo(raiz)
  const mod = (f: string): string => moduloDe(f)?.id ?? 'desconhecido'
  const cat = (f: string): string => moduloDe(f)?.categoria ?? 'desconhecido'
  const linhas = new Map<string, number>()
  for (const f of arquivos) linhas.set(f, fs.readFileSync(path.join(raiz, f), 'utf8').split('\n').length)

  // tamanho por módulo
  const porModulo: Record<string, { categoria: string; arquivos: number; linhas: number; testes: number }> = {}
  for (const f of arquivos) {
    const m = mod(f)
    porModulo[m] ??= { categoria: cat(f), arquivos: 0, linhas: 0, testes: 0 }
    porModulo[m].arquivos++
    porModulo[m].linhas += linhas.get(f)!
    if (/\.test\.tsx?$/.test(f)) porModulo[m].testes++
  }
  const semDono = arquivos.filter((f) => !moduloDe(f))

  // grafo
  const arestas = construirGrafo(raiz, arquivos)
  const locais = arestas.filter((a) => !a.para.startsWith('pkg:'))
  const entreModulos = new Map<string, { valor: number; tipo: number; dinamico: number }>()
  for (const a of locais) {
    const [m1, m2] = [mod(a.de), mod(a.para)]
    if (m1 === m2) continue
    const k = `${m1} -> ${m2}`
    const e = entreModulos.get(k) ?? { valor: 0, tipo: 0, dinamico: 0 }
    e[a.tipo]++
    entreModulos.set(k, e)
  }
  const categoriaDe = (id: string): string => MODULOS.find((m) => m.id === id)?.categoria ?? 'desconhecido'
  const lista = [...entreModulos].map(([k, v]) => {
    const [de, para] = k.split(' -> ')
    return { de, para, deCat: categoriaDe(de), paraCat: categoriaDe(para), ...v }
  })
  const dominioParaDominio = lista.filter((x) => x.deCat === 'dominio' && x.paraCat === 'dominio')
  const plataformaParaDominio = lista.filter((x) => x.deCat === 'plataforma' && (x.paraCat === 'dominio' || x.paraCat === 'integrador'))
  const grauEntrada = new Map<string, number>()
  for (const a of locais) grauEntrada.set(a.para, (grauEntrada.get(a.para) ?? 0) + 1)

  const ciclosValor = ciclos(arquivos, locais.filter((a) => a.tipo === 'valor'))
  const ciclosTodos = ciclos(arquivos, locais)
  const nosMod = [...new Set(arquivos.map(mod))]
  const ciclosModulo = ciclos(nosMod, locais.filter((a) => a.tipo !== 'tipo').map((a) => ({ de: mod(a.de), para: mod(a.para) })))

  const infra = arestas.filter((a) => a.para.startsWith('pkg:')).map((a) => ({ arquivo: a.de, modulo: mod(a.de), pacote: a.para.slice(4) }))

  // dados: tabelas citadas em SQL por mais de um módulo
  const ddl = ['server/database/schema.ts', 'server/database/schemaPlanejamento.ts', 'server/database/db.ts', ...arquivos.filter((f) => /migra/i.test(f) && f.startsWith('server/'))]
  const tabelas = new Set<string>()
  for (const f of ddl) for (const m of fs.readFileSync(path.join(raiz, f), 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS\s+(\w+)/g)) tabelas.add(m[1])
  const usoTabela = new Map<string, Set<string>>()
  const reSql = /\b(?:FROM|JOIN|INTO|UPDATE|DELETE\s+FROM|TABLE(?:\s+IF\s+NOT\s+EXISTS)?|REFERENCES)\s+["`]?(\w+)/gi
  for (const f of arquivos.filter((x) => x.startsWith('server/') && !x.includes('__tests__'))) {
    const t = fs.readFileSync(path.join(raiz, f), 'utf8')
    for (const m of t.matchAll(reSql)) if (tabelas.has(m[1])) {
      const s = usoTabela.get(m[1]) ?? new Set()
      s.add(mod(f))
      usoTabela.set(m[1], s)
    }
  }
  const tabelasMultiModulo = [...usoTabela].filter(([, s]) => [...s].filter((m) => !m.startsWith('hub:') && !m.startsWith('plataforma:')).length > 1 || (s.size > 1 && ![...s].every((m) => m.startsWith('hub:')))).map(([t, s]) => ({ tabela: t, modulos: [...s].sort() }))

  // histórico
  const log = execFileSync('git', ['log', `--since=${DIAS}.days`, '--no-merges', '--name-only', '--format=@@%H %s'], { cwd: raiz, encoding: 'utf8', maxBuffer: 1 << 28 })
  const commits: { assunto: string; arquivos: string[] }[] = []
  for (const bloco of log.split('@@').filter(Boolean)) {
    const [cab, ...resto] = bloco.split('\n')
    commits.push({ assunto: cab.slice(41), arquivos: resto.filter(Boolean) })
  }
  const churn = new Map<string, number>()
  for (const c of commits) for (const f of c.arquivos) churn.set(f, (churn.get(f) ?? 0) + 1)
  const hubs = HUBS.map((h) => ({ hub: h, commits: churn.get(h) ?? 0, linhas: linhas.get(h) ?? (fs.existsSync(path.join(raiz, h)) ? fs.readFileSync(path.join(raiz, h), 'utf8').split('\n').length : 0), importadoPor: grauEntrada.get(h) ?? 0 }))
  const maisAlterados = [...churn].filter(([f]) => fs.existsSync(path.join(raiz, f))).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([arquivo, n]) => ({ arquivo, commits: n }))
  const hubsDeRegistro = new Set(['server/rpc.ts', 'src/types/index.ts', 'src/api/createApi.ts'])
  const coAlteracao: Record<string, { commits: number; comHubs: number; comAlgumHub: number }> = {}
  for (const c of commits) {
    const doms = new Set(c.arquivos.map((f) => moduloDe(f)).filter((m) => m?.categoria === 'dominio' || m?.categoria === 'integrador').map((m) => m!.id))
    const tocaRegistro = c.arquivos.some((f) => hubsDeRegistro.has(f))
    const tocaHub = c.arquivos.some((f) => HUBS.includes(f))
    for (const d of doms) {
      coAlteracao[d] ??= { commits: 0, comHubs: 0, comAlgumHub: 0 }
      coAlteracao[d].commits++
      if (tocaRegistro) coAlteracao[d].comHubs++
      if (tocaHub) coAlteracao[d].comAlgumHub++
    }
  }
  const feats = commits.filter((c) => /^feat(\(|:)/.test(c.assunto)).map((c) => c.arquivos.length).sort((a, b) => a - b)
  const q = (xs: number[], p: number): number => (xs.length ? xs[Math.min(xs.length - 1, Math.floor(p * xs.length))] : 0)
  const cruzam3 = commits.filter((c) => new Set(c.arquivos.map((f) => moduloDe(f)).filter((m) => m?.categoria === 'dominio').map((m) => m!.id)).size >= 3).length

  // duplicação: janelas de 12 linhas não triviais idênticas em arquivos de módulos diferentes
  const janelas = new Map<string, Set<string>>()
  for (const f of arquivos.filter((x) => !x.includes('__tests__') && !x.startsWith('scripts/') && !x.includes('/locales/'))) {
    const ls = fs.readFileSync(path.join(raiz, f), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l.length > 3 && !/^(\/\/|\*|\/\*|import |export \{|\}|\)|\]|<\/)/.test(l))
    for (let i = 0; i + 12 <= ls.length; i += 4) {
      const h = crypto.createHash('sha1').update(ls.slice(i, i + 12).join('\n')).digest('hex')
      const s = janelas.get(h) ?? new Set()
      s.add(f)
      janelas.set(h, s)
    }
  }
  const pares = new Map<string, number>()
  for (const s of janelas.values()) if (s.size > 1) {
    const fs_ = [...s].sort()
    for (let i = 0; i < fs_.length; i++) for (let j = i + 1; j < fs_.length; j++) pares.set(`${fs_[i]} ↔ ${fs_[j]}`, (pares.get(`${fs_[i]} ↔ ${fs_[j]}`) ?? 0) + 1)
  }
  const duplicacoes = [...pares].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([par, janelas_]) => ({ par, janelas: janelas_ }))

  // canais RPC: quantos estão no hub × registrados por módulo
  const rpcTxt = fs.readFileSync(path.join(raiz, 'server/rpc.ts'), 'utf8')
  const canaisHub = (rpcTxt.match(/ipcMain\.handle\(\s*'/g) ?? []).length
  let canaisModulos = 0
  for (const f of arquivos.filter((x) => /server\/.*\/rpc\.ts$/.test(x))) canaisModulos += (fs.readFileSync(path.join(raiz, f), 'utf8').match(/\bhandle\(\s*'/g) ?? []).length

  const app = fs.readFileSync(path.join(raiz, 'src/App.tsx'), 'utf8')
  return {
    data: new Date().toISOString().slice(0, 10),
    commit: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: raiz, encoding: 'utf8' }).trim(),
    janelaDias: DIAS,
    totais: { arquivos: arquivos.length, linhas: [...linhas.values()].reduce((a, b) => a + b, 0), semDono },
    porModulo: Object.fromEntries(Object.entries(porModulo).sort((a, b) => b[1].linhas - a[1].linhas)),
    grafo: {
      arestas: locais.length,
      porTipo: { valor: locais.filter((a) => a.tipo === 'valor').length, tipo: locais.filter((a) => a.tipo === 'tipo').length, dinamico: locais.filter((a) => a.tipo === 'dinamico').length },
      arestasEntreModulos: lista.length,
      dominioParaDominio,
      plataformaParaDominio,
      maisImportados: [...grauEntrada].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([arquivo, n]) => ({ arquivo, n })),
    },
    ciclos: { arquivosSoValor: ciclosValor, arquivosComTipos: ciclosTodos.length, modulos: ciclosModulo },
    infra,
    dados: { tabelas: tabelas.size, tabelasMultiModulo },
    contencao: { commits: commits.length, hubs, maisAlterados, coAlteracao, commitsQueCruzam3Dominios: cruzam3, arquivosPorFeat: { n: feats.length, mediana: q(feats, 0.5), p90: q(feats, 0.9) } },
    duplicacoes,
    rpc: { canaisNoHub: canaisHub, canaisEmModulos: canaisModulos },
    front: { paginasImportadasEstaticamente: (app.match(/^import \w+Page from/gm) ?? []).length + (app.match(/^import \{[^}]*Page[^}]*\} from/gm) ?? []).length, lazy: (app.match(/lazy\(/g) ?? []).length },
  }
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('baseline.ts')) {
  const r = medir()
  const saida = arg('--json', '')
  if (saida) fs.writeFileSync(saida, JSON.stringify(r, null, 2))
  else console.log(JSON.stringify(r, null, 2))
}
