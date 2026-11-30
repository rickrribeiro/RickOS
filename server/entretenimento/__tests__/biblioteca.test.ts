import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { PROGRESSO_VAZIO, type Franquia, type ObraResumo } from '../../../shared/entretenimento'
import { FILTRO_VAZIO, agrupar, capaDaFranquia, filmeAssistido, generosDaColecao, listaIndividual, porTipo, type FiltroBiblioteca } from '../../../shared/entretenimentoBiblioteca'

let seq = 0
const obra = (o: Partial<ObraResumo>): ObraResumo => ({
  id: ++seq,
  franquiaId: null,
  tipo: 'anime',
  titulo: 'X',
  titulosAlternativos: [],
  ano: null,
  generos: [],
  autor: null,
  status: 'quero',
  statusExterno: 'desconhecido',
  nota: null,
  favorito: false,
  prioridade: 0,
  monitorar: true,
  interesseContinuacao: false,
  linkContinuar: null,
  notas: null,
  capa: null,
  idsExternos: {},
  radarVerificadoEm: null,
  radarDesfecho: null,
  criadoEm: '2026-01-01T00:00:00Z',
  atualizadoEm: '2026-01-01T00:00:00Z',
  franquiaTitulo: null,
  ciclo: null,
  ciclos: 0,
  ultimoLancado: null,
  proximoAnunciado: null,
  ultimaAtividadeEm: null,
  emDia: 'desconhecido',
  novidades: 0,
  ...o
})
const franquia = (f: Partial<Franquia>): Franquia => ({ id: ++seq, titulo: 'F', titulosAlternativos: [], notas: null, favorito: false, capa: null, criadoEm: '2026-01-01', atualizadoEm: '2026-01-01', ...f })
const filtro = (f: Partial<FiltroBiblioteca>): FiltroBiblioteca => ({ ...FILTRO_VAZIO, ...f })

describe('agrupamento por franquia', () => {
  const op = franquia({ titulo: 'One Piece', titulosAlternativos: ['ワンピース'] })
  const solo = franquia({ titulo: 'Duna' })
  const vazia = franquia({ titulo: 'Vazia' })
  const obras = [
    obra({ titulo: 'One Piece', tipo: 'anime', franquiaId: op.id, franquiaTitulo: 'One Piece', status: 'andamento' }),
    obra({ titulo: 'One Piece', tipo: 'manga', franquiaId: op.id, franquiaTitulo: 'One Piece' }),
    obra({ titulo: 'One Piece Film: Red', tipo: 'filme', franquiaId: op.id, franquiaTitulo: 'One Piece', status: 'concluido' }),
    obra({ titulo: 'Duna: Parte 2', tipo: 'filme', franquiaId: solo.id, franquiaTitulo: 'Duna' }),
    obra({ titulo: 'Frieren', tipo: 'anime' }),
    obra({ titulo: 'Livro solto', tipo: 'livro' })
  ]
  const fs = [op, solo, vazia]

  it('franquia com 2+ obras = um card; única da franquia e soltas = card de obra; livros ficam fora', () => {
    const itens = agrupar(obras, fs, FILTRO_VAZIO, 'titulo')
    assert.deepEqual(
      itens.map((i) => (i.tipo === 'franquia' ? `F:${i.franquia.titulo}:${i.obras.length}` : `O:${i.obra.titulo}`)),
      ['O:Duna: Parte 2', 'O:Frieren', 'F:One Piece:3', 'F:Vazia:0']
    )
  })
  it('filtro parcial: a franquia continua visível e diz quantas obras ficaram de fora', () => {
    const itens = agrupar(obras, fs, filtro({ tipos: ['manga'] }), 'titulo')
    assert.equal(itens.length, 1)
    const f = itens[0]
    assert.ok(f.tipo === 'franquia')
    if (f.tipo === 'franquia') {
      assert.equal(f.obras.length, 1)
      assert.equal(f.fora, 2)
    }
  })
  it('franquia vazia some quando há filtro', () => {
    assert.ok(!agrupar(obras, fs, filtro({ busca: 'vazia' }), 'titulo').some((i) => i.tipo === 'franquia' && i.franquia.titulo === 'Vazia'))
  })
  it('busca pelo nome/título alternativo da franquia traz as obras dela', () => {
    const l = listaIndividual(obras, fs, filtro({ busca: 'ワンピース' }), 'titulo')
    assert.equal(l.length, 3)
    assert.equal(listaIndividual(obras, fs, filtro({ busca: 'piece red' }), 'titulo').length, 1)
    assert.equal(listaIndividual(obras, fs, filtro({ busca: 'FRIÉREN' }), 'titulo')[0].titulo, 'Frieren')
  })
  it('favorito da franquia conta no filtro de favoritos', () => {
    const fav = franquia({ titulo: 'Fav', favorito: true })
    const os = [obra({ titulo: 'a', franquiaId: fav.id }), obra({ titulo: 'b', franquiaId: fav.id }), obra({ titulo: 'c', favorito: true }), obra({ titulo: 'd' })]
    assert.deepEqual(listaIndividual(os, [fav], filtro({ favoritos: true }), 'titulo').map((o) => o.titulo), ['a', 'b', 'c'])
  })
  it('filtros combinados: status + monitoramento + gênero', () => {
    const os = [
      obra({ titulo: 'a', status: 'andamento', generos: ['Ação'] }),
      obra({ titulo: 'b', status: 'andamento', generos: ['Drama'], monitorar: false }),
      obra({ titulo: 'c', status: 'quero', generos: ['ação'] })
    ]
    assert.deepEqual(listaIndividual(os, [], filtro({ status: 'andamento', genero: 'ação' }), 'titulo').map((o) => o.titulo), ['a'])
    assert.deepEqual(listaIndividual(os, [], filtro({ monitoramento: 'nao' }), 'titulo').map((o) => o.titulo), ['b'])
    assert.deepEqual(generosDaColecao(os), ['Ação', 'Drama'])
  })
})

