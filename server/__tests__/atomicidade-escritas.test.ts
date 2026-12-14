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
import * as viagens from '../viagens/repo'
import * as calendario from '../calendario/repo'
import * as issues from '../projetos/issues'
import * as topicos from '../estudos/topicos'
import * as tarefas from '../tarefas/repo'
import * as timetracker from '../timetracker/repo'
import * as financas from '../financas/repo'
import * as projetos from '../projetos/repo'
import * as agentes from '../agentes/repo'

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

const projeto = async (): Promise<projetos.DbProject> => projetos.createProject(`p-${Math.random()}`, null, null, '#123456')

rodarCasos('atomicidade · projetos e tags', [
  {
    nome: 'deleteTag',
    gatilho: 'BEFORE DELETE ON tags',
    preparar: async () => {
      const tag = await timetracker.createTag(`t-${Math.random()}`, '#111111', 1)
      await inserir('INSERT INTO tasks (title, tagId, startTime) VALUES (?, ?, ?)', ['tarefa', tag.id, '2026-01-01T10:00:00.000Z'])
      return () => timetracker.deleteTag(tag.id)
    }
  },
  {
    nome: 'setProjectRepos',
    gatilho: 'BEFORE INSERT ON project_repos WHEN NEW.sortOrder = 1',
    preparar: async () => {
      const p = await projeto()
      await projetos.setProjectRepos(p.id, [{ name: 'antigo', path: '/caminho/sintetico/antigo', githubRepoUrl: null }])
      return () =>
        projetos.setProjectRepos(p.id, [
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
      await projetos.setProjectRepos(p.id, [{ name: 'a', path: '/caminho/sintetico/a', githubRepoUrl: null }])
      await agentes.createAgent('agente', null, null, 'prompt', '[]', '[]', p.id)
      return () => projetos.deleteProject(p.id)
    }
  },
  {
    // Fusão de projetos (multidomínio: move tarefas, horas, tags, conversas e uso de IA; dono: projetos)
    nome: 'absorbProject',
    gatilho: 'BEFORE DELETE ON projects',
    preparar: async () => {
      const destino = await projeto()
      const antigo = await projeto()
      await sql.tx((c) => c.run("UPDATE projects SET description = 'texto do antigo' WHERE id = ?", [antigo.id]))
      await inserir("INSERT INTO todos (title, status, projectId, createdAt) VALUES ('t', 'todo', ?, '2026-01-01T00:00:00.000Z')", [antigo.id])
      await inserir("INSERT INTO tasks (title, startTime, projectId) VALUES ('h', '2026-01-01T10:00:00.000Z', ?)", [antigo.id])
      await inserir("INSERT INTO project_milestones (projectId, title, createdAt) VALUES (?, 'marco', '2026-01-01T00:00:00.000Z')", [antigo.id])
      return () => projetos.absorbProject(destino.id, antigo.id)
    }
  },
  {
    nome: 'setProjectStatus',
    gatilho: "BEFORE INSERT ON project_events WHEN NEW.kind = 'proxima_acao'",
    preparar: async () => {
      const p = await projeto()
      return () => projetos.setProjectStatus(p.id, 'pausado', { reason: 'motivo', nextAction: 'próximo passo' })
    }
  },
  {
    nome: 'completeNextAction',
    gatilho: "BEFORE INSERT ON project_events WHEN NEW.kind = 'proxima_acao'",
    preparar: async () => {
      const p = await projeto()
      await projetos.setProjectStatus(p.id, 'foco', { nextAction: 'primeira' })
      return () => projetos.completeNextAction(p.id, 'segunda')
    }
  },
  {
    nome: 'createProjectCycle',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const p = await projeto()
      return () => projetos.createProjectCycle(p.id, 'ciclo', null, '2026-01-01', '2026-02-01')
    }
  },
  {
    nome: 'extendProjectCycle',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const c = await projetos.createProjectCycle((await projeto()).id, 'ciclo', null, '2026-01-01', '2026-02-01')
      return () => projetos.extendProjectCycle(c.id, '2026-03-01', 'motivo')
    }
  },
  {
    nome: 'closeProjectCycle',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const c = await projetos.createProjectCycle((await projeto()).id, 'ciclo', null, '2026-01-01', '2026-02-01')
      return () => projetos.closeProjectCycle(c.id, 'concluido', null)
    }
  },
  {
    nome: 'deleteProjectCycle',
    gatilho: 'BEFORE DELETE ON project_cycles',
    preparar: async () => {
      const p = await projeto()
      const c = await projetos.createProjectCycle(p.id, 'ciclo', null, '2026-01-01', '2026-02-01')
      const m = await projetos.createProjectMilestone(p.id, 'marco', null)
      await sql.tx((cx) => cx.run('UPDATE project_milestones SET cycleId = ? WHERE id = ?', [c.id, m.id]))
      return () => projetos.deleteProjectCycle(c.id)
    }
  },
  {
    nome: 'saveProjectNote (decisão)',
    gatilho: 'BEFORE INSERT ON project_events',
    preparar: async () => {
      const p = await projeto()
      return () => projetos.saveProjectNote({ projectId: p.id, kind: 'decisao', title: 'decisão', body: null, url: null })
    }
  },
  {
    nome: 'linkTodosToProject',
    gatilho: 'BEFORE UPDATE OF projectId ON todos WHEN NEW.title = ' + "'segunda'",
    preparar: async () => {
      const p = await projeto()
      const a = await tarefas.createTodo('primeira', null, 'todo', 'manual')
      const b = await tarefas.createTodo('segunda', null, 'todo', 'manual')
      return () => projetos.linkTodosToProject([a.id, b.id], p.id)
    }
  }
])

