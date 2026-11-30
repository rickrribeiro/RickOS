import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { PROGRESSO_VAZIO, normalizarProgresso, percentualLido, progressoAoConcluir, progressoDoNovoCiclo, unidadeDoLivro, type Progresso } from '../../../shared/entretenimento'
import { FILTRO_LIVROS_VAZIO, agrupar, FILTRO_VAZIO, listaDeLivros } from '../../../shared/entretenimentoBiblioteca'
import { obra } from './fixtures'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e03b-'))

const p = (x: Partial<Progresso>): Progresso => normalizarProgresso('livro', x)

describe('livros: unidades de progresso (domínio)', () => {
  it('unidade escolhida vence; sem escolha, a que estiver preenchida', () => {
    assert.equal(unidadeDoLivro(p({ unidade: 'capitulo', pagina: 10 })), 'capitulo')
    assert.equal(unidadeDoLivro(p({ capitulo: '4' })), 'capitulo')
    assert.equal(unidadeDoLivro(p({ percentual: 30 })), 'percentual')
    assert.equal(unidadeDoLivro(p({})), 'pagina')
  })
  it('% só quando o total é conhecido (nunca inventado)', () => {
    assert.equal(percentualLido(p({ pagina: 120 })), null)
    assert.equal(percentualLido(p({ pagina: 120, totalPaginas: 300 })), 40)
    assert.equal(percentualLido(p({ unidade: 'percentual', percentual: 62.5 })), 62.5)
    assert.equal(percentualLido(p({ unidade: 'capitulo', capitulo: '3', totalPaginas: 300 })), null)
  })
  it('unidade inválida é descartada; página nunca passa do total', () => {
    assert.equal(p({ unidade: 'versos' as never }).unidade, null)
    assert.equal(p({ pagina: 500, totalPaginas: 300 }).pagina, 300)
  })
  it('concluir: última página / 100% só quando dá para saber', () => {
    assert.equal(progressoAoConcluir('livro', p({ pagina: 100, totalPaginas: 300 }))?.pagina, 300)
    assert.equal(progressoAoConcluir('livro', p({ unidade: 'percentual', percentual: 80 }))?.percentual, 100)
    assert.equal(progressoAoConcluir('livro', p({ pagina: 100 })), null)
    assert.equal(progressoAoConcluir('livro', p({ unidade: 'capitulo', capitulo: '7' })), null)
    assert.equal(progressoAoConcluir('filme', PROGRESSO_VAZIO)?.assistido, true)
  })
  it('reler mantém a unidade e o total, zera o resto', () => {
    const n = progressoDoNovoCiclo('livro', p({ unidade: 'pagina', pagina: 300, totalPaginas: 300 }))
    assert.deepEqual([n.unidade, n.totalPaginas, n.pagina], ['pagina', 300, null])
    assert.deepEqual(progressoDoNovoCiclo('manga', p({ capitulo: '9' })), PROGRESSO_VAZIO)
  })
})

describe('livros: lista, busca e filtros', () => {
  const livros = [
    obra({ tipo: 'livro', titulo: 'Duna', autor: 'Frank Herbert', status: 'andamento' }),
    obra({ tipo: 'livro', titulo: 'O Hobbit', autor: 'J. R. R. Tolkien', status: 'concluido', favorito: true }),
    obra({ tipo: 'livro', titulo: 'Sem autor', status: 'quero' }),
    obra({ tipo: 'anime', titulo: 'Duna (anime?)' })
  ]
  it('busca por título e por autor, sem acento; só livros', () => {
    assert.deepEqual(listaDeLivros(livros, { ...FILTRO_LIVROS_VAZIO, busca: 'herbert' }, 'titulo').map((o) => o.titulo), ['Duna'])
    assert.deepEqual(listaDeLivros(livros, { ...FILTRO_LIVROS_VAZIO, busca: 'tolkien hobbit' }, 'titulo').map((o) => o.titulo), ['O Hobbit'])
    assert.equal(listaDeLivros(livros, FILTRO_LIVROS_VAZIO, 'titulo').length, 3)
  })
  it('filtros por status e favoritos; ordem por autor deixa sem autor no fim', () => {
    assert.deepEqual(listaDeLivros(livros, { ...FILTRO_LIVROS_VAZIO, status: 'concluido' }, 'titulo').map((o) => o.titulo), ['O Hobbit'])
    assert.deepEqual(listaDeLivros(livros, { ...FILTRO_LIVROS_VAZIO, favoritos: true }, 'titulo').map((o) => o.titulo), ['O Hobbit'])
    assert.deepEqual(listaDeLivros(livros, FILTRO_LIVROS_VAZIO, 'autor').map((o) => o.titulo), ['Duna', 'O Hobbit', 'Sem autor'])
  })
  it('livros continuam fora da Biblioteca audiovisual', () => {
    assert.ok(agrupar(livros, [], FILTRO_VAZIO, 'titulo').every((i) => i.tipo === 'obra' && i.obra.tipo !== 'livro'))
  })
})

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let capas: typeof import('../capas')
before(async () => {
  repo = await import('../repo')
  capas = await import('../capas')
})
beforeEach(async () => {
  const { getDb } = await import('../../database/db')
  const db = await getDb()
  for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) db.run(`DELETE FROM ${t}`)
  repo.definirRelogio(null)
})

