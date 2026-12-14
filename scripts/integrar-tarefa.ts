/**
 * Integração serial do resultado de uma tarefa (Fase 6A.5; ver scripts/snapshot/integracao.ts). Materializa o
 * resultado (worktree da tarefa, inclusive o não commitado, ou um commit), preserva em refs/rickos/resultados/,
 * confere o escopo, integra em memória sobre o HEAD desta worktree, valida a árvore integrada por snapshot e só
 * aplica (fast-forward) com --aplicar.
 *
 *   npm run integrar -- --tarefa <pasta-da-worktree|ref> --nome <nome> [--escopo <modulo> [--autorizar <caminho>]...]
 *                       [--base <rev>] [--motor sqljs] [--aplicar]
 *
 * Saída: 0 integrável/aplicado; 1 falhou a validação; 2 conflito, fora do escopo ou recusado; 3 o alvo mudou.
 */
import path from 'node:path'
import { foraDoEscopo, traducoesDoModulo } from './arquitetura/escopo'
import { integrarTarefa } from './snapshot/integracao'
import { verificacoesPadrao } from './snapshot/verificacoes'

const repo = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const valor = (f: string): string | undefined => (args.indexOf(f) >= 0 ? args[args.indexOf(f) + 1] : undefined)
const autorizados = args.flatMap((a, i) => (args[i - 1] === '--autorizar' ? [a] : []))

async function main(): Promise<number> {
  const tarefa = valor('--tarefa')
  const nome = valor('--nome')
  if (!tarefa || !nome) {
    console.error('uso: npm run integrar -- --tarefa <pasta|ref> --nome <nome> [--escopo <modulo>] [--aplicar]')
    return 2
  }
  const escopo = valor('--escopo')
  const r = await integrarTarefa({
    repo,
    tarefa,
    nome,
    base: valor('--base'),
    aplicar: args.includes('--aplicar'),
    foraDoPermitido: escopo ? (arquivos) => foraDoEscopo(escopo, arquivos, autorizados, traducoesDoModulo(repo, escopo)).map((f) => `${f.arquivo} (${f.categoria}: ${f.dono})`) : undefined,
    verificacoes: (snap) => verificacoesPadrao(snap, repo, { escopo, autorizados, motor: valor('--motor') })
  })
  console.log(`resultado da tarefa preservado em ${r.refResultado} (${r.resultado.slice(0, 12)}); ${r.arquivos.length} arquivo(s)`)
  for (const x of r.relatorio?.resultados ?? []) console.log(`  ${x.ok ? 'ok    ' : 'FALHOU'} ${x.nome} (${(x.ms / 1000).toFixed(1)} s)${x.ok ? '' : `\n${x.saida.split('\n').slice(-40).join('\n')}`}`)
  if (r.fora?.length) console.log(`fora do escopo:\n  ${r.fora.join('\n  ')}`)
  if (r.conflitos?.length) console.log(`conflitos:\n  ${r.conflitos.join('\n  ')}`)
  if (r.relatorio?.recusa) console.log(`recusado: ${r.relatorio.recusa}`)
  console.log(`estado: ${r.estado}${r.comoAplicar ? `\npara aplicar (autorização sua): ${r.comoAplicar}` : ''}`)
  return { integravel: 0, aplicado: 0, 'falhou-validacao': 1, conflito: 2, 'fora-do-escopo': 2, recusado: 2, 'alvo-mudou': 3 }[r.estado]
}

main().then(
  (c) => process.exit(c),
  (e) => {
    console.error(e)
    process.exit(1)
  }
)
