/**
 * Verificação direcionada (Fase 3). Um comando, três escopos:
 *
 *   npm run verificar                 mudanças do commit em preparação (staged; sem nada staged, a árvore de trabalho)
 *   npm run verificar -- --dominio <id>   tudo o que um módulo do mapa possui (testes dele + quem depende dele)
 *   npm run verificar -- --arquivos a b   só esses arquivos
 *
 * Sempre: typecheck dos dois projetos + testes de arquitetura/guardrails + ratchet das baselines (só diminuem) + a camada
 * rápida inteira (scripts/testes/camadas.ts). Junto com ela, os testes relacionados: os
 * arquivos de teste que importam (direta ou transitivamente) algum arquivo alterado, mais os próprios testes
 * alterados. Não substitui a suíte completa (`npm test`), que segue como validação final.
 *
 * `--motor sqljs` roda os relacionados também no sql.js. `--sem-typecheck` pula o tsc (uso interno).
 * `--escopo <modulo> [--autorizar <caminho>]...` falha antes de tudo se a mudança sair do módulo (scripts/arquitetura/escopo.ts).
 */
import { execFileSync, spawnSync } from 'node:child_process'
import path from 'node:path'
import { arquivosDoRepo, construirGrafo } from './arquitetura/grafo'
import { foraDoEscopo, traducoesDoModulo } from './arquitetura/escopo'
import { moduloDe, moduloPorId } from './arquitetura/mapa'
import { CAMADA_LENTA, camadaRapida } from './testes/camadas'

const raiz = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const tem = (f: string): boolean => args.includes(f)
const valor = (f: string): string | undefined => (args.indexOf(f) >= 0 ? args[args.indexOf(f) + 1] : undefined)

export const TESTES_DE_ARQUITETURA = [
  'server/__tests__/arquitetura-banco.test.ts',
  'server/__tests__/autocommit.test.ts',
  'server/__tests__/arquitetura-fronteiras.test.ts',
  'server/__tests__/arquitetura-dados.test.ts',
  'server/__tests__/arquitetura-contratos.test.ts',
  'server/__tests__/arquitetura-manifestos.test.ts',
  'server/__tests__/arquitetura-escopo.test.ts',
  'server/__tests__/arquitetura-hubs.test.ts',
  'server/__tests__/migracoes-lista.test.ts',
  'server/ia/__tests__/guardrails.test.ts',
]
/** Acima disto, os testes relacionados rodam com vaga de tarefa pesada. */
const LIMITE_LEVE = 15
const ehTeste = (f: string): boolean => /\.test\.tsx?$/.test(f) && f.startsWith('server/')

function alterados(): string[] {
  const git = (...a: string[]): string[] => execFileSync('git', a, { cwd: raiz, encoding: 'utf8' }).split('\n').filter(Boolean)
  const staged = git('diff', '--cached', '--name-only', '--diff-filter=ACMR')
  if (staged.length) return staged
  return [...new Set([...git('diff', '--name-only', '--diff-filter=ACMR', 'HEAD'), ...git('ls-files', '--others', '--exclude-standard')])]
}

/** Testes que dependem (transitivamente) de algum dos arquivos. */
export function testesRelacionados(arquivos: string[]): string[] {
  const todos = arquivosDoRepo(raiz)
  const reverso = new Map<string, string[]>()
  for (const a of construirGrafo(raiz, todos)) {
    if (a.para.startsWith('pkg:')) continue
    const l = reverso.get(a.para) ?? []
    l.push(a.de)
    reverso.set(a.para, l)
  }
  const vistos = new Set<string>()
  const fila = arquivos.filter((f) => todos.includes(f))
  while (fila.length) {
    const f = fila.pop()!
    if (vistos.has(f)) continue
    vistos.add(f)
    for (const d of reverso.get(f) ?? []) fila.push(d)
  }
  return [...vistos].filter(ehTeste).sort()
}