const transacao = (descricao: string, tipo = 'expense'): Promise<financas.DbTransaction> => financas.createTransaction(null, null, 10, 'BRL', tipo, descricao, '2026-01-15')
const investimento = (): Promise<financas.DbInvestment> => financas.createInvestment(`i-${Math.random()}`, null, 100, 'BRL', '2026-01')
const movimento = (externalId: string): financas.DbInvestmentMovement =>
  ({ externalId, externalInvestmentId: 'inv-sintetico', investmentName: 'fundo', investmentKind: 'fund', date: '2026-01-10', type: 'buy', movementType: 'buy', amount: 1, netAmount: 1, quantity: 1 }) as financas.DbInvestmentMovement

describe('time tracker · começar uma tarefa', () => {
  it('se a criação falhar, a que estava rodando continua rodando; sem falha, só a nova fica ativa', async () => {
    // Antes da Fase 5b o canal tasks:start encerrava as ativas e criava a nova em dois autocommits: uma falha na
    // criação deixava o cronômetro parado e nenhuma tarefa rodando.
    const anterior = await timetracker.createTask('rodando', null, null, '2026-03-01T08:00:00.000Z')
    await interrompido('BEFORE INSERT ON tasks', () => timetracker.startTask('nova', null, null, '2026-03-01T09:00:00.000Z'))
    const nova = await timetracker.startTask('nova', null, null, '2026-03-01T09:00:00.000Z')
    const ativas = await sql.ler((c) => c.all<{ id: number }>('SELECT id FROM tasks WHERE endTime IS NULL'))
    assert.deepEqual(ativas, [{ id: nova.id }])
    const fim = await sql.ler((c) => c.one<{ endTime: string }>('SELECT endTime FROM tasks WHERE id = ?', [anterior.id]))
    assert.equal(fim?.endTime, '2026-03-01T09:00:00.000Z')
  })
})

