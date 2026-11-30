// L4 — regras de calendário da recorrência (puras).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { ocorrenciaAtual, situacao, validarRegra, type RegraRecorrencia } from '../../../shared/links/recorrencia'

const s = (regra: RegraRecorrencia, hoje: string, ultima: string | null = null, adiado: string | null = null) => situacao({ regra, ultimaResolvida: ultima, adiadoAte: adiado }, hoje)

describe('recorrência', () => {
  it('diária: sem acúmulo — 7 dias sem abrir = uma pendência; feito hoje = próxima amanhã', () => {
    const r: RegraRecorrencia = { tipo: 'diaria', inicio: '2026-01-01' }
    assert.deepEqual(s(r, '2026-01-10', '2026-01-03'), { pendente: true, atual: '2026-01-10', proxima: '2026-01-10', adiado: false })
    assert.deepEqual(s(r, '2026-01-10', '2026-01-10'), { pendente: false, atual: '2026-01-10', proxima: '2026-01-11', adiado: false })
  })
  it('antes do início não há ocorrência', () => {
    assert.equal(ocorrenciaAtual({ tipo: 'diaria', inicio: '2026-02-01' }, '2026-01-31', null), null)
    assert.equal(s({ tipo: 'semanal', dias: [1], inicio: '2026-03-04' }, '2026-03-05').pendente, false, 'segunda anterior ao início não conta')
  })
  it('semanal / dias específicos', () => {
    // 2026-03-02 é segunda
    const r: RegraRecorrencia = { tipo: 'semanal', dias: [1, 4], inicio: '2026-01-01' }
    assert.equal(ocorrenciaAtual(r, '2026-03-04', null), '2026-03-02')
    assert.equal(s(r, '2026-03-04', '2026-03-02').proxima, '2026-03-05')
    assert.equal(s(r, '2026-03-05', '2026-03-02').pendente, true)
  })
  it('mensal: dia 31 cai no último dia do mês (fevereiro e bissexto); nunca pula o mês', () => {
    const r: RegraRecorrencia = { tipo: 'mensal', dia: 31, inicio: '2025-01-01' }
    assert.equal(ocorrenciaAtual(r, '2026-02-28', null), '2026-02-28')
    assert.equal(ocorrenciaAtual(r, '2028-02-29', null), '2028-02-29')
    assert.equal(ocorrenciaAtual(r, '2026-04-15', null), '2026-03-31')
    assert.equal(s(r, '2026-04-15', '2026-03-31').proxima, '2026-04-30')
    assert.equal(ocorrenciaAtual({ tipo: 'mensal', dia: 'ultimo', inicio: '2025-01-01' }, '2026-01-10', null), '2025-12-31')
  })
  it('a cada N dias conta da última resolução', () => {
    const r: RegraRecorrencia = { tipo: 'intervalo', dias: 3, inicio: '2026-01-01' }
    assert.equal(s(r, '2026-01-01').pendente, true)
    assert.deepEqual([s(r, '2026-01-03', '2026-01-01').pendente, s(r, '2026-01-03', '2026-01-01').proxima], [false, '2026-01-04'])
    assert.equal(s(r, '2026-01-20', '2026-01-01').atual, '2026-01-04', 'uma pendência só')
  })
  it('adiado: some até a data e volta', () => {
    const r: RegraRecorrencia = { tipo: 'diaria', inicio: '2026-01-01' }
    assert.deepEqual(s(r, '2026-01-10', '2026-01-09', '2026-01-12'), { pendente: false, atual: '2026-01-10', proxima: '2026-01-12', adiado: true })
    assert.equal(s(r, '2026-01-12', '2026-01-09', '2026-01-12').pendente, true)
  })
  it('validação', () => {
    assert.equal(validarRegra({ tipo: 'semanal', dias: [7], inicio: '2026-01-01' }), null)
    assert.equal(validarRegra({ tipo: 'mensal', dia: 32, inicio: '2026-01-01' }), null)
    assert.equal(validarRegra({ tipo: 'intervalo', dias: 0, inicio: '2026-01-01' }), null)
    assert.equal(validarRegra({ tipo: 'diaria', inicio: '2026-13-01' }), null)
    assert.deepEqual(validarRegra({ tipo: 'semanal', dias: [3, 1], inicio: '2026-01-01' }), { tipo: 'semanal', dias: [1, 3], inicio: '2026-01-01' })
  })
})