function rodar(rotulo: string, cmd: string, a: string[], env: NodeJS.ProcessEnv = {}): void {
  const t = Date.now()
  process.stdout.write(`▸ ${rotulo}… `)
  const r = spawnSync(cmd, a, { cwd: raiz, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 28 })
  if (r.status !== 0) {
    process.stdout.write('FALHOU\n')
    process.stdout.write((r.stdout ?? '') + (r.stderr ?? ''))
    process.exit(1)
  }
  const resumo = (r.stdout ?? '').match(/ℹ pass (\d+)[\s\S]*?ℹ skipped (\d+)/)
  process.stdout.write(`ok (${((Date.now() - t) / 1000).toFixed(1)} s${resumo ? `, ${resumo[1]} pass, ${resumo[2]} skip` : ''})\n`)
}

function main(): void {
  let alvo: string[]
  let testes: string[]
  const dom = valor('--dominio')
  if (dom) {
    const m = moduloPorId(dom)
    if (!m) throw new Error(`módulo desconhecido: ${dom} (ver scripts/arquitetura/mapa.ts)`)
    alvo = arquivosDoRepo(raiz).filter((f) => moduloDe(f)?.id === dom)
  } else if (tem('--arquivos')) alvo = args.slice(args.indexOf('--arquivos') + 1).filter((a) => !a.startsWith('--'))
  else alvo = alterados()
  // tarefa de um módulo (docs/arquitetura/harness-de-agentes.md): nada fora dele, salvo --autorizar
  const escopo = valor('--escopo')
  if (escopo) {
    const autorizados = args.flatMap((a, i) => (args[i - 1] === '--autorizar' ? [a] : []))
    const fora = foraDoEscopo(escopo, alterados(), autorizados, traducoesDoModulo(raiz, escopo))
    if (fora.length) {
      console.log(`FORA DO ESCOPO do módulo ${escopo}:\n${fora.map((f) => `  ${f.arquivo}  (${f.categoria}: ${f.dono})`).join('\n')}`)
      process.exit(1)
    }
    console.log(`escopo ok (${escopo})`)
  }
  const relacionados = testesRelacionados(alvo).filter((t) => !TESTES_DE_ARQUITETURA.includes(t))
  // camada rápida inteira em toda verificação + os relacionados (os lentos entram quando a mudança se liga a eles)
  testes = [...new Set([...camadaRapida(raiz), ...relacionados])].filter((t) => !TESTES_DE_ARQUITETURA.includes(t)).sort()
  const lentos = relacionados.filter((t) => t in CAMADA_LENTA)
  console.log(`${alvo.length} arquivo(s) no escopo; ${relacionados.length} teste(s) relacionado(s), ${lentos.length} da camada lenta; ${testes.length} arquivo(s) de teste com a camada rápida`)
  const tsx = path.join(raiz, 'node_modules/.bin/tsx')
  const tsc = path.join(raiz, 'node_modules/.bin/tsc')
  if (!tem('--sem-typecheck')) {
    rodar('typecheck servidor', tsc, ['-p', 'tsconfig.node.json', '--noEmit'])
    rodar('typecheck front', tsc, ['-p', 'tsconfig.web.json', '--noEmit'])
  }
  rodar('ratchet das baselines (contra HEAD)', tsx, ['scripts/arquitetura/ratchet.ts', 'HEAD'])
  const arquitetura = TESTES_DE_ARQUITETURA.filter((f) => arquivosDoRepo(raiz).includes(f))
  rodar('arquitetura e guardrails', tsx, ['--test', '--import', './server/__tests__/isolamento.ts', ...arquitetura])
  if (testes.length) {
    // muitos testes relacionados (mudança num arquivo central) = tarefa pesada: pede vaga (docs/desenvolvimento.md)
    const viaVaga = testes.length > LIMITE_LEVE ? ['--import', 'tsx', path.join(raiz, 'scripts/pesado.ts'), '--descricao', 'verificar (camada rápida + relacionados)', '--', tsx] : []
    const [cmd, ...pre] = viaVaga.length ? [process.execPath, ...viaVaga] : [tsx]
    rodar('camada rápida + relacionados (nativo)', cmd, [...pre, '--test', '--import', './server/__tests__/isolamento.ts', ...testes])
    if (valor('--motor') === 'sqljs') rodar('camada rápida + relacionados (sql.js)', cmd, [...pre, '--test', '--import', './server/__tests__/isolamento.ts', ...testes], { RICKOS_MOTOR_BANCO: 'sqljs' })
  }
  console.log('verificação ok')
}

if (process.argv[1]?.endsWith('verificar.ts')) main()
