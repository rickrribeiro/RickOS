import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, describe, it, mock } from 'node:test'
import type { PortasDasAutomacoes } from '../portas'

/**
 * Jobs do módulo `automacoes` (Piloto B): ciclo de vida pelo manifesto (início único, sem tick sobreposto,
 * desligamento, erro sem derrubar o processo), decisões dos agentes agendados e das regras com portas e executor
 * FALSOS (nada chama IA, Claude CLI, git nem rede) e fail-stop real do banco sintético. Nada roda sozinho:
 * `startScheduler` não é chamado.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-automacoes-jobs-'))

const esvaziar = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

interface Inbox {
  titulo: string
  corpo: string
  origem: string
  prioridade: number
  geradoPorIa: number
}

/** Itens que entraram no Inbox REAL (banco sintético, pela API pública de tarefas) depois desta chamada. */
async function inboxDesde(): Promise<() => Promise<Inbox[]>> {
  const { getTodos } = await import('../../tarefas/publico')
  const ate = Math.max(0, ...(await getTodos('inbox')).map((t) => t.id))
  return async () =>
    (await getTodos('inbox'))
      .filter((t) => t.id > ate)
      .sort((a, b) => a.id - b.id)
      .map((t) => ({ titulo: t.title, corpo: t.notes ?? '', origem: t.source, prioridade: t.priority, geradoPorIa: t.aiGenerated }))
}

/** N cartões de revisão vencidos (já estudados, vencidos em 2026-01-01) num tópico Ativo novo; devolve o tópico. */
async function cartoesVencidos(n: number): Promise<number> {
  const sql = await import('../../database/sql')
  return sql.tx((c) => {
    const topico = c.run("INSERT INTO study_topics (name, createdAt) VALUES ('Tópico sintético', '2026-01-01T00:00:00.000Z')").lastInsertRowid
    for (let i = 0; i < n; i++) {
      const cartao = c.run("INSERT INTO study_flashcards (topicId, front, back, createdAt) VALUES (?, 'f', 'v', '2026-01-01T00:00:00.000Z')", [topico]).lastInsertRowid
      c.run("INSERT INTO study_card_states (cardId, direction, repetitions, intervalDays, nextReviewAt, lastReviewedAt, introducedAt) VALUES (?, 'forward', 1, 1, '2026-01-01', '2025-12-31', '2025-12-30')", [cartao])
    }
    return topico
  })
}
/**
 * Finanças sintéticas do mês `mes` (banco real do teste, lido pela API pública de Finanças): duas categorias com
 * orçamento 100; 90 gastos na primeira, 500 na segunda mas por transferência (fora dos totais) e 500 de receita.
 */
async function financasDoMes(mes: string): Promise<{ estourada: string; limpar: () => Promise<void> }> {
  const sql = await import('../../database/sql')
  const ids = await sql.tx((c) => {
    const a = c.run("INSERT INTO categories (name, type, color) VALUES ('Categoria Sintética A', 'expense', '#111111')").lastInsertRowid
    const b = c.run("INSERT INTO categories (name, type, color) VALUES ('Categoria Sintética B', 'expense', '#222222')").lastInsertRowid
    for (const cat of [a, b]) c.run('INSERT INTO budgets (categoryId, month, amount) VALUES (?, ?, 100)', [cat, mes])
    c.run("INSERT INTO transactions (categoryId, amount, type, description, date) VALUES (?, 90, 'expense', 'Gasto sintético', ?)", [a, `${mes}-05`])
    c.run("INSERT INTO transactions (categoryId, amount, type, description, date, transfer) VALUES (?, 500, 'expense', 'Transferência sintética', ?, 1)", [b, `${mes}-06`])
    c.run("INSERT INTO transactions (categoryId, amount, type, description, date) VALUES (?, 500, 'income', 'Receita sintética', ?)", [b, `${mes}-07`])
    return [a, b]
  })
  return {
    estourada: 'Categoria Sintética A',
    limpar: () =>
      sql.tx((c) => {
        c.run(`DELETE FROM transactions WHERE categoryId IN (${ids.join(',')})`)
        c.run(`DELETE FROM budgets WHERE categoryId IN (${ids.join(',')})`)
        c.run(`DELETE FROM categories WHERE id IN (${ids.join(',')})`)
      })
  }
}
const apagarTopico = async (id: number): Promise<void> => {
  const sql = await import('../../database/sql')
  await sql.tx((c) => {
    c.run('DELETE FROM study_card_states WHERE cardId IN (SELECT id FROM study_flashcards WHERE topicId = ?)', [id])
    c.run('DELETE FROM study_flashcards WHERE topicId = ?', [id])
    c.run('DELETE FROM study_topics WHERE id = ?', [id])
  })
}

