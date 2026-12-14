import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import type { PortasDasAutomacoes } from '../portas'

/**
 * Confiabilidade dos agentes agendados (Fase 6E.1): execução no máximo uma vez por dia local com reivindicação
 * atômica, estados distintos (reivindicado, em execução, sucesso, falha, resultado desconhecido), falha visível,
 * recuperação depois de queda sem repetir a IA, relógio/fuso para trás, suspensão longa e nova tentativa só por
 * pedido explícito. Executor FALSO: nada chama IA nem o Claude CLI.
 */
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-automacoes-confiabilidade-'))

const portas: PortasDasAutomacoes = { branches: async () => [], comandoDoClaude: async () => 'claude-falso' }
const esvaziar = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

async function avisosDoAgendador(): Promise<string[]> {
  const { getNotifications } = await import('../../database/queries')
  return (await getNotifications(500)).filter((n) => n.source === 'agendador').map((n) => n.title)
}

async function novoAgendamento(nome: string, hora = 9): Promise<number> {
  const repo = await import('../repo')
  return (await repo.createScheduledJob(nome, `prompt ${nome}`, hora)).id
}

async function estadoDe(id: number): Promise<{ lastRunAt: string | null; estado: string | null; ultimoErro: string | null; ultimoSucessoEm: string | null }> {
  const repo = await import('../repo')
  const j = (await repo.getScheduledJobs()).find((x) => x.id === id)!
  return { lastRunAt: j.lastRunAt, estado: j.estado ?? null, ultimoErro: j.ultimoErro ?? null, ultimoSucessoEm: j.ultimoSucessoEm ?? null }
}

async function apagarTodos(): Promise<void> {
  const repo = await import('../repo')
  for (const j of await repo.getScheduledJobs()) await repo.deleteScheduledJob(j.id)
}

after(apagarTodos)

describe('agentes agendados · dia local e relógio', () => {
  it('relógio ou fuso para trás (o dia local volta): o mesmo agendamento não roda de novo', async () => {
    await apagarTodos()
    const repo = await import('../repo')
    const { rodarAgendados } = await import('../agendados')
    const id = await novoAgendamento('oeste')
    await repo.setJobRan(id, '2026-05-15')
    let chamadas = 0
    await rodarAgendados(portas, async () => (chamadas++, 'ok'), new Date(2026, 4, 14, 10, 0))
    assert.equal(chamadas, 0, 'já rodou num dia local posterior: voltar o relógio não é dia novo')
    await rodarAgendados(portas, async () => (chamadas++, 'ok'), new Date(2026, 4, 16, 10, 0))
    assert.equal(chamadas, 1)
  })

  it('mudança real de fuso (TZ) durante a viagem: uma execução por data local, sem repetir ao voltar o dia', async () => {
    await apagarTodos()
    const { rodarAgendados } = await import('../agendados')
    const id = await novoAgendamento('viagem', 9)
    const tzAntes = process.env.TZ
    let chamadas = 0
    const executar = async (): Promise<string> => (chamadas++, 'ok')
    try {
      process.env.TZ = 'Asia/Tokyo'
      await rodarAgendados(portas, executar, new Date('2026-05-15T01:00:00Z')) // 15/05 10:00 em Tóquio
      assert.equal(chamadas, 1)
      assert.equal((await estadoDe(id)).lastRunAt, '2026-05-15')
      process.env.TZ = 'America/Sao_Paulo'
      await rodarAgendados(portas, executar, new Date('2026-05-15T02:00:00Z')) // 14/05 23:00 em São Paulo
      assert.equal(chamadas, 1, 'o dia local voltou para 14/05: não roda de novo')
      await rodarAgendados(portas, executar, new Date('2026-05-15T13:00:00Z')) // 15/05 10:00 em São Paulo
      assert.equal(chamadas, 1, '15/05 já teve a sua execução')
      await rodarAgendados(portas, executar, new Date('2026-05-16T13:00:00Z')) // 16/05 10:00 em São Paulo
      assert.equal(chamadas, 2)
    } finally {
      if (tzAntes === undefined) delete process.env.TZ
      else process.env.TZ = tzAntes
    }
  })

  it('computador desligado/suspenso por 7 dias: no retorno, uma execução por agendamento (a mais recente), não sete', async () => {
    await apagarTodos()
    const repo = await import('../repo')
    const { rodarAgendados } = await import('../agendados')
    const a = await novoAgendamento('a', 8)
    const b = await novoAgendamento('b', 9)
    for (const id of [a, b]) await repo.setJobRan(id, '2026-05-01')
    const chamadas: string[] = []
    const executar = async (prompt: string): Promise<string> => (chamadas.push(prompt), 'ok')
    await rodarAgendados(portas, executar, new Date(2026, 4, 8, 10, 0))
    await rodarAgendados(portas, executar, new Date(2026, 4, 8, 10, 5))
    assert.deepEqual(chamadas.sort(), ['prompt a', 'prompt b'])
  })
})

