import assert from 'node:assert/strict'
import { after, afterEach, describe, it, mock } from 'node:test'

/**
 * Invólucro dos jobs dos manifestos (server/jobs.ts, Fase 6E.5): o desfecho registrado é o da execução efetiva
 * (promessa esperada), disparo sobreposto é contado e não roda, falha da observabilidade não muda nada do job, e a
 * retenção da Central de Decisões decide por dia local. Relógio dos timers controlado; nada de espera real.
 */

const esvaziar = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r))
}

afterEach(() => mock.timers.reset())
after(async () => (await import('../jobs')).usarGravadorDeJobs(null))

async function job(id: string, tick: () => Promise<void>) {
  const { jobPeriodico, saudeDosJobs } = await import('../jobs')
  const j = jobPeriodico(id, 'job sintético', 10, 10, tick)
  const estado = async () => (await saudeDosJobs()).find((e) => e.id === id)!
  return { j, estado }
}

describe('plataforma · invólucro dos jobs', () => {
  it('desfecho assíncrono: registrado quando a promessa termina, não no disparo; duração pelo relógio monotônico', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    let terminar: () => void = () => undefined
    const { j, estado } = await job('teste.assincrono', () => new Promise<void>((r) => (terminar = r)))
    const desligar = j.iniciar()
    assert.equal((await estado()).ligado, true)
    mock.timers.tick(10)
    await esvaziar()
    let e = await estado()
    assert.equal(e.emCurso, true)
    assert.equal(e.desfecho, null, 'disparo não é execução')
    assert.ok(e.inicioEm)
    terminar()
    await esvaziar()
    e = await estado()
    assert.equal(e.emCurso, false)
    assert.equal(e.desfecho, 'sucesso')
    assert.ok(e.fimEm && e.ultimoSucessoEm)
    assert.ok(typeof e.duracaoMs === 'number' && e.duracaoMs >= 0)
    desligar()
    assert.equal((await estado()).ligado, false)
  })

  it('falha assíncrona e síncrona viram desfecho "falha" com mensagem curta; sucesso seguinte zera as falhas seguidas; diagnóstico persistido', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    let modo: 'rejeita' | 'lanca' | 'ok' = 'rejeita'
    const { j, estado } = await job('teste.falhas', async () => {
      if (modo === 'rejeita') await Promise.reject(new Error('provedor indisponível'))
      if (modo === 'lanca') throw new Error('portas não ligadas')
    })
    const desligar = j.iniciar()
    mock.timers.tick(10)
    await esvaziar()
    let e = await estado()
    assert.equal(e.desfecho, 'falha')
    assert.equal(e.falhasSeguidas, 1)
    assert.equal(e.ultimaFalha?.mensagem, 'provedor indisponível')
    modo = 'lanca'
    mock.timers.tick(10)
    await esvaziar()
    assert.equal((await estado()).falhasSeguidas, 2)
    modo = 'ok'
    mock.timers.tick(10)
    await esvaziar()
    e = await estado()
    assert.equal(e.desfecho, 'sucesso')
    assert.equal(e.falhasSeguidas, 0)
    assert.equal(e.ultimaFalha?.mensagem, 'portas não ligadas', 'a última falha continua visível para diagnóstico')
    const { getSetting } = await import('../configuracoes')
    const salvo = JSON.parse((await getSetting('plataforma_jobs')) ?? '{}')
    assert.equal(salvo['teste.falhas'].desfecho, 'sucesso')
    assert.equal(salvo['teste.falhas'].ultimaFalha.mensagem, 'portas não ligadas')
    desligar()
  })

  it('disparo durante uma execução em curso: não roda de novo, é contado', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    let execucoes = 0
    let terminar: () => void = () => undefined
    const { j, estado } = await job('teste.sobreposicao', () => {
      execucoes++
      return new Promise<void>((r) => (terminar = r))
    })
    const desligar = j.iniciar()
    for (let i = 0; i < 4; i++) {
      mock.timers.tick(10)
      await esvaziar()
    }
    assert.equal(execucoes, 1)
    // 5 disparos: em t=10 o primeiro e o intervalo coincidem (atraso = intervalo neste teste); 1 roda, 4 ignorados
    assert.equal((await estado()).disparosIgnorados, 4)
    terminar()
    await esvaziar()
    desligar()
  })

  it('falha ao gravar o diagnóstico: o tick roda uma vez por disparo, o desfecho não muda e nada escapa', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    const { usarGravadorDeJobs } = await import('../jobs')
    const erro = mock.method(console, 'error', () => undefined)
    usarGravadorDeJobs(async () => {
      throw new Error('disco cheio sintético')
    })
    try {
      let execucoes = 0
      const { j, estado } = await job('teste.observabilidade', async () => {
        execucoes++
        throw new Error('falha do próprio job')
      })
      const desligar = j.iniciar()
      mock.timers.tick(10)
      await esvaziar()
      assert.equal(execucoes, 1)
      assert.equal((await estado()).desfecho, 'falha')
      mock.timers.tick(10)
      await esvaziar()
      assert.equal(execucoes, 2, 'um por disparo, sem repetição causada pela observabilidade')
      assert.ok(erro.mock.calls.some((c) => String(c.arguments.join(' ')).includes('diagnóstico não gravado')))
      desligar()
    } finally {
      usarGravadorDeJobs(null)
      erro.mock.restore()
    }
  })

  it('gravação do diagnóstico lenta não segura o job: o disparo seguinte roda normalmente', async () => {
    mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
    const { usarGravadorDeJobs } = await import('../jobs')
    usarGravadorDeJobs(() => new Promise<void>(() => undefined)) // nunca termina
    try {
      let execucoes = 0
      const { j, estado } = await job('teste.gravacao-lenta', async () => {
        execucoes++
        if (execucoes === 1) throw new Error('primeira falha (grava o diagnóstico)')
      })
      const desligar = j.iniciar()
      mock.timers.tick(10)
      await esvaziar()
      assert.equal((await estado()).emCurso, false)
      mock.timers.tick(10)
      await esvaziar()
      assert.equal(execucoes, 2, 'o disparo de t=20 roda, com a gravação de t=10 ainda pendente')
      assert.equal((await estado()).disparosIgnorados, 1, 'só o disparo que coincide com o primeiro em t=10 (o tick ainda rodava)')
      desligar()
    } finally {
      usarGravadorDeJobs(null)
    }
  })
})

