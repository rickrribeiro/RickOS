/**
 * Demonstração de um módulo no formato novo (Fase 3, entrega 3.11; docs/arquitetura/modulo-de-referencia.md):
 * aplica três mudanças REAIS ao módulo (Entretenimento, padrão, ou Hábitos e Metas) numa cópia `git archive`
 * temporária — um canal novo, uma página nova e uma migração nova — e, para cada uma, roda os dois typechecks e os testes afetados e lista os arquivos tocados.
 * Falha se algum arquivo fora do módulo for tocado (só contam como do módulo os caminhos dele no mapa e os arquivos
 * de tradução que o manifesto declara) ou se um teste falhar.
 *
 *   npm run arquitetura:demonstracao [-- --modulo entretenimento|habitos] [--rev <commit>]
 *
 * Lenta (≈ 3 min: três cópias, typecheck completo em cada); por isso fica fora do `npm test`. Nada é gravado no
 * repositório: o `git init` da cópia só existe para o `git ls-files` do analisador e é apagado no fim.
 */
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { traducoesDoModulo } from './escopo'
import { moduloDe } from './mapa'

const ROOT = path.resolve(__dirname, '../..')
const MODULO = process.argv.includes('--modulo') ? process.argv[process.argv.indexOf('--modulo') + 1] : 'entretenimento'
const rev = process.argv.includes('--rev') ? process.argv[process.argv.indexOf('--rev') + 1] : 'HEAD'

const sh = (cmd: string, cwd: string): string => execSync(cmd, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })

function editar(dir: string, arq: string, antes: string, depois: string): void {
  const f = path.join(dir, arq)
  const s = fs.readFileSync(f, 'utf8')
  if (s.split(antes).length !== 2) throw new Error(`${arq}: trecho esperado não encontrado exatamente uma vez (o módulo mudou? atualize a demonstração)`)
  fs.writeFileSync(f, s.replace(antes, depois))
}

const novo = (dir: string, arq: string, conteudo: string): void => {
  fs.mkdirSync(path.dirname(path.join(dir, arq)), { recursive: true })
  fs.writeFileSync(path.join(dir, arq), conteudo)
}

interface Mudanca {
  nome: string
  aplicar(dir: string): void
  testes: string[]
}

const POR_MODULO: Record<string, Mudanca[]> = {}
POR_MODULO.entretenimento = [
  {
    nome: 'canal novo (ent:contar)',
    aplicar: (d) => {
      editar(d, 'shared/entretenimentoContrato.ts', '  obter: canal(', "  contar: canal({ tipo: 'consulta', args: [], retorno: retorno<number>(), agente: leitura, descricao: 'Número de obras.' }),\n  obter: canal(")
      editar(d, 'server/entretenimento/rpc.ts', '    listar: () => repo.listarObras(),\n', '    listar: () => repo.listarObras(),\n    contar: async () => (await repo.listarObras()).length,\n')
    },
    testes: ['server/entretenimento/__tests__/*.test.ts', 'server/__tests__/arquitetura-*.test.ts']
  },
  {
    nome: 'página nova (entretenimento-resumo)',
    aplicar: (d) => {
      novo(d, 'src/modules/entretenimento/pages/ResumoPage.tsx', "import { t } from '../../../i18n'\n\nexport function ResumoPage() {\n  return <div className=\"page\">{t('ent.resumo.titulo')}</div>\n}\n")
      for (const [idioma, texto] of [['pt-BR', 'Resumo'], ['en', 'Summary'], ['es', 'Resumen']])
        editar(d, `src/i18n/locales/${idioma}/entretenimento.ts`, 'export const entretenimento = {\n', `export const entretenimento = {\n  'ent.resumo.titulo': '${texto}',\n`)
      editar(d, 'src/modules/entretenimento/manifesto.ts', '  paginas: [', "  paginas: [{ id: 'entretenimento-resumo', carregar: () => import('./pages/ResumoPage').then((m) => m.ResumoPage) }, ")
      editar(d, 'src/modules/entretenimento/manifesto.ts', '  navegacao: [', "  navegacao: [{ grupo: 'Pessoal', pagina: 'entretenimento-resumo', labelKey: 'ent.resumo.titulo', icon: 'entertainment', depoisDe: 'entretenimento' }, ")
    },
    testes: ['server/__tests__/arquitetura-*.test.ts']
  },
  {
    nome: 'migração nova (índice)',
    aplicar: (d) =>
      editar(
        d,
        'server/entretenimento/manifesto.ts',
        '  migracoes: []\n',
        "  migracoes: [{ id: '0001-indice-eventos-por-ciclo', descricao: 'índice de eventos por ciclo', sql: ['CREATE INDEX IF NOT EXISTS idx_ent_events_cycle ON ent_events(cycleId)'] }]\n"
      ),
    testes: ['server/entretenimento/__tests__/*.test.ts', 'server/__tests__/migracoes-*.test.ts', 'server/__tests__/compatibilidade-schema.test.ts', 'server/__tests__/arquitetura-*.test.ts']
  }
]

