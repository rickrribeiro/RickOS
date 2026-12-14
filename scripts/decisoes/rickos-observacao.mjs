#!/usr/bin/env node
// rickOS · hook de OBSERVAÇÃO da Central de Decisões (Claude Code e Codex). Instalado por você, no nível do
// PROJETO, nunca global (docs/decisoes/hooks.md):
//
//   node <este arquivo> --motor claude|codex --config <pasta de dados>/hooks/central.json
//
// Garantias: nunca bloqueia nem decide nada (sai sempre com 0, não escreve no stdout, que o agente poderia ler como
// decisão); tempo máximo de 2 s; só os campos permitidos saem do processo (nada de prompt, mensagem, ferramenta,
// transcrição); rickOS fora do ar = evento perdido, o agente segue normalmente. Sessões do próprio rickOS
// (RICKOS_CLAUDE_RUN) já são observadas pelo servidor e são ignoradas aqui.
import { readFileSync } from 'node:fs'

// mesma lista de shared/decisoes/adaptadores.ts (CAMPOS_PERMITIDOS_DO_HOOK); um teste confere
const CAMPOS = ['hook_event_name', 'session_id', 'cwd', 'source', 'reason', 'notification_type', 'agent_id', 'agent_type', 'turn_id', 'stop_hook_active', 'permission_mode']

const sair = () => process.exit(0)
setTimeout(sair, 2000).unref()
if (process.env.RICKOS_CLAUDE_RUN) sair()

const arg = (nome) => {
  const i = process.argv.indexOf(nome)
  return i > 0 ? process.argv[i + 1] : undefined
}
const motor = arg('--motor')
if (motor !== 'claude' && motor !== 'codex') sair()

let cfg = null
try {
  cfg = JSON.parse(readFileSync(arg('--config') ?? '', 'utf8'))
} catch {
  sair()
}

let bruto = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (d) => {
  bruto += d
  if (bruto.length > 1_000_000) sair()
})
process.stdin.on('end', async () => {
  try {
    const entrada = JSON.parse(bruto || '{}')
    const payload = {}
    for (const k of CAMPOS) {
      const v = entrada[k]
      if (typeof v === 'string') payload[k] = v.slice(0, 200)
      else if (typeof v === 'number' || typeof v === 'boolean' || v === null) payload[k] = v
    }
    const token = readFileSync(cfg.token, 'utf8').trim()
    await fetch(`${cfg.url}/api/rpc/decisoes:hook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ args: [{ instancia: cfg.instancia, motor, payload, em: new Date().toISOString() }] }),
      signal: AbortSignal.timeout(1500)
    })
  } catch {
    // Central fora do ar, sem token ou payload estranho: o agente nunca percebe
  }
  sair()
})