describe('livros no banco', () => {
  it('cadastro sem total de páginas; % não aparece', async () => {
    const o = await repo.criarObra({ titulo: 'Duna', tipo: 'livro', autor: 'Frank Herbert', status: 'andamento', progresso: { unidade: 'pagina', pagina: 40 } })
    assert.equal(o.autor, 'Frank Herbert')
    assert.equal(o.ciclo?.progresso.pagina, 40)
    assert.equal(o.ciclo?.progresso.totalPaginas, null)
    assert.equal(percentualLido(o.ciclo!.progresso), null)
  })
  it('livro não entra em franquia, não monitora e não tem capa', async () => {
    const f = await repo.criarFranquia({ titulo: 'Duna' })
    const o = await repo.criarObra({ titulo: 'Duna', tipo: 'livro', franquiaId: f.id, monitorar: true })
    assert.equal(o.franquiaId, null)
    assert.equal(o.monitorar, false)
    assert.equal((await repo.atualizarObra(o.id, { franquiaId: f.id })).franquiaId, null)
    await assert.rejects(capas.definirCapa('obra', o.id, 'AAAA'), /capa/i)
  })
  it('cada unidade de progresso; mudar só unidade/total é ajuste (não conta como leitura)', async () => {
    const o = await repo.criarObra({ titulo: 'Livro', tipo: 'livro', status: 'andamento' })
    await repo.definirProgresso(o.id, { unidade: 'pagina', pagina: 50 })
    let ev = (await repo.obterObra(o.id)).eventos[0]
    assert.equal(ev.tipo, 'progresso')
    await repo.definirProgresso(o.id, { unidade: 'pagina', pagina: 50, totalPaginas: 320 })
    ev = (await repo.obterObra(o.id)).eventos[0]
    assert.equal(ev.tipo, 'correcao')
    const r = await repo.definirProgresso(o.id, { unidade: 'percentual', percentual: 20 })
    assert.equal(r.obra.ciclo?.progresso.percentual, 20)
    const c = await repo.criarObra({ titulo: 'Por capítulo', tipo: 'livro', status: 'andamento', progresso: { unidade: 'capitulo', capitulo: '3' } })
    assert.equal((await repo.avancarProgresso(c.id, 'capitulo')).obra.ciclo?.progresso.capitulo, '4')
  })
  it('concluir leva à última página quando o total é conhecido (evento de leitura)', async () => {
    const o = await repo.criarObra({ titulo: 'Livro', tipo: 'livro', status: 'andamento', progresso: { unidade: 'pagina', pagina: 250, totalPaginas: 300 } })
    const x = await repo.atualizarObra(o.id, { status: 'concluido' })
    assert.equal(x.ciclo?.progresso.pagina, 300)
    assert.equal(x.ciclo?.resultado, 'concluido')
    const tipos = (await repo.obterObra(o.id)).eventos.map((e) => e.tipo)
    assert.ok(tipos.includes('progresso') && tipos.includes('ciclo_concluido'))
  })
  it('reler: ciclo novo com a mesma unidade e total; o anterior fica intacto', async () => {
    const o = await repo.criarObra({ titulo: 'Livro', tipo: 'livro', status: 'concluido', progresso: { unidade: 'pagina', pagina: 300, totalPaginas: 300 } })
    const r = await repo.novoCiclo(o.id)
    assert.equal(r.ciclos, 2)
    assert.equal(r.ciclo?.progresso.unidade, 'pagina')
    assert.equal(r.ciclo?.progresso.totalPaginas, 300)
    assert.equal(r.ciclo?.progresso.pagina, null)
    const ciclos = (await repo.obterObra(o.id)).ciclos
    assert.equal(ciclos.find((c) => c.numero === 1)?.progresso.pagina, 300)
  })
})
