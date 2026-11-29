import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  PROGRESSO_VAZIO,
  avancar,
  chaveLancamento,
  dataComPrecisao,
  diffProgresso,
  elegivelAoRadar,
  emDia,
  esquecida,
  normalizarProgresso,
  numeroDoCapitulo,
  transicaoDeStatus,
  type Marco,
  type Progresso
} from '../../../shared/entretenimento'

const prog = (p: Partial<Progresso>): Progresso => ({ ...PROGRESSO_VAZIO, ...p })
const marco = (m: Partial<Marco>): Marco => ({ tipo: 'episodio', temporada: null, episodio: null, episodioAbsoluto: null, capituloNum: null, ...m })

describe('capítulos', () => {
  it('lê números, decimais e prefixos', () => {
    assert.equal(numeroDoCapitulo('1044'), 1044)
    assert.equal(numeroDoCapitulo('1044.5'), 1044.5)
    assert.equal(numeroDoCapitulo('12,5'), 12.5)
    assert.equal(numeroDoCapitulo('Cap. 12'), 12)
    assert.equal(numeroDoCapitulo('Capítulo 7'), 7)
    assert.equal(numeroDoCapitulo('ch 3'), 3)
    assert.equal(numeroDoCapitulo('#88'), 88)
  })
  it('especiais ficam sem número (guardados, não comparados)', () => {
    assert.equal(numeroDoCapitulo('Extra 3'), null)
    assert.equal(numeroDoCapitulo('Oneshot'), null)
    assert.equal(numeroDoCapitulo(''), null)
    const p = normalizarProgresso('manga', { capitulo: 'Extra 3' })
    assert.equal(p.capitulo, 'Extra 3')
    assert.equal(p.capituloNum, null)
  })
})

describe('normalização do progresso', () => {
  it('zera campos que não fazem sentido no tipo', () => {
    const p = normalizarProgresso('filme', { temporada: 2, episodio: 5, capitulo: '9', assistido: true })
    assert.deepEqual(p, prog({ assistido: true }))
    const m = normalizarProgresso('manga', { temporada: 2, capitulo: '10' })
    assert.equal(m.temporada, null)
    assert.equal(m.capituloNum, 10)
  })
  it('recusa negativos e lixo; página não passa do total', () => {
    const p = normalizarProgresso('serie', { temporada: -1, episodio: 'abc' as never })
    assert.equal(p.temporada, null)
    assert.equal(p.episodio, null)
    const l = normalizarProgresso('livro', { pagina: 500, totalPaginas: 320, percentual: 140 })
    assert.equal(l.pagina, 320)
    assert.equal(l.percentual, 100)
  })
  it('progresso concreto derruba o desconhecido; sem progresso ele fica', () => {
    assert.equal(normalizarProgresso('anime', { desconhecido: true, episodio: 3 }).desconhecido, false)
    assert.equal(normalizarProgresso('anime', { desconhecido: true }).desconhecido, true)
  })
  it('diff só com o que mudou', () => {
    const a = prog({ temporada: 1, episodio: 3 })
    const b = prog({ temporada: 1, episodio: 4 })
    assert.deepEqual(diffProgresso(a, b), { antes: { episodio: 3 }, depois: { episodio: 4 } })
    assert.equal(diffProgresso(a, a), null)
  })
})

describe('ações de um clique', () => {
  it('episódio +1 começa na temporada 1 e acompanha o absoluto', () => {
    const p = avancar('anime', PROGRESSO_VAZIO, 'episodio')
    assert.equal(p.temporada, 1)
    assert.equal(p.episodio, 1)
    const q = avancar('anime', prog({ temporada: 1, episodio: 12, episodioAbsoluto: 1100 }), 'episodio')
    assert.equal(q.episodio, 13)
    assert.equal(q.episodioAbsoluto, 1101)
  })
  it('concluir temporada não conclui a obra; o próximo episódio abre a temporada seguinte', () => {
    const c = avancar('serie', prog({ temporada: 2, episodio: 10 }), 'concluirTemporada')
    assert.equal(c.temporadaConcluida, true)
    assert.equal(c.temporada, 2)
    const n = avancar('serie', c, 'episodio')
    assert.deepEqual([n.temporada, n.episodio, n.temporadaConcluida], [3, 1, false])
  })
  it('nova temporada zera o episódio', () => {
    const n = avancar('serie', prog({ temporada: 2, episodio: 10, temporadaConcluida: true }), 'temporada')
    assert.deepEqual([n.temporada, n.episodio, n.temporadaConcluida], [3, 0, false])
  })
  it('capítulo decimal avança para o próximo inteiro; especial não avança sozinho', () => {
    assert.equal(avancar('manga', normalizarProgresso('manga', { capitulo: '1044.5' }), 'capitulo').capitulo, '1045')
    assert.equal(avancar('manga', PROGRESSO_VAZIO, 'capitulo').capitulo, '1')
    assert.throws(() => avancar('manga', normalizarProgresso('manga', { capitulo: 'Extra' }), 'capitulo'))
  })
  it('passo que não vale para o tipo é recusado', () => {
    assert.throws(() => avancar('filme', PROGRESSO_VAZIO, 'episodio'))
    assert.throws(() => avancar('manga', PROGRESSO_VAZIO, 'temporada'))
  })
})

