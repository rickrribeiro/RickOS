// L4 — operações da rotina: recorrência, consumo, fila, radar e filtros salvos. Banco temporário, dados sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-rotina-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let rot: typeof import('../rotina')
let repo: typeof import('../repo')
let db: typeof import('../../database/db')

before(async () => {
  rot = await import('../rotina')
  repo = await import('../repo')
  db = await import('../../database/db')
})
beforeEach(async () => {
  const d = await db.getDb()
  for (const t of ['link_radar_state', 'link_saved_filters', 'link_tag_map', 'links']) d.run(`DELETE FROM ${t}`)
  repo.definirRelogio(null)
})
const HOJE = '2026-06-10'

describe('para abrir hoje', () => {
  it('abrir pelo rickOS conclui a ocorrência; pular/adiar; regra nova limpa adiamento', async () => {
    const l = await repo.criar({ url: 'https://example.com/diario', purpose: 'primary', recurrence: { tipo: 'diaria', inicio: '2026-06-01' } })
    await repo.criar({ url: 'https://example.com/sem-regra', purpose: 'primary' })
    let [item] = await rot.paraHoje(HOJE)
    assert.equal((await rot.paraHoje(HOJE)).length, 1)
    assert.equal(item.pendente, true)
    await repo.registrarAberturas([l.id], HOJE)
    ;[item] = await rot.paraHoje(HOJE)
    assert.deepEqual([item.pendente, item.link.recurLastOutcome, item.link.consumeState], [false, 'done', null], 'abrir não mexe em consumo')
    await rot.resolverRecorrencia(l.id, 'pular', '2026-06-11')
    assert.equal((await rot.paraHoje('2026-06-11'))[0].link.recurLastOutcome, 'skipped')
    await rot.adiarRecorrencia(l.id, '2026-06-14', '2026-06-12')
    assert.equal((await rot.paraHoje('2026-06-12'))[0].pendente, false)
    await assert.rejects(rot.adiarRecorrencia(l.id, '2026-06-12', '2026-06-12'), 'adiar exige data futura')
    await repo.atualizar(l.id, { recurrence: { tipo: 'semanal', dias: [5], inicio: '2026-06-12' } })
    assert.equal((await repo.obter(l.id)).recurSnoozedUntil, null)
  })
})

describe('consumo e fila', () => {
  it('concluir: consumido, sai da fila e vai para o destino', async () => {
    const a = await repo.criar({ url: 'https://example.com/a', purpose: 'later' })
    const b = await repo.criar({ url: 'https://example.com/b', purpose: 'later' })
    const c = await repo.criar({ url: 'https://example.com/c', purpose: 'later', consumeIntent: 'ler' })
    await rot.adicionarFila([a.id, b.id, c.id])
    await rot.adicionarFila([a.id]) // já está: não muda de lugar
    await rot.reordenarFila([c.id, a.id, b.id])
    assert.deepEqual((await rot.listarFila()).map((l) => l.id), [c.id, a.id, b.id])
    assert.equal((await repo.obter(a.id)).consumeState, 'pending')
    const r = await rot.concluirConsumo(c.id, 'library')
    assert.deepEqual([r.consumeState, r.purpose, r.queuePosition, !!r.consumedAt, r.consumeIntent], ['done', 'library', null, true, 'ler'])
    assert.ok((await rot.concluirConsumo(a.id, 'arquivar')).archivedAt)
    await rot.removerFila([b.id])
    assert.deepEqual(await rot.listarFila(), [])
    await assert.rejects(rot.concluirConsumo(b.id, 'excluir'))
  })
})

describe('radar', () => {
  it('regras com limiares; biblioteca e arquivados fora; adiar por regra', async () => {
    repo.definirRelogio(() => new Date('2026-04-01T12:00:00Z'))
    const velho = await repo.criar({ url: 'https://example.com/inbox-velho' })
    const later = await repo.criar({ url: 'https://example.com/later', purpose: 'later' })
    const lib = await repo.criar({ url: 'https://example.com/lib', purpose: 'library' })
    const arq = await repo.criar({ url: 'https://example.com/arq' })
    await repo.arquivar(arq.id, true)
    const andamento = await repo.criar({ url: 'https://example.com/andamento', purpose: 'later', consumeState: 'in_progress' })
    await rot.adicionarFila([lib.id])
    repo.definirRelogio(() => new Date('2026-06-09T12:00:00Z'))
    await repo.criar({ url: 'https://example.com/inbox-novo' })
    const g = Object.fromEntries((await rot.radar(HOJE)).map((x) => [x.regra, x.itens.map((l) => l.id)]))
    assert.deepEqual(g.inbox_antigo, [velho.id])
    assert.deepEqual(g.ver_depois_esquecido, [later.id])
    assert.deepEqual(g.em_andamento_parado, [andamento.id])
    assert.deepEqual(g.fila_parada, [], 'biblioteca nunca entra')
    const g90 = Object.fromEntries((await rot.radar(HOJE, { ver_depois_esquecido: 90 })).map((x) => [x.regra, x.itens.length]))
    assert.equal(g90.ver_depois_esquecido, 0)
    await rot.adiarRadar(velho.id, 'inbox_antigo', '2026-06-20', HOJE)
    const depois = Object.fromEntries((await rot.radar(HOJE)).map((x) => [x.regra, x.itens.map((l) => l.id)]))
    assert.deepEqual(depois.inbox_antigo, [])
    assert.equal((await repo.obter(velho.id)).purpose, 'inbox', 'adiar não muda o link')
    assert.ok(Object.fromEntries((await rot.radar('2026-06-20')).map((x) => [x.regra, x.itens.map((l) => l.id)])).inbox_antigo.includes(velho.id), 'volta depois da data')
  })
})

describe('filtros salvos', () => {
  it('cria (só chaves conhecidas), fixa, renomeia, reordena e exclui', async () => {
    const f = await rot.criarFiltro('Vídeos', { finalidades: ['later'], termo: 'x', injetado: 1 })
    assert.deepEqual(f.query, { finalidades: ['later'], termo: 'x' })
    const g = await rot.criarFiltro('Docs', { dominio: 'example.com' }, true)
    assert.equal(g.pinned, true)
    assert.equal((await rot.atualizarFiltro(f.id, { name: 'Vídeos curtos', pinned: true })).name, 'Vídeos curtos')
    assert.deepEqual((await rot.reordenarFiltros([g.id, f.id])).map((x) => x.id), [g.id, f.id])
    await rot.excluirFiltro(g.id)
    assert.equal((await rot.listarFiltros()).length, 1)
    await assert.rejects(rot.criarFiltro('', {}))
  })
})
