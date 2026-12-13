import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { interpretar, lerCsv, montarPrevia } from '../../../shared/entretenimentoImportacao'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e06-'))

/** Mesma estrutura do CSV de importação (dados públicos/fictícios). */
const CSV = [
  'linha,titulo,tipo,status,franquia,temporada,episodio,temporada_concluida,capitulo,link,titulos_alternativos,ano,interesse_continuacao,monitorar,notas,revisar,origem',
  '2,Vivy,anime,andamento,,1,2,,,,,,,,,,Vivy | ep 2',
  '3,Mashle,anime,andamento,,2,,sim,,,mashle,,,,,,mashle | temporada 2 concluída',
  '6,One Piece,anime,andamento,One Piece,,,,,,,,,,,"Anime ou mangá?",one piece',
  '9,Black Clover,manga,andamento,,,,,376,,,,,,,,black clover | ultimo 376',
  '16,One Punch Man,manga,andamento,,,,,83,https://exemplo.org/opm/cap-83,,,,,,,One Punch Man | link',
  '20,Berserk,manga,andamento,,,,,Extra 3,,,,,,,,berserk',
  '21,Kagurabachi,manga,andamento,,,,,12.5,,,,,,,,kagurabachi',
  '22,Hunter x Hunter,anime,concluido,Hunter x Hunter,,,,,,,,,,"Anotação livre: seguir no mangá depois do anime",,hxh',
  '22,Hunter x Hunter,manga,quero,Hunter x Hunter,,,,,,,,,,,,hxh',
  '30,The Walking Dead,serie,concluido,,11,,sim,,,,,sim,,,,twd',
  '31,Sweet Home,serie,concluido,,3,,sim,,,,,nao,nao,,,sweet home',
  '35,One Piece Film: Red,filme,concluido,One Piece,,,,,,,,,,,,red',
  '40,Duna,livro,concluido,,,,,,,,,,,,,duna',
  '53,Code Geass,anime,quero,,,,,,,,,,,,,code geass',
  '54,Vivy,anime,quero,,,,,,,,,,,,,vivy de novo',
  '60,,anime,quero,,,,,,,,,,,,,linha sem título'
].join('\n')

describe('CSV', () => {
  it('aspas com vírgula e quebra, TSV e ponto e vírgula', () => {
    assert.deepEqual(lerCsv('a,b\n"x, y","li\nnha"\n'), [['a', 'b'], ['x, y', 'li\nnha']])
    assert.deepEqual(lerCsv('a\tb\n1\t2'), [['a', 'b'], ['1', '2']])
    assert.deepEqual(lerCsv('a;b\n"1;2";3'), [['a', 'b'], ['1;2', '3']])
    assert.deepEqual(lerCsv('﻿a,b\r\n1,"um ""dois"""\r\n'), [['a', 'b'], ['1', 'um "dois"']])
  })
})

describe('interpretação de cada linha', () => {
  const { linhas } = interpretar(CSV)
  const l = (n: number) => linhas[n - 1]
  it('tipos e status; progresso só com o que a linha informa', () => {
    assert.deepEqual([l(1).input?.tipo, l(1).input?.status, l(1).input?.progresso], ['anime', 'andamento', { temporada: 1, episodio: 2 }])
    assert.deepEqual(l(2).input?.progresso, { temporada: 2, temporadaConcluida: true }, 'temporada concluída não é obra concluída')
    assert.equal(l(2).input?.status, 'andamento')
    assert.equal(l(3).input?.progresso, undefined, 'sem progresso na planilha = desconhecido (nada inventado)')
  })
  it('capítulos decimais e especiais preservados como rótulo', () => {
    assert.equal(l(6).input?.progresso?.capitulo, 'Extra 3')
    assert.equal(l(7).input?.progresso?.capitulo, '12.5')
  })
  it('link, anotações, continuação e monitoramento preservados', () => {
    assert.equal(l(5).input?.linkContinuar, 'https://exemplo.org/opm/cap-83')
    assert.match(l(8).input?.notas ?? '', /seguir no mangá depois do anime/)
    assert.equal(l(10).input?.interesseContinuacao, true)
    assert.deepEqual([l(11).input?.interesseContinuacao, l(11).input?.monitorar], [false, false])
  })
  it('"quero" nunca leva progresso; linha sem título é erro', () => {
    assert.equal(l(9).input?.progresso, undefined)
    assert.deepEqual(l(16).erros, ['sem_titulo'])
  })
})