describe('viagens · apagar uma viagem', () => {
  // como no boot: Passagens se liga à exclusão de viagens ao registrar os canais dela
  before(async () => (await import('../flights/publico')).ligarPassagensAsViagens())
  const montar = async (): Promise<number> => {
    const t = await viagens.createTrip(null, 'Destino sintético', null, null, null, 'BRL', 'planned')
    await viagens.setTripDocument(t.id, 'passaporte', 1)
    await viagens.setTripDocument(t.id, 'visto', 0)
    await inserir("INSERT INTO flight_monitors (name, tripId, config, createdAt, updatedAt) VALUES ('monitor sintético', ?, '{}', 'x', 'x')", [t.id])
    await inserir("INSERT INTO flight_watches (tripId, origin, destination) VALUES (?, 'AAA', 'BBB')", [t.id])
    return t.id
  }
  const restos = (id: number): Promise<unknown> =>
    sql.ler((c) => ({
      viagem: c.one<{ n: number }>('SELECT COUNT(*) AS n FROM trips WHERE id = ?', [id])!.n,
      documentos: c.one<{ n: number }>('SELECT COUNT(*) AS n FROM trip_documents WHERE tripId = ?', [id])!.n,
      monitores: c.all<{ tripId: number | null }>("SELECT tripId FROM flight_monitors WHERE name = 'monitor sintético'").filter((m) => m.tripId === id).length,
      alertas: c.one<{ n: number }>('SELECT COUNT(*) AS n FROM flight_watches WHERE tripId = ?', [id])!.n,
      fkCheck: c.all('PRAGMA foreign_key_check').length
    }))
  for (const fk of ['OFF', 'ON'] as const) {
    it(`com foreign_keys ${fk}: documentos e alertas antigos saem, monitores perdem o vínculo, nada órfão`, async () => {
      // Antes da Fase 5b, com as FKs desligadas (padrão), os documentos da viagem ficavam órfãos.
      const id = await montar()
      const banco = await dbm.getDb()
      banco.run(`PRAGMA foreign_keys = ${fk}`)
      try {
        await viagens.deleteTrip(id)
      } finally {
        banco.run('PRAGMA foreign_keys = OFF')
      }
      assert.deepEqual(await restos(id), { viagem: 0, documentos: 0, monitores: 0, alertas: 0, fkCheck: 0 })
    })
  }
  it('interrompida na exclusão da viagem, nada fica gravado', async () => {
    const id = await montar()
    await interrompido('BEFORE DELETE ON trips', () => viagens.deleteTrip(id))
  })
})

