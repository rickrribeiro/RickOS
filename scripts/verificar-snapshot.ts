/**
 * Verificação da árvore EXATA de um commit em preparação (index) ou de um commit (Fase 6A.4; ver
 * scripts/snapshot/snapshot.ts). Alterações não staged, arquivos não rastreados e rascunhos de outros agentes não
 * entram. Aprovação gravada por (base, árvore); `--conferir` diz se o index atual já foi aprovado.
 *
 *   npm run verificar:snapshot                         index (o próximo commit), contra HEAD
 *   npm run verificar:snapshot -- --commit <rev> [--base <rev>]   um commit (padrão da base: <rev>^)
 *   npm run verificar:snapshot -- --conferir           0 se o index atual tem aprovação; 1 se não
 *   opções: --escopo <modulo> [--autorizar <caminho>]...  --motor sqljs  --sem-lint  --sem-privacidade
 *
 * Verificações, dentro do snapshot: verificar.ts (typecheck dos dois lados, ratchet contra a base, arquitetura e
 * guardrails, testes relacionados; com --escopo, o escopo antes), eslint dos arquivos alterados (só erros) e
 * check:privacy da mudança. Tudo numa vaga de tarefa pesada (scripts/pesado.ts) compartilhada com a origem.
 * Saída: 0 aprovado; 1 falhou; 2 recusado antes de rodar (dependências/index); 3 aprovado, mas o index mudou durante a
 * validação (o próximo commit NÃO é o que foi validado).
 */
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { aprovacaoDe, arvoreDoIndex, commitDe, SnapshotRecusado, validarSnapshot, type Alvo, type Verificacao } from './snapshot/snapshot'
import { pastaPadrao } from './tarefas/vagas'

const repo = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const tem = (f: string): boolean => args.includes(f)
const valor = (f: string): string | undefined => (args.indexOf(f) >= 0 ? args[args.indexOf(f) + 1] : undefined)

function alterados(dir: string): string[] {
  return execFileSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR'], { cwd: dir, encoding: 'utf8' }).split('\n').filter(Boolean)
}

async function main(): Promise<number> {
  if (tem('--conferir')) {
    const base = commitDe(repo, 'HEAD')
    const arvore = arvoreDoIndex(repo)
    const a = aprovacaoDe(repo, base, arvore)
    console.log(a ? `index aprovado (${arvore.slice(0, 12)}, ${a.quando})` : `index SEM aprovação (${arvore.slice(0, 12)} sobre ${base.slice(0, 12)})`)
    return a ? 0 : 1
  }
  const rev = valor('--commit')
  const alvo: Alvo = rev ? { tipo: 'commit', rev, base: valor('--base') } : { tipo: 'index' }
  const node = process.execPath
  const vaga = (descricao: string, cmd: string[]): Verificacao['args'] => ['--import', 'tsx', path.join(repo, 'scripts/pesado.ts'), '--descricao', descricao, '--', ...cmd]
  // a vaga é a da ORIGEM (o snapshot é outro caminho e teria outra pasta de vagas)
  let tarefas: string | undefined
  try {
    tarefas = pastaPadrao(repo)
  } catch {
    tarefas = undefined
  }
  const envVaga = tarefas ? { RICKOS_TAREFAS_DIR: tarefas } : {}
  const rel = await validarSnapshot({
    repo,
    alvo,
    log: (m) => console.log(m),
    verificacoes: (snap) => {
      const tsx = path.join(snap.dir, 'node_modules/.bin/tsx')
      const v: Verificacao[] = []
      const verificar = [tsx, 'scripts/verificar.ts']
      const escopo = valor('--escopo')
      if (escopo) verificar.push('--escopo', escopo, ...args.flatMap((a, i) => (args[i - 1] === '--autorizar' ? ['--autorizar', a] : [])))
      if (valor('--motor') === 'sqljs') verificar.push('--motor', 'sqljs')
      v.push({ nome: 'verificar (typecheck, ratchet, arquitetura, relacionados)', cmd: node, args: vaga('verificar:snapshot', verificar), env: envVaga })
      const lintaveis = alterados(snap.dir).filter((f) => /\.(ts|tsx|mjs|js)$/.test(f))
      if (!tem('--sem-lint') && lintaveis.length) v.push({ nome: `eslint (${lintaveis.length} arquivo(s))`, cmd: path.join(snap.dir, 'node_modules/.bin/eslint'), args: ['--no-warn-ignored', ...lintaveis] })
      if (!tem('--sem-privacidade')) v.push({ nome: 'check:privacy', cmd: node, args: ['scripts/checar-privacidade.mjs'] })
      return v
    }
  })
  for (const r of rel.resultados) if (!r.ok) console.log(r.saida.split('\n').slice(-60).join('\n'))
  if (rel.recusa) {
    console.log(`RECUSADO: ${rel.recusa}`)
    return 2
  }
  if (!rel.ok) {
    console.log(`snapshot ${rel.arvore.slice(0, 12)} FALHOU`)
    return 1
  }
  if (rel.indexMudou) {
    console.log(`aprovado ${rel.arvore.slice(0, 12)}, mas o index mudou durante a validação: o próximo commit não é o validado. Rode de novo.`)
    return 3
  }
  console.log(`snapshot ${rel.arvore.slice(0, 12)} aprovado`)
  return 0
}

main().then(
  (c) => process.exit(c),
  (e) => {
    console.error(e instanceof SnapshotRecusado ? `RECUSADO: ${e.message}` : e)
    process.exit(e instanceof SnapshotRecusado ? 2 : 1)
  }
)
