import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import { PROGRESSO_VAZIO, type ObraResumo, type Progresso } from '../../../shared/entretenimento'
import { ErroGemini, gerarComBusca, lerResposta, type ClienteGemini } from '../../ia/motores/gemini'
import { agruparPorFranquia, interpretar, lotes, montarEntrada, validarItem } from '../radarContrato'
import { franquia, obra } from './fixtures'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e04-'))

const HOJE = '2026-11-30'
const ciclo = (p: Partial<Progresso>): ObraResumo['ciclo'] => ({ id: 1, obraId: 1, numero: 1, iniciadoEm: '2026-01-01', terminadoEm: null, resultado: null, progresso: { ...PROGRESSO_VAZIO, ...p } })
const busca = (consultas = ['one piece'], fontes = [{ uri: 'https://vertexaisearch.cloud.google.com/x', titulo: 'toei-anim.co.jp' }], apoios: { texto: string; inicio: number; fim: number; fontes: number[] }[] = []) => ({ consultas, fontes, apoios, sugestoesHtml: '<div>sugestões</div>' })

describe('Radar: entrada compacta e lotes', () => {
  it('só id, título, tipo, franquia, onde parei e último conhecido (nada de notas, links ou histórico)', () => {
    const f = franquia({ titulo: 'One Piece' })
    const a = obra({ id: 12, titulo: 'One Piece', tipo: 'anime', franquiaId: f.id, status: 'andamento', ciclo: ciclo({ temporada: 1, episodio: 1102 }), notas: 'segredo', linkContinuar: 'https://privado.example/x' })
    const m = obra({ id: 13, titulo: 'One Piece', tipo: 'manga', franquiaId: f.id, status: 'andamento', ciclo: ciclo({ capitulo: '1130.5', capituloNum: 1130.5 }) })
    const s = montarEntrada(agruparPorFranquia([a, m], [f]))
    assert.match(s, /^Franquia One Piece/)
    assert.match(s, /\[12\] One Piece · anime · onde parei: T1 · E1102/)
    assert.match(s, /\[13\] One Piece · manga · onde parei: cap\. 1130\.5/)
    assert.ok(!s.includes('segredo') && !s.includes('privado'))
  })
  it('lotes nunca dividem uma franquia', () => {
    const f = franquia({ titulo: 'F' })
    const grupo = Array.from({ length: 3 }, (_, i) => obra({ id: 100 + i, franquiaId: f.id }))
    const soltas = Array.from({ length: 4 }, (_, i) => obra({ id: 200 + i, titulo: `S${i}` }))
    const ls = lotes(agruparPorFranquia([...grupo, ...soltas], [f]), 4)
    assert.ok(ls.every((l) => l.filter((g) => g.franquia === 'F').length <= 1))
    assert.ok(ls.some((l) => l.some((g) => g.franquia === 'F' && g.obras.length === 3)))
  })
})