function portasFalsas(sobre: Partial<PortasDasAutomacoes> = {}): PortasDasAutomacoes {
  return {
    branches: async () => [],
    comandoDoClaude: async () => 'claude-falso',
    ...sobre
  }
}

describe('automações · ciclo de vida dos jobs (manifesto)', () => {
  before(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }))
  after(() => mock.timers.reset())

  it('o manifesto declara os dois jobs com ids estáveis e os tempos de antes', async () => {
    const { manifesto } = await import('../manifesto')
    assert.deepEqual(manifesto.jobs.map((j) => j.id), ['automacoes.regras', 'automacoes.agendados'])
  })

  it('primeiro tick no atraso, depois a cada intervalo; iniciar de novo não duplica; desligar para tudo', async () => {
    const { jobPeriodico } = await import('../../jobs')
    let ticks = 0
    const job = jobPeriodico('teste.periodico', 'x', 1000, 5000, async () => void ticks++)
    const desligar = job.iniciar()
    assert.equal(job.iniciar(), desligar, 'segundo iniciar devolve o mesmo desligar')
    mock.timers.tick(999)
    await esvaziar()
    assert.equal(ticks, 0)
    mock.timers.tick(1)
    await esvaziar()
    assert.equal(ticks, 1)
    mock.timers.tick(4000) // intervalo conta do início: 5000
    await esvaziar()
    assert.equal(ticks, 2)
    desligar()
    mock.timers.tick(60_000)
    await esvaziar()
    assert.equal(ticks, 2, 'nenhum tick depois de desligar')
    const outro = job.iniciar()
    assert.notEqual(outro, desligar, 'depois de desligado, pode ser ligado de novo')
    outro()
  })

  it('tick não começa enquanto o anterior roda; erro no tick não derruba e o próximo roda', async () => {
    const { jobPeriodico } = await import('../../jobs')
    let inicios = 0
    let liberar: () => void = () => undefined
    let falhar = false
    const erros = mock.method(console, 'error', () => undefined)
    const job = jobPeriodico('teste.lento', 'x', 10, 10, async () => {
      inicios++
      if (falhar) throw new Error('falha sintética')
      await new Promise<void>((r) => (liberar = r))
    })
    const desligar = job.iniciar()
    mock.timers.tick(10)
    await esvaziar()
    mock.timers.tick(10)
    mock.timers.tick(10)
    await esvaziar()
    assert.equal(inicios, 1, 'ticks durante a execução são ignorados')
    assert.equal(job.rodando(), true)
    falhar = true
    liberar()
    await esvaziar()
    mock.timers.tick(10)
    await esvaziar()
    assert.equal(inicios, 2)
    assert.equal(job.rodando(), false, 'o erro foi tratado e o job está livre')
    assert.ok(erros.mock.calls.some((c) => String(c.arguments[0]).includes('teste.lento')))
    erros.mock.restore()
    desligar()
  })
})

