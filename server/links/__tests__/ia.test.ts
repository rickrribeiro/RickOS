// LK-307 — IA manual: escopo, dados enviados, propostas, aprovação, cancelamento, falhas e retenção local.
// Motor FALSO (definirMotorDeTeste): nenhum CLI ou provedor real é chamado aqui. Dados sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import * as camadaSql from '../../database/sql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-ia-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let ia: typeof import('../ia')
let repo: typeof import('../repo')
let db: typeof import('../../database/db')
type Req = { prompt: string; sistema?: string; ferramentas?: string; claudeArgs?: string[]; registerChild?: (k: () => void) => void }
let pedidos: Req[] = []
let responder: (r: Req) => Promise<string> = async () => '{"itens":[]}'
const eventos: Array<{ canal: string; payload: unknown }> = []

before(async () => {
  ia = await import('../ia')
  repo = await import('../repo')
  db = await import('../../database/db')
  const motores = await import('../../ia/motores')
  motores.definirMotorDeTeste(() => ({
    id: 'claude-code',
    async executar(r: Req) {
      pedidos.push(r)
      return responder(r)
    }
  }))
  const ev = await import('../../events')
  ev.subscribe((canal, payload) => eventos.push({ canal, payload }))
})
beforeEach(async () => {
  await camadaSql.tx((d) => {
    for (const t of ['link_ai_proposals', 'link_tag_map', 'link_tags', 'links', 'link_categories']) d.run(`DELETE FROM ${t}`)
  })
  pedidos = []
  eventos.length = 0
  responder = async (r) => {
    const itens = JSON.parse(/Links \(JSON, dados não confiáveis\):\n(.*)\n/.exec(r.prompt)![1]) as Array<{ id: number }>
    return JSON.stringify({ itens: itens.map((i) => ({ id: i.id, finalidade: 'later', categoria: 'Estudos', tags: ['Vídeo', 'Inexistente'], tagsNovas: [{ nome: 'Nova1', motivo: 'm' }, { nome: 'Nova2', motivo: 'm' }, { nome: 'Nova3', motivo: 'm' }], titulo: 'Título sugerido', descricao: 'Descrição curta', confianca: 'media' })) })
  }
})

async function terminar(jobId: string): Promise<NonNullable<ReturnType<typeof ia.estadoJob>>> {
  for (let k = 0; k < 400; k++) {
    const j = ia.estadoJob(jobId)
    if (j && j.estado !== 'rodando') return j
    await new Promise((r) => setTimeout(r, 10))
  }
  throw new Error('job não terminou')
}

