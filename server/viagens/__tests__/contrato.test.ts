import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, describe, it } from 'node:test'
import { validarArgs } from '../../../shared/contratos/rpc'
import { contratoCalendar } from '../../../shared/calendarioContrato'
import { contratoContacts } from '../../../shared/contatosContrato'
import { contratoTripDocs, contratoTrips } from '../../../shared/viagensContrato'

/**
 * Contratos convertidos na Fase 7 (viagens, calendário, contatos): consultas não gravam; a fronteira aceita o que os
 * clientes mandam (inclusive null nos campos opcionais) e recusa o resto; editar aceita o valor gravado.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-contratos-f7-'))

type Fn = (e: unknown, ...a: unknown[]) => unknown
const CONTRATOS = [contratoTrips, contratoTripDocs, contratoCalendar, contratoContacts]

describe('contratos · viagens, calendário e contatos', () => {
  const handlers = new Map<string, Fn>()
  before(async () => {
    const add = (c: string, fn: unknown) => handlers.set(c, fn as Fn)
    ;(await import('../rpc')).registerViagensRpc(add)
    ;(await import('../../calendario/rpc')).registerCalendarioRpc(add)
    ;(await import('../../chats/contatosRpc')).registerContatosRpc(add)
  })

  it('o servidor registra exatamente os canais dos contratos', () => {
    assert.deepEqual([...handlers.keys()].sort(), CONTRATOS.flatMap((c) => Object.keys(c.canais).map((k) => `${c.ns}:${k}`)).sort())
  })

  it('consultas não gravam', async () => {
    const viagem = (await handlers.get('trips:create')!(null, null, 'Destino sintético', '2026-03-01', null, null, 'BRL', 'planned')) as { id: number }
    await handlers.get('tripDocs:set')!(null, viagem.id, 'passaporte', 1)
    await handlers.get('calendar:create')!(null, 'Evento sintético', '2026-03-01T10:00:00.000Z', null, null)
    await handlers.get('contacts:create')!(null, 'Pessoa sintética', null, null, null, null, null, null, null)
    const exemplos: Record<string, unknown[]> = {
      'tripDocs:get': [viagem.id],
      'calendar:upcoming': ['2026-01-01T00:00:00.000Z', 10],
      'calendar:range': ['2026-03-01T00:00:00.000Z', '2026-03-02T00:00:00.000Z']
    }
    const consultas = CONTRATOS.flatMap((c) => Object.entries(c.canais).filter(([, d]) => d.tipo === 'consulta').map(([k, d]) => [`${c.ns}:${k}`, d] as const))
    assert.deepEqual(consultas.filter(([k, d]) => !(k in exemplos) && !validarArgs(d, []).ok).map(([k]) => k), [], 'consulta nova com argumento obrigatório: dê um exemplo aqui')
    const { ler } = await import('../../database/sql')
    const foto = () => ler((c) => ['trips', 'trip_documents', 'calendar_events', 'contacts'].map((t) => JSON.stringify(c.all(`SELECT * FROM ${t}`))).join('\n'))
    const antes = await foto()
    for (const [k] of consultas) assert.ok(Array.isArray(await handlers.get(k)!(null, ...(exemplos[k] ?? []))), k)
    assert.equal(await foto(), antes)
  })

  it('fronteira: o que os clientes mandam passa; tipo errado, tamanho demais e id inválido não', () => {
    const { create, update } = contratoTrips.canais
    assert.equal(validarArgs(create, [null, 'd', null, null, null, 'BRL', 'planned']).ok, true)
    assert.equal(validarArgs(update, [1, 'o', 'd', '2026-01-01', '2026-01-02', 1500.5, 'EUR', 'done']).ok, true)
    assert.equal(validarArgs(update, [1, 'o', 'd', null, null, 'mil', 'EUR', 'done']).ok, false, 'orçamento não numérico')
    assert.equal(validarArgs(update, [1, 'o', 'd', null, null, null, 'BRL', 'status-antigo']).ok, true, 'status gravado fora da lista continua editável')
    assert.equal(validarArgs(contratoTripDocs.canais.set, [1, 'visto', 2]).ok, false)
    assert.equal(validarArgs(contratoCalendar.canais.create, ['t', '2026-01-01T10:00:00.000Z', null, null]).ok, true)
    assert.equal(validarArgs(contratoCalendar.canais.upcoming, ['2026-01-01', 0]).ok, false)
    assert.equal(validarArgs(contratoContacts.canais.update, [1, 'n', null, null, null, null, null, null, null, null]).ok, true)
    assert.equal(validarArgs(contratoContacts.canais.create, ['x'.repeat(501), null, null, null, null, null, null, null]).ok, false)
    assert.equal(validarArgs(contratoContacts.canais.log, [0]).ok, false)
  })

  it('canais continuam remotos (nenhum vira local) e exclusões pedem aprovação humana', () => {
    for (const c of CONTRATOS) for (const d of Object.values(c.canais)) assert.notEqual((d as { visibilidade?: string }).visibilidade, 'local')
    for (const d of [contratoTrips.canais.delete, contratoCalendar.canais.delete, contratoContacts.canais.delete]) assert.equal(d.agente.aprovacaoHumana, true)
  })
})
