import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import { ESTADOS_LEGADOS, contarEstadosLegados } from '../../scripts/estados-legados'

/** O levantamento do runbook acha cada estado legado no schema real (uma coluna errada viraria 0 em silêncio). */
describe('estados legados recusados pelos contratos (Fases 4, 5 e 5b)', () => {
  after(() => dbm.closeDb())

  it('banco novo: tudo zero; banco com um caso de cada: cada contagem > 0', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-legados-'))
    setConfig({ dataDir: dir })
    await dbm.getDb()
    dbm.closeDb()
    assert.ok(Object.values(contarEstadosLegados(path.join(dir, 'timetracker.db'))).every((n) => n === 0))

    const c = await dbm.getDb()
    const agora = new Date().toISOString()
    const x = (n: number): string => 'x'.repeat(n)
    c.run(`INSERT INTO scheduled_jobs (name, prompt, hour, enabled, createdAt) VALUES ('a', 'p', 30, 1, ?), ('b', 'p', 7, 2, ?), (?, 'p', 7, 1, ?)`, [agora, agora, x(501), agora])
    c.run(`INSERT INTO rules (type, enabled, params, createdAt) VALUES ('due_flashcards', 1, ?, ?)`, [x(4_001), agora])
    c.run(`INSERT INTO habits (name, frequency, target, active) VALUES ('h', 'daily', 1, 5)`)
    c.run(`INSERT INTO goals (month, title, kind, target, current, unit, done, createdAt) VALUES ('2026-12', 'g', 'free', 1, 0, ?, 0, ?)`, [x(101), agora])
    c.run(`INSERT INTO skills (id, name, tags, content, createdAt, updatedAt) VALUES (?, 's', '[]', '', ?, ?), ('s2', 's', '[]', '', ?, ?)`, [x(201), agora, agora, agora, agora])
    c.run(`UPDATE skills SET description = ? WHERE id = 's2'`, [x(2_001)])
    c.run(`INSERT INTO agents (id, name, systemPrompt, createdAt, updatedAt, projectId) VALUES ('a1', 'a', '', ?, ?, 0)`, [agora, agora])
    // tarefas: uma válida (não conta), uma com prioridade real, uma com título de 1001 emojis (2002 unidades UTF-16,
    // 1001 caracteres para o length() do SQLite: só o validador real a pega)
    c.run(`INSERT INTO tags (name, color, isProductive) VALUES (?, '#000000', 1), ('ok', '#000000', 7)`, ['x'.repeat(501)])
    c.run(`INSERT INTO tasks (title, tagId, startTime) VALUES ('ok', 1, '2026-01-01T10:00:00.000Z'), ('tag zero', 0, '2026-01-01T10:00:00.000Z')`)
    c.run(`INSERT INTO todos (title, status, priority, createdAt) VALUES ('ok', 'todo', 1, ?), ('p', 'todo', 1.5, ?), (?, 'inbox', 0, ?)`, [agora, agora, '😀'.repeat(1_001), agora])
    // finanças: uma válida de cada (não conta) e uma legada
    c.run(`INSERT INTO categories (name, type, color) VALUES ('ok', 'expense', '#000000'), (?, 'expense', '#000000')`, [x(501)])
    c.run(`INSERT INTO transactions (accountId, categoryId, amount, currency, type, description, date) VALUES (NULL, NULL, 0.1, 'BRL', 'expense', 'ok', '2026-01-01'), (NULL, NULL, 1, 'BRL', 'outro-tipo-antigo', ?, '2026-01-01')`, [x(10_001)])
    c.run(`INSERT INTO finance_rules (categoryId, keywords, active, position, createdAt) VALUES (1, 'ok', 1, 0, ?), (0, 'k', 0, 1, ?)`, [agora, agora])
    c.run(`INSERT INTO investment_groups (key, label, icon, sortOrder, builtin) VALUES ('gx', 'ok', ?, 99, 0)`, [x(65)])
    c.run(`INSERT INTO investments (name, amount, currency) VALUES ('ok', 1, 'BRL'), (?, 1, 'BRL')`, [x(501)])
    // projetos: um válido de cada (não conta) e um legado
    c.run(`INSERT INTO projects (name, color, archived, stage) VALUES ('ok', '#000000', 0, 'ideia'), ('arq', '#000000', 2, 'ideia')`)
    c.run(`INSERT INTO project_milestones (projectId, title, cycleId, createdAt) VALUES (1, 'ok', NULL, ?), (1, 'm', 0, ?)`, [agora, agora])
    c.run(`INSERT INTO project_cycles (projectId, name, startDate, createdAt) VALUES (1, 'ok', '2026-01-01', ?), (1, ?, '2026-01-01', ?)`, [agora, x(501), agora])
    c.run(`INSERT INTO project_notes (projectId, kind, title, pinned, createdAt) VALUES (1, 'nota', 'ok', 0, ?), (1, 'tipo-antigo', 'ok', 0, ?), (1, 'nota', 'n', 5, ?)`, [agora, agora, agora])
    // contatos e viagens (Fase 7): um válido de cada (não conta) e um legado
    c.run(`INSERT INTO contacts (name, createdAt) VALUES ('ok', ?), (?, ?)`, [agora, x(501), agora])
    c.run(`INSERT INTO trips (destination, currency, status) VALUES ('ok', 'BRL', 'planned'), ('d', ?, 'planned')`, [x(65)])
    c.run(`INSERT INTO trip_documents (tripId, item, checked) VALUES (1, 'ok', 0), (1, ?, 1)`, [x(501)])
    dbm.closeDb()

    const r = contarEstadosLegados(path.join(dir, 'timetracker.db'))
    for (const e of ESTADOS_LEGADOS) assert.ok(r[e.id] > 0, `${e.id} não detectado`)
    assert.equal(r['agendamento-hora-fora-0-23'], 1)
    assert.equal(r['tarefa-campos'], 2)
    assert.equal(r['tag-campos'], 1, 'produtividade 7 é inteiro: continua editável; só o nome longo conta')
    assert.equal(r['tarefa-cronometrada-campos'], 1)
    assert.equal(r['categoria-campos'], 1)
    assert.equal(r['transacao-campos'], 1, 'tipo antigo continua editável; só a descrição longa conta')
    assert.equal(r['regra-financeira-campos'], 1)
    assert.equal(r['grupo-investimento-campos'], 1)
    assert.equal(r['investimento-nome'], 1)
    assert.equal(r['projeto-campos'], 1)
    assert.equal(r['marco-campos'], 1)
    assert.equal(r['ciclo-campos'], 1)
    assert.equal(r['nota-de-projeto-campos'], 1, 'tipo antigo continua editável; só fixada = 5 conta')
    assert.equal(r['contato-campos'], 1)
    assert.equal(r['viagem-campos'], 1, 'status e moeda são texto livre: só a moeda longa conta')
    assert.equal(r['documento-de-viagem-item'], 1)
  })
})