describe('agentes agendados · concorrência', () => {
  it('dois disparos ao mesmo tempo (sem o guarda do job): a reivindicação atômica deixa uma só chamada', async () => {
    await apagarTodos()
    const { rodarAgendados } = await import('../agendados')
    await novoAgendamento('concorrente', 0)
    let chamadas = 0
    const liberar: (() => void)[] = []
    const lento = async (): Promise<string> => {
      chamadas++
      await new Promise<void>((r) => liberar.push(r))
      return 'ok'
    }
    const agora = new Date(2026, 4, 20, 10, 0)
    const p1 = rodarAgendados(portas, lento, agora)
    const p2 = rodarAgendados(portas, lento, agora)
    await esvaziar()
    for (const l of liberar) l()
    await Promise.all([p1, p2])
    assert.equal(chamadas, 1)
  })
})

describe('agentes agendados · desfecho visível', () => {
  it('falha da IA: estado "falha" com o erro curto, um aviso, último sucesso preservado, sem nova tentativa no mesmo dia', async () => {
    await apagarTodos()
    const { rodarAgendados } = await import('../agendados')
    const id = await novoAgendamento('quebra', 0)
    const antes = (await avisosDoAgendador()).length
    await rodarAgendados(portas, async () => 'ok', new Date(2026, 4, 21, 10, 0))
    const sucesso = (await estadoDe(id)).ultimoSucessoEm
    assert.ok(sucesso)
    let chamadas = 0
    const falhar = async (): Promise<string> => {
      chamadas++
      throw new Error('IA fora do ar')
    }
    await rodarAgendados(portas, falhar, new Date(2026, 4, 22, 10, 0))
    const e = await estadoDe(id)
    assert.equal(e.estado, 'falha')
    assert.match(e.ultimoErro ?? '', /IA fora do ar/)
    assert.equal(e.ultimoSucessoEm, sucesso, 'o último sucesso continua o de antes')
    const avisos = (await avisosDoAgendador()).slice(0, (await avisosDoAgendador()).length - antes)
    assert.equal(avisos.filter((t) => t.includes('quebra')).length, 2, 'um aviso do sucesso e um da falha')
    await rodarAgendados(portas, falhar, new Date(2026, 4, 22, 18, 0))
    assert.equal(chamadas, 1, 'chamada paga: sem repetição automática no mesmo dia')
  })

  it('o executor recebe um limite de tempo finito; tempo esgotado vira falha com categoria', async () => {
    await apagarTodos()
    const { rodarAgendados, LIMITE_DO_AGENDADO_MS } = await import('../agendados')
    const id = await novoAgendamento('lento', 0)
    let limite = -1
    await rodarAgendados(
      portas,
      async (_p, _c, limiteMs) => {
        limite = limiteMs
        throw new Error('claude: tempo esgotado (1800000 ms)')
      },
      new Date(2026, 4, 23, 10, 0)
    )
    assert.ok(LIMITE_DO_AGENDADO_MS > 0 && Number.isFinite(LIMITE_DO_AGENDADO_MS))
    assert.equal(limite, LIMITE_DO_AGENDADO_MS)
    assert.equal((await estadoDe(id)).estado, 'falha')
    assert.match((await estadoDe(id)).ultimoErro ?? '', /^tempo esgotado/)
  })
})

