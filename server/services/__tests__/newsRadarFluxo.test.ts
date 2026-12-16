import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

// banco isolado ANTES de importar o servidor
process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-news-radar-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let news: typeof import('../news')
let queries: typeof import('../../database/queries')
let shared: typeof import('../../../shared/news')

/** Tudo sintético: fontes e Gemini respondem por um `fetch` falso. */
const realFetch = globalThis.fetch
let geminiCalls: string[] = []
let fetched: string[] = []
let geminiText: () => string = () => '{"itens":[]}'

const agoraIso = (h: number): string => new Date(Date.now() - h * 3_600_000).toISOString()

function fakeFetch(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  fetched.push(url)
  if (url.includes('generativelanguage.googleapis.com')) {
    geminiCalls.push(String(init?.body ?? ''))
    return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { role: 'model', parts: [{ text: geminiText() }] }, finishReason: 'STOP' }] }), { status: 200, headers: { 'content-type': 'application/json' } }))
  }
  if (url.startsWith('https://hn.algolia.com/api/v1/search?tags=story')) {
    return Promise.resolve(
      new Response(JSON.stringify({ hits: [{ objectID: '42', title: 'Agentkit: open-source orchestration for coding agents', url: 'https://agentkit.example.com/', points: 800, num_comments: 90, created_at: agoraIso(6) }] }))
    )
  }
  return Promise.resolve(new Response('indisponível', { status: 503 }))
}

const ITEM = {
  indice: 1,
  tipo: 'emergente',
  recomendacao: 'agora',
  titulo: 'Agentkit orquestra agentes de código',
  temas: ['Agentes'],
  resumo: 'Distribui tarefas entre agentes isolados.',
  por_que_importa: 'Evita construir uma camada própria.',
  como_aproveitar: 'Executor externo para tarefas paralelas.',
  experimento: 'Rodar três tarefas e comparar o tempo.',
  justificativa: 'Open source e fácil de instalar.'
}

const DIGEST = {
  generatedAt: '2026-06-01T10:00:00.000Z',
  targetDate: '2026-05-31',
  model: 'gemini-2.5-flash',
  categories: [{ categoria: 'Tech', collected: 1, topics: [{ categoria: 'Tech', titulo_resumido: 'Notícia antiga', resumo_curto: 'Resumo.', url_fonte: 'https://news.example.com/a' }] }]
}

before(async () => {
  queries = await import('../../database/queries')
  news = await import('../news')
  shared = await import('../../../shared/news')
  globalThis.fetch = fakeFetch as typeof fetch
})
after(() => {
  globalThis.fetch = realFetch
})
beforeEach(async () => {
  geminiCalls = []
  fetched = []
  geminiText = () => JSON.stringify({ itens: [ITEM] })
  await queries.setSetting('gemini_api_key', 'chave-sintetica')
  await queries.setSetting('news_digest', JSON.stringify(DIGEST))
  await queries.setSetting('news_radar', '')
  await queries.setSetting('news_radar_vistos', '')
  await queries.setSetting('news_reads', '[]')
  await queries.setSetting('memory_consumers_enabled', '0')
})

describe('Radar IA & Tech no Resumo de Notícias', () => {
  it('lista antiga recebe o radar uma vez; removido, continua removido', async () => {
    await queries.setSetting('news_radar_seeded', '')
    await queries.setSetting('news_categories', JSON.stringify(['Brasil', 'Games']))
    assert.deepEqual(await news.getNewsCategories(), ['Brasil', 'Games', shared.NEWS_RADAR_ID])
    await news.setNewsCategories(['Brasil', 'Games'])
    assert.deepEqual(await news.getNewsCategories(), ['Brasil', 'Games'])
    await news.setNewsCategories(['Brasil', 'Games', shared.NEWS_RADAR_ID])
    assert.deepEqual(await news.getNewsCategories(), ['Brasil', 'Games', shared.NEWS_RADAR_ID])
  })

  it('atualizar só o radar: 1 chamada ao Gemini, resumo das outras categorias intacto', async () => {
    await news.setNewsCategories(['Tech', shared.NEWS_RADAR_ID])
    // dia diferente do resumo salvo: o radar não depende dele
    await news.generateNewsDigest('2026-06-09', 180, [shared.NEWS_RADAR_ID])
    assert.equal(geminiCalls.length, 1)
    assert.ok(!fetched.some((u) => u.includes('news.google.com/rss/headlines')), 'categorias normais não são buscadas')
    const state = await news.getNewsState()
    assert.deepEqual(state.digest, DIGEST)
    assert.equal(state.radar?.itens.length, 1)
    assert.equal(state.radar?.itens[0].links[0].url, 'https://agentkit.example.com/')
    assert.equal(state.radar?.destaque, 0)
    assert.equal(state.radar?.error, undefined)
    // o prompt leva os dados delimitados e sem URLs
    assert.match(geminiCalls[0], /dados_nao_confiaveis/)
    assert.doesNotMatch(geminiCalls[0], /agentkit\.example\.com\//)
  })

  it('resposta inválida da IA: guarda o erro e mantém os itens da última atualização boa', async () => {
    await news.setNewsCategories([shared.NEWS_RADAR_ID])
    await news.generateNewsDigest('2026-06-09', 180, [shared.NEWS_RADAR_ID])
    geminiText = () => 'isto não é json'
    await news.generateNewsDigest('2026-06-09', 180, [shared.NEWS_RADAR_ID])
    const radar = (await news.getNewsState()).radar!
    assert.match(radar.error ?? '', /inválida/)
    assert.equal(radar.itens.length, 1)
  })

  it('resumo salvo antes do radar continua legível; radar não vira evidência de memória', async () => {
    await queries.setSetting('news_radar', '')
    const state = await news.getNewsState()
    assert.equal(state.radar, null)
    assert.deepEqual(state.digest, DIGEST)

    await news.setNewsCategories(['Tech', 'Games', shared.NEWS_RADAR_ID])
    await news.generateNewsDigest('2026-06-09', 180, [shared.NEWS_RADAR_ID])
    const link = (await news.getNewsState()).radar!.itens[0].links[0].url
    assert.equal(await news.markNewsRead(link), 0, 'clique no radar não é registrado')
    const evidencia = await news.newsReadingEvidence()
    assert.match(evidencia, /Games/)
    assert.ok(!evidencia.includes(shared.NEWS_RADAR_ID))
  })
})