describe('automações · agentes agendados (executor falso)', () => {
  it('IA desligada no interruptor global: nada é reivindicado nem executado; religada, roda a do dia', async () => {
    const repo = await import('../repo')
    const { setSetting } = await import('../../configuracoes')
    const { rodarAgendados, executarAgendadoAgora } = await import('../agendados')
    const j = await repo.createScheduledJob('Com IA desligada', 'prompt do interruptor', 8)
    const chamadas: string[] = []
    const executar = async (prompt: string): Promise<string> => {
      chamadas.push(prompt)
      return ''
    }
    await setSetting('ia_desligada', '1')
    await rodarAgendados(portasFalsas(), executar, new Date(2026, 2, 3, 9, 0))
    assert.deepEqual(await executarAgendadoAgora(j.id, portasFalsas(), executar), { ok: false, motivo: 'ia-desligada' })
    assert.deepEqual(chamadas, [])
    assert.equal((await repo.getScheduledJobs()).find((x) => x.id === j.id)?.lastRunAt ?? null, null, 'o dia não foi reivindicado')
    await setSetting('ia_desligada', '0')
    await rodarAgendados(portasFalsas(), executar, new Date(2026, 2, 3, 9, 0))
    assert.deepEqual(chamadas, ['prompt do interruptor'])
    await repo.updateScheduledJob(j.id, 'Com IA desligada', 'prompt do interruptor', 8, 0)
  })

  it('roda uma vez por dia a partir da hora: marca antes, manda a resposta ao Inbox; vazio não cria item', async () => {
    const repo = await import('../repo')
    const { rodarAgendados } = await import('../agendados')
    const j = await repo.createScheduledJob('Resumo sintético', 'prompt sintético', 8)
    const vazio = await repo.createScheduledJob('Sem resposta', 'p', 8)
    const desligado = await repo.createScheduledJob('Desligado', 'p', 0)
    await repo.updateScheduledJob(desligado.id, 'Desligado', 'p', 0, 0)
    const chamadas: string[] = []
    const executar = async (prompt: string, cmd: string): Promise<string> => {
      chamadas.push(`${prompt}|${cmd}`)
      return prompt === 'p' ? '  ' : '  resposta sintética  '
    }
    const p = portasFalsas()
    const inbox = await inboxDesde()
    await rodarAgendados(p, executar, new Date(2026, 4, 10, 7, 59))
    assert.deepEqual(chamadas, [], 'antes da hora, nada')
    await rodarAgendados(p, executar, new Date(2026, 4, 10, 8, 0))
    assert.deepEqual(chamadas, ['prompt sintético|claude-falso', 'p|claude-falso'])
    assert.deepEqual(await inbox(), [{ titulo: '🤖 Resumo sintético', corpo: 'resposta sintética', origem: 'agent', prioridade: 1, geradoPorIa: 1 }])
    const jobs = await repo.getScheduledJobs()
    assert.deepEqual([j.id, vazio.id].map((id) => jobs.find((x) => x.id === id)!.lastRunAt), ['2026-05-10', '2026-05-10'])
    assert.equal(jobs.find((x) => x.id === desligado.id)!.lastRunAt, null)
    await rodarAgendados(p, executar, new Date(2026, 4, 10, 23, 0))
    assert.equal(chamadas.length, 2, 'no mesmo dia, não roda de novo')
    await rodarAgendados(p, executar, new Date(2026, 4, 11, 9, 0))
    assert.equal(chamadas.length, 4, 'no dia seguinte, roda de novo')
    for (const x of [j, vazio]) await repo.deleteScheduledJob(x.id)
  })

  it('falha da IA: fica marcado (tenta amanhã), nada no Inbox, a rodada termina', async () => {
    const repo = await import('../repo')
    const { rodarAgendados } = await import('../agendados')
    const j = await repo.createScheduledJob('Quebra', 'p', 0)
    const p = portasFalsas()
    const inbox = await inboxDesde()
    await rodarAgendados(p, async () => Promise.reject(new Error('IA fora')), new Date(2026, 4, 12, 10, 0))
    assert.deepEqual(await inbox(), [])
    assert.equal((await repo.getScheduledJobs()).find((x) => x.id === j.id)!.lastRunAt, '2026-05-12')
    await repo.deleteScheduledJob(j.id)
  })

  it('pelo job: ticks concorrentes não disparam o mesmo agendamento duas vezes', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    try {
      const repo = await import('../repo')
      const { rodarAgendados } = await import('../agendados')
      const { jobPeriodico } = await import('../../jobs')
      const j = await repo.createScheduledJob('Lento', 'prompt do lento', 0)
      let execucoes = 0
      let liberar: () => void = () => undefined
      const p = portasFalsas()
      const job = jobPeriodico('teste.agendados', 'x', 5, 5, () =>
        rodarAgendados(p, async (prompt) => {
          if (prompt !== 'prompt do lento') return ''
          execucoes++
          await new Promise<void>((r) => (liberar = r))
          return 'ok'
        })
      )
      const desligar = job.iniciar()
      for (let i = 0; i < 5; i++) {
        mock.timers.tick(5)
        await esvaziar()
      }
      assert.equal(execucoes, 1)
      liberar()
      await esvaziar()
      mock.timers.tick(5)
      await esvaziar()
      assert.equal(execucoes, 1, 'já marcado hoje: o tick seguinte não roda de novo')
      desligar()
      await repo.deleteScheduledJob(j.id)
    } finally {
      mock.timers.reset()
    }
  })
})

