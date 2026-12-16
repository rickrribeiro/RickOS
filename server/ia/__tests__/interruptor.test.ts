import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'

/**
 * Interruptor global de IA (server/ia/interruptor.ts): todo transporte do guardrail do catálogo checa o interruptor,
 * desligado ninguém executa (sem abrir CLI, SDK nem HTTP) e o erro não vai para o registro de erros em runtime.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ia-interruptor-'))

const ROOT = path.resolve(__dirname, '../../..')
const ler = (f: string): string => fs.readFileSync(path.join(ROOT, f), 'utf8')

/** Delegam a um transporte que já checa (gateway → motores; claudeCode → runClaude) ou não enviam prompt. */
const SEM_CHECAGEM_PROPRIA = new Set(['server/ia/gateway.ts', 'server/ia/motores/claudeCode.ts', 'server/aiconv/usageLimits.ts'])

describe('IA · interruptor global', () => {
  it('todo transporte do servidor listado no guardrail chama exigirIaLigada()', () => {
    const bloco = /const TRANSPORTE = new Set\(\[([\s\S]*?)\]\)/.exec(ler('server/ia/__tests__/guardrails.test.ts'))?.[1] ?? ''
    const transportes = [...bloco.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f.startsWith('server/'))
    assert.ok(transportes.length >= 6, 'lista TRANSPORTE lida do guardrail')
    const sem = transportes.filter((f) => !SEM_CHECAGEM_PROPRIA.has(f) && !/exigirIaLigada\(\)/.test(ler(f)))
    assert.deepEqual(sem, [])
  })

  it('desligada: runClaude recusa antes de abrir o CLI; religada, a checagem passa', async () => {
    const { setSetting } = await import('../../configuracoes')
    const { CHAVE_IA_DESLIGADA, IaDesligada, exigirIaLigada } = await import('../interruptor')
    const { runClaude } = await import('../../services/claude')
    await exigirIaLigada()
    await setSetting(CHAVE_IA_DESLIGADA, '1')
    // comando inexistente: se passasse do interruptor, o erro seria de CLI não encontrado
    await assert.rejects(runClaude('prompt sintético', 'claude-inexistente-xyz'), IaDesligada)
    await setSetting(CHAVE_IA_DESLIGADA, '0')
    await exigirIaLigada()
  })

  it('IA desligada é condição esperada: não entra no registro de erros', async () => {
    const { IaDesligada } = await import('../interruptor')
    const { registrarFalhaOperacional, registrarFalhaDeRpc } = await import('../../erros/classificar')
    assert.equal(registrarFalhaOperacional(new IaDesligada()), false)
    assert.equal(registrarFalhaDeRpc(new IaDesligada()), false)
  })
})