POR_MODULO.habitos = [
  {
    nome: 'canal novo (habits:contar)',
    aplicar: (d) => {
      editar(d, 'shared/habitosContrato.ts', '  getAll: canal(', "  contar: canal({ tipo: 'consulta', args: [], retorno: retorno<number>(), agente: leitura, descricao: 'Número de hábitos.' }),\n  getAll: canal(")
      editar(d, 'server/habitos/rpc.ts', '    getAll: () => repo.getHabits(),\n', '    getAll: () => repo.getHabits(),\n    contar: async () => (await repo.getHabits()).length,\n')
    },
    testes: ['server/habitos/__tests__/*.test.ts', 'server/__tests__/arquitetura-*.test.ts']
  },
  {
    nome: 'página nova (habits-resumo)',
    aplicar: (d) => {
      novo(d, 'src/modules/habits/pages/ResumoPage.tsx', "import { t } from '../../../i18n'\n\nexport function ResumoPage() {\n  return <div className=\"page\">{t('habits.resumo.titulo')}</div>\n}\n")
      for (const [idioma, texto] of [['pt-BR', 'Resumo'], ['en', 'Summary'], ['es', 'Resumen']])
        editar(d, `src/i18n/locales/${idioma}/habits.ts`, 'export const habits = {\n', `export const habits = {\n  'habits.resumo.titulo': '${texto}',\n`)
      editar(d, 'src/modules/habits/manifesto.ts', '  paginas: [', "  paginas: [{ id: 'habits-resumo', carregar: () => import('./pages/ResumoPage').then((m) => m.ResumoPage) }, ")
      editar(d, 'src/modules/habits/manifesto.ts', '  navegacao: [', "  navegacao: [{ grupo: 'Organização', pagina: 'habits-resumo', labelKey: 'habits.resumo.titulo', icon: 'habits', depoisDe: 'habits' }, ")
    },
    testes: ['server/__tests__/arquitetura-*.test.ts']
  },
  {
    nome: 'migração nova (índice)',
    aplicar: (d) =>
      editar(d, 'server/habitos/manifesto.ts', '  migracoes: []\n', "  migracoes: [{ id: '0001-indice-metas-por-mes', descricao: 'índice de metas por mês', sql: ['CREATE INDEX IF NOT EXISTS idx_goals_month ON goals(month)'] }]\n"),
    testes: ['server/habitos/__tests__/*.test.ts', 'server/__tests__/migracoes-*.test.ts', 'server/__tests__/compatibilidade-schema.test.ts', 'server/__tests__/arquitetura-*.test.ts']
  }
]

const MUDANCAS = POR_MODULO[MODULO]
if (!MUDANCAS) throw new Error(`sem demonstração para o módulo ${MODULO} (há: ${Object.keys(POR_MODULO).join(', ')})`)

/** Do módulo: caminhos dele no mapa + arquivos de tradução que o manifesto do front declara. */
const TRADUCOES = traducoesDoModulo(ROOT, MODULO)
const doModulo = (f: string): boolean => moduloDe(f)?.id === MODULO || TRADUCOES.some((a) => new RegExp(`^(src|server)/i18n/locales/[^/]+/${a}\\.ts$`).test(f))

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-demonstracao-'))
let falhou = false
try {
  for (const m of MUDANCAS) {
    const d = path.join(base, String(MUDANCAS.indexOf(m)))
    fs.mkdirSync(d)
    sh(`git -C "${ROOT}" archive ${rev} | tar -x -C "${d}"`, base)
    fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(d, 'node_modules'))
    sh('git init -q && git add -A && git -c user.name=demonstracao -c user.email=demonstracao@example.invalid commit -qm base', d)
    m.aplicar(d)
    sh('git add -A', d)
    const tocados = sh('git diff --cached --name-only', d).trim().split('\n').filter(Boolean)
    const fora = tocados.filter((f) => !doModulo(f))
    let tipos = 'ok'
    try {
      sh('npx tsc -p tsconfig.node.json --noEmit && npx tsc -p tsconfig.web.json --noEmit', d)
    } catch (e) {
      tipos = `FALHOU\n${String((e as { stdout?: string }).stdout ?? e).slice(0, 2000)}`
    }
    const arquivos = m.testes.flatMap((g) => sh(`ls ${g}`, d).trim().split('\n')).join(' ')
    let testes: string
    try {
      testes = sh(`npx tsx --test --import ./server/__tests__/isolamento.ts ${arquivos}`, d)
    } catch (e) {
      testes = String((e as { stdout?: string }).stdout ?? e)
    }
    const passou = /^ℹ fail 0$/m.test(testes)
    const resumo = testes.split('\n').filter((l) => /^ℹ (pass|fail) /.test(l)).join(', ')
    console.log(`\n${m.nome}\n  arquivos tocados (${tocados.length}): ${tocados.join(', ')}\n  fora do módulo: ${fora.length ? fora.join(', ') : 'nenhum'}\n  typecheck: ${tipos}\n  testes: ${resumo}`)
    if (!passou) console.log(testes.split('\n').filter((l) => l.startsWith('✖')).slice(0, 10).join('\n'))
    if (fora.length || tipos !== 'ok' || !passou) falhou = true
  }
} finally {
  fs.rmSync(base, { recursive: true, force: true })
}
console.log(falhou ? '\nFALHOU: alguma mudança saiu do módulo, não tipou ou quebrou teste' : '\nok: canal, página e migração novos só tocam arquivos do módulo')
process.exit(falhou ? 1 : 0)