describe('prévia', () => {
  it('prontas, revisar, repetidas no arquivo e erro; adaptação (anime × mangá) não é duplicata', () => {
    const p = montarPrevia(CSV, [], [])
    const e = (n: number) => p.linhas[n - 1].estado
    assert.equal(e(1), 'pronta')
    assert.equal(e(3), 'revisar')
    assert.equal(e(8), 'pronta')
    assert.equal(e(9), 'pronta', 'mangá do mesmo nome que o anime é outra obra')
    assert.equal(e(15), 'repetida')
    assert.equal(p.linhas[14].repeteLinha, 1)
    assert.equal(e(16), 'erro')
    assert.equal(p.linhas.filter((l) => l.acao === 'importar').length, 14)
    assert.deepEqual(p.franquiasNovas.sort(), ['Hunter x Hunter', 'One Piece'])
  })
  it('já existente no rickOS (título ou título alternativo + tipo) é ignorado por padrão', () => {
    const p = montarPrevia(CSV, [{ id: 7, titulo: 'Mashle: Magic and Muscles', titulosAlternativos: ['Mashle'], tipo: 'anime' }], [{ titulo: 'One Piece' }])
    assert.equal(p.linhas[1].estado, 'existente')
    assert.equal(p.linhas[1].acao, 'ignorar')
    assert.deepEqual(p.linhas[1].existente, { id: 7, titulo: 'Mashle: Magic and Muscles' })
    assert.deepEqual(p.franquiasExistentes, ['One Piece'])
    assert.deepEqual(p.franquiasNovas, ['Hunter x Hunter'])
  })
  it('edições e ações da revisão valem', () => {
    const p = montarPrevia(CSV, [], [], { 3: { tipo: 'manga', titulo: 'One Piece' } }, { 1: 'ignorar' })
    assert.equal(p.linhas[2].input?.tipo, 'manga')
    assert.equal(p.linhas[0].acao, 'ignorar')
  })
})

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let imp: typeof import('../importacao')
before(async () => {
  repo = await import('../repo')
  imp = await import('../importacao')
  // a importação faz backup do arquivo: o banco precisa existir em disco
  ;(await import('../../database/db')).saveDb()
})
beforeEach(async () => {
  const { conexao: getDb } = await import('../../database/sql')
  await (await import('../../database/sql')).tx((db) => {
    for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) db.run(`DELETE FROM ${t}`)
  })
  repo.definirRelogio(null)
})

