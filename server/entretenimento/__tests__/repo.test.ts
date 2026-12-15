import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'

// banco isolado: ANTES de importar qualquer módulo do servidor
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let gatewayChamado = 0

before(async () => {
  repo = await import('../repo')
  // nenhuma operação do repositório pode chegar à IA
  const motores = await import('../../ia/motores')
  motores.definirMotorDeTeste(() => ({
    id: 'codex',
    async executar() {
      gatewayChamado++
      return ''
    }
  }))
})

beforeEach(async () => {
  const { conexao: getDb } = await import('../../database/sql')
  await (await import('../../database/sql')).tx((db) => {
    for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) db.run(`DELETE FROM ${t}`)
  })
  repo.definirRelogio(null)
})

const av = async (id: number, p: Parameters<typeof repo.avancarProgresso>[1]) => (await repo.avancarProgresso(id, p)).obra
const dp = async (id: number, p: Parameters<typeof repo.definirProgresso>[1], o?: { correcao?: boolean }) => (await repo.definirProgresso(id, p, o)).obra
const tipos = async (obraId: number): Promise<string[]> => (await repo.obterObra(obraId)).eventos.map((e) => e.tipo).reverse()

describe('cadastro', () => {
  it('nome, tipo e status bastam; quero não abre ciclo', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'quero' })
    assert.equal(o.status, 'quero')
    assert.equal(o.ciclo, null)
    assert.equal(o.monitorar, true)
    assert.equal(o.emDia, 'desconhecido')
  })
  it('valida título, tipo, status e nota', async () => {
    await assert.rejects(repo.criarObra({ titulo: '  ', tipo: 'anime' }))
    await assert.rejects(repo.criarObra({ titulo: 'X', tipo: 'novela' as never }))
    await assert.rejects(repo.criarObra({ titulo: 'X', tipo: 'anime', status: 'vendo' as never }))
    await assert.rejects(repo.criarObra({ titulo: 'X', tipo: 'anime', nota: 6 }))
  })
  it('livros nunca são monitorados; link só http(s)', async () => {
    const l = await repo.criarObra({ titulo: 'Duna', tipo: 'livro', autor: 'Frank Herbert', monitorar: true, linkContinuar: 'javascript:alert(1)' })
    assert.equal(l.monitorar, false)
    assert.equal(l.autor, 'Frank Herbert')
    assert.equal(l.linkContinuar, null)
  })
  it('em andamento com progresso inicial abre o ciclo com ele', async () => {
    const o = await repo.criarObra({ titulo: 'Severance', tipo: 'serie', status: 'andamento', progresso: { temporada: 2, episodio: 3 } })
    assert.equal(o.ciclo?.numero, 1)
    assert.deepEqual([o.ciclo?.progresso.temporada, o.ciclo?.progresso.episodio], [2, 3])
  })
  it('filme cadastrado como concluído fica assistido e com o ciclo fechado', async () => {
    const o = await repo.criarObra({ titulo: 'Perfect Days', tipo: 'filme', status: 'concluido' })
    assert.equal(o.ciclo?.resultado, 'concluido')
    assert.equal(o.ciclo?.progresso.assistido, true)
    assert.equal(o.emDia, 'em_dia')
  })
})

