import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { NOTA_CADASTRO, PROGRESSO_VAZIO, diasParado, esquecida, proximaUnidade, type Ciclo, type Progresso } from '../../../shared/entretenimento'
import { contagens, montarVisao } from '../../../shared/entretenimentoVisao'
import { franquia, obra } from './fixtures'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e03a-'))

const HOJE = new Date('2026-11-30T12:00:00Z')
const ciclo = (p: Partial<Progresso>, extra: Partial<Ciclo> = {}): Ciclo => ({ id: 1, obraId: 1, numero: 1, iniciadoEm: '2026-01-01T00:00:00Z', terminadoEm: null, resultado: null, progresso: { ...PROGRESSO_VAZIO, ...p }, ...extra })
const diasAtras = (n: number): string => new Date(HOJE.getTime() - n * 86_400_000).toISOString()

describe('ficaram para trás (esquecidas)', () => {
  const base = { status: 'andamento' as const, ultimoConsumoEm: diasAtras(50), ciclo: ciclo({ temporada: 1, episodio: 3 }) }
  it('em andamento sem consumo há mais que o prazo', () => {
    assert.equal(esquecida(obra(base), HOJE), true)
    assert.equal(diasParado(obra(base), HOJE), 50)
    assert.equal(esquecida(obra({ ...base, ultimoConsumoEm: diasAtras(10) }), HOJE), false)
  })
  it('prazo configurável', () => {
    assert.equal(esquecida(obra({ ...base, ultimoConsumoEm: diasAtras(20) }), HOJE, 15), true)
    assert.equal(esquecida(obra(base), HOJE, 60), false)
  })
  it('nunca: concluída, abandonada, pausada, não iniciada', () => {
    for (const status of ['concluido', 'abandonado', 'pausado', 'quero'] as const) assert.equal(esquecida(obra({ ...base, status }), HOJE), false, status)
  })
  it('nunca em dia', () => {
    assert.equal(esquecida(obra({ ...base, emDia: 'em_dia' }), HOJE), false)
  })
  it('temporada concluída sem evidência de pendência = aguardando, não esquecida', () => {
    const fim = { ...base, ciclo: ciclo({ temporada: 2, temporadaConcluida: true }) }
    assert.equal(esquecida(obra(fim), HOJE), false)
    assert.equal(esquecida(obra({ ...fim, emDia: 'desconhecido' }), HOJE), false)
    // só com informação de episódio pendente ela volta a contar
    assert.equal(esquecida(obra({ ...fim, emDia: 'atrasado' }), HOJE), true)
  })
  it('sem consumo registrado: conta do início do ciclo ativo; sem ciclo, do cadastro', () => {
    assert.equal(diasParado(obra({ status: 'andamento', ciclo: ciclo({}, { iniciadoEm: diasAtras(70) }) }), HOJE), 70)
    assert.equal(diasParado(obra({ status: 'andamento', criadoEm: diasAtras(46) }), HOJE), 46)
  })
  it('editar metadados não "acorda" a obra (só consumo conta)', () => {
    assert.equal(esquecida(obra({ ...base, atualizadoEm: diasAtras(0), ultimaAtividadeEm: diasAtras(0) }), HOJE), true)
  })
})

describe('próxima unidade (só quando determinável)', () => {
  it('séries: próximo episódio da temporada; temporada concluída → não se sabe', () => {
    assert.deepEqual(proximaUnidade('anime', ciclo({ temporada: 2, episodio: 4 }).progresso), { temporada: 2, episodio: 5 })
    assert.deepEqual(proximaUnidade('serie', ciclo({ temporada: 3, episodio: 0 }).progresso), { temporada: 3, episodio: 1 })
    assert.equal(proximaUnidade('serie', ciclo({ temporada: 3, temporadaConcluida: true }).progresso), null)
    assert.equal(proximaUnidade('anime', ciclo({}).progresso), null)
    assert.equal(proximaUnidade('anime', ciclo({ desconhecido: true }).progresso), null)
  })
  it('mangá: próximo inteiro; especial → null', () => {
    assert.deepEqual(proximaUnidade('manga', ciclo({ capitulo: '1044.5', capituloNum: 1044.5 }).progresso), { capitulo: 1045 })
    assert.equal(proximaUnidade('manga', ciclo({ capitulo: 'Extra 3', capituloNum: null }).progresso), null)
  })
  it('filme e livro por página: nada', () => {
    assert.equal(proximaUnidade('filme', ciclo({}).progresso), null)
    assert.equal(proximaUnidade('livro', ciclo({ pagina: 40, unidade: 'pagina' }).progresso), null)
  })
})

