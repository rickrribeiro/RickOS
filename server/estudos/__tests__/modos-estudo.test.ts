import assert from 'node:assert/strict'
import { before, describe, it } from 'node:test'
import { isolateDb } from './helpers'

/**
 * Dois modos complementares: Estudo livre (caderno) e Estudo guiado (Learning Engine novo).
 * O guiado usa só o motor novo: a IA do caderno recusa o tópico e o "Continuar" da home não
 * oferece as ações do caderno (escrever, importar, criar roteiro) para ele.
 */
isolateDb('estudos-modos')
process.env.RICKOS_ESTUDOS_V2_SEM_DESCOBERTA = '1'

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let tutor: typeof import('../tutor')
let fluxo: typeof import('../v2/fluxo')

const perfil = {
  idiomaExplicacao: 'pt-BR',
  tipoEstudo: 'engenharia' as const,
  idiomaAlvo: null,
  pedidoOriginal: 'Quero aprender Terraform',
  objetivoFormacao: 'Revisar planos',
  perfil: { declarado: { conhecimentoEspecifico: '', conhecimentosAdjacentes: [] }, evidencias: [], hipoteses: [] },
  restricoes: { declaradas: [], decisoesReservadas: [] },
  fontes: []
}

describe('modos de estudo', () => {
  let guiado = 0
  before(async () => {
    repo = await import('../repo')
    tutor = await import('../tutor')
    fluxo = await import('../v2/fluxo')
    guiado = await fluxo.criarTopico({ nome: 'Terraform', perfil, arquitetoPerfil: 'sol' })
  })

  it('só estudo guiado ativo: Continuar aponta o estudo com motivo próprio, sem ações do caderno', async () => {
    const c = await repo.getContinue()
    assert.equal(c.reason, 'guided')
    assert.equal(c.topicId, guiado)
  })

  it('IA do caderno recusa estudo guiado antes de registrar execução', async () => {
    await assert.rejects(
      () => tutor.startRun({ operation: 'masterclass', chamada: 'estudos.masterclass', topicId: guiado, nodeId: null, requestKey: 'teste', params: { contexto: '' }, signature: 's' } as never),
      /estudo guiado/i
    )
    const runs = await import('../sql').then((sql) => sql.read((db) => sql.one<{ n: number }>(db, 'SELECT count(*) n FROM study_ai_runs')!.n))
    assert.equal(runs, 0)
  })

  it('com um estudo livre ativo, as heurísticas do caderno valem para ele e o guiado fica de fora', async () => {
    const livre = await repo.createTopic({ name: 'Curso de Go' } as never)
    const c = await repo.getContinue()
    assert.equal(c.reason, 'empty-topic')
    assert.equal(c.topicId, livre.id)
    const op = await repo.getTimeOptions(60)
    assert.ok(op.fits.every((f) => f.topicId !== guiado))
  })
})