describe('progresso', () => {
  it('um clique: +1 episódio grava evento com antes/depois e põe em andamento', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime' })
    const a = await av(o.id, 'episodio')
    assert.equal(a.status, 'andamento')
    assert.equal(a.ciclo?.progresso.episodio, 1)
    const b = await av(o.id, 'episodio')
    assert.equal(b.ciclo?.progresso.episodio, 2)
    const det = await repo.obterObra(o.id)
    const ultimo = det.eventos[0]
    assert.equal(ultimo.tipo, 'progresso')
    assert.deepEqual(ultimo.antes, { episodio: 1 })
    assert.deepEqual(ultimo.depois, { episodio: 2 })
    assert.equal(ultimo.cicloId, b.ciclo?.id)
  })
  it('concluir temporada não conclui a obra', async () => {
    const o = await repo.criarObra({ titulo: 'Severance', tipo: 'serie', status: 'andamento', progresso: { temporada: 1, episodio: 9 } })
    const c = await av(o.id, 'concluirTemporada')
    assert.equal(c.status, 'andamento')
    assert.equal(c.ciclo?.progresso.temporadaConcluida, true)
    assert.equal(c.ciclo?.terminadoEm, null)
  })
  it('filme assistido com um clique conclui', async () => {
    const o = await repo.criarObra({ titulo: 'Dune 2', tipo: 'filme' })
    const a = await av(o.id, 'assistido')
    assert.equal(a.status, 'concluido')
    assert.equal(a.ciclo?.resultado, 'concluido')
  })
  it('capítulos decimais e especiais', async () => {
    const o = await repo.criarObra({ titulo: 'One Piece', tipo: 'manga', status: 'andamento', progresso: { capitulo: '1044.5' } })
    assert.equal((await av(o.id, 'capitulo')).ciclo?.progresso.capitulo, '1045')
    await dp(o.id, { capitulo: 'Extra 2' })
    await assert.rejects(av(o.id, 'capitulo'))
  })
  it('passo de outro tipo é recusado', async () => {
    const o = await repo.criarObra({ titulo: 'Berserk', tipo: 'manga' })
    await assert.rejects(av(o.id, 'episodio'))
  })
  it('correção vira evento "correcao", não muda o status e pode corrigir o último ciclo fechado', async () => {
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento', progresso: { temporada: 3, episodio: 7 } })
    await repo.atualizarObra(o.id, { status: 'concluido' })
    const c = await dp(o.id, { temporada: 3, episodio: 8, temporadaConcluida: true }, { correcao: true })
    assert.equal(c.status, 'concluido')
    assert.equal(c.ciclos, 1)
    assert.equal(c.ciclo?.progresso.episodio, 8)
    assert.ok((await tipos(o.id)).includes('correcao'))
  })
  it('progresso sem mudança não gera evento', async () => {
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento', progresso: { temporada: 1, episodio: 2 } })
    const antes = (await repo.obterObra(o.id)).eventos.length
    await dp(o.id, { temporada: 1, episodio: 2 })
    assert.equal((await repo.obterObra(o.id)).eventos.length, antes)
  })
})

describe('status e ciclos', () => {
  it('abandonar fecha o ciclo como abandonado; reassistir abre outro sem apagar o anterior', async () => {
    const o = await repo.criarObra({ titulo: 'Lost', tipo: 'serie', status: 'andamento', progresso: { temporada: 2, episodio: 5 } })
    await repo.atualizarObra(o.id, { status: 'abandonado' })
    const n = await repo.novoCiclo(o.id)
    assert.equal(n.status, 'andamento')
    assert.equal(n.ciclos, 2)
    assert.equal(n.ciclo?.numero, 2)
    assert.equal(n.ciclo?.progresso.episodio, null)
    const det = await repo.obterObra(o.id)
    assert.equal(det.ciclos[1].resultado, 'abandonado')
    assert.equal(det.ciclos[1].progresso.episodio, 5)
  })
  it('reler com ciclo ativo interrompe o atual', async () => {
    const o = await repo.criarObra({ titulo: 'Duna', tipo: 'livro', status: 'andamento', progresso: { pagina: 120, totalPaginas: 600 } })
    const n = await repo.novoCiclo(o.id)
    const det = await repo.obterObra(n.id)
    assert.deepEqual(det.ciclos.map((c) => c.resultado), [null, 'interrompido'])
    assert.equal(det.ciclos[1].progresso.pagina, 120)
  })
  it('histórico registra início/conclusão de ciclos, e filtra ajustes por padrão', async () => {
    const o = await repo.criarObra({ titulo: 'Arcane', tipo: 'serie', status: 'andamento' })
    await av(o.id, 'episodio')
    await repo.atualizarObra(o.id, { status: 'concluido' })
    // o ciclo aberto pelo próprio cadastro é registro, não consumo (E03): só aparece em "todas"
    const h = await repo.listarHistorico({ obraId: o.id })
    assert.deepEqual(h.map((e) => e.tipo).reverse(), ['progresso', 'ciclo_concluido'])
    assert.equal(h[0].obraTitulo, 'Arcane')
    assert.equal(h[0].cicloNumero, 1)
    const todos = await repo.listarHistorico({ obraId: o.id, incluirAjustes: true })
    assert.ok(todos.some((e) => e.tipo === 'status'))
    assert.ok(todos.some((e) => e.tipo === 'ciclo_iniciado' && e.cadastro))
  })
  it('histórico por período e tipo', async () => {
    repo.definirRelogio(() => new Date('2026-01-10T10:00:00Z'))
    const a = await repo.criarObra({ titulo: 'A', tipo: 'anime', status: 'andamento' })
    repo.definirRelogio(() => new Date('2026-03-10T10:00:00Z'))
    await av(a.id, 'episodio')
    const m = await repo.criarObra({ titulo: 'M', tipo: 'manga', status: 'andamento' })
    await av(m.id, 'capitulo')
    // só consumo: os dois +1 (os ciclos abertos no cadastro não contam)
    assert.equal((await repo.listarHistorico({ de: '2026-03-01', ate: '2026-03-31' })).length, 2)
    assert.equal((await repo.listarHistorico({ de: '2026-03-01', ate: '2026-03-31', incluirAjustes: true })).length, 4)
    assert.ok((await repo.listarHistorico({ tipoObra: 'manga' })).every((e) => e.obraTipo === 'manga'))
    assert.equal((await repo.listarHistorico({ ate: '2026-01-10' })).length, 0)
    assert.equal((await repo.listarHistorico({ ate: '2026-01-10', incluirAjustes: true })).length, 2)
  })
})