describe('importação no banco', () => {
  it('prévia não grava nada', async () => {
    await imp.previaImportacao(CSV)
    assert.equal((await repo.listarObras()).length, 0)
    assert.equal((await repo.listarFranquias()).length, 0)
  })
  it('importa com franquias, progresso, links e anotações; backup antes', async () => {
    const r = await imp.importar(CSV)
    assert.equal(r.criadas, 14)
    assert.equal(r.franquiasCriadas, 2)
    assert.ok(r.backup && fs.existsSync(r.backup))
    const obras = await repo.listarObras()
    const op = obras.filter((o) => o.franquiaTitulo === 'One Piece')
    assert.deepEqual(op.map((o) => o.tipo).sort(), ['anime', 'filme'])
    const hxh = obras.filter((o) => o.franquiaTitulo === 'Hunter x Hunter')
    assert.deepEqual(hxh.map((o) => `${o.tipo}:${o.status}`).sort(), ['anime:concluido', 'manga:quero'])
    const opm = obras.find((o) => o.titulo === 'One Punch Man')!
    assert.equal(opm.ciclo?.progresso.capitulo, '83')
    assert.equal(opm.linkContinuar, 'https://exemplo.org/opm/cap-83')
    assert.equal(obras.find((o) => o.titulo === 'Berserk')!.ciclo?.progresso.capitulo, 'Extra 3')
    const mashle = obras.find((o) => o.titulo === 'Mashle')!
    assert.deepEqual([mashle.status, mashle.ciclo?.progresso.temporada, mashle.ciclo?.progresso.temporadaConcluida], ['andamento', 2, true])
    assert.equal(obras.find((o) => o.titulo === 'Code Geass')!.ciclos, 0, '"quero" sem ciclo')
    assert.equal(obras.find((o) => o.titulo === 'Sweet Home')!.monitorar, false)
  })
  it('nada importado vira consumo: estatísticas, histórico e datas', async () => {
    await imp.importar(CSV)
    const s = await repo.estatisticas({})
    assert.ok(Object.values(s).every((v) => v === 0), JSON.stringify(s))
    assert.equal((await repo.paginaHistorico({})).eventos.length, 0)
    const obras = await repo.listarObras()
    const red = obras.find((o) => o.titulo === 'One Piece Film: Red')!
    assert.equal(red.status, 'concluido')
    assert.equal(red.ciclo?.datasDoRegistro, true, 'concluído sem data de consumo inventada')
    assert.equal(obras.find((o) => o.titulo === 'Duna')!.ciclo?.datasDoRegistro, true)
    // a próxima atualização real conta normalmente
    const vivy = obras.find((o) => o.titulo === 'Vivy')!
    await repo.avancarProgresso(vivy.id, 'episodio')
    assert.equal((await repo.estatisticas({})).episodios, 1)
    assert.equal((await repo.obterResumo(vivy.id)).ciclo?.progresso.episodio, 3)
  })
  it('importar de novo o mesmo arquivo não duplica', async () => {
    await imp.importar(CSV)
    const antes = (await repo.listarObras()).length
    const p = await imp.previaImportacao(CSV)
    assert.ok(p.linhas.filter((l) => l.input).every((l) => l.estado === 'existente' || l.estado === 'repetida'))
    const r = await imp.importar(CSV)
    assert.equal(r.criadas, 0)
    assert.equal((await repo.listarObras()).length, antes)
    assert.equal((await repo.listarFranquias()).length, 2)
  })
  it('atualizar completa só o que está vazio; nunca sobrescreve', async () => {
    const o = await repo.criarObra({ titulo: 'One Punch Man', tipo: 'manga', status: 'quero', notas: 'minha nota' })
    const linha = interpretar(CSV).linhas.findIndex((l) => l.input?.titulo === 'One Punch Man') + 1
    await imp.importar(CSV, {}, { [linha]: 'atualizar' })
    const x = await repo.obterResumo(o.id)
    assert.equal(x.linkContinuar, 'https://exemplo.org/opm/cap-83')
    assert.match(x.notas ?? '', /^minha nota/)
    assert.equal(x.ciclo?.progresso.capitulo, '83')
    assert.equal((await repo.listarObras()).filter((y) => y.titulo === 'One Punch Man').length, 1)
    assert.equal((await repo.estatisticas({})).capitulos, 0)
  })
  it('atualizar põe a obra existente na franquia só se ela não tiver uma', async () => {
    const o = await repo.criarObra({ titulo: 'One Piece', tipo: 'anime', status: 'andamento' })
    const linha = interpretar(CSV).linhas.findIndex((l) => l.input?.titulo === 'One Piece' && l.input.tipo === 'anime') + 1
    await imp.importar(CSV, {}, { [linha]: 'atualizar' })
    const x = await repo.obterResumo(o.id)
    assert.equal(x.franquiaTitulo, 'One Piece')
    assert.equal((await repo.listarObras()).filter((y) => y.franquiaTitulo === 'One Piece').length, 2, 'anime existente + filme importado na mesma franquia')
  })
  it('falha no meio da gravação: nada é aplicado (transação)', async () => {
    const ruim = CSV.replace('2,Vivy,anime,andamento,,1,2,,,,,,,,,,Vivy | ep 2', '2,Vivy,anime,andamento,,1,2,,,,,,,,,,Vivy | ep 2').replace('53,Code Geass,anime,quero,,,,,,,,,,,,,code geass', '53,Code Geass,anime,quero,,,,,,,,,,,,,code geass')
    const comNotaInvalida = ruim.replace('linha,titulo,tipo', 'linha,titulo,tipo').replace(/\n53,Code Geass,anime,quero,/, '\n53,Code Geass,anime,quero,')
    // nota 9 é recusada pelo domínio no meio da transação
    const csv = comNotaInvalida.replace('origem\n', 'origem,nota\n').replace('code geass', 'code geass,9')
    await assert.rejects(imp.importar(csv))
    assert.equal((await repo.listarObras()).length, 0)
    assert.equal((await repo.listarFranquias()).length, 0)
  })
  it('arquivo sem coluna de título ou vazio: erro claro', async () => {
    await assert.rejects(imp.previaImportacao('nome_errado,tipo\nx,anime'), /titulo/)
    await assert.rejects(imp.previaImportacao('   '))
  })
})
