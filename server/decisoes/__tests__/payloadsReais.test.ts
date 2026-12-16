import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { eventoDoHook, filtrarPayloadDeHook } from '../../../shared/decisoes/adaptadores'
import type { Motor, TipoDeEvento } from '../../../shared/telemetriaDeAgentes'

/**
 * Formas REAIS dos payloads de hook (chaves exatas capturadas com scripts/decisoes/capturar-payloads.mjs, Claude Code
 * interativo e `-p`, Codex CLI 0.177 `exec`, 2026-12-15/16). Os VALORES são sintéticos: a captura só guarda formas.
 * Conteúdo (prompt, resposta, mensagem, transcript) leva o marcador SEGREDO para provar que não sai do filtro.
 */
const SEGREDO = 'SEGREDO-sintetico'
const valor = (chave: string): unknown => {
  if (chave === 'session_id') return '00000000-0000-4000-8000-000000000001'
  if (chave === 'cwd') return '/tmp/projeto-sintetico'
  if (chave === 'stop_hook_active') return false
  if (chave === 'agent_id' || chave === 'turn_id' || chave === 'prompt_id') return 'id-sintetico'
  if (chave === 'agent_type') return 'general-purpose'
  if (chave === 'permission_mode') return 'default'
  if (/context_window|effort|background_tasks|session_crons/.test(chave)) return { qualquer: SEGREDO }
  return SEGREDO
}

const CASOS: [Motor, string, Record<string, string>, string, TipoDeEvento][] = [
  ['claude', 'SessionStart', { source: 'startup' }, 'cwd,hook_event_name,model,scratchpad_dir,session_id,source,transcript_path', 'sessao.inicio'],
  ['claude', 'SessionStart', { source: 'resume' }, 'cwd,hook_event_name,session_id,source,transcript_path', 'sessao.inicio'],
  ['claude', 'UserPromptSubmit', {}, 'cwd,hook_event_name,permission_mode,prompt,prompt_id,scratchpad_dir,session_id,transcript_path', 'turno.inicio'],
  ['claude', 'Stop', {}, 'background_tasks,context_window,cwd,effort,hook_event_name,last_assistant_message,model,permission_mode,prompt_id,scratchpad_dir,session_crons,session_id,stop_hook_active,transcript_path', 'turno.fim'],
  ['claude', 'Interrupt', { source: 'user', reason: 'stop' }, 'context_window,cwd,effort,hook_event_name,model,permission_mode,prompt_id,reason,scratchpad_dir,session_id,source,transcript_path,via', 'turno.interrompido'],
  ['claude', 'SubagentStart', {}, 'agent_id,agent_type,cwd,hook_event_name,prompt_id,session_id,transcript_path', 'subagente.inicio'],
  ['claude', 'SubagentStop', {}, 'agent_id,agent_transcript_path,agent_type,background_tasks,context_window,cwd,effort,hook_event_name,last_assistant_message,model,permission_mode,prompt_id,session_crons,session_id,stop_hook_active,transcript_path', 'subagente.fim'],
  ['claude', 'Notification', { notification_type: 'permission_prompt' }, 'cwd,hook_event_name,message,notification_type,prompt_id,scratchpad_dir,session_id,transcript_path', 'interacao.pedida'],
  ['claude', 'SessionEnd', { reason: 'prompt_input_exit' }, 'cwd,hook_event_name,prompt_id,reason,session_id,transcript_path', 'sessao.fim'],
  ['claude', 'SessionEnd', { reason: 'other' }, 'cwd,hook_event_name,prompt_id,reason,scratchpad_dir,session_id,transcript_path', 'sessao.fim'],
  ['codex', 'SessionStart', { source: 'resume' }, 'cwd,hook_event_name,model,permission_mode,session_id,source,transcript_path', 'sessao.inicio'],
  ['codex', 'UserPromptSubmit', {}, 'cwd,hook_event_name,model,permission_mode,prompt,session_id,transcript_path,turn_id', 'turno.inicio'],
  ['codex', 'Stop', {}, 'cwd,hook_event_name,last_assistant_message,model,permission_mode,session_id,stop_hook_active,transcript_path,turn_id', 'turno.fim'],
  ['codex', 'SessionEnd', { reason: 'other' }, 'cwd,hook_event_name,reason,session_id,transcript_path', 'sessao.fim']
]

describe('payloads reais de hook (formas capturadas, valores sintéticos)', () => {
  for (const [motor, evento, fixos, chaves, tipo] of CASOS) {
    it(`${motor} ${evento}${fixos.source ? ` (${fixos.source})` : ''}${fixos.reason ? ` (${fixos.reason})` : ''} → ${tipo}, validado, sem conteúdo`, () => {
      const bruto = Object.fromEntries(chaves.split(',').map((k) => [k, k === 'hook_event_name' ? evento : (fixos[k] ?? valor(k))]))
      const filtrado = filtrarPayloadDeHook(bruto)
      assert.deepEqual(eventoDoHook(motor, filtrado), { tipo, validado: true })
      assert.equal(filtrado.session_id, '00000000-0000-4000-8000-000000000001')
      assert.ok(!JSON.stringify(filtrado).includes(SEGREDO), `conteúdo vazou: ${JSON.stringify(filtrado)}`)
      for (const k of ['prompt', 'last_assistant_message', 'message', 'transcript_path', 'agent_transcript_path', 'model', 'via']) assert.equal(k in filtrado, false, k)
    })
  }
  it('Codex manda turn_id por turno; Claude não manda (turno ≠ sessão só pelo par de eventos)', () => {
    assert.equal(filtrarPayloadDeHook({ hook_event_name: 'UserPromptSubmit', session_id: 's', turn_id: 't-1' }).turn_id, 't-1')
  })
  it('PreToolUse/PostToolUse chegam de verdade, mas não mudam estado', () => {
    assert.equal(eventoDoHook('claude', { hook_event_name: 'PreToolUse', session_id: 's' }), null)
    assert.equal(eventoDoHook('codex', { hook_event_name: 'PostToolUse', session_id: 's' }), null)
  })
})