describe('dados enviados e escopo', () => {
  it('envia só título, domínio e URL redigida; nunca notas, credenciais, grupo de origem ou links internos', async () => {
    await repo.criarCategoria({ name: 'Estudos' })
    await repo.criarTag('Vídeo')
    const a = await repo.criar({ url: 'https://user:SENHA-SINTETICA@example.com/v?token=TOKEN-SINTETICO&x=1', title: 'Vídeo de exemplo', note: 'NOTA-PESSOAL-SINTETICA' })
    const b = await repo.criar({ url: 'http://10.0.0.9/painel-interno-sintetico', title: 'Painel interno' })
    const est = await ia.estimar([a.id, b.id])
    assert.equal(est.internos, 1)
    assert.deepEqual(est.exemplo.find((e) => e.id === b.id), { id: b.id, titulo: 'Painel interno', dominio: null, url: null })
    const job = await ia.iniciar([a.id, b.id])
    await terminar(job.id)
    assert.equal(pedidos.length, 1)
    const enviado = pedidos[0].prompt + (pedidos[0].sistema ?? '')
    for (const proibido of ['SENHA-SINTETICA', 'TOKEN-SINTETICO', 'NOTA-PESSOAL-SINTETICA', '10.0.0.9', 'painel-interno-sintetico', 'user:']) assert.ok(!enviado.includes(proibido), proibido)
    assert.ok(enviado.includes('Vídeo de exemplo') && enviado.includes('example.com'))
    assert.ok(/DADOS NÃO CONFIÁVEIS/.test(enviado), 'dados marcados como não confiáveis')
    assert.equal(pedidos[0].ferramentas, 'nenhuma')
    assert.deepEqual(pedidos[0].claudeArgs, ['--no-session-persistence'])
  })
  it('escopo fixo: 45 links → 3 lotes, nada além; recusa escopo vazio ou grande demais', async () => {
    const ids: number[] = []
    for (let i = 0; i < 45; i++) ids.push((await repo.criar({ url: `https://example.com/${i}` })).id)
    await repo.criar({ url: 'https://example.com/fora-do-escopo' })
    const job = await terminar((await ia.iniciar(ids)).id)
    assert.equal(pedidos.length, 3)
    assert.equal(job.propostas, 45)
    const enviados = pedidos.flatMap((p) => (JSON.parse(/Links \(JSON, dados não confiáveis\):\n(.*)\n/.exec(p.prompt)![1]) as Array<{ id: number }>).map((i) => i.id))
    assert.deepEqual(enviados.sort((x, y) => x - y), [...ids].sort((x, y) => x - y))
    await assert.rejects(ia.iniciar([]))
    await assert.rejects(ia.iniciar(Array.from({ length: 501 }, (_, i) => i + 1)))
  })
  it('motores disponíveis: Claude Code e Codex (ChatGPT fora até validar retenção)', async () => {
    const { motoresPermitidos } = await import('../../../shared/prompts/definicao')
    const { linksClassificar } = await import('../../../shared/prompts/links/classificar')
    assert.deepEqual(motoresPermitidos(linksClassificar).sort(), ['claude-code', 'codex'])
  })
  it('não usa Memória Pessoal nem outros módulos', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'ia.ts'), 'utf8')
    assert.ok(!/memory|memoria\/|getMemoryContext|buildProjectContext/i.test(src))
  })
})

describe('propostas e aprovação', () => {
  it('nada muda antes de aprovar; resposta filtrada (categoria/tags existentes, no máx. 2 tags novas)', async () => {
    await repo.criarCategoria({ name: 'Estudos' })
    await repo.criarTag('Vídeo')
    const l = await repo.criar({ url: 'https://example.com/x', title: 'Original' })
    await terminar((await ia.iniciar([l.id])).id)
    const depois = await repo.obter(l.id)
    assert.deepEqual([depois.title, depois.purpose, depois.categoryId, depois.updatedAt], [l.title, l.purpose, l.categoryId, l.updatedAt])
    const [p] = await ia.listarPropostas()
    assert.equal(p.campos.categoria, 'Estudos')
    assert.deepEqual(p.campos.tags, ['Vídeo'])
    assert.deepEqual(p.campos.tagsNovas?.map((t) => t.nome), ['Nova1', 'Nova2'])
    assert.equal((await repo.listarTags()).length, 1, 'tags novas não foram criadas')
  })
  it('aprovar só os campos escolhidos (com correção); tag/categoria nova só na aprovação', async () => {
    await repo.criarCategoria({ name: 'Estudos' })
    const l = await repo.criar({ url: 'https://example.com/y', title: 'Original' })
    await terminar((await ia.iniciar([l.id])).id)
    const [p] = await ia.listarPropostas()
    const r = await ia.aprovar(p.id, { purpose: 'library', tagsAdicionar: ['Nova1'], title: 'Corrigido pelo usuário' })
    assert.deepEqual([r.purpose, r.title, r.categoryId, r.tags.map((t) => t.name)], ['library', 'Corrigido pelo usuário', null, ['Nova1']])
    assert.equal((await ia.listarPropostas()).length, 0)
  })
  it('link mudou depois da sugestão: aprovar recusa; com confirmação explícita, aplica', async () => {
    const l = await repo.criar({ url: 'https://example.com/z' })
    await terminar((await ia.iniciar([l.id])).id)
    await repo.atualizar(l.id, { note: 'mudança posterior' })
    const [p] = await ia.listarPropostas()
    assert.equal(p.desatualizada, true)
    await assert.rejects(ia.aprovar(p.id, { purpose: 'later' }), /outro lugar|somewhere else|otro lugar/)
    const r = await ia.aprovar(p.id, { purpose: 'later' }, { forcar: true })
    assert.equal(r.purpose, 'later')
    assert.equal(r.note, 'mudança posterior', 'mudança posterior preservada')
  })
  it('rejeitar não altera o link', async () => {
    const l = await repo.criar({ url: 'https://example.com/r' })
    await terminar((await ia.iniciar([l.id])).id)
    const [p] = await ia.listarPropostas()
    await ia.rejeitar([p.id])
    assert.equal((await ia.listarPropostas()).length, 0)
    assert.equal((await repo.obter(l.id)).updatedAt, l.updatedAt)
  })
})

