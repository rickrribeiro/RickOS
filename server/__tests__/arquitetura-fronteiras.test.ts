import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { arquivosDoRepo, construirGrafo } from '../../scripts/arquitetura/grafo'
import { avaliar, chave, cobertaPelaBaseline, type Regra } from '../../scripts/arquitetura/regras'

/**
 * GUARDRAIL das fronteiras entre módulos (Fase 3, entrega 3.3; regras em docs/arquitetura/README.md). Violação
 * nova quebra este teste. O legado está em scripts/arquitetura/baseline-violacoes.json, que só diminui: corrigiu
 * uma violação, apague a linha (o teste avisa); nunca acrescente (o ratchet de `npm run verificar` e da CI barra).
 */
const ROOT = path.resolve(__dirname, '../..')
const BASELINE = path.join(ROOT, 'scripts/arquitetura/baseline-violacoes.json')

describe('arquitetura · fronteiras entre módulos', () => {
  const arquivos = arquivosDoRepo(ROOT)
  const violacoes = avaliar(arquivos, construirGrafo(ROOT, arquivos))
  const baseline = new Set<string>(JSON.parse(fs.readFileSync(BASELINE, 'utf8')))

  it('nenhuma violação nova (fora da baseline do legado)', () => {
    const novas = violacoes.filter((v) => !cobertaPelaBaseline(chave(v), baseline)).map((v) => `${chave(v)}${v.linha ? ` (linha ${v.linha})` : ''}`)
    assert.deepEqual(novas, [], `violações novas; ver docs/arquitetura/README.md:\n  ${novas.join('\n  ')}`)
  })

  it('a baseline não tem entrada morta (corrigiu? apague a linha: o ratchet só desce)', () => {
    const atuais = new Set(violacoes.map(chave))
    const mortas = [...baseline].filter((k) => !atuais.has(k))
    assert.deepEqual(mortas, [], `remova de baseline-violacoes.json:\n  ${mortas.join('\n  ')}`)
  })

  it('a baseline está ordenada e sem duplicatas (uma linha por violação, diffs pequenos)', () => {
    const lista: string[] = JSON.parse(fs.readFileSync(BASELINE, 'utf8'))
    assert.deepEqual(lista, [...new Set(lista)].sort())
  })
})

