import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import type { EventoHistorico } from '../../../shared/entretenimento'
import { calcularEstatisticas } from '../../../shared/entretenimentoHistorico'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e03e-'))

type E = Pick<EventoHistorico, 'tipo' | 'obraTipo' | 'antes' | 'depois' | 'cadastro'>
const prog = (obraTipo: E['obraTipo'], antes: object, depois: object, cadastro = false): E => ({ tipo: 'progresso', obraTipo, antes: antes as never, depois: depois as never, cadastro })

describe('estatísticas (puro)', () => {
  it('episódios: +1, saltos na mesma temporada, virada de temporada e absoluto', () => {
    const s = calcularEstatisticas([
      prog('anime', { episodio: 4 }, { episodio: 5 }),
      prog('serie', { episodio: 2 }, { episodio: 6 }),
      prog('anime', { temporada: 1, episodio: 12, temporadaConcluida: true }, { temporada: 2, episodio: 1, temporadaConcluida: false }),
      prog('anime', { episodioAbsoluto: 1100, episodio: 10 }, { episodioAbsoluto: 1103, episodio: 13 }),
      // "nova temporada" (ep 0) não é episódio assistido
      prog('serie', { temporada: 1, episodio: 8 }, { temporada: 2, episodio: 0 }),
      // pular temporadas: não dá para saber quantos
      prog('serie', { temporada: 1, episodio: 3 }, { temporada: 4, episodio: 2 })
    ])
    assert.equal(s.episodios, 1 + 4 + 1 + 3)
  })
  it('capítulos conservadores: regulares inteiros atravessados; partes, decimais e especiais à parte', () => {
    const c = (a: string | null, d: string | null): [number, number] => {
      const s = calcularEstatisticas([prog('manga', { capitulo: a }, { capitulo: d })])
      return [s.capitulos, s.capitulosExtras]
    }
    assert.deepEqual(c('10', '11'), [1, 0], 'regular')
    assert.deepEqual(c('10', '15'), [5, 0], 'salto regular')
    assert.deepEqual(c('12', '12.5'), [0, 1], 'parte/decimal não é um capítulo inteiro')
    assert.deepEqual(c('12.5', '13'), [1, 0], 'chegou ao 13')
    assert.deepEqual(c('12.1', '12.2'), [0, 1], 'partes do mesmo capítulo')
    assert.deepEqual(c('10.5', '15'), [5, 0])
    assert.deepEqual(c('15', 'Extra 3'), [0, 1], 'especial nomeado: extra')
    assert.deepEqual(c('Extra 3', '16'), [0, 0], 'a partir de especial a base é desconhecida')
    assert.deepEqual(c(null, '1'), [1, 0])
    assert.deepEqual(c('20', '18'), [0, 0], 'voltar não é ler')
  })
  it('sequência realista: regulares, decimal, especial e correção', () => {
    const s = calcularEstatisticas([
      prog('manga', { capitulo: '100' }, { capitulo: '101' }),
      prog('manga', { capitulo: '101' }, { capitulo: '101.5' }),
      prog('manga', { capitulo: '101.5' }, { capitulo: '102' }),
      prog('manga', { capitulo: '102' }, { capitulo: 'Extra' }),
      { tipo: 'correcao', obraTipo: 'manga', antes: { capitulo: 'Extra' } as never, depois: { capitulo: '110' } as never, cadastro: false },
      prog('manga', { capitulo: '110' }, { capitulo: '111' })
    ])
    assert.deepEqual([s.capitulos, s.capitulosExtras], [3, 2])
  })
  it('filmes, páginas, temporadas e conclusões; livro por % não vira página', () => {
    const s = calcularEstatisticas([
      { tipo: 'filme_assistido', obraTipo: 'filme', antes: null, depois: null, cadastro: false },
      prog('livro', { pagina: 100 }, { pagina: 160 }),
      prog('livro', { percentual: 10 }, { percentual: 40 }),
      { tipo: 'temporada_concluida', obraTipo: 'serie', antes: null, depois: null, cadastro: false },
      { tipo: 'ciclo_concluido', obraTipo: 'filme', antes: null, depois: null, cadastro: false },
      { tipo: 'ciclo_concluido', obraTipo: 'livro', antes: null, depois: null, cadastro: false }
    ])
    assert.deepEqual(s, { episodios: 0, capitulos: 0, capitulosExtras: 0, filmes: 1, paginas: 60, temporadas: 1, obrasConcluidas: 1, livrosConcluidos: 1 })
  })
  it('cadastro, correção e status nunca contam', () => {
    const s = calcularEstatisticas([
      prog('manga', { capitulo: null }, { capitulo: '300' }, true),
      { tipo: 'correcao', obraTipo: 'manga', antes: { capitulo: '1' } as never, depois: { capitulo: '50' } as never, cadastro: false },
      { tipo: 'status', obraTipo: 'anime', antes: null, depois: null, cadastro: false },
      { tipo: 'ciclo_concluido', obraTipo: 'filme', antes: null, depois: null, cadastro: true }
    ])
    assert.ok(Object.values(s).every((v) => v === 0))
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
const em = (iso: string): void => repo.definirRelogio(() => new Date(iso))

describe('estatísticas no banco', () => {
  it('só o consumo registrado no período; cadastro, correção e desfeitos ficam fora', async () => {
    em('2026-10-01T10:00:00Z')
    const m = await repo.criarObra({ titulo: 'Berserk', tipo: 'manga', status: 'andamento', progresso: { capitulo: '300' } })
    const f = await repo.criarObra({ titulo: 'Perfect Days', tipo: 'filme', status: 'concluido' }) // já visto ao cadastrar
    em('2026-11-10T10:00:00Z')
    await repo.avancarProgresso(m.id, 'capitulo')
    await repo.avancarProgresso(m.id, 'capitulo')
    const r = await repo.avancarProgresso(m.id, 'capitulo')
    await repo.desfazer(r.desfazer!) // clique acidental
    await repo.definirProgresso(m.id, { capitulo: '400' }, { correcao: true })
    await repo.novoCiclo(f.id)
    await repo.avancarProgresso(f.id, 'assistido')
    const nov = await repo.estatisticas({ de: '2026-11-01T00:00:00Z', ate: '2026-12-01T00:00:00Z' })
    assert.equal(nov.capitulos, 2)
    assert.equal(nov.filmes, 1)
    assert.equal(nov.obrasConcluidas, 1)
    const out = await repo.estatisticas({ de: '2026-10-01T00:00:00Z', ate: '2026-11-01T00:00:00Z' })
    assert.ok(Object.values(out).every((v) => v === 0), 'o cadastro de outubro não é consumo')
  })
  it('respeita os filtros do histórico (tipo, obra)', async () => {
    em('2026-11-10T10:00:00Z')
    const a = await repo.criarObra({ titulo: 'A', tipo: 'anime', status: 'andamento' })
    const l = await repo.criarObra({ titulo: 'L', tipo: 'livro', status: 'andamento' })
    em('2026-11-11T10:00:00Z')
    await repo.avancarProgresso(a.id, 'episodio')
    await repo.definirProgresso(l.id, { unidade: 'pagina', pagina: 42 })
    assert.equal((await repo.estatisticas({})).paginas, 42)
    assert.equal((await repo.estatisticas({ tipoObra: 'anime' })).paginas, 0)
    assert.equal((await repo.estatisticas({ obraId: a.id })).episodios, 1)
  })
})