describe('Visão geral', () => {
  it('contagens separam Biblioteca e Livros; favorito da franquia conta', () => {
    const f = franquia({ favorito: true })
    const c = contagens(
      [obra({ status: 'andamento' }), obra({ status: 'quero', franquiaId: f.id }), obra({ status: 'concluido', favorito: true }), obra({ tipo: 'livro', status: 'andamento' })],
      [f]
    )
    assert.deepEqual(c.biblioteca, { andamento: 1, quero: 1, concluido: 1, favoritos: 2 })
    assert.deepEqual(c.livros, { andamento: 1, quero: 0, concluido: 0, favoritos: 0 })
  })
  it('continuar: prioridade e atividade recente; esquecidas vão para "ficaram para trás"', () => {
    const a = obra({ titulo: 'A', status: 'andamento', ultimoConsumoEm: diasAtras(1) })
    const b = obra({ titulo: 'B', status: 'andamento', ultimoConsumoEm: diasAtras(3), prioridade: 2 })
    const c = obra({ titulo: 'C', status: 'andamento', ultimoConsumoEm: diasAtras(0) })
    const velha = obra({ titulo: 'V', status: 'andamento', ultimoConsumoEm: diasAtras(90) })
    const v = montarVisao([a, b, c, velha], [], HOJE, 45)
    assert.deepEqual(v.continuar.map((o) => o.titulo), ['B', 'C', 'A'])
    assert.deepEqual(v.paradas.map((p) => [p.obra.titulo, p.dias]), [['V', 90]])
  })
  it('quero: favoritas e prioridade primeiro; livros ficam fora', () => {
    const v = montarVisao(
      [obra({ titulo: 'Comum', status: 'quero' }), obra({ titulo: 'Fav', status: 'quero', favorito: true }), obra({ titulo: 'Prio', status: 'quero', prioridade: 1 }), obra({ titulo: 'Livro', tipo: 'livro', status: 'quero' })],
      [],
      HOJE,
      45
    )
    assert.deepEqual(v.quero.map((o) => o.titulo), ['Fav', 'Prio', 'Comum'])
  })
  it('favoritas não repetem o que já aparece nas outras seções', () => {
    const v = montarVisao([obra({ titulo: 'Fav andando', favorito: true, status: 'andamento', ultimoConsumoEm: diasAtras(1) }), obra({ titulo: 'Fav concluída', favorito: true, status: 'concluido' })], [], HOJE, 45)
    assert.deepEqual(v.favoritas.map((o) => o.titulo), ['Fav concluída'])
  })
  it('leitura: só livros em andamento, com dias parados', () => {
    const v = montarVisao([obra({ tipo: 'livro', status: 'andamento', ultimoConsumoEm: diasAtras(60) }), obra({ tipo: 'livro', status: 'quero' })], [], HOJE, 45)
    assert.equal(v.leitura.length, 1)
    assert.equal(v.leitura[0].dias, 60)
  })
  it('vazia: tudo vazio, sem inventar nada', () => {
    const v = montarVisao([], [], HOJE, 45)
    assert.deepEqual([v.continuar, v.quero, v.paradas, v.favoritas, v.leitura], [[], [], [], [], []])
  })
})

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
before(async () => {
  repo = await import('../repo')
})
beforeEach(async () => {
  const { getDb } = await import('../../database/db')
  const db = await getDb()
  for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) db.run(`DELETE FROM ${t}`)
  repo.definirRelogio(null)
})

describe('consumo × cadastro e metadados (banco)', () => {
  it('eventos do cadastro levam a nota de cadastro e não são o "último consumo"… até haver consumo', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'andamento', progresso: { temporada: 1, episodio: 5 } })
    const det = await repo.obterObra(o.id)
    assert.ok(det.eventos.length >= 2)
    assert.ok(det.eventos.every((e) => e.nota === NOTA_CADASTRO))
    const r = await repo.avancarProgresso(o.id, 'episodio')
    const ultimo = (await repo.obterObra(o.id)).eventos[0]
    assert.equal(ultimo.nota, null)
    assert.equal(r.obra.ultimoConsumoEm, ultimo.em)
  })
  it('editar nota, favorito ou metadados não muda o último consumo', async () => {
    repo.definirRelogio(() => new Date('2026-09-01T10:00:00Z'))
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento' })
    await repo.avancarProgresso(o.id, 'episodio')
    repo.definirRelogio(() => new Date('2026-11-30T10:00:00Z'))
    const x = await repo.atualizarObra(o.id, { nota: 5, favorito: true, notas: 'ótima', titulosAlternativos: ['Dark (2017)'] })
    assert.equal(x.ultimoConsumoEm, '2026-09-01T10:00:00.000Z')
    assert.equal(esquecida(x, new Date('2026-11-30T12:00:00Z')), true)
  })
  it('correção não conta como consumo', async () => {
    repo.definirRelogio(() => new Date('2026-09-01T10:00:00Z'))
    const o = await repo.criarObra({ titulo: 'Berserk', tipo: 'manga', status: 'andamento' })
    await repo.avancarProgresso(o.id, 'capitulo')
    repo.definirRelogio(() => new Date('2026-11-30T10:00:00Z'))
    const r = await repo.definirProgresso(o.id, { capitulo: '3' }, { correcao: true })
    assert.equal(r.obra.ultimoConsumoEm, '2026-09-01T10:00:00.000Z')
  })
})