describe('arquitetura · violações plantadas são bloqueadas', () => {
  // repositório sintético com os mesmos caminhos do mapa: cada arquivo planta UMA violação
  const plantar = (arquivos: Record<string, string>): Regra[] => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-arq-'))
    try {
      for (const [f, src] of Object.entries(arquivos)) {
        fs.mkdirSync(path.join(dir, path.dirname(f)), { recursive: true })
        fs.writeFileSync(path.join(dir, f), src)
      }
      const lista = Object.keys(arquivos).filter((f) => /\.tsx?$/.test(f)).sort()
      return avaliar(lista, construirGrafo(dir, lista)).map((v) => v.regra)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
  const casos: [string, Record<string, string>, Regra | null][] = [
    ['domínio importa interno de outro domínio', { 'server/links/x.ts': "import { a } from '../estudos/repo'\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, 'interno-de-outro-dominio'],
    ['domínio importa a API pública de outro domínio (permitido)', { 'server/links/x.ts': "import { a } from '../estudos/publico'\n", 'server/estudos/publico.ts': 'export const a = 1\n' }, null],
    ['domínio importa shared/ de outro domínio (permitido)', { 'server/links/x.ts': "import { a } from '../../shared/estudos'\n", 'shared/estudos.ts': 'export const a = 1\n' }, null],
    ['front de um domínio importa componente interno de outro', { 'src/modules/links/A.tsx': "import B from '@/modules/estudos/components/B'\n", 'src/modules/estudos/components/B.tsx': 'export default 1\n' }, 'interno-de-outro-dominio'],
    ['infraestrutura importa domínio', { 'server/database/x.ts': "import { a } from '../links/publico'\n", 'server/links/publico.ts': 'export const a = 1\n' }, 'plataforma-para-dominio'],
    ['domínio importa o shell', { 'src/modules/links/A.tsx': "import { NAV } from '@/navigation'\n", 'src/navigation.ts': 'export const NAV = 1\n' }, 'dominio-para-shell-ou-integrador'],
    ['domínio importa hub legado', { 'server/links/x.ts': "import { a } from '../database/queries'\n", 'server/database/queries.ts': 'export const a = 1\n' }, 'dominio-para-hub'],
    ['front importa servidor', { 'src/modules/links/A.tsx': "import { a } from '../../../server/links/publico'\n", 'server/links/publico.ts': 'export const a = 1\n' }, 'front-para-servidor'],
    ['electron fora do shell', { 'server/links/x.ts': "import { app } from 'electron'\n" }, 'electron-fora-do-shell'],
    ['ciclo de imports de valor entre arquivos', { 'server/links/a.ts': "import { b } from './b'\nexport const a = b\n", 'server/links/b.ts': "import { a } from './a'\nexport const b = a\n" }, 'ciclo-de-arquivos'],
    ['ciclo só de tipos (permitido)', { 'server/links/a.ts': "import type { B } from './b'\nexport type A = B\n", 'server/links/b.ts': "import type { A } from './a'\nexport type B = A\n" }, null],
    ['ciclo entre módulos (via APIs públicas)', { 'server/links/publico.ts': "import { b } from '../estudos/publico'\nexport const a = b\n", 'server/estudos/publico.ts': "import { a } from '../links/publico'\nexport const b = a\n" }, 'ciclo-de-modulos'],
    ['arquivo sem dono no mapa', { 'server/novoDominioSemMapa.ts': 'export const a = 1\n' }, 'sem-dono'],
    // resolução real (compilador): aliases do tsconfig, reexports, tipos, require, não resolvidos, dinâmicos
    [
      'alias declarado no tsconfig (paths) resolve como no tsc',
      {
        'tsconfig.web.json': JSON.stringify({ compilerOptions: { module: 'ESNext', moduleResolution: 'bundler', baseUrl: '.', paths: { '#app/*': ['src/*'] } } }),
        'src/modules/links/A.tsx': "import B from '#app/modules/estudos/components/B'\n",
        'src/modules/estudos/components/B.tsx': 'export default 1\n'
      },
      'interno-de-outro-dominio'
    ],
    ['import com extensão .js resolve para o .ts', { 'server/links/x.ts': "import { a } from '../estudos/repo.js'\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, 'interno-de-outro-dominio'],
    ['barril que reexporta interno de outro domínio é violação no barril', { 'server/links/indice.ts': "export * from '../estudos/repo'\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, 'interno-de-outro-dominio'],
    ['import type não contorna fronteira', { 'server/links/x.ts': "import type { A } from '../estudos/repo'\nexport type B = A\n", 'server/estudos/repo.ts': 'export type A = 1\n' }, 'interno-de-outro-dominio'],
    ['export type … from não contorna fronteira', { 'server/links/x.ts': "export type { A } from '../estudos/repo'\n", 'server/estudos/repo.ts': 'export type A = 1\n' }, 'interno-de-outro-dominio'],
    ['tipo via import("…") não contorna fronteira', { 'server/links/x.ts': "export type B = import('../estudos/repo').A\n", 'server/estudos/repo.ts': 'export type A = 1\n' }, 'interno-de-outro-dominio'],
    ['import = require(…) conta', { 'server/links/x.ts': "import r = require('../estudos/repo')\nexport const b = r\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, 'interno-de-outro-dominio'],
    ['import() dinâmico literal não contorna fronteira', { 'server/links/x.ts': "export const c = () => import('../estudos/repo')\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, 'interno-de-outro-dominio'],
    ['require() literal não contorna fronteira', { 'server/links/x.ts': "export const c = () => require('../estudos/repo')\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, 'interno-de-outro-dominio'],
    ['import local que o compilador não resolve', { 'server/links/x.ts': "import { a } from './naoExiste'\nexport const b = a\n" }, 'import-nao-resolvido'],
    ['css local inexistente', { 'src/modules/links/A.tsx': "import './nao-existe.css'\n" }, 'import-nao-resolvido'],
    ['css local existente (permitido)', { 'src/modules/links/A.tsx': "import './a.css'\n", 'src/modules/links/a.css': '' }, null],
    ['import() com alvo não literal fora de teste', { 'server/links/x.ts': "const m = './y'\nexport const c = () => import(m)\n" }, 'import-indeterminado'],
    ['require() com alvo não literal num script', { 'scripts/x.ts': "const m = './y'\nexport const c = () => require(m)\n" }, 'import-indeterminado'],
    ['import() não literal em teste (permitido: limitação documentada)', { 'server/links/__tests__/x.test.ts': "const m = './y'\nexport const c = () => import(m)\n" }, null],
    ['teste pode importar qualquer coisa', { 'server/links/__tests__/x.test.ts': "import { a } from '../../estudos/repo'\n", 'server/estudos/repo.ts': 'export const a = 1\n' }, null],
  ]
  for (const [nome, arquivos, esperado] of casos) {
    it(nome, () => {
      const regras = plantar(arquivos)
      if (esperado) assert.ok(regras.includes(esperado), `esperava ${esperado}, veio ${JSON.stringify(regras)}`)
      else assert.deepEqual(regras, [])
    })
  }
})

describe('arquitetura · exceção única da raiz de composição (ADR-A05)', () => {
  const arquivos = ['server/database/migracoesDeModulos.ts', 'server/database/sql.ts', 'server/modulos.ts']
  const aresta = (de: string, tipo: 'valor' | 'dinamico') => ({ de, para: 'server/modulos.ts', tipo, linha: 1, especificador: '../modulos' })
  const regras = (a: ReturnType<typeof aresta>) => avaliar(arquivos, [a]).map((v) => v.regra)
  it('o executor de migrações pode carregar server/modulos.ts por import dinâmico', () => {
    assert.deepEqual(regras(aresta('server/database/migracoesDeModulos.ts', 'dinamico')), [])
  })
  it('import estático, ou de outro arquivo da plataforma, continua violação', () => {
    assert.deepEqual(regras(aresta('server/database/migracoesDeModulos.ts', 'valor')), ['plataforma-para-dominio'])
    assert.deepEqual(regras(aresta('server/database/sql.ts', 'dinamico')), ['plataforma-para-dominio'])
  })
})

describe('arquitetura · ciclo que encolhe não é violação nova', () => {
  const base = ['ciclo-de-modulos | a, b, c, d -> -', 'interno-de-outro-dominio | x.ts -> y.ts']
  it('subconjunto estrito de um ciclo da baseline (mesma regra) está coberto', () => {
    assert.ok(cobertaPelaBaseline('ciclo-de-modulos | b, c, d -> -', base))
    assert.ok(cobertaPelaBaseline('ciclo-de-modulos | a, b, c, d -> -', base))
  })
  it('ciclo com membro novo, de outra regra ou violação comum fora da baseline continua nova', () => {
    assert.ok(!cobertaPelaBaseline('ciclo-de-modulos | b, c, e -> -', base))
    assert.ok(!cobertaPelaBaseline('ciclo-de-arquivos | b, c -> -', base))
    assert.ok(!cobertaPelaBaseline('interno-de-outro-dominio | x.ts -> z.ts', base))
  })
})