rodarCasos('atomicidade · finanças', [
  {
    nome: 'deleteCategory',
    gatilho: 'BEFORE DELETE ON categories',
    preparar: async () => {
      const cat = await financas.createCategory(`c-${Math.random()}`, 'expense', '#222222')
      await financas.createFinanceRule(cat.id, 'mercado')
      const t = await transacao('compra')
      await financas.setTransactionsCategory([{ id: t.id, categoryId: cat.id }])
      await financas.setBudget(cat.id, '2026-01', 500)
      return () => financas.deleteCategory(cat.id)
    }
  },
  {
    nome: 'moveFinanceRule',
    gatilho: 'BEFORE UPDATE OF position ON finance_rules WHEN NEW.keywords = ' + "'primeira-regra'",
    preparar: async () => {
      const cat = await financas.createCategory(`c-${Math.random()}`, 'expense', '#222222')
      await financas.createFinanceRule(cat.id, 'primeira-regra')
      await financas.createFinanceRule(cat.id, 'segunda-regra')
      const regras = await financas.getFinanceRules()
      const segunda = regras.find((r) => r.keywords === 'segunda-regra')!
      return () => financas.moveFinanceRule(segunda.id, -1)
    }
  },
  {
    nome: 'setTransactionsCategory',
    gatilho: "BEFORE UPDATE OF categoryId ON transactions WHEN NEW.description = 'segunda'",
    preparar: async () => {
      const cat = await financas.createCategory(`c-${Math.random()}`, 'expense', '#222222')
      const a = await transacao('primeira')
      const b = await transacao('segunda')
      return () => financas.setTransactionsCategory([{ id: a.id, categoryId: cat.id }, { id: b.id, categoryId: cat.id }])
    }
  },
  {
    nome: 'upsertExternalAccount',
    gatilho: 'BEFORE INSERT ON account_balance_history',
    preparar: async () => {
      const id = `conta-${Math.random()}`
      return () => financas.upsertExternalAccount(id, 'conta sintética', 'BRL', 100)
    }
  },
  {
    nome: 'upsertInvestmentMovements',
    gatilho: "BEFORE INSERT ON investment_movements WHEN NEW.externalId LIKE '%-b'",
    preparar: async () => {
      const k = Math.random()
      return () => financas.upsertInvestmentMovements([movimento(`${k}-a`), movimento(`${k}-b`)])
    }
  },
  {
    nome: 'setTransactionsRecurring',
    gatilho: "BEFORE UPDATE OF recurring ON transactions WHEN NEW.description = 'recorrente-b'",
    preparar: async () => {
      const a = await transacao('recorrente-a')
      const b = await transacao('recorrente-b')
      return () => financas.setTransactionsRecurring(new Set([a.id, b.id]))
    }
  },
  {
    nome: 'setTransactionIgnored (estorno)',
    gatilho: 'BEFORE UPDATE OF ignoredReason ON transactions',
    preparar: async () => {
      const t = await transacao('entrada', 'income')
      return () => financas.setTransactionIgnored(t.id, 'motivo')
    }
  },
  {
    nome: 'applyRefundPairs',
    gatilho: "BEFORE UPDATE ON transactions WHEN NEW.description = 'compra-estornada'",
    preparar: async () => {
      const estorno = await transacao('estorno', 'income')
      const compra = await transacao('compra-estornada')
      return () => financas.applyRefundPairs([[estorno.id, compra.id]], 'estorno', 'estornada')
    }
  },
  {
    nome: 'bulkInsertTransactions',
    gatilho: "BEFORE INSERT ON transactions WHEN NEW.description = 'lote-b'",
    preparar: async () => {
      const linha = (description: string) => ({ accountId: null, categoryId: null, amount: 1, currency: 'BRL', type: 'expense', description, date: '2026-01-01' }) as Omit<financas.DbTransaction, 'id'>
      return () => financas.bulkInsertTransactions([linha('lote-a'), linha('lote-b')])
    }
  },
  {
    nome: 'createInvestment',
    gatilho: 'BEFORE INSERT ON investment_history',
    preparar: async () => () => financas.createInvestment(`i-${Math.random()}`, null, 100, 'BRL', '2026-01')
  },
  {
    nome: 'setInvestmentValue',
    gatilho: 'BEFORE UPDATE OF amount ON investments',
    preparar: async () => {
      const i = await investimento()
      return () => financas.setInvestmentValue(i.id, '2026-02', 150)
    }
  },
  {
    nome: 'closeInvestment',
    gatilho: 'BEFORE UPDATE OF amount ON investments',
    preparar: async () => {
      const i = await investimento()
      await financas.setInvestmentValue(i.id, '2026-03', 120)
      return () => financas.closeInvestment(i.id, '2026-03')
    }
  },
  {
    nome: 'createInvestmentGroup',
    gatilho: 'BEFORE INSERT ON investment_groups',
    preparar: async () => () => financas.createInvestmentGroup(`g-${Math.random()}`, '📦')
  },
  {
    nome: 'deleteInvestmentGroup',
    gatilho: 'BEFORE DELETE ON investment_groups',
    preparar: async () => {
      const g = await financas.createInvestmentGroup(`g-${Math.random()}`, '📦')
      const i = await investimento()
      await sql.tx((c) => c.run('UPDATE investments SET groupKey = ? WHERE id = ?', [g.key, i.id]))
      return () => financas.deleteInvestmentGroup(g.key)
    }
  },
  {
    nome: 'moveInvestmentGroup',
    gatilho: 'BEFORE UPDATE OF sortOrder ON investment_groups WHEN NEW.sortOrder = (SELECT count(*) * 10 FROM investment_groups)',
    preparar: async () => {
      await financas.createInvestmentGroup(`g-${Math.random()}`, '📦')
      const grupos = await sql.ler((c) => c.all<{ key: string }>('SELECT key FROM investment_groups ORDER BY sortOrder, label'))
      return () => financas.moveInvestmentGroup(grupos[0].key, 1)
    }
  },
  {
    nome: 'setInvestmentExternal',
    gatilho: 'BEFORE UPDATE OF externalId ON investments',
    preparar: async () => {
      const i = await investimento()
      return () => financas.setInvestmentExternal(i.id, `ext-${Math.random()}`, 'nome externo', '{}', 'fund', 'nome novo')
    }
  },
  {
    nome: 'deleteInvestment',
    gatilho: 'BEFORE DELETE ON investments',
    preparar: async () => {
      const i = await investimento()
      return () => financas.deleteInvestment(i.id)
    }
  }
])

