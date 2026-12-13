// L7/L8 — enriquecimento (motor e busca de texto FALSOS, sem rede), relacionados, Estudos, tarefa no Inbox, consultas.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import * as camadaSql from '../../database/sql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-l7-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let enr: typeof import('../enriquecimento')
let integ: typeof import('../integracoes')
let ia: typeof import('../ia')
let repo: typeof import('../repo')
let db: typeof import('../../database/db')
type Req = { prompt: string; claudeArgs?: string[]; ferramentas?: string }
let pedidos: Req[] = []
let responder: (r: Req) => string = () => '{}'
let buscas: string[] = []
const SENTINELA_CONTEUDO = 'CONTEUDO-INTEGRAL-SINTETICO-QUE-NAO-PODE-SER-GRAVADO'

before(async () => {
  enr = await import('../enriquecimento')
  integ = await import('../integracoes')
  ia = await import('../ia')
  repo = await import('../repo')
  db = await import('../../database/db')
  ;(await import('../../ia/motores')).definirMotorDeTeste(() => ({
    id: 'claude-code',
    async executar(r: Req) {
      pedidos.push(r)
      return responder(r)
    }
  }))
})
beforeEach(async () => {
  const d = await camadaSql.conexao()
  for (const t of ['link_enrichment', 'link_study', 'link_todos', 'link_tag_map', 'link_tags', 'links']) d.run(`DELETE FROM ${t}`)
  pedidos = []
  buscas = []
  enr.definirBuscadorDeTexto(async (url) => {
    buscas.push(url)
    if (url.includes('paywall')) return { titulo: 'Assine', texto: 'Faça login para continuar.', urlFinal: url }
    return { titulo: 'Guia sintético', texto: `${SENTINELA_CONTEUDO} ${'Texto público sobre jardinagem orgânica e compostagem doméstica. '.repeat(20)}`, urlFinal: url }
  })
  responder = () => JSON.stringify({ suficiente: true, resumo: 'Guia de compostagem doméstica.', conceitos: ['Compostagem', 'Adubo orgânico'], palavrasChave: ['compostagem', 'jardinagem'] })
})