describe('agentes agendados · queda e recuperação', () => {
  it('queda durante a chamada: resultado desconhecido, um único pedido de intervenção, nada repete sozinho', async () => {
    await apagarTodos()
    const { rodarAgendados, recuperarAgendadosInterrompidos } = await import('../agendados')
    const a = await novoAgendamento('pendurado-a', 0)
    const b = await novoAgendamento('pendurado-b', 0)
    let chamadas = 0
    // a "queda": a chamada nunca termina neste processo; a recuperação faz o papel do próximo boot
    void rodarAgendados(portas, () => (chamadas++, new Promise<string>(() => undefined)), new Date(2026, 4, 24, 10, 0))
    await esvaziar()
    assert.equal((await estadoDe(a)).estado, 'em-execucao')
    const antes = (await avisosDoAgendador()).length
    const r = await recuperarAgendadosInterrompidos()
    assert.deepEqual(r, { naoExecutados: 0, desconhecidos: 1 })
    assert.equal((await estadoDe(a)).estado, 'desconhecido')
    assert.equal((await estadoDe(b)).estado, null, 'b ainda esperava a vez: não foi reivindicado')
    assert.equal((await avisosDoAgendador()).length, antes + 1, 'um aviso, agrupado')
    assert.deepEqual(await recuperarAgendadosInterrompidos(), { naoExecutados: 0, desconhecidos: 0 }, 'boot seguinte: nada de novo')
    assert.equal((await avisosDoAgendador()).length, antes + 1, 'o aviso não se repete a cada boot')
    await rodarAgendados(portas, async () => (chamadas++, 'ok'), new Date(2026, 4, 24, 20, 0))
    assert.equal(chamadas, 2, 'no mesmo dia: só b roda; a (desconhecido) não é repetido sozinho')
  })

  it('reivindicado sem a chamada começar: seguramente não executado, volta a poder rodar hoje', async () => {
    await apagarTodos()
    const sql = await import('../../database/sql')
    const { rodarAgendados, recuperarAgendadosInterrompidos } = await import('../agendados')
    const id = await novoAgendamento('reivindicado', 0)
    await sql.tx((c) => c.run("UPDATE scheduled_jobs SET lastRunAt = '2026-05-25', estado = 'reivindicado', estadoEm = '2026-05-25T10:00:00.000Z' WHERE id = ?", [id]))
    assert.deepEqual(await recuperarAgendadosInterrompidos(), { naoExecutados: 1, desconhecidos: 0 })
    assert.equal((await estadoDe(id)).estado, 'nao-executado')
    let chamadas = 0
    await rodarAgendados(portas, async () => (chamadas++, 'ok'), new Date(2026, 4, 25, 11, 0))
    assert.equal(chamadas, 1)
    assert.equal((await estadoDe(id)).estado, 'sucesso')
  })

  it('nova tentativa só por pedido explícito: roda mesmo já marcado hoje, mas nunca ao lado de uma execução em curso', async () => {
    await apagarTodos()
    const { rodarAgendados, executarAgendadoAgora } = await import('../agendados')
    const id = await novoAgendamento('manual', 0)
    let chamadas = 0
    let liberar: () => void = () => undefined
    const pendurar = (): Promise<string> => (chamadas++, new Promise<string>((r) => (liberar = () => r('ok'))))
    void rodarAgendados(portas, pendurar, new Date(2026, 4, 26, 10, 0))
    await esvaziar()
    assert.deepEqual(await executarAgendadoAgora(id, portas, pendurar), { ok: false, motivo: 'em-execucao' })
    liberar()
    await esvaziar()
    assert.equal((await estadoDe(id)).estado, 'sucesso')
    const r = await executarAgendadoAgora(id, portas, async () => (chamadas++, 'de novo'))
    assert.deepEqual(r, { ok: true })
    await esvaziar()
    assert.equal(chamadas, 2)
    assert.deepEqual(await executarAgendadoAgora(999_999, portas, async () => 'x'), { ok: false, motivo: 'inexistente' })
  })
})