const topico = (): Promise<topicos.DbStudyTopic> => topicos.createStudyTopic(`t-${Math.random()}`, null, 'studying', null, 0, '#333333')

rodarCasos('atomicidade · estudos', [
  {
    nome: 'deleteStudyTopic',
    gatilho: 'BEFORE DELETE ON study_topics',
    preparar: async () => {
      const t = await topico()
      await inserir('INSERT INTO study_v2_topic_state (topicId, updatedAt) VALUES (?, ?)', [t.id, '2026-01-01T00:00:00.000Z'])
      await topicos.createStudyNode(t.id, null, 'nó', null, null)
      return () => topicos.deleteStudyTopic(t.id)
    }
  },
  {
    nome: 'deleteStudyNode (subárvore)',
    gatilho: "BEFORE DELETE ON study_nodes WHEN OLD.title = 'neto'",
    preparar: async () => {
      const t = await topico()
      const raiz = await topicos.createStudyNode(t.id, null, 'raiz', null, null)
      const filho = await topicos.createStudyNode(t.id, raiz.id, 'filho', null, null)
      await topicos.createStudyNode(t.id, filho.id, 'neto', null, null)
      return () => topicos.deleteStudyNode(raiz.id)
    }
  },
  {
    nome: 'reorderStudyNode',
    gatilho: "BEFORE UPDATE OF orderIndex ON study_nodes WHEN NEW.title = 'c'",
    preparar: async () => {
      const t = await topico()
      const a = await topicos.createStudyNode(t.id, null, 'a', null, null)
      await topicos.createStudyNode(t.id, null, 'b', null, null)
      await topicos.createStudyNode(t.id, null, 'c', null, null)
      return () => topicos.reorderStudyNode(a.id, null, 1)
    }
  },
  {
    nome: 'moveStudyNode',
    gatilho: "BEFORE UPDATE OF orderIndex ON study_nodes WHEN NEW.title = 'primeiro'",
    preparar: async () => {
      const t = await topico()
      await topicos.createStudyNode(t.id, null, 'primeiro', null, null)
      const segundo = await topicos.createStudyNode(t.id, null, 'segundo', null, null)
      return () => topicos.moveStudyNode(segundo.id, 'up')
    }
  },
  {
    nome: 'createStudyFlashcard',
    gatilho: 'BEFORE INSERT ON study_card_states',
    preparar: async () => {
      const t = await topico()
      return () => topicos.createStudyFlashcard(t.id, null, 'frente', 'verso')
    }
  },
  {
    nome: 'reviewStudyFlashcard',
    gatilho: 'BEFORE INSERT ON study_review_log',
    preparar: async () => {
      const t = await topico()
      const c = await topicos.createStudyFlashcard(t.id, null, 'frente', 'verso')
      return () => topicos.reviewStudyFlashcard(c.id, 2.6, 1, 1, '2026-01-02', '2026-01-01', 'good')
    }
  },
  {
    nome: 'importStudyBundle',
    gatilho: 'BEFORE INSERT ON study_card_states',
    preparar: async () => {
      const t = await topico()
      const n = await topicos.createStudyNode(t.id, null, 'nó', null, null)
      await topicos.saveStudyNote(t.id, n.id, 'nota')
      await topicos.createStudyFlashcard(t.id, n.id, 'frente', 'verso')
      const bundle = (await topicos.getStudyBundle(t.id))!
      return () => topicos.importStudyBundle(bundle)
    }
  }
])