describe('Radar: validação de cada item', () => {
  it('tipo coerente com a obra: nada de capítulo em anime nem episódio em mangá', () => {
    assert.equal(validarItem('anime', { tipo: 'capitulo', situacao: 'lancado', capitulo: 10, precisao: 'desconhecida' }, HOJE), null)
    assert.equal(validarItem('manga', { tipo: 'episodio', situacao: 'lancado', temporada: 1, episodio: 3, precisao: 'desconhecida' }, HOJE), null)
  })
  it('episódio sem temporada vira numeração absoluta (não mistura com a temporada)', () => {
    const l = validarItem('anime', { tipo: 'episodio', situacao: 'lancado', episodio: 1120, precisao: 'desconhecida' }, HOJE)!
    assert.deepEqual([l.temporada, l.episodio, l.episodioAbsoluto], [null, null, 1120])
    const m = validarItem('anime', { tipo: 'episodio', situacao: 'lancado', episodio: 1180, episodio_absoluto: 1180, precisao: 'desconhecida' }, HOJE)!
    assert.deepEqual([m.temporada, m.episodio, m.episodioAbsoluto], [null, null, 1180])
  })
  it('"lançado" com data futura é anúncio; janela vaga não vira data exata', () => {
    assert.equal(validarItem('serie', { tipo: 'temporada', situacao: 'lancado', temporada: 3, data: '2027-02-10', precisao: 'dia' }, HOJE)!.situacao, 'anunciado')
    const v = validarItem('serie', { tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: '2027', precisao: 'dia' }, HOJE)!
    assert.deepEqual([v.data, v.precisao], ['2027', 'ano'])
  })
  it('"anunciado" com dia exato já passado é contraditório: recusado', () => {
    assert.equal(validarItem('manga', { tipo: 'capitulo', situacao: 'anunciado', capitulo: 1199, data: '2026-11-22', precisao: 'dia' }, HOJE), null)
    assert.ok(validarItem('manga', { tipo: 'capitulo', situacao: 'anunciado', capitulo: 1201, data: '2026-12-07', precisao: 'dia' }, HOJE))
  })
  it('capítulo decimal aceito; número absurdo, tipo inventado e item vazio recusados', () => {
    assert.equal(validarItem('manga', { tipo: 'capitulo', situacao: 'lancado', capitulo: 1044.5, precisao: 'desconhecida' }, HOJE)!.capituloNum, 1044.5)
    assert.equal(validarItem('manga', { tipo: 'capitulo', situacao: 'lancado', capitulo: 999999, precisao: 'desconhecida' }, HOJE), null)
    assert.equal(validarItem('anime', { tipo: 'temporada_nova', situacao: 'lancado', temporada: 2 }, HOJE), null)
    assert.equal(validarItem('filme', { tipo: 'filme', situacao: 'anunciado', precisao: 'ano' }, HOJE), null)
  })
  it('título sem marcação nem quebras, limitado', () => {
    const l = validarItem('filme', { tipo: 'filme', situacao: 'anunciado', titulo: '<b>Dune:\nPart Three</b>', data: '2026-12-18', precisao: 'dia' }, HOJE)!
    assert.equal(l.titulo, 'b Dune: Part Three /b'.replace(/ +/g, ' '))
  })
})