describe('em dia (derivado)', () => {
  it('sem informação externa ou progresso desconhecido → desconhecido', () => {
    assert.equal(emDia('anime', prog({ temporada: 1, episodio: 5 }), null), 'desconhecido')
    assert.equal(emDia('anime', prog({ desconhecido: true }), marco({ temporada: 1, episodio: 5 })), 'desconhecido')
  })
  it('anime/série por temporada e episódio', () => {
    const m = marco({ temporada: 2, episodio: 8 })
    assert.equal(emDia('serie', prog({ temporada: 2, episodio: 8 }), m), 'em_dia')
    assert.equal(emDia('serie', prog({ temporada: 2, episodio: 7 }), m), 'atrasado')
    assert.equal(emDia('serie', prog({ temporada: 1, temporadaConcluida: true }), m), 'atrasado')
    assert.equal(emDia('serie', prog({ temporada: 3, episodio: 0 }), m), 'em_dia')
  })
  it('marco só de temporada: concluída = em dia; no meio = desconhecido (não sei quantos episódios saíram)', () => {
    const m = marco({ tipo: 'temporada', temporada: 3 })
    assert.equal(emDia('serie', prog({ temporada: 3, temporadaConcluida: true }), m), 'em_dia')
    assert.equal(emDia('serie', prog({ temporada: 3, episodio: 4 }), m), 'desconhecido')
  })
  it('numeração absoluta vence quando os dois têm', () => {
    assert.equal(emDia('anime', prog({ temporada: 1, episodio: 3, episodioAbsoluto: 1120 }), marco({ temporada: 22, episodio: 9, episodioAbsoluto: 1120 })), 'em_dia')
  })
  it('mangá por capítulo; especial não compara', () => {
    const m = marco({ tipo: 'capitulo', capituloNum: 1130 })
    assert.equal(emDia('manga', normalizarProgresso('manga', { capitulo: '1130' }), m), 'em_dia')
    assert.equal(emDia('manga', normalizarProgresso('manga', { capitulo: '1120.5' }), m), 'atrasado')
    assert.equal(emDia('manga', normalizarProgresso('manga', { capitulo: 'Extra' }), m), 'desconhecido')
  })
  it('filme: assistido = em dia; livro não se aplica', () => {
    assert.equal(emDia('filme', prog({ assistido: true }), null), 'em_dia')
    assert.equal(emDia('filme', prog({}), marco({ tipo: 'filme' })), 'atrasado')
    assert.equal(emDia('livro', prog({ pagina: 3 }), null), 'nao_se_aplica')
  })
})

describe('status e ciclos', () => {
  it('transições', () => {
    assert.deepEqual(transicaoDeStatus('andamento', false), { abrir: true, fechar: null })
    assert.deepEqual(transicaoDeStatus('andamento', true), { abrir: false, fechar: null })
    assert.deepEqual(transicaoDeStatus('pausado', false), { abrir: true, fechar: null })
    assert.deepEqual(transicaoDeStatus('concluido', true), { abrir: false, fechar: 'concluido' })
    assert.deepEqual(transicaoDeStatus('concluido', false), { abrir: true, fechar: 'concluido' })
    assert.deepEqual(transicaoDeStatus('abandonado', true), { abrir: false, fechar: 'abandonado' })
    assert.deepEqual(transicaoDeStatus('abandonado', false), { abrir: false, fechar: null })
    assert.deepEqual(transicaoDeStatus('quero', true), { abrir: false, fechar: null })
  })
})

describe('Radar, esquecidas e deduplicação', () => {
  it('elegíveis: monitoradas, qualquer status menos abandonado, sem livros', () => {
    assert.equal(elegivelAoRadar({ tipo: 'anime', status: 'concluido', monitorar: true }), true)
    assert.equal(elegivelAoRadar({ tipo: 'manga', status: 'quero', monitorar: true }), true)
    assert.equal(elegivelAoRadar({ tipo: 'serie', status: 'abandonado', monitorar: true }), false)
    assert.equal(elegivelAoRadar({ tipo: 'filme', status: 'pausado', monitorar: false }), false)
    assert.equal(elegivelAoRadar({ tipo: 'livro', status: 'andamento', monitorar: true }), false)
  })
  it('esquecidas: em andamento/pausada sem atividade há 45 dias', () => {
    const hoje = new Date('2026-11-30T12:00:00Z')
    assert.equal(esquecida({ status: 'andamento', atualizadoEm: '2026-01-01' }, '2026-10-01T00:00:00Z', hoje), true)
    assert.equal(esquecida({ status: 'andamento', atualizadoEm: '2026-01-01' }, '2026-11-20T00:00:00Z', hoje), false)
    assert.equal(esquecida({ status: 'quero', atualizadoEm: '2020-01-01' }, null, hoje), false)
  })
  it('mesma novidade → mesma chave; números vencem o título', () => {
    assert.equal(chaveLancamento({ tipo: 'temporada', temporada: 3, titulo: 'Season 3' }), chaveLancamento({ tipo: 'temporada', temporada: 3, titulo: 'Terceira temporada' }))
    assert.equal(chaveLancamento({ tipo: 'filme', titulo: 'One Piece Film: Red' }), chaveLancamento({ tipo: 'filme', titulo: 'one piece film red' }))
    assert.notEqual(chaveLancamento({ tipo: 'capitulo', capituloNum: 1130 }), chaveLancamento({ tipo: 'capitulo', capituloNum: 1131 }))
  })
  it('datas com precisão: valida e nunca afirma mais do que a data mostra', () => {
    assert.deepEqual(dataComPrecisao('2026-07-14', 'dia'), { data: '2026-07-14', precisao: 'dia' })
    assert.deepEqual(dataComPrecisao('2026-07', 'dia'), { data: '2026-07', precisao: 'mes' })
    assert.deepEqual(dataComPrecisao('2026', 'trimestre'), { data: '2026', precisao: 'ano' })
    assert.deepEqual(dataComPrecisao('2026-02-30', 'dia'), { data: null, precisao: 'desconhecida' })
    assert.deepEqual(dataComPrecisao('amanhã', 'dia'), { data: null, precisao: 'desconhecida' })
  })
})