describe('decisões · retenção por dia local', () => {
  it('uma poda por dia local; relógio para trás não repete; dia seguinte poda', async () => {
    const { tickDaRetencao } = await import('../decisoes/retencao')
    assert.equal(await tickDaRetencao(new Date(2026, 5, 10, 9, 0)), true)
    assert.equal(await tickDaRetencao(new Date(2026, 5, 10, 23, 0)), false)
    assert.equal(await tickDaRetencao(new Date(2026, 5, 9, 23, 0)), false, 'relógio para trás')
    assert.equal(await tickDaRetencao(new Date(2026, 5, 11, 0, 30)), true)
  })
})

describe('jaFeitoNoDia (Fase 7E)', () => {
  it('fuso voltando para oeste não repete a tarefa do dia; dia seguinte e valor inválido rodam', async () => {
    const { jaFeitoNoDia } = await import('../jobs')
    assert.equal(jaFeitoNoDia('2026-03-15', '2026-03-15'), true)
    assert.equal(jaFeitoNoDia('2026-03-15', '2026-03-14'), true, 'data local recuou: já foi feito')
    assert.equal(jaFeitoNoDia('2026-03-15', '2026-03-16'), false)
    assert.equal(jaFeitoNoDia(null, '2026-03-16'), false)
    assert.equal(jaFeitoNoDia('', '2026-03-16'), false)
    assert.equal(jaFeitoNoDia('lixo', '2026-03-16'), false)
  })
})