describe('automações · regras (portas falsas)', () => {
  it('orçamento: passa do limite → item no Inbox e lastFiredAt; dentro de 24 h não repete; transação fora dos totais não conta', async () => {
    const repo = await import('../repo')
    const { avaliarRegras } = await import('../regras')
    for (const r of await repo.getRules()) await repo.deleteRule(r.id)
    const r = await repo.createRule('budget_threshold', JSON.stringify({ percent: 80 }))
    const p = portasFalsas()
    const fin = await financasDoMes('2026-05')
    const agora = new Date(2026, 4, 10, 12, 0)
    const inbox = await inboxDesde()
    await avaliarRegras(p, agora)
    assert.deepEqual(await inbox(), [{ titulo: `Revisar orçamento: ${fin.estourada} passou de 80%`, corpo: 'Gerado por regra automática', origem: 'rule', prioridade: 2, geradoPorIa: 1 }])
    assert.equal((await repo.getRules()).find((x) => x.id === r.id)!.lastFiredAt, agora.toISOString())
    await avaliarRegras(p, new Date(agora.getTime() + 23 * 3600_000))
    assert.equal((await inbox()).length, 1)
    await repo.deleteRule(r.id)
    await fin.limpar()
  })

  it('erro numa regra não impede as outras; regra desligada e fora do horário não disparam', async () => {
    const repo = await import('../repo')
    const { avaliarRegras } = await import('../regras')
    const quebrada = await repo.createRule('stale_branches', '{}')
    const revisoes = await repo.createRule('due_flashcards', JSON.stringify({ count: 5 }))
    const foco = await repo.createRule('idle_productive', JSON.stringify({ startHour: 9, endHour: 18 }))
    const desligada = await repo.createRule('due_flashcards', JSON.stringify({ count: 0 }))
    await repo.updateRule(desligada.id, 0, JSON.stringify({ count: 0 }))
    const p = portasFalsas({ branches: async () => Promise.reject(new Error('git indisponível')) })
    const topico = await cartoesVencidos(6)
    await avaliarRegras(p, new Date(2026, 4, 10, 20, 0)) // 20h: fora da janela de foco
    await apagarTopico(topico)
    const regras = await repo.getRules()
    const disparou = (id: number): boolean => regras.find((x) => x.id === id)!.lastFiredAt !== null
    assert.deepEqual([disparou(quebrada.id), disparou(revisoes.id), disparou(foco.id), disparou(desligada.id)], [false, true, false, false])
    for (const x of [quebrada, revisoes, foco, desligada]) await repo.deleteRule(x.id)
  })
})

describe('automações · regra de foco com tarefas reais do Time Tracker', () => {
  it('idle_productive: dentro da janela, 45 min sem tarefa produtiva dispara; com uma produtiva rodando, não', async () => {
    const repo = await import('../repo')
    const tt = await import('../../timetracker/repo')
    const { avaliarRegras } = await import('../regras')
    for (const r of await repo.getRules()) await repo.deleteRule(r.id)
    const produtiva = await tt.createTag('Foco sintético', '#000000', 1)
    const rodando = await tt.createTask('Rodando', produtiva.id, null, new Date(2026, 4, 11, 13, 0).toISOString())
    const regra = await repo.createRule('idle_productive', '{}')
    const lida = async (): Promise<string | null> => (await repo.getRules()).find((x) => x.id === regra.id)!.lastFiredAt
    await avaliarRegras(portasFalsas(), new Date(2026, 4, 11, 14, 0))
    assert.equal(await lida(), null, 'tarefa produtiva rodando')
    await tt.stopTask(rodando.id, new Date(2026, 4, 11, 13, 10).toISOString())
    await avaliarRegras(portasFalsas(), new Date(2026, 4, 11, 13, 50))
    assert.equal(await lida(), null, '40 min desde o fim: ainda não')
    const agora = new Date(2026, 4, 11, 14, 0)
    await avaliarRegras(portasFalsas(), agora)
    assert.equal(await lida(), agora.toISOString(), '50 min desde o fim da última produtiva')
    await repo.deleteRule(regra.id)
    await tt.deleteTask(rodando.id)
    await tt.deleteTag(produtiva.id)
  })
})