async function terminar(id: string): Promise<NonNullable<ReturnType<typeof ia.estadoJob>>> {
  for (let k = 0; k < 400; k++) {
    const j = ia.estadoJob(id)
    if (j && j.estado !== 'rodando') return j
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('job não terminou')
}

describe('enriquecimento', () => {
  it('grava só resumo/conceitos/palavras-chave; o texto da página não fica; resumo entra na busca', async () => {
    const l = await repo.criar({ url: 'https://example.com/guia', title: 'Guia' })
    const job = await terminar(enr.enriquecer([l.id]).id)
    assert.deepEqual([job.tipo, job.propostas, job.inacessiveis, job.falhas], ['enriquecer', 1, [], []])
    assert.deepEqual(pedidos[0].claudeArgs, ['--no-session-persistence'])
    assert.equal(pedidos[0].ferramentas, 'nenhuma')
    const r = (await repo.obter(l.id)).resumo!
    assert.deepEqual([r.summary, r.keywords], ['Guia de compostagem doméstica.', ['compostagem', 'jardinagem']])
    db.saveDb()
    assert.ok(!fs.readFileSync(db.dbFilePath()).toString('latin1').includes(SENTINELA_CONTEUDO), 'conteúdo integral não gravado')
    assert.deepEqual((await repo.listar({ termo: 'compostagem' })).itens.map((x) => x.id), [l.id])
    await enr.removerResumo(l.id)
    assert.equal((await repo.obter(l.id)).resumo, null)
  })
  it('conteúdo inacessível (paywall/curto) ou IA diz que não basta: nada gravado; link interno nem é buscado', async () => {
    const pw = await repo.criar({ url: 'https://example.com/paywall' })
    const interno = await repo.criar({ url: 'http://10.0.0.8/wiki' })
    const insuf = await repo.criar({ url: 'https://example.com/pouco' })
    responder = () => JSON.stringify({ suficiente: false, motivo: 'só menus' })
    const job = await terminar(enr.enriquecer([pw.id, interno.id, insuf.id]).id)
    assert.deepEqual(job.inacessiveis?.sort(), [pw.id, interno.id, insuf.id].sort())
    assert.equal(pedidos.length, 1, 'IA só chamada quando havia texto')
    assert.ok(!buscas.some((u) => u.includes('10.0.0.8')))
    assert.equal((await repo.obter(insuf.id)).resumo, null)
  })
  it('falha do motor: sem nova tentativa, id em falhas', async () => {
    const l = await repo.criar({ url: 'https://example.com/x' })
    responder = () => {
      throw new Error('falha sintética')
    }
    const job = await terminar(enr.enriquecer([l.id]).id)
    assert.deepEqual([job.falhas, pedidos.length], [[l.id], 1])
  })
  it('interpretarResumo valida e limita', () => {
    assert.equal(enr.interpretarResumo('{"suficiente": false}'), null)
    assert.equal(enr.interpretarResumo('não é json'), null)
    const r = enr.interpretarResumo(JSON.stringify({ suficiente: true, resumo: 'x'.repeat(900), conceitos: Array(9).fill('c'), palavrasChave: ['a', 'a', 'b'] }))!
    assert.deepEqual([r.summary.length, r.keyPoints.length, r.keywords], [600, 1, ['a', 'b']])
  })
})

describe('relacionados (regras)', () => {
  it('tags e categoria pesam mais; arquivados fora; sem IA', async () => {
    const cat = await repo.criarCategoria({ name: 'Jardim' })
    const alvo = await repo.criar({ url: 'https://example.com/alvo', title: 'Compostagem caseira', tags: ['Horta'], categoryId: cat.id })
    const tag = await repo.criar({ url: 'https://example.org/t', title: 'Outro assunto', tags: ['Horta'] })
    const pal = await repo.criar({ url: 'https://example.net/p', title: 'Compostagem rápida' })
    const arq = await repo.criar({ url: 'https://example.org/arq', title: 'Compostagem antiga', tags: ['Horta'] })
    await repo.arquivar(arq.id, true)
    await repo.criar({ url: 'https://example.org/nada', title: 'Sem relação' })
    const r = await enr.relacionados(alvo.id)
    assert.deepEqual(r.map((x) => x.link.id), [tag.id, pal.id])
    assert.equal(pedidos.length, 0)
  })
})

describe('integrações (L8)', () => {
  it('Estudos: vincular/desvincular não exclui o link; filtro por estudo', async () => {
    const d = await camadaSql.conexao()
    d.run("INSERT INTO study_topics (name, createdAt) VALUES ('Tópico sintético', '2026-01-01')")
    const topico = Number(Object.values(d.one('SELECT max(id) FROM study_topics') ?? {})[0])
    const l = await repo.criar({ url: 'https://example.com/material' })
    assert.equal(await integ.vincularEstudo([l.id], topico), 1)
    assert.deepEqual((await repo.listar({ estudoId: topico })).itens.map((x) => x.id), [l.id])
    await integ.desvincularEstudo(l.id, topico)
    assert.equal((await repo.listar({ estudoId: topico })).total, 0)
    assert.equal((await repo.obter(l.id)).id, l.id)
  })
  it('tarefa no Inbox: título/descrição do usuário, URL na nota, referência preservada; excluir o link mantém a tarefa', async () => {
    const l = await repo.criar({ url: 'https://example.com/tarefa', title: 'Artigo' })
    const { todoId } = await integ.criarTarefa(l.id, 'Ler o artigo', 'Antes da reunião')
    const d = await camadaSql.conexao()
    const todo = Object.values(d.one(`SELECT title, notes, status, source FROM todos WHERE id = ${todoId}`) ?? {})
    assert.deepEqual([todo[0], todo[2], todo[3]], ['Ler o artigo', 'inbox', 'links'])
    assert.ok(String(todo[1]).includes('Antes da reunião') && String(todo[1]).includes('https://example.com/tarefa'))
    assert.deepEqual((await integ.tarefasDoLink(l.id)).map((t) => t.id), [todoId])
    await repo.excluir(l.id)
    assert.equal(Object.values(d.one(`SELECT count(*) FROM todos WHERE id = ${todoId}`) ?? {})[0], 1)
  })
  it('consultas determinísticas (contrato para o Jarvis)', async () => {
    const { consultar } = await import('../consultas')
    await repo.criar({ url: 'https://example.com/c1', title: 'Receita sintética', tags: ['Cozinha'] })
    const r = (await consultar({ tipo: 'buscar', tag: 'cozinha' })) as Array<{ titulo: string; url: string }>
    assert.deepEqual(r.map((x) => x.titulo), ['Receita sintética'])
    assert.ok(Array.isArray(await consultar({ tipo: 'fila' })))
    await assert.rejects(consultar({ tipo: 'outra' } as never))
  })
})