describe('Radar: interpretação da resposta', () => {
  const a = obra({ id: 1, titulo: 'Frieren', tipo: 'anime' })
  const b = obra({ id: 2, titulo: 'Dark', tipo: 'serie' })
  const resposta = (obj: unknown, b2 = busca()) => ({ texto: JSON.stringify(obj), busca: b2 })
  it('obra omitida = inconclusiva (nunca "sem novidades"); id desconhecido ignorado', () => {
    const it2 = interpretar(resposta({ obras: [{ id: 1, resultado: 'sem_novidades', lancamentos: [] }, { id: 99, resultado: 'novidades', lancamentos: [] }] }), [a, b], HOJE)
    assert.equal(it2.obras.find((x) => x.obraId === 2)?.desfecho, 'inconclusivo')
    assert.equal(it2.obras.find((x) => x.obraId === 1)?.desfecho, 'sem_novidades')
    assert.equal(it2.obras.length, 2)
  })
  it('sem pesquisa de verdade (sem grounding), nada é confirmado', () => {
    const it2 = interpretar(
      { texto: JSON.stringify({ obras: [{ id: 1, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: '2027', precisao: 'ano' }] }] }), busca: null },
      [a],
      HOJE
    )
    assert.equal(it2.comPesquisa, false)
    assert.equal(it2.obras[0].desfecho, 'inconclusivo')
    assert.deepEqual(it2.obras[0].lancamentos, [])
  })
  it('pesquisou mas o provedor não devolveu nenhuma fonte: nada é confirmado (inclusive relacionadas)', () => {
    const it2 = interpretar(
      resposta({ obras: [{ id: 1, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: '2027', precisao: 'ano' }] }], relacionadas: [{ id_referencia: 1, titulo: 'Frieren: o filme', tipo: 'filme', situacao: 'anunciado' }] }, busca(['frieren season 3'], [])),
      [a],
      HOJE
    )
    assert.equal(it2.comPesquisa, false)
    assert.equal(it2.obras[0].desfecho, 'inconclusivo')
    assert.deepEqual(it2.relacionadas, [])
  })
  it('resultado fora do contrato ("lancado" no lugar de "novidades") fica inconclusivo', () => {
    const it2 = interpretar(resposta({ obras: [{ id: 1, resultado: 'lancado', lancamentos: [{ tipo: 'temporada', situacao: 'lancado', temporada: 2, data: '2026-01-16', precisao: 'dia' }] }] }), [a], HOJE)
    assert.equal(it2.obras[0].desfecho, 'inconclusivo')
  })
  it('ambígua e "novidades" sem item válido viram inconclusivas', () => {
    const it2 = interpretar(resposta({ obras: [{ id: 1, resultado: 'ambigua', lancamentos: [{ tipo: 'temporada', situacao: 'lancado', temporada: 2, precisao: 'ano', data: '2026' }] }, { id: 2, resultado: 'novidades', lancamentos: [{ tipo: 'capitulo', situacao: 'lancado', capitulo: 3 }] }] }), [a, b], HOJE)
    assert.deepEqual(it2.obras.map((x) => [x.desfecho, x.ambigua]), [['inconclusivo', true], ['inconclusivo', false]])
  })
  it('JSON inválido/truncado: resposta inválida, todas inconclusivas', () => {
    const it2 = interpretar({ texto: '{"obras":[{"id":1,"resultado":"novid', busca: busca() }, [a, b], HOJE)
    assert.equal(it2.invalida, true)
    assert.ok(it2.obras.every((x) => x.desfecho === 'inconclusivo'))
  })
  it('JSON em cerca de markdown (quando veio só pelo prompt) é aceito', () => {
    const it2 = interpretar({ texto: '```json\n{"obras":[{"id":1,"resultado":"sem_novidades","lancamentos":[]}]}\n```', busca: busca() }, [a], HOJE)
    assert.equal(it2.invalida, false)
    assert.equal(it2.obras[0].desfecho, 'sem_novidades')
  })
  it('fontes só do grounding do provedor, ligadas à obra pelo trecho; links no JSON não contam', () => {
    const obj = { obras: [{ id: 1, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: '2027', precisao: 'ano', titulo: 'https://inventado.example/fonte' }] }, { id: 2, resultado: 'sem_novidades', lancamentos: [] }] }
    const t = JSON.stringify(obj)
    const trecho = '"temporada":3'
    const it2 = interpretar({ texto: t, busca: busca(['frieren season 3'], [{ uri: 'https://vertexaisearch.cloud.google.com/a', titulo: 'frieren-anime.jp' }, { uri: 'https://vertexaisearch.cloud.google.com/b', titulo: 'x' }], [{ texto: trecho, inicio: 0, fim: 0, fontes: [0] }]) }, [a, b], HOJE)
    assert.deepEqual(it2.obras.find((x) => x.obraId === 1)?.fontes, [0])
    assert.deepEqual(it2.obras.find((x) => x.obraId === 2)?.fontes, [])
  })
  it('trecho do provedor que começa no fim da obra anterior vai para a obra cujo id ele contém', () => {
    const obj = { obras: [{ id: 1, resultado: 'sem_novidades', lancamentos: [] }, { id: 2, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'lancado', temporada: 3, data: '2020-06-27', precisao: 'dia' }] }] }
    const t = JSON.stringify(obj)
    const ini = t.indexOf('"id":2') - 4 // começa ainda dentro da obra 1
    const trecho = t.slice(ini, ini + 60)
    const it2 = interpretar({ texto: t, busca: busca(['dark season 3'], [{ uri: 'https://vertexaisearch.cloud.google.com/d', titulo: 'netflix.com' }], [{ texto: trecho, inicio: 0, fim: 0, fontes: [0] }]) }, [a, b], HOJE)
    assert.deepEqual(it2.obras.find((x) => x.obraId === 2)?.fontes, [0])
    assert.deepEqual(it2.obras.find((x) => x.obraId === 1)?.fontes, [])
  })
  it('relacionadas: só com referência válida e que ainda não estão cadastradas', () => {
    const it2 = interpretar(
      resposta({ obras: [{ id: 1, resultado: 'sem_novidades', lancamentos: [] }], relacionadas: [{ id_referencia: 1, titulo: 'Frieren', tipo: 'anime', situacao: 'lancado' }, { id_referencia: 1, titulo: 'Frieren: o filme', tipo: 'filme', situacao: 'anunciado', data: '2027', precisao: 'ano' }, { id_referencia: 77, titulo: 'X', tipo: 'filme', situacao: 'lancado' }] }),
      [a],
      HOJE
    )
    assert.deepEqual(it2.relacionadas.map((r) => r.titulo), ['Frieren: o filme'])
  })
})

