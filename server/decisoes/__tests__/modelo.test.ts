// Central de Decisões · regras puras: envelope versionado, estado observado, pedidos/respostas e adaptadores.
// Fixtures de hook DERIVADOS DA DOCUMENTAÇÃO, NÃO VALIDADOS com payload real (ver shared/decisoes/adaptadores.ts).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CAMPOS_PERMITIDOS_DO_HOOK, eventoDoCodexExec, eventoDoHook, filtrarPayloadDeHook } from '../../../shared/decisoes/adaptadores'
import { ESTADO_INICIAL, aplicarEvento, estadoExibido, semControles, validarEnvelope, validarPedido, validarResposta, type EstadoObservado } from '../../../shared/decisoes/modelo'

const INST = 'inst-a'
const base = { v: 1, instancia: INST, fonte: 'hook', motor: 'claude', sessao: 'sess-1', id: 'ev-1', tipo: 'turno.inicio', em: '2026-01-01T10:00:00.000Z' }

describe('envelope de evento', () => {
  it('aceita o mínimo, normaliza opcionais e ignora (listando) campos desconhecidos', () => {
    const r = validarEnvelope({ ...base, futuro: 1, outro: 'x' }, { instancia: INST })
    assert.ok(r.ok)
    assert.deepEqual(r.camposIgnorados, ['futuro', 'outro'])
    assert.equal(r.envelope.turno, null)
    assert.deepEqual(r.envelope.meta, {})
  })
  it('tipo desconhecido é aceito (não muda estado depois)', () => {
    assert.ok(validarEnvelope({ ...base, tipo: 'algo.novo' }, { instancia: INST }).ok)
  })
  it('recusa outra instância, versão, motor, ids inseguros, data inválida, meta não escalar e tamanho', () => {
    const casos: [Record<string, unknown>, RegExp][] = [
      [{ ...base, instancia: 'inst-b' }, /outra instância/],
      [{ ...base, v: 2 }, /versão/],
      [{ ...base, motor: 'gpt' }, /motor/],
      [{ ...base, sessao: '../x' }, /sessão/],
      [{ ...base, id: 'a b' }, /id/],
      [{ ...base, em: 'ontem' }, /data/],
      [{ ...base, meta: { prompt: { texto: 'x' } } }, /escalar/],
      [{ ...base, meta: { k: 'x'.repeat(201) } }, /escalar/],
      [{ ...base, workspace: 'a\nb' }, /workspace/],
      [{ ...base, contexto: 'x'.repeat(5000) }, /bytes/]
    ]
    for (const [e, re] of casos) {
      const r = validarEnvelope(e, { instancia: INST })
      assert.equal(r.ok, false, JSON.stringify(e).slice(0, 80))
      if (!r.ok) assert.match(r.erro, re)
    }
  })
  it('relógio adiantado é limitado ao recebimento + 5 min', () => {
    const agora = Date.parse('2026-01-01T10:00:00Z')
    const r = validarEnvelope({ ...base, em: '2030-01-01T00:00:00Z' }, { instancia: INST, agora })
    assert.ok(r.ok)
    assert.equal(r.envelope.em, new Date(agora + 5 * 60_000).toISOString())
  })
})

describe('estado observado', () => {
  const aplicar = (tipos: [string, string][], ini: EstadoObservado = ESTADO_INICIAL): EstadoObservado => tipos.reduce((e, [tipo, em]) => aplicarEvento(e, { tipo, em }).estado, ini)
  it('fim de turno deixa ociosa (não concluída); fim de sessão conclui', () => {
    assert.equal(aplicar([['sessao.inicio', 'T1'], ['turno.inicio', 'T2'], ['turno.fim', 'T3']]).estado, 'ociosa')
    assert.equal(aplicar([['sessao.inicio', 'T1'], ['turno.fim', 'T3'], ['sessao.fim', 'T4']]).estado, 'concluida')
  })
  it('interrupção e falha não viram sucesso quando a sessão termina', () => {
    assert.equal(aplicar([['turno.inicio', 'T1'], ['turno.interrompido', 'T2'], ['sessao.fim', 'T3']]).estado, 'interrompida')
    assert.equal(aplicar([['turno.inicio', 'T1'], ['turno.falhou', 'T2'], ['sessao.fim', 'T3']]).estado, 'falhou')
    // cortada no meio do turno (sinal no -p/exec): só SessionEnd, sem Stop
    assert.equal(aplicar([['sessao.inicio', 'T1'], ['turno.inicio', 'T2'], ['sessao.fim', 'T3']]).estado, 'interrompida')
    assert.equal(aplicar([['turno.inicio', 'T1'], ['interacao.pedida', 'T2'], ['sessao.fim', 'T3']]).estado, 'interrompida')
  })
  it('evento atrasado não sobrescreve estado mais novo; fora de ordem converge ao mais recente', () => {
    const e = aplicar([['turno.inicio', '2026-01-01T10:00:02Z'], ['turno.fim', '2026-01-01T10:00:05Z']])
    const r = aplicarEvento(e, { tipo: 'turno.inicio', em: '2026-01-01T10:00:03Z' })
    assert.equal(r.atrasado, true)
    assert.equal(r.estado.estado, 'ociosa')
    const fora = aplicar([['turno.fim', '2026-01-01T10:00:05Z'], ['turno.inicio', '2026-01-01T10:00:02Z']])
    assert.equal(fora.estado, 'ociosa')
  })
  it('tipo desconhecido não muda nada; subagentes contam sem ir abaixo de zero', () => {
    const e = aplicar([['sessao.inicio', 'T1']])
    assert.equal(aplicarEvento(e, { tipo: 'algo.novo', em: 'T9' }).mudou, false)
    assert.equal(aplicar([['subagente.inicio', 'T1'], ['subagente.inicio', 'T2'], ['subagente.fim', 'T3']]).subagentesAtivos, 1)
    assert.equal(aplicar([['subagente.fim', 'T1'], ['subagente.fim', 'T2']]).subagentesAtivos, 0)
  })
  it('derivações: decisão bloqueante e validação só sobre sessões não terminadas', () => {
    assert.equal(estadoExibido('ociosa', { decisaoBloqueantePendente: true, validando: false }), 'aguardando-decisao')
    assert.equal(estadoExibido('ociosa', { decisaoBloqueantePendente: false, validando: true }), 'validando')
    assert.equal(estadoExibido('interrompida', { decisaoBloqueantePendente: true, validando: true }), 'interrompida')
  })
})

