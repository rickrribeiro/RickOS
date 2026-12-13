// Tudo-ou-nada das operações que escrevem mais de uma vez (auditoria da API legada, fechamento da Fase 2b).
// Cada caso interrompe a operação na ÚLTIMA escrita com um gatilho do próprio SQLite (RAISE(ABORT)): as escritas
// anteriores já rodaram, então sem transação elas ficariam no banco. O banco inteiro tem de ficar igual ao de antes.
// Roda nos dois motores; só pasta temporária.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { setConfig } from '../config'
import * as dbm from '../database/db'
import * as sql from '../database/sql'
import * as q from '../database/queries'

before(() => {
  dbm.closeDb()
  setConfig({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-atomicidade-')) })
})
after(() => dbm.closeDb())

/** Fotografia de todas as tabelas (linhas em ordem de rowid). */
async function foto(): Promise<string> {
  return sql.ler((c) => {
    const tabelas = c.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    return JSON.stringify(tabelas.map((t) => [t.name, c.all(`SELECT * FROM "${t.name}" ORDER BY rowid`)]))
  })
}

/** Interrompe `chamar` no ponto do gatilho e exige que nada tenha mudado. */
async function interrompido(gatilho: string, chamar: () => Promise<unknown>): Promise<void> {
  await sql.tx((c) => c.run(`CREATE TRIGGER teste_interromper ${gatilho} BEGIN SELECT RAISE(ABORT, 'interrompido pelo teste'); END`))
  try {
    const antes = await foto()
    await assert.rejects(chamar(), /interrompido pelo teste/)
    assert.equal(await foto(), antes, 'uma parte da operação ficou gravada')
  } finally {
    await sql.tx((c) => c.run('DROP TRIGGER IF EXISTS teste_interromper'))
  }
}

const inserir = (sqlTexto: string, params: sql.Valor[] = []): Promise<number> => sql.tx((c) => c.run(sqlTexto, params).lastInsertRowid)

export interface Caso {
  nome: string
  gatilho: string
  /** Prepara os dados e devolve a chamada a interromper. */
  preparar: () => Promise<() => Promise<unknown>>
}

export function rodarCasos(titulo: string, casos: Caso[]): void {
  describe(titulo, () => {
    for (const caso of casos) {
      it(`${caso.nome}: interrompida na última escrita, nada fica gravado`, async () => {
        const chamar = await caso.preparar()
        await interrompido(caso.gatilho, chamar)
        await chamar() // sem o gatilho, a mesma operação conclui (o caso exercita o caminho certo)
      })
    }
  })
}

const projeto = async (): Promise<q.DbProject> => q.createProject(`p-${Math.random()}`, null, null, '#123456')

rodarCasos('atomicidade · projetos e tags', [
  {
    nome: 'deleteTag',
    gatilho: 'BEFORE DELETE ON tags',
    preparar: async () => {
      const tag = await q.createTag(`t-${Math.random()}`, '#111111', 1)
      await inserir('INSERT INTO tasks (title, tagId, startTime) VALUES (?, ?, ?)', ['tarefa', tag.id, '2026-01-01T10:00:00.000Z'])
      return () => q.deleteTag(tag.id)
    }
  },
  {
    nome: 'setProjectRepos',
    gatilho: 'BEFORE INSERT ON project_repos WHEN NEW.sortOrder = 1',
    preparar: async () => {
      const p = await projeto()
      await q.setProjectRepos(p.id, [{ name: 'antigo', path: '/caminho/sintetico/antigo', githubRepoUrl: null }])
      return () =>
        q.setProjectRepos(p.id, [
          { name: 'a', path: '/caminho/sintetico/a', githubRepoUrl: null },
          { name: 'b', path: '/caminho/sintetico/b', githubRepoUrl: null }
        ])
    }
  },
  {
    nome: 'deleteProject',
    gatilho: 'BEFORE DELETE ON projects',
    preparar: async () => {
      const p = await projeto()
      await q.setProjectRepos(p.id, [{ name: 'a', path: '/caminho/sintetico/a', githubRepoUrl: null }])
      await q.createAgent('agente', null, null, 'prompt', '[]', '[]', p.id)
      return () => q.deleteProject(p.id)
    }
  },
  {
    nome: 'setProjectStatus',
    gatilho: "BEFORE INSERT ON project_events WHEN NEW.kind = 'proxima_acao'",
    preparar: async () => {
      const p = await projeto()
      return () => q.setProjectStatus(p.id, 'pausado', { reason: 'motivo', nextAction: 'próximo passo' })
    }
  },
  {
    nome: 'completeNextAction',
    gatilho: "BEFORE INSERT ON project_events WHEN NEW.kind = 'proxima_acao'",
    preparar: async () => {
      const p = await projeto()
      await q.setProjectStatus(p.id, 'foco', { nextAction: 'primeira' })
      return () => q.completeNextAction(p.id, 'segunda')
    }
  },
  {
    nome: 'createProjectCycle',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const p = await projeto()
      return () => q.createProjectCycle(p.id, 'ciclo', null, '2026-01-01', '2026-02-01')
    }
  },
  {
    nome: 'extendProjectCycle',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const c = await q.createProjectCycle((await projeto()).id, 'ciclo', null, '2026-01-01', '2026-02-01')
      return () => q.extendProjectCycle(c.id, '2026-03-01', 'motivo')
    }
  },
  {
    nome: 'closeProjectCycle',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const c = await q.createProjectCycle((await projeto()).id, 'ciclo', null, '2026-01-01', '2026-02-01')
      return () => q.closeProjectCycle(c.id, 'concluido', null)
    }
  },
  {
    nome: 'deleteProjectCycle',
    gatilho: 'BEFORE DELETE ON project_cycles',
    preparar: async () => {
      const p = await projeto()
      const c = await q.createProjectCycle(p.id, 'ciclo', null, '2026-01-01', '2026-02-01')
      const m = await q.createProjectMilestone(p.id, 'marco', null)
      await sql.tx((cx) => cx.run('UPDATE project_milestones SET cycleId = ? WHERE id = ?', [c.id, m.id]))
      return () => q.deleteProjectCycle(c.id)
    }
  },
  {
    nome: 'saveProjectNote (decisão)',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const p = await projeto()
      return () => q.saveProjectNote({ projectId: p.id, kind: 'decisao', title: 'decisão', body: null, url: null })
    }
  },
  {
    nome: 'linkTodosToProject',
    gatilho: 'BEFORE UPDATE OF projectId ON todos WHEN NEW.title = ' + "'segunda'",
    preparar: async () => {
      const p = await projeto()
      const a = await q.createTodo('primeira', null, 'todo', 'manual')
      const b = await q.createTodo('segunda', null, 'todo', 'manual')
      return () => q.linkTodosToProject([a.id, b.id], p.id)
    }
  }
])
