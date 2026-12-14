import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../shared/contratos/rpc'
import { contratoNotifications } from '../../shared/contratos/notificacoes'

/** Contrato da central de notificações (Fase 7): mesmos canais, consultas não gravam, fronteira validada. */
type Fn = (e: unknown, ...a: unknown[]) => unknown

describe('contrato · notifications', () => {
  const h = new Map<string, Fn>()
  before(async () => {
    const { registrarContrato } = await import('../contratos')
    const { implementacaoDasNotificacoes } = await import('../services/notificationsRpc')
    registrarContrato((c, fn) => h.set(c, fn as Fn), contratoNotifications, implementacaoDasNotificacoes())
  })

  it('registra exatamente os canais do contrato (os mesmos do adaptador legado)', () => {
    assert.deepEqual([...h.keys()].sort(), ['clear', 'create', 'delete', 'list', 'markAllRead', 'markRead', 'unreadCount'].map((k) => `notifications:${k}`))
  })

  it('cria, lista, marca como lida (padrão: lida) e consultas não gravam', async () => {
    const n = (await h.get('notifications:create')!(null, { title: 'Aviso sintético', page: 'ai-runner' })) as { id: number; page: string; source: string }
    assert.equal(n.page, 'ai-runner')
    assert.equal(n.source, 'sistema')
    const { ler } = await import('../database/sql')
    const foto = () => ler((c) => JSON.stringify(c.all('SELECT * FROM notifications')))
    const antes = await foto()
    assert.equal(await h.get('notifications:unreadCount')!(null), 1)
    assert.equal(((await h.get('notifications:list')!(null)) as unknown[]).length, 1)
    assert.equal(await foto(), antes)
    await h.get('notifications:markRead')!(null, n.id)
    assert.equal(await h.get('notifications:unreadCount')!(null), 0)
    await h.get('notifications:markRead')!(null, n.id, false)
    assert.equal(await h.get('notifications:unreadCount')!(null), 1)
    await h.get('notifications:clear')!(null, false, 'claude')
    assert.equal(await h.get('notifications:unreadCount')!(null), 0, 'page ai-runner é da aba claude')
  })

  it('fronteira: título obrigatório, escopo da lista, id positivo; create continua remoto', () => {
    const { create, clear, markAllRead, list, markRead } = contratoNotifications.canais
    assert.equal(validarArgs(create, [{ title: 't' }]).ok, true)
    assert.equal(validarArgs(create, [{ title: 't', body: 'b', source: 'agendador', page: null }]).ok, true)
    assert.equal(validarArgs(create, [{ body: 'sem título' }]).ok, false)
    assert.equal(validarArgs(create, ['texto']).ok, false)
    assert.equal(validarArgs(markAllRead, ['outra-aba']).ok, false)
    assert.equal(validarArgs(clear, [true, 'other']).ok && validarArgs(clear, []).ok, true)
    assert.equal(validarArgs(list, [0]).ok, false)
    assert.equal(validarArgs(markRead, [0]).ok, false)
    for (const d of Object.values(contratoNotifications.canais)) assert.notEqual((d as { visibilidade?: string }).visibilidade, 'local')
  })
})