describe('ordenação', () => {
  const os = [
    obra({ titulo: 'b', nota: 3, prioridade: 0, criadoEm: '2026-03-01', ultimaAtividadeEm: '2026-05-01' }),
    obra({ titulo: 'a', nota: null, prioridade: 2, criadoEm: '2026-01-01', ultimaAtividadeEm: '2026-06-01' }),
    obra({ titulo: 'c', nota: 5, prioridade: 1, criadoEm: '2026-02-01', ultimaAtividadeEm: null, atualizadoEm: '2026-01-02' })
  ]
  const ord = (o: Parameters<typeof listaIndividual>[3]): string => listaIndividual(os, [], FILTRO_VAZIO, o).map((x) => x.titulo).join('')
  it('título, atualizado, cadastro, avaliação, prioridade', () => {
    assert.equal(ord('titulo'), 'abc')
    assert.equal(ord('atualizado'), 'abc')
    assert.equal(ord('cadastro'), 'bca')
    assert.equal(ord('avaliacao'), 'cba')
    assert.equal(ord('prioridade'), 'acb')
  })
  it('títulos com números em ordem natural', () => {
    const l = listaIndividual([obra({ titulo: 'Temporada 10' }), obra({ titulo: 'Temporada 2' })], [], FILTRO_VAZIO, 'titulo')
    assert.equal(l[0].titulo, 'Temporada 2')
  })
})

describe('resumos da franquia', () => {
  it('capa: a própria; senão a de uma obra', () => {
    const f = franquia({})
    assert.equal(capaDaFranquia(f, [obra({}), obra({ capa: 'x.jpg' })]), 'x.jpg')
    assert.equal(capaDaFranquia({ ...f, capa: 'f.png' }, [obra({ capa: 'x.jpg' })]), 'f.png')
    assert.equal(capaDaFranquia(f, []), null)
  })
  it('por tipo e filmes assistidos derivados dos registros', () => {
    const os = [obra({ tipo: 'filme', status: 'concluido' }), obra({ tipo: 'filme', ciclo: { id: 1, obraId: 1, numero: 1, iniciadoEm: '', terminadoEm: null, resultado: null, progresso: { ...PROGRESSO_VAZIO, assistido: true } } }), obra({ tipo: 'filme' }), obra({ tipo: 'anime' })]
    assert.deepEqual(porTipo(os).map((g) => [g.tipo, g.obras.length]), [['anime', 1], ['filme', 3]])
    assert.equal(os.filter((o) => o.tipo === 'filme' && filmeAssistido(o)).length, 2)
  })
})