describe('pedido e resposta de decisão', () => {
  const pedido = { tipo: 'arquitetural', motor: 'claude', sessao: 'sess-1', pergunta: 'Qual fila usar?', alternativas: ['A', { rotulo: 'B', consequencia: 'mais simples' }] }
  it('normaliza: bloqueante por padrão, notificação nunca bloqueia, controles e escapes removidos', () => {
    const r = validarPedido({ ...pedido, contexto: 'linha\u001b[31m vermelha\u0007' })
    assert.ok(r.ok)
    assert.equal(r.pedido.bloqueante, true)
    assert.equal(r.pedido.contexto, 'linha vermelha')
    const n = validarPedido({ ...pedido, tipo: 'notificacao', bloqueante: true })
    assert.ok(n.ok)
    assert.equal(n.pedido.bloqueante, false)
  })
  it('limites por campo', () => {
    assert.equal(validarPedido({ ...pedido, pergunta: 'x'.repeat(501) }).ok, false)
    assert.equal(validarPedido({ ...pedido, contexto: 'x'.repeat(4001) }).ok, false)
    assert.equal(validarPedido({ ...pedido, alternativas: Array.from({ length: 9 }, (_, i) => `op${i}`) }).ok, false)
    assert.equal(validarPedido({ ...pedido, pergunta: '' }).ok, false)
    assert.equal(validarPedido({ ...pedido, tipo: 'aprovar-tudo' }).ok, false)
  })
  it('resposta: alternativa existente ou texto', () => {
    assert.ok(validarResposta({ alternativa: 1 }, 2).ok)
    assert.ok(validarResposta({ texto: 'nenhuma, use C' }, 2).ok)
    assert.equal(validarResposta({ alternativa: 2 }, 2).ok, false)
    assert.equal(validarResposta({}, 2).ok, false)
  })
  it('semControles preserva quebras de linha e remove direção bidi', () => {
    assert.equal(semControles('a\nb‮c'), 'a\nbc')
  })
})

describe('adaptadores', () => {
  it('payload de hook: só campos permitidos saem; prompt, mensagem, ferramenta e transcript ficam', () => {
    const p = filtrarPayloadDeHook({ hook_event_name: 'UserPromptSubmit', session_id: 's', prompt: 'segredo', transcript_path: '/x', tool_input: { a: 1 }, message: 'm', last_assistant_message: 'r' })
    assert.deepEqual(Object.keys(p).sort(), ['hook_event_name', 'session_id'])
    for (const k of Object.keys(p)) assert.ok((CAMPOS_PERMITIDOS_DO_HOOK as readonly string[]).includes(k))
  })
  it('Claude: eventos conhecidos mapeados; Notification só com pedido de permissão; desconhecido → null', () => {
    assert.equal(eventoDoHook('claude', { hook_event_name: 'Stop' })?.tipo, 'turno.fim')
    assert.equal(eventoDoHook('claude', { hook_event_name: 'StopFailure' })?.tipo, 'turno.falhou')
    assert.equal(eventoDoHook('claude', { hook_event_name: 'Interrupt' })?.tipo, 'turno.interrompido')
    assert.equal(eventoDoHook('claude', { hook_event_name: 'Notification', notification_type: 'permission_prompt' })?.tipo, 'interacao.pedida')
    assert.equal(eventoDoHook('claude', { hook_event_name: 'Notification', notification_type: 'idle_prompt' }), null)
    assert.equal(eventoDoHook('claude', { hook_event_name: 'WorktreeCreate' }), null, 'WorktreeCreate nunca é usado')
    assert.equal(eventoDoHook('claude', {}), null)
    assert.equal(eventoDoHook('claude', { hook_event_name: 'SessionStart' })?.validado, true, 'visto em payload real')
    assert.equal(eventoDoHook('claude', { hook_event_name: 'StopFailure' })?.validado, false, 'só pela documentação')
    assert.equal(eventoDoHook('codex', { hook_event_name: 'PermissionRequest' })?.validado, false, 'só pela documentação')
  })
  it('Codex exec --json: só tipo e thread; item.* ignorado', () => {
    assert.deepEqual(eventoDoCodexExec({ type: 'thread.started', thread_id: 'th-1' }), { tipo: 'sessao.inicio', validado: true, thread: 'th-1' })
    assert.equal(eventoDoCodexExec({ type: 'turn.failed' })?.validado, false)
    assert.equal(eventoDoCodexExec({ type: 'turn.failed', error: { message: 'x' } })?.tipo, 'turno.falhou')
    assert.equal(eventoDoCodexExec({ type: 'item.completed', item: { text: 'conteúdo' } }), null)
    assert.equal(eventoDoCodexExec('lixo'), null)
  })
})