describe('franquias', () => {
  it('obras independentes ou na franquia; excluir a franquia solta as obras', async () => {
    const f = await repo.criarFranquia({ titulo: 'One Piece' })
    const anime = await repo.criarObra({ titulo: 'One Piece', tipo: 'anime', franquiaId: f.id })
    const filme = await repo.criarObra({ titulo: 'One Piece Film: Red', tipo: 'filme', franquiaId: f.id })
    assert.equal(anime.franquiaTitulo, 'One Piece')
    assert.equal((await repo.listarObras()).length, 2) // nada é cadastrado sozinho
    await av(anime.id, 'episodio')
    assert.equal((await repo.obterResumo(filme.id)).ciclo, null) // progresso independente
    await repo.excluirFranquia(f.id)
    assert.equal((await repo.obterResumo(anime.id)).franquiaId, null)
  })
  it('franquia inexistente é recusada', async () => {
    await assert.rejects(repo.criarObra({ titulo: 'X', tipo: 'anime', franquiaId: 9999 }))
  })
})

describe('lançamentos conhecidos e "em dia"', () => {
  it('deriva em dia do último lançado; anunciado não conta', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'andamento', progresso: { temporada: 1, episodio: 28 } })
    await repo.registrarLancamento(o.id, { tipo: 'episodio', situacao: 'lancado', temporada: 1, episodio: 28 })
    assert.equal((await repo.obterResumo(o.id)).emDia, 'em_dia')
    await repo.registrarLancamento(o.id, { tipo: 'temporada', situacao: 'anunciado', temporada: 2, data: '2027-01', precisao: 'mes' })
    const r = await repo.obterResumo(o.id)
    assert.equal(r.emDia, 'em_dia')
    assert.equal(r.proximoAnunciado?.temporada, 2)
    assert.equal(r.proximoAnunciado?.precisao, 'mes')
    await repo.registrarLancamento(o.id, { tipo: 'episodio', situacao: 'lancado', temporada: 2, episodio: 1 })
    assert.equal((await repo.obterResumo(o.id)).emDia, 'atrasado')
  })
  it('idempotente: o mesmo fato não duplica; anunciado vira lançado e junta fontes', async () => {
    const o = await repo.criarObra({ titulo: 'Chainsaw Man', tipo: 'anime' })
    await repo.registrarLancamento(o.id, { tipo: 'filme', situacao: 'anunciado', titulo: 'Reze Arc', fontes: ['https://a.example/1'] })
    await repo.registrarLancamento(o.id, { tipo: 'filme', situacao: 'lancado', titulo: 'reze arc', fontes: ['https://b.example/2', 'ftp://x'] })
    await repo.registrarLancamento(o.id, { tipo: 'filme', situacao: 'anunciado', titulo: 'Reze Arc' })
    const ls = (await repo.obterObra(o.id)).lancamentos
    assert.equal(ls.length, 1)
    assert.equal(ls[0].situacao, 'lancado')
    assert.deepEqual(ls[0].fontes, ['https://a.example/1', 'https://b.example/2'])
  })
  it('lançamento sem número nem título, ou com data inválida, é tratado', async () => {
    const o = await repo.criarObra({ titulo: 'X', tipo: 'serie' })
    await assert.rejects(repo.registrarLancamento(o.id, { tipo: 'temporada', situacao: 'lancado' }))
    const l = await repo.registrarLancamento(o.id, { tipo: 'temporada', situacao: 'anunciado', temporada: 2, data: '2026-02-30', precisao: 'dia' })
    assert.equal(l.data, null)
    assert.equal(l.precisao, 'desconhecida')
  })
})

describe('exclusão', () => {
  it('apaga a obra e tudo dela', async () => {
    const o = await repo.criarObra({ titulo: 'X', tipo: 'anime', status: 'andamento' })
    await av(o.id, 'episodio')
    await repo.registrarLancamento(o.id, { tipo: 'episodio', situacao: 'lancado', temporada: 1, episodio: 3 })
    await repo.excluirObra(o.id)
    await assert.rejects(repo.obterObra(o.id))
    assert.equal((await repo.listarHistorico({ incluirAjustes: true })).length, 0)
  })
})

describe('nenhuma IA', () => {
  it('cadastro, edição, progresso e listagem nunca chamam o gateway', () => {
    assert.equal(gatewayChamado, 0)
  })
})