describe('atomicidade · ler e gravar na mesma transação', () => {
  it('saveStudyNote: dois salvamentos simultâneos do mesmo nó deixam uma nota só', async () => {
    const t = await topico()
    const n = await topicos.createStudyNode(t.id, null, 'nó', null, null)
    await Promise.all([topicos.saveStudyNote(t.id, n.id, 'versão 1'), topicos.saveStudyNote(t.id, n.id, 'versão 2')])
    const notas = await sql.ler((c) => c.all<{ content: string }>('SELECT content FROM study_notes WHERE nodeId = ?', [n.id]))
    assert.equal(notas.length, 1)
    assert.equal(notas[0].content, 'versão 2', 'o último salvamento vence')
  })
})

const issue = (id: number, title: string): issues.DbGithubIssue =>
  ({ id, number: id, title, state: 'open', repo: 'exemplo/repo', url: `https://example.com/issues/${id}`, labels: '[]', milestone: null, updatedAt: '2026-01-01T00:00:00.000Z' }) as issues.DbGithubIssue

rodarCasos('atomicidade · sincronizações e registros', [
  {
    nome: 'replaceGithubIssues',
    gatilho: "BEFORE INSERT ON github_issues WHEN NEW.title = 'nova-b'",
    preparar: async () => {
      await issues.replaceGithubIssues([issue(900001, 'antiga')])
      return () => issues.replaceGithubIssues([issue(900002, 'nova-a'), issue(900003, 'nova-b')])
    }
  },
  {
    nome: 'upsertGithubIssues',
    gatilho: "BEFORE INSERT ON github_issues WHEN NEW.title = 'upsert-b'",
    preparar: async () => () => issues.upsertGithubIssues([issue(900011, 'upsert-a'), issue(900012, 'upsert-b')])
  },
  {
    nome: 'replaceGoogleEvents',
    gatilho: "BEFORE INSERT ON calendar_events WHEN NEW.title = 'evento-b'",
    preparar: async () => {
      await calendario.replaceGoogleEvents([{ title: 'evento-antigo', startTime: '2026-01-01T10:00:00.000Z', endTime: null, location: null }])
      return () =>
        calendario.replaceGoogleEvents([
          { title: 'evento-a', startTime: '2026-01-02T10:00:00.000Z', endTime: null, location: null },
          { title: 'evento-b', startTime: '2026-01-03T10:00:00.000Z', endTime: null, location: null }
        ])
    }
  },
  {
    nome: 'createExecution (uso das skills)',
    gatilho: 'BEFORE UPDATE OF usageCount ON skills',
    preparar: async () => {
      const s = await agentes.createSkill('skill', null, null, '[]', 'conteúdo')
      return () => agentes.createExecution(null, JSON.stringify([s.id]), 'pedido', 'prompt final', null)
    }
  },
  {
    nome: 'removeStayWatch',
    gatilho: 'BEFORE DELETE ON travel_stay_price_history',
    preparar: async () => {
      const id = `w-${Math.random()}`
      await inserir('INSERT INTO travel_stay_watches (id, city, createdAt) VALUES (?, ?, ?)', [id, 'Cidade Sintética', '2026-01-01T00:00:00.000Z'])
      await inserir('INSERT INTO travel_stay_price_history (watchId, checkedAt, price) VALUES (?, ?, ?)', [id, '2026-01-01T00:00:00.000Z', 100])
      return () => viagens.removeStayWatch(id)
    }
  }
])

