// Notas de projeto: o retorno de saveProjectNote é a nota gravada, qualquer que seja o tipo. Só pasta temporária.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { setConfig } from '../../config'
import * as dbm from '../../database/db'
import * as sql from '../../database/sql'
import * as projetos from '../repo'

before(() => {
  dbm.closeDb()
  setConfig({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-notas-')) })
})
after(() => dbm.closeDb())

describe('saveProjectNote', () => {
  for (const kind of ['nota', 'decisao', 'link'] as const) {
    it(`tipo '${kind}': devolve a própria nota criada`, async () => {
      const p = await projetos.createProject(`p-${kind}`, null, null, '#123456')
      const r = await projetos.saveProjectNote({ projectId: p.id, kind, title: `Título ${kind}`, body: 'corpo', url: null, pinned: 1 })
      assert.equal(r.kind, kind)
      assert.equal(r.title, `Título ${kind}`)
      assert.equal(r.projectId, p.id)
      const gravada = await sql.ler((c) => c.one<{ id: number }>('SELECT id FROM project_notes WHERE projectId = ? AND kind = ?', [p.id, kind]))
      assert.equal(r.id, gravada?.id)
      const eventos = await sql.ler((c) => c.all<{ kind: string; text: string }>('SELECT kind, text FROM project_events WHERE projectId = ?', [p.id]))
      // só a decisão entra no histórico
      assert.deepEqual(eventos, kind === 'decisao' ? [{ kind: 'decisao', text: 'Título decisao' }] : [])
    })
  }
  it('editar uma decisão devolve a nota editada', async () => {
    const p = await projetos.createProject('p-editar', null, null, '#123456')
    const d = await projetos.saveProjectNote({ projectId: p.id, kind: 'decisao', title: 'Antes', body: null, url: null })
    const r = await projetos.saveProjectNote({ id: d.id, projectId: p.id, kind: 'decisao', title: 'Depois', body: null, url: null })
    assert.deepEqual([r.id, r.title], [d.id, 'Depois'])
  })
})