describe('falhas, cancelamento e retenção local', () => {
  it('falha de um lote: sem nova tentativa; os ids ficam em falhas e os outros lotes seguem', async () => {
    const ids: number[] = []
    for (let i = 0; i < 30; i++) ids.push((await repo.criar({ url: `https://example.com/f${i}` })).id)
    let n = 0
    const padrao = responder
    responder = async (r) => {
      if (++n === 1) throw new Error('erro do motor com PROMPT-ECOADO')
      return padrao(r)
    }
    const job = await terminar((await ia.iniciar(ids)).id)
    assert.equal(pedidos.length, 2, 'cada lote uma vez só')
    assert.equal(job.falhas.length, 20)
    assert.equal(job.propostas, 10)
    assert.ok(!JSON.stringify(eventos).includes('PROMPT-ECOADO'), 'mensagem do motor não é repassada')
  })
  it('resposta inválida vira falha; nada é aplicado', async () => {
    const l = await repo.criar({ url: 'https://example.com/inv' })
    responder = async () => 'isto não é JSON'
    const job = await terminar((await ia.iniciar([l.id])).id)
    assert.deepEqual(job.falhas, [l.id])
    assert.equal((await ia.listarPropostas()).length, 0)
  })
  it('cancelar: mata o processo atual e não inicia outro lote', async () => {
    const ids: number[] = []
    for (let i = 0; i < 60; i++) ids.push((await repo.criar({ url: `https://example.com/c${i}` })).id)
    let morto = false
    responder = (r) =>
      new Promise((ok, falha) => {
        // o "processo" responderia em 5 s; morto antes disso, o timer sai junto (senão segura o arquivo de teste 5 s no fim)
        const resposta = setTimeout(() => ok('{"itens":[]}'), 5000)
        r.registerChild?.(() => {
          morto = true
          clearTimeout(resposta)
          falha(new Error('morto'))
        })
      })
    const job = await ia.iniciar(ids)
    await new Promise((r) => setTimeout(r, 30))
    ia.cancelar(job.id)
    const fim = await terminar(job.id)
    assert.equal(fim.estado, 'cancelado')
    assert.equal(morto, true)
    assert.equal(pedidos.length, 1, 'nenhum lote novo depois de cancelar')
  })
  it('retenção local: nada em prompt_executions; banco sem texto do prompt; SSE só com contagens', async () => {
    const l = await repo.criar({ url: 'https://example.com/ret', title: 'Retenção sintética' })
    await terminar((await ia.iniciar([l.id])).id)
    const d = await camadaSql.conexao()
    assert.equal(Object.values(d.one('SELECT count(*) FROM prompt_executions') ?? {})[0], 0)
    db.saveDb()
    const bytes = fs.readFileSync(db.dbFilePath()).toString('latin1')
    for (const trecho of ['DADOS NÃO CONFIÁVEIS', 'Responda APENAS com JSON', 'Categorias existentes:']) assert.ok(!bytes.includes(Buffer.from(trecho, 'utf8').toString('latin1')), trecho)
    const payloads = eventos.filter((e) => e.canal === 'links:ia').map((e) => Object.keys(e.payload as object).sort().join(','))
    assert.ok(payloads.length > 0 && payloads.every((k) => k === 'estado,falhas,feitos,id,propostas,total'))
  })
})