describe('Radar: transporte do Gemini (mock, sem rede)', () => {
  const ok = (text: string): unknown => ({
    text,
    modelVersion: 'gemini-3.1-flash-lite-001',
    usageMetadata: { promptTokenCount: 900, candidatesTokenCount: 400, thoughtsTokenCount: 120, toolUsePromptTokenCount: 300, totalTokenCount: 1720 },
    candidates: [{ finishReason: 'STOP', groundingMetadata: { webSearchQueries: ['q1', 'q2'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/z', title: 'site.jp' } }], groundingSupports: [{ segment: { text: 'abc', startIndex: 0, endIndex: 3 }, groundingChunkIndices: [0, 9] }], searchEntryPoint: { renderedContent: '<b>x</b>' } } }]
  })
  it('lê texto, modelo efetivo, uso (com raciocínio e ferramentas) e grounding; índice de fonte inválido é descartado', () => {
    const r = lerResposta(ok('{}') as never, 'gemini-3.1-flash-lite', 10, false)
    assert.equal(r.modelo, 'gemini-3.1-flash-lite-001')
    assert.deepEqual(r.uso, { entrada: 900, saida: 400, raciocinio: 120, ferramentas: 300, total: 1720 })
    assert.deepEqual(r.busca?.consultas, ['q1', 'q2'])
    assert.deepEqual(r.busca?.apoios[0].fontes, [0])
    assert.equal(r.busca?.sugestoesHtml, '<b>x</b>')
  })
  const cli = (fn: (req: Record<string, unknown>) => Promise<unknown>): ClienteGemini & { n: number } => {
    const c = { n: 0, generateContent: async (req: Record<string, unknown>) => (c.n++, fn(req)) }
    return c
  }
  const falha = (status: number, message: string): Error => Object.assign(new Error(message), { status })
  it('sem chave: erro claro, nenhuma chamada', async () => {
    await assert.rejects(gerarComBusca({ chave: null, modelo: 'm', prompt: 'p' }), (e: ErroGemini) => e.codigo === 'sem_chave')
  })
  for (const [status, msg, codigo] of [
    [403, 'API key not valid', 'chave_invalida'],
    [429, 'RESOURCE_EXHAUSTED', 'limite'],
    [500, 'internal', 'provedor']
  ] as const)
    it(`${codigo}: classificado e sem retry`, async () => {
      const c = cli(async () => {
        throw falha(status, msg)
      })
      await assert.rejects(gerarComBusca({ chave: 'k', modelo: 'm', prompt: 'p', schema: {} }, c), (e: ErroGemini) => e.codigo === codigo)
      assert.equal(c.n, 1)
    })
  for (const [status, msg, codigo] of [
    [429, 'Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 0, model: gemini-3.5-flash-lite', 'sem_busca'],
    [400, 'Search Grounding is not supported for this model.', 'sem_busca'],
    [404, 'models/gemini-2.5-flash is not found for API version v1beta', 'modelo_indisponivel']
  ] as const)
    it(`indisponibilidade da busca/modelo vira mensagem clara (${codigo}), sem retry nem fallback`, async () => {
      const modelos: unknown[] = []
      const c = cli(async (req) => {
        modelos.push(req.model)
        throw falha(status, msg)
      })
      await assert.rejects(gerarComBusca({ chave: 'k', modelo: 'gemini-2.5-flash', prompt: 'p' }, c), (e: ErroGemini) => e.codigo === codigo && e.message === msg)
      assert.deepEqual(modelos, ['gemini-2.5-flash'])
    })
  it('timeout aborta a chamada', async () => {
    const c = cli((req) => new Promise((_, rej) => ((req.config as { abortSignal: AbortSignal }).abortSignal).addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))))
    await assert.rejects(gerarComBusca({ chave: 'k', modelo: 'm', prompt: 'p', timeoutMs: 20 }, c), (e: ErroGemini) => e.codigo === 'tempo')
  })
  it('recusa do provedor não gera retry nem troca de modelo', async () => {
    const c = cli(async () => {
      throw falha(400, 'Tool use with a response mime type: application/json is unsupported')
    })
    await assert.rejects(gerarComBusca({ chave: 'k', modelo: 'gemini-2.5-flash-lite', prompt: 'p', schema: { type: 'object' } }, c), (e: ErroGemini) => e.codigo === 'provedor' && /unsupported/.test(e.message))
    assert.equal(c.n, 1)
  })
  it('sem schema: JSON só pelo prompt (modelos 2.x)', async () => {
    let cfg: Record<string, unknown> = {}
    const r = await gerarComBusca({ chave: 'k', modelo: 'gemini-2.5-flash-lite', prompt: 'p' }, cli(async (req) => ((cfg = req.config as Record<string, unknown>), ok('{}'))))
    assert.equal(cfg.responseJsonSchema, undefined)
    assert.equal(r.semSchema, true)
  })
  it('sempre pede a ferramenta de busca', async () => {
    let cfg: Record<string, unknown> = {}
    await gerarComBusca({ chave: 'k', modelo: 'm', prompt: 'p' }, cli(async (req) => ((cfg = req.config as Record<string, unknown>), ok('{}'))))
    assert.deepEqual(cfg.tools, [{ googleSearch: {} }])
  })
})

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let radar: typeof import('../radar')
let sql: (q: string, p?: (string | number)[]) => Promise<Record<string, unknown>[]>
before(async () => {
  repo = await import('../repo')
  radar = await import('../radar')
  const { getDb } = await import('../../database/db')
  sql = async (q, p = []) => {
    const st = (await getDb()).prepare(q)
    st.bind(p)
    const out: Record<string, unknown>[] = []
    while (st.step()) out.push(st.getAsObject())
    st.free()
    return out
  }
})
beforeEach(async () => {
  for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises', 'ai_usage']) await sql(`DELETE FROM ${t}`)
  repo.definirRelogio(null)
  radar.definirClienteGemini(undefined)
})

/** Mock do Gemini: devolve o JSON pedido com grounding (ou sem). */
function mock(gerar: (prompt: string) => unknown, comBusca = true): ClienteGemini & { prompts: string[] } {
  const c = {
    prompts: [] as string[],
    generateContent: async (req: Record<string, unknown>) => {
      c.prompts.push(String(req.contents))
      return {
        text: JSON.stringify(gerar(String(req.contents))),
        modelVersion: 'gemini-3.1-flash-lite',
        usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 500, thoughtsTokenCount: 100, toolUsePromptTokenCount: 200, totalTokenCount: 1800 },
        candidates: [{ finishReason: 'STOP', groundingMetadata: comBusca ? { webSearchQueries: ['q'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/1', title: 'oficial.jp' } }], groundingSupports: [] } : undefined }]
      }
    }
  }
  return c
}
/** Gemini simulado que segura a resposta até `soltar()`; `chamado` resolve quando a chamada chega. */
function segurado(resposta: () => unknown): ClienteGemini & { chamado: Promise<void>; soltar: () => void } {
  let avisar: () => void = () => undefined
  let liberar: () => void = () => undefined
  const chamado = new Promise<void>((r) => (avisar = r))
  const pronto = new Promise<void>((r) => (liberar = r))
  return {
    chamado,
    soltar: () => liberar(),
    generateContent: async () => {
      avisar()
      await pronto
      return resposta()
    }
  }
}
const verificar = async (escopo: Parameters<typeof radar.verificarNovidades>[0] = { tipo: 'todas' }): Promise<void> => {
  await radar.verificarNovidades(escopo)
  await radar.aguardar()
}

describe('Radar no banco (Gemini simulado)', () => {
  it('elegibilidade no servidor: livros, abandonadas e sem monitoramento ficam fora', async () => {
    const a = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'concluido' })
    await repo.criarObra({ titulo: 'Duna', tipo: 'livro', status: 'andamento' })
    await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'abandonado' })
    await repo.criarObra({ titulo: 'Arcane', tipo: 'serie', status: 'quero', monitorar: false })
    const q = await repo.criarObra({ titulo: 'Chainsaw Man', tipo: 'manga', status: 'quero' })
    const c = mock(() => ({ obras: [] }))
    radar.definirClienteGemini(c)
    assert.deepEqual(await radar.planoRadar({ tipo: 'todas' }), { obras: 2, chamadas: 1, modelo: 'gemini-2.5-flash' })
    await verificar()
    assert.match(c.prompts[0], new RegExp(`\\[${a.id}\\] Frieren`))
    assert.match(c.prompts[0], new RegExp(`\\[${q.id}\\] Chainsaw Man`))
    assert.ok(!/Duna|Dark|Arcane/.test(c.prompts[0]))
    // pedir explicitamente uma obra fora não a inclui
    await assert.rejects(radar.verificarNovidades({ tipo: 'obras', ids: [(await repo.listarObras()).find((o) => o.tipo === 'livro')!.id] }))
  })
  it('grava fatos confirmados e novidades; progresso, nota, status e histórico intactos', async () => {
    const o = await repo.criarObra({ titulo: 'Severance', tipo: 'serie', status: 'andamento', nota: 5, progresso: { temporada: 2, episodio: 8 } })
    const antes = await repo.obterObra(o.id)
    radar.definirClienteGemini(
      mock(() => ({
        obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'episodio', situacao: 'lancado', temporada: 2, episodio: 10, data: '2025-03-20', precisao: 'dia' }, { tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: '2027', precisao: 'ano' }] }]
      }))
    )
    await verificar()
    const depois = await repo.obterObra(o.id)
    assert.deepEqual(depois.ciclos, antes.ciclos)
    assert.deepEqual(depois.eventos, antes.eventos)
    assert.equal(depois.obra.nota, 5)
    assert.equal(depois.obra.status, 'andamento')
    assert.equal(depois.obra.emDia, 'atrasado', 'pendência calculada localmente')
    assert.equal(depois.lancamentos.length, 2)
    // sem trecho ligado pelo provedor, o fato não ganha fonte própria; as fontes ficam na consulta
    assert.ok(depois.lancamentos.every((l) => l.origem === 'ia' && l.fontes.length === 0))
    assert.deepEqual((await radar.estadoRadar()).ultima[0].fontes, [{ uri: 'https://vertexaisearch.cloud.google.com/1', titulo: 'oficial.jp' }])
    const nov = await radar.listarNovidades()
    assert.equal(nov.length, 2)
    assert.equal(depois.obra.radarDesfecho, 'novidades')
    // consumo registrado (ai_usage) e consulta com métricas
    const uso = await sql("SELECT * FROM ai_usage WHERE source = 'entretenimento'")
    assert.equal(uso.length, 1)
    assert.equal(uso[0].inputTokens, 1200)
    assert.equal(uso[0].outputTokens, 600)
    const est = await radar.estadoRadar()
    assert.equal(est.ultima[0].status, 'ok')
    assert.equal(est.ultima[0].pesquisas, 1)
    assert.equal(est.ultima[0].tokensRaciocinio, 100)
    assert.ok((est.ultima[0].custoInferenciaUsd ?? 0) > 0)
  })
  it('fonte ligada pelo provedor ao trecho da obra vai junto do fato', async () => {
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'concluido' })
    const obj = { obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'lancado', temporada: 3, data: '2020-06-27', precisao: 'dia' }] }] }
    radar.definirClienteGemini({
      generateContent: async () => ({
        text: JSON.stringify(obj),
        candidates: [{ groundingMetadata: { webSearchQueries: ['dark season 3'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/n', title: 'netflix.com' } }], groundingSupports: [{ segment: { text: '"temporada":3' }, groundingChunkIndices: [0] }] } }]
      })
    })
    await verificar()
    assert.deepEqual((await repo.obterObra(o.id)).lancamentos[0].fontes, ['https://vertexaisearch.cloud.google.com/n'])
  })
  it('deduplicação: mesma informação não volta; dispensada continua dispensada; data mais precisa e lançamento reativam', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'concluido', progresso: { temporada: 2, temporadaConcluida: true } })
    let resp: unknown = { obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: null, precisao: 'desconhecida' }] }] }
    radar.definirClienteGemini(mock(() => resp))
    await verificar()
    let n = await radar.listarNovidades()
    assert.equal(n.length, 1)
    await radar.marcarNovidade(n[0].id, 'dispensada')
    await verificar() // mesmo anúncio, outra redação possível
    assert.equal((await radar.listarNovidades()).length, 0, 'dispensada não volta sozinha')
    assert.equal((await radar.listarNovidades({ dispensadas: true })).length, 1)
    resp = { obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'anunciado', temporada: 3, data: '2027-01', precisao: 'mes' }] }] }
    await verificar()
    n = await radar.listarNovidades()
    assert.equal(n.length, 1, 'data oficial divulgada: atualização relevante')
    assert.equal(n[0].data, '2027-01')
    await radar.marcarNovidade(n[0].id, 'vista')
    resp = { obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'lancado', temporada: 3, data: '2027-01-10', precisao: 'dia' }] }] }
    repo.definirRelogio(() => new Date('2027-01-20T10:00:00Z'))
    await verificar()
    n = await radar.listarNovidades()
    assert.equal(n[0].status, 'nova')
    assert.equal(n[0].situacao, 'lancado', 'saiu: novidade de disponibilidade')
    assert.equal((await sql('SELECT COUNT(*) AS n FROM ent_news'))[0].n, 1, 'sempre o mesmo registro')
  })
  it('reatividade local: consumir o que saiu tira a novidade de "acionável", sem nova consulta', async () => {
    const o = await repo.criarObra({ titulo: 'One Piece', tipo: 'manga', status: 'andamento', progresso: { capitulo: '1130' } })
    const c = mock(() => ({ obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'capitulo', situacao: 'lancado', capitulo: 1132, precisao: 'desconhecida' }] }] }))
    radar.definirClienteGemini(c)
    await verificar()
    assert.equal((await radar.listarNovidades())[0].acionavel, true)
    await repo.avancarProgresso(o.id, 'capitulo')
    await repo.avancarProgresso(o.id, 'capitulo')
    assert.equal((await radar.listarNovidades())[0].acionavel, false)
    assert.equal((await repo.obterResumo(o.id)).emDia, 'em_dia')
    assert.equal(c.prompts.length, 1, 'nenhuma chamada extra')
  })
  it('falha não apaga o que já estava confirmado; sem grounding nada é confirmado', async () => {
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'concluido' })
    radar.definirClienteGemini(mock(() => ({ obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'temporada', situacao: 'lancado', temporada: 3, data: '2020-06-27', precisao: 'dia' }] }] })))
    await verificar()
    radar.definirClienteGemini({
      generateContent: async () => {
        throw Object.assign(new Error('RESOURCE_EXHAUSTED'), { status: 429 })
      }
    })
    await verificar()
    assert.equal((await repo.obterObra(o.id)).lancamentos.length, 1)
    const est = await radar.estadoRadar()
    assert.equal(est.ultima[0].status, 'erro')
    assert.match(est.ultima[0].erro ?? '', /limite|limit/i)
    radar.definirClienteGemini(mock(() => ({ obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'filme', situacao: 'anunciado', titulo: 'Dark: o filme', data: '2028', precisao: 'ano' }] }] }), false))
    await verificar()
    assert.equal((await repo.obterObra(o.id)).lancamentos.length, 1, 'sem pesquisa confirmada nada entra')
    assert.equal((await radar.estadoRadar()).ultima[0].status, 'parcial')
  })
  it('uma verificação por vez: a segunda (duplo clique, outra aba) é recusada', async () => {
    await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'quero' })
    const g = segurado(() => ({ text: '{"obras":[]}', candidates: [{}] }))
    radar.definirClienteGemini(g)
    await radar.verificarNovidades({ tipo: 'todas' })
    await assert.rejects(radar.verificarNovidades({ tipo: 'todas' }))
    await g.chamado
    g.soltar()
    await radar.aguardar()
    assert.equal((await radar.estadoRadar()).rodando, null)
  })
  it('progresso mudado durante a consulta não é sobrescrito pelo snapshot', async () => {
    const o = await repo.criarObra({ titulo: 'Jujutsu Kaisen', tipo: 'anime', status: 'andamento', progresso: { temporada: 2, episodio: 10 } })
    const g = segurado(() => ({
      text: JSON.stringify({ obras: [{ id: o.id, resultado: 'novidades', lancamentos: [{ tipo: 'episodio', situacao: 'lancado', temporada: 2, episodio: 23, precisao: 'desconhecida' }] }] }),
      candidates: [{ groundingMetadata: { webSearchQueries: ['q'], groundingChunks: [{ web: { uri: 'https://vertexaisearch.cloud.google.com/j', title: 'jujutsukaisen.jp' } }] } }]
    }))
    radar.definirClienteGemini(g)
    await radar.verificarNovidades({ tipo: 'obra', id: o.id })
    await g.chamado
    await repo.definirProgresso(o.id, { temporada: 2, episodio: 23 })
    g.soltar()
    await radar.aguardar()
    const r = await repo.obterResumo(o.id)
    assert.equal(r.ciclo?.progresso.episodio, 23)
    assert.equal(r.emDia, 'em_dia')
    assert.equal((await radar.listarNovidades()).length, 0, 'já consumido: não é novidade')
  })
  it('relacionada sugerida só vira obra com confirmação', async () => {
    const f = await repo.criarFranquia({ titulo: 'Duna' })
    const o = await repo.criarObra({ titulo: 'Duna: Parte 2', tipo: 'filme', status: 'concluido', franquiaId: f.id })
    radar.definirClienteGemini(mock(() => ({ obras: [{ id: o.id, resultado: 'sem_novidades', lancamentos: [] }], relacionadas: [{ id_referencia: o.id, titulo: 'Duna: Parte 3', tipo: 'filme', situacao: 'anunciado', data: '2026-12-18', precisao: 'dia' }] })))
    await verificar()
    assert.equal((await repo.listarObras()).length, 1, 'nada cadastrado sozinho')
    const n = (await radar.listarNovidades())[0]
    assert.equal(n.relacionada?.franquiaId, f.id)
    const nova = await radar.adicionarRelacionada(n.id, { titulo: 'Duna: Parte 3', tipo: 'filme', franquiaId: f.id })
    assert.equal(nova.franquiaId, f.id)
    assert.equal((await radar.listarNovidades({ dispensadas: true }))[0].status, 'adicionada')
  })
})
