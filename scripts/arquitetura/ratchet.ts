/**
 * Ratchet das baselines de arquitetura: uma baseline só diminui. Compara cada arquivo de baseline com a versão
 * dele numa revisão de referência (padrão: HEAD; no push/CI: a base da PR) e falha se alguma entrada foi
 * ADICIONADA. Violação nova se corrige; não se acrescenta à baseline.
 *
 *   npx tsx scripts/arquitetura/ratchet.ts [<revisão de referência>]
 *
 * Aumento deliberado (raro: ex. um arquivo movido que carrega violação antiga com outro caminho) exige
 * RICKOS_BASELINE_AUMENTO="<motivo>" na linha de comando, e o motivo é impresso. Nunca em CI.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { cobertaPelaBaseline } from './regras'

const raiz = path.resolve(import.meta.dirname, '../..')
export const BASELINES = ['scripts/arquitetura/baseline-violacoes.json', 'scripts/arquitetura/baseline-dados.json', 'scripts/arquitetura/baseline-contratos.json', 'scripts/arquitetura/baseline-hubs.json']

export function aumentos(ref: string): { arquivo: string; novas: string[] }[] {
  const out: { arquivo: string; novas: string[] }[] = []
  for (const b of BASELINES) {
    let antes: string[] = []
    try {
      antes = JSON.parse(execFileSync('git', ['show', `${ref}:${b}`], { cwd: raiz, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))
    } catch {
      continue // baseline ainda não existia na referência: é a criação dela
    }
    const agora: string[] = fs.existsSync(path.join(raiz, b)) ? JSON.parse(fs.readFileSync(path.join(raiz, b), 'utf8')) : []
    const set = new Set(antes)
    // ciclo que encolheu (subconjunto de um ciclo da referência) não é entrada nova: ver cobertaPelaBaseline
    const novas = agora.filter((k) => !set.has(k) && !(b.endsWith('baseline-violacoes.json') && cobertaPelaBaseline(k, antes)))
    if (novas.length) out.push({ arquivo: b, novas })
  }
  return out
}

if (process.argv[1]?.endsWith('ratchet.ts')) {
  const ref = process.argv[2] ?? 'HEAD'
  const a = aumentos(ref)
  if (!a.length) {
    console.log(`ratchet ok (nenhuma baseline aumentou desde ${ref})`)
    process.exit(0)
  }
  for (const x of a) console.log(`${x.arquivo}: ${x.novas.length} entrada(s) nova(s) desde ${ref}:\n  ${x.novas.join('\n  ')}`)
  const motivo = process.env.RICKOS_BASELINE_AUMENTO
  if (motivo && !process.env.CI) {
    console.log(`aumento ACEITO explicitamente: ${motivo}`)
    process.exit(0)
  }
  console.log('baseline só diminui: corrija a violação em vez de acrescentá-la (ver docs/arquitetura/README.md › Ratchet)')
  process.exit(1)
}
