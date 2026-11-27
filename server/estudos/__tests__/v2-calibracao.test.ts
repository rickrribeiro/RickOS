import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { inicioPorEnsino, portaoCalibracao, type CalibracaoDoPerfil } from '../../../shared/calibracaoInicial'

/** Calibração inicial: portão sem IA (C1) e, abaixo, sessão, validação e perfil (C2). */
describe('calibração inicial · portão (sem IA)', () => {
  it('básico/enferrujado com experiência adjacente forte → ensino direto (experiência contextualiza, não exige prova)', () => {
    assert.deepEqual(portaoCalibracao({ nivelEspecifico: 'basico', conhecimentoEspecifico: 'Usei Terraform há anos, esqueci quase tudo' }), { recomendacao: 'ensino-direto', motivo: 'basico' })
    assert.equal(inicioPorEnsino({ nivelEspecifico: 'basico' }), true)
  })

  it('não conheço → ensino direto; mas "não conheço" com conhecimento descrito → conflito, oferece calibrar', () => {
    assert.equal(portaoCalibracao({ nivelEspecifico: 'nenhum', conhecimentoEspecifico: '' }).recomendacao, 'ensino-direto')
    assert.deepEqual(portaoCalibracao({ nivelEspecifico: 'nenhum', conhecimentoEspecifico: 'Escrevo módulos com for_each' }), { recomendacao: 'calibrar', motivo: 'conflito' })
  })

  it('intermediário/avançado → oferece calibrar; o diagnóstico inicial continua na ordem enquanto não calibrar', () => {
    assert.equal(portaoCalibracao({ nivelEspecifico: 'intermediario' }).recomendacao, 'calibrar')
    assert.equal(portaoCalibracao({ nivelEspecifico: 'avancado' }).recomendacao, 'calibrar')
    assert.equal(inicioPorEnsino({ nivelEspecifico: 'avancado' }), false)
  })

  it('nível não informado ≠ "não sei": pede para informar ou começar de forma conservadora; texto vazio não vira ausência de conhecimento', () => {
    assert.deepEqual(portaoCalibracao({ nivelEspecifico: null, conhecimentoEspecifico: '' }), { recomendacao: 'informar-nivel', motivo: 'nao-informado' })
    assert.equal(inicioPorEnsino({ nivelEspecifico: null }), false)
  })

  it('calibração já registrada (inclusive pulada) → não repete; a formação começa pelo ensino', () => {
    const cal: CalibracaoDoPerfil = { status: 'pulada', sessaoUid: null, data: '2026-11-28', motivo: 'pulada pelo estudante', pontoDePartida: null, incertezasResiduais: [], limite: '' }
    assert.equal(portaoCalibracao({ nivelEspecifico: 'avancado', calibracao: cal }).recomendacao, 'ja-calibrado')
    assert.equal(inicioPorEnsino({ nivelEspecifico: 'avancado', calibracao: cal }), true)
  })
})