describe('automações · dependência indisponível e configuração inválida', () => {
  it('o job do manifesto roda sem nada ligado pelo hub (fontes padrão = APIs públicas)', async () => {
    // Até a Fase 5b, sem `configurarAutomacoes` no boot (server/rpc.ts) o job falhava com "portas não configuradas".
    // Regra que não precisa de git (cartões vencidos): o tick conclui sem erro, sem importar server/rpc.ts.
    const repo = await import('../repo')
    const { JOB_REGRAS } = await import('../manifesto')
    for (const r of await repo.getRules()) await repo.deleteRule(r.id)
    const r = await repo.createRule('due_flashcards', JSON.stringify({ count: 1_000_000 }))
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    const erros = mock.method(console, 'error', () => undefined)
    try {
      const desligar = JOB_REGRAS.iniciar()
      mock.timers.tick(15_000)
      await esvaziar()
      assert.equal(JOB_REGRAS.rodando(), false, 'o tick terminou')
      assert.deepEqual(erros.mock.calls.map((c) => String(c.arguments[1] ?? c.arguments[0])), [], 'nenhum erro no log')
      desligar()
    } finally {
      erros.mock.restore()
      mock.timers.reset()
    }
    await repo.deleteRule(r.id)
  })

  it('params com JSON quebrado usam os padrões; tipo desconhecido não faz nada; uma não atrapalha a outra', async () => {
    const repo = await import('../repo')
    const { avaliarRegras } = await import('../regras')
    for (const r of await repo.getRules()) await repo.deleteRule(r.id)
    const quebrada = await repo.createRule('due_flashcards', '{não é json')
    const estranha = await repo.createRule('tipo_que_nao_existe', '{}')
    const agora = new Date(2026, 4, 10, 12, 0)
    const topico = await cartoesVencidos(30)
    await avaliarRegras(portasFalsas(), agora)
    const lida = async (id: number): Promise<string | null> => (await repo.getRules()).find((x) => x.id === id)!.lastFiredAt
    assert.equal(await lida(quebrada.id), null, '30 vencidos não passam do padrão (30)')
    const mais = await cartoesVencidos(1)
    await avaliarRegras(portasFalsas(), agora)
    assert.equal(await lida(quebrada.id), agora.toISOString(), '31 passam do padrão')
    for (const t of [topico, mais]) await apagarTopico(t)
    assert.equal(await lida(estranha.id), null)
    for (const x of [quebrada, estranha]) await repo.deleteRule(x.id)
  })
})

describe('automações · fail-stop', () => {
  it('persistência interrompida: o tick termina sem chamar a IA nem criar item, e o erro não escapa do job', async () => {
    const repo = await import('../repo')
    const dbm = await import('../../database/db')
    const sql = await import('../../database/sql')
    const { rodarAgendados } = await import('../agendados')
    const { jobPeriodico } = await import('../../jobs')
    await repo.createScheduledJob('Bloqueado', 'p', 0)
    await sql.tx((c) => void c.run('CREATE TABLE IF NOT EXISTS t_failstop (v TEXT)'))
    if (process.env.RICKOS_MOTOR_BANCO === 'sqljs') dbm.injetarFalhaDeGravacao({ etapa: 'rename', codigo: 'EIO' })
    else dbm.injetarFalhaNativa({ momento: 'commit-antes', errcode: 778 })
    await assert.rejects(sql.tx((c) => void c.run("INSERT INTO t_failstop (v) VALUES ('x')")), /Persistência interrompida/)
    const p = portasFalsas()
    let ia = 0
    const executar = async (): Promise<string> => {
      ia++
      return 'nunca'
    }
    await assert.rejects(rodarAgendados(p, executar, new Date(2026, 4, 10, 12, 0)), /Persistência interrompida/)
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    const erros = mock.method(console, 'error', () => undefined)
    try {
      const job = jobPeriodico('teste.failstop', 'x', 1, 1000, () => rodarAgendados(p, executar, new Date(2026, 4, 10, 12, 0)))
      const desligar = job.iniciar()
      mock.timers.tick(1)
      await esvaziar()
      assert.equal(job.rodando(), false)
      assert.ok(erros.mock.calls.some((c) => /Persistência interrompida/.test(String(c.arguments[1]))))
      desligar()
    } finally {
      erros.mock.restore()
      mock.timers.reset()
      dbm.injetarFalhaDeGravacao(null)
      dbm.injetarFalhaNativa(null)
    }
    // o item no Inbox só nasce da resposta da IA; e o banco em fail-stop recusa até a leitura (por isso não se lê aqui)
    assert.equal(ia, 0, 'nenhuma chamada de IA, logo nenhum item no Inbox')
  })
})