// Operações multi-domínio (Fase 5, complemento C): o módulo dono abre a transação e o outro domínio entra pela API
// pública dele, na mesma transação. Interromper a última escrita não pode deixar a do outro domínio gravada.
rodarCasos('atomicidade · multi-domínio', [
  {
    nome: 'chats.createChatTodo (dono: chats; tarefas por inserirTarefaNaTransacao)',
    gatilho: 'BEFORE INSERT ON chat_todos',
    preparar: async () => {
      const chats = await import('../chats/repo')
      const k = `demo:${Math.random()}`
      const chatId = await inserir('INSERT INTO chats (key, providerId, accountKey, remoteId, network, createdAt) VALUES (?, ?, ?, ?, ?, ?)', [k, 'demo', 'demo:conta', k, 'whatsapp', '2026-01-01T00:00:00.000Z'])
      return () => chats.createChatTodo(chatId, 'Responder', 'nota sintética', null, null)
    }
  }
])

describe('fusão de projetos · falha ao mover uma tabela vinculada', () => {
  it('desfaz a fusão inteira: nada de órfãos, o projeto antigo continua lá, e o erro chega a quem chamou', async () => {
    // Antes da Fase 5b um try/catch por tabela engolia o erro: a fusão concluía e os marcos do antigo ficavam órfãos.
    const destino = await projeto()
    const antigo = await projeto()
    await inserir("INSERT INTO project_milestones (projectId, title, createdAt) VALUES (?, 'marco do antigo', '2026-01-01T00:00:00.000Z')", [antigo.id])
    await inserir("INSERT INTO todos (title, projectId, createdAt) VALUES ('tarefa do antigo', ?, '2026-01-01T00:00:00.000Z')", [antigo.id])
    await interrompido('BEFORE UPDATE ON project_milestones', () => projetos.absorbProject(destino.id, antigo.id))
    const marcos = await sql.ler((c) => c.all<{ projectId: number }>("SELECT projectId FROM project_milestones WHERE title = 'marco do antigo'"))
    assert.deepEqual(marcos, [{ projectId: antigo.id }])
    await projetos.absorbProject(destino.id, antigo.id)
    const depois = await sql.ler((c) => ({
      marcos: c.all<{ projectId: number }>("SELECT projectId FROM project_milestones WHERE title = 'marco do antigo'"),
      tarefas: c.all<{ projectId: number }>("SELECT projectId FROM todos WHERE title = 'tarefa do antigo'"),
      antigo: c.one<{ n: number }>('SELECT COUNT(*) AS n FROM projects WHERE id = ?', [antigo.id])!.n
    }))
    assert.deepEqual(depois, { marcos: [{ projectId: destino.id }], tarefas: [{ projectId: destino.id }], antigo: 0 })
  })
})

describe('próxima ação pelo patch (linkTodo)', () => {
  it('interrompida no histórico, desfaz a tarefa criada e o projeto; sem interrupção, grava as três coisas', async () => {
    // Antes da Fase 5b: tarefa, projeto e histórico em autocommits separados (o detector acusava; em produção uma
    // interrupção deixava a tarefa criada e o projeto sem histórico).
    const p = await projeto()
    await interrompido('BEFORE INSERT ON project_events', () => projetos.patchProject(p.id, { nextAction: 'passo sintético' }, { linkTodo: true }))
    const r = await projetos.patchProject(p.id, { nextAction: 'passo sintético' }, { linkTodo: true })
    assert.ok(r.nextActionTodoId)
    const gravado = await sql.ler((c) => ({
      tarefa: c.one<{ title: string; projectId: number }>('SELECT title, projectId FROM todos WHERE id = ?', [r.nextActionTodoId!]),
      eventos: c.all<{ kind: string }>('SELECT kind FROM project_events WHERE projectId = ?', [p.id]).map((e) => e.kind)
    }))
    assert.deepEqual(gravado, { tarefa: { title: 'passo sintético', projectId: p.id }, eventos: ['proxima_acao'] })
  })
})
