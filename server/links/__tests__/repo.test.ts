// LK-103/104/106/107 — repositório Links V2. Banco sintético em pasta temporária; nunca a pasta real.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-repo-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let getDb: typeof import('../../database/sql').conexao

before(async () => {
  repo = await import('../repo')
  ;({ conexao: getDb } = await import('../../database/sql'))
})

beforeEach(async () => {
  await (await import('../../database/sql')).tx((db) => {
    for (const t of ['link_tag_map', 'link_projects', 'link_tags', 'links', 'link_categories', 'projects']) db.run(`DELETE FROM ${t}`)
  })
  repo.definirRelogio(null)
})

async function projeto(nome: string): Promise<number> {
  const db = await getDb()
  db.run('INSERT INTO projects (name) VALUES (?)', [nome])
  return db.ultimoId
}
const tagsJson = async (id: number): Promise<string[]> => {
  const db = await getDb()
  return JSON.parse(String(Object.values(db.one(`SELECT tags FROM links WHERE id = ${id}`) ?? {})[0]))
}

describe('cadastro e edição (LK-103)', () => {
  it('cria só com URL: Inbox, título provisório, original preservado, sem contagem', async () => {
    const l = await repo.criar({ url: '  example.com/docs/guia  ' })
    assert.equal(l.url, 'example.com/docs/guia')
    assert.equal(l.abrir, 'https://example.com/docs/guia')
    assert.equal(l.title, 'example.com/docs/guia')
    assert.equal(l.purpose, 'inbox')
    assert.equal(l.domain, 'example.com')
    assert.equal(l.openCount, 0)
    assert.equal(l.lastOpenedAt, null)
    assert.equal(l.source, 'manual')
    assert.equal(l.checked, false)
  })
  it('recusa URL vazia, perigosa e malformada', async () => {
    await assert.rejects(repo.criar({ url: '' }))
    await assert.rejects(repo.criar({ url: 'javascript:alert(1)' }))
    await assert.rejects(repo.criar({ url: 'java\nscript:alert(1)' }))
    await assert.rejects(repo.criar({ url: 'http://' }))
    await assert.rejects(repo.criar({ url: 'https://example.com', purpose: 'outra' as never }))
  })
  it('edição completa recalcula derivados e updatedAt; tags espelhadas no JSON legado', async () => {
    repo.definirRelogio(() => new Date('2026-01-01T00:00:00Z'))
    const l = await repo.criar({ url: 'https://example.com/a', tags: ['IA', ' ia ', 'Vídeo'] })
    assert.deepEqual(l.tags.map((t) => t.name), ['IA', 'Vídeo'])
    assert.deepEqual(await tagsJson(l.id), ['IA', 'Vídeo'])
    repo.definirRelogio(() => new Date('2026-01-02T00:00:00Z'))
    const e = await repo.atualizar(l.id, { url: 'https://example.org/b', title: 'Novo título', note: 'Anotação pessoal', purpose: 'library', tags: ['Curso'] })
    assert.equal(e.domain, 'example.org')
    assert.equal(e.updatedAt, '2026-01-02T00:00:00.000Z')
    assert.equal(e.createdAt, '2026-01-01T00:00:00.000Z')
    assert.equal(e.purpose, 'library')
    assert.deepEqual(await tagsJson(l.id), ['Curso'])
    const busca = await repo.listar({ termo: 'anotacao' })
    assert.equal(busca.total, 1)
  })
  it('arquivar/restaurar preserva finalidade, categoria, tags e projetos', async () => {
    const cat = await repo.criarCategoria({ name: 'Trabalho' })
    const p = await projeto('Projeto Sintético')
    const l = await repo.criar({ url: 'https://example.com', purpose: 'later', categoryId: cat.id, tags: ['x'], projectIds: [p] })
    const a = await repo.arquivar(l.id, true)
    assert.ok(a.archivedAt)
    assert.equal((await repo.listar()).total, 0)
    assert.equal((await repo.listar({ arquivados: 'sim' })).total, 1)
    const r = await repo.arquivar(l.id, false)
    assert.equal(r.archivedAt, null)
    assert.deepEqual([r.purpose, r.categoryId, r.tags.map((t) => t.name), r.projects.map((x) => x.id)], ['later', cat.id, ['x'], [p]])
  })
  it('aberturas: contador e data; marcados não mudam updatedAt', async () => {
    repo.definirRelogio(() => new Date('2026-02-01T00:00:00Z'))
    const l = await repo.criar({ url: 'https://example.com' })
    repo.definirRelogio(() => new Date('2026-02-05T00:00:00Z'))
    await repo.registrarAberturas([l.id, l.id])
    await repo.registrarAberturas([l.id])
    await repo.definirMarcado(l.id, true)
    const o = await repo.obter(l.id)
    assert.equal(o.openCount, 2)
    assert.equal(o.lastOpenedAt, '2026-02-05T00:00:00.000Z')
    assert.equal(o.checked, true)
    assert.equal(o.updatedAt, '2026-02-01T00:00:00.000Z')
  })
  it('projeto excluído some do link, o link fica (cascade)', async () => {
    const p = await projeto('P')
    const l = await repo.criar({ url: 'https://example.com', projectIds: [p] })
    const db = await getDb()
    db.run('DELETE FROM projects WHERE id = ?', [p])
    const o = await repo.obter(l.id)
    assert.deepEqual(o.projects, [])
    await assert.rejects(repo.criar({ url: 'https://example.com/x', projectIds: [999999] }))
  })
  it('URL sensível: exibição redigida, original intacto', async () => {
    const l = await repo.criar({ url: 'https://user:pw@example.com/a?token=abc&v=1' })
    assert.equal(l.url, 'https://user:pw@example.com/a?token=abc&v=1')
    assert.equal(l.urlExibicao, 'https://•••@example.com/a?token=•••&v=1')
    assert.equal(l.sensivel, true)
    assert.equal((await repo.listar({ termo: 'abc' })).total, 0, 'valor sensível fora da busca')
  })
})

describe('canais legados passam pelo repositório', () => {
  it('create/update/getAll mantêm tags JSON e entidades sincronizadas', async () => {
    const c = await repo.legadoCriar('Legado', 'https://example.com/l', '["A", "b"]')
    assert.equal(c.tags, '["A","b"]')
    await repo.legadoAtualizar(c.id, 'Legado 2', 'https://example.com/l2', '["b", "C"]')
    const v2 = await repo.obter(c.id)
    assert.deepEqual(v2.tags.map((t) => t.name), ['b', 'C'])
    assert.equal(v2.title, 'Legado 2')
    const lista = await repo.legadoListar()
    assert.equal(lista[0].tags, '["b","C"]')
  })
})

describe('tags e categorias (LK-104)', () => {
  it('tag nunca duplica por caixa/acento/espaço; renomear conflita; excluir mantém links', async () => {
    const a = await repo.criarTag('Vídeo')
    const b = await repo.criarTag('  video ')
    assert.equal(a.id, b.id)
    const t2 = await repo.criarTag('Artigo')
    await assert.rejects(repo.atualizarTag(t2.id, { name: 'VIDEO' }), /Mesclar|Merge|Combinar/)
    const l = await repo.criar({ url: 'https://example.com', tags: ['Vídeo', 'Artigo'] })
    await repo.atualizarTag(a.id, { name: 'Vídeos' })
    assert.deepEqual(await tagsJson(l.id), ['Artigo', 'Vídeos'])
    await repo.excluirTag(t2.id)
    const o = await repo.obter(l.id)
    assert.deepEqual(o.tags.map((t) => t.name), ['Vídeos'])
    assert.deepEqual(await tagsJson(l.id), ['Vídeos'])
  })
  it('mesclar tags exige prévia válida', async () => {
    await repo.criar({ url: 'https://example.com/1', tags: ['js'] })
    await repo.criar({ url: 'https://example.com/2', tags: ['javascript', 'js'] })
    const tags = await repo.listarTags()
    const js = tags.find((t) => t.name === 'js')!
    const jvs = tags.find((t) => t.name === 'javascript')!
    const prev = await repo.previaMesclarTags([js.id], jvs.id)
    assert.equal(prev.links, 2)
    await repo.criar({ url: 'https://example.com/3', tags: ['js'] }) // muda o impacto
    await assert.rejects(repo.mesclarTags([js.id], jvs.id, prev.token), /prévia|preview|vista previa/i)
    const prev2 = await repo.previaMesclarTags([js.id], jvs.id)
    assert.deepEqual(await repo.mesclarTags([js.id], jvs.id, prev2.token), { links: 3 })
    const depois = await repo.listarTags()
    assert.deepEqual(depois.map((t) => [t.name, t.count]), [['javascript', 3]])
  })
  it('sugestões determinísticas e redundâncias apenas listadas', async () => {
    await repo.criar({ url: 'https://example.com/1', tags: ['Kubernetes', 'DevOps'] })
    await repo.criar({ url: 'https://example.com/2', tags: ['Kubernetes', 'DevOps', 'Docker'] })
    await repo.criar({ url: 'https://example.com/3', tags: ['Design', 'Designs', 'Front-end', 'frontend'] })
    const pref = await repo.sugerirTags({ prefixo: 'de' })
    assert.deepEqual(pref.map((s) => s.name).slice(0, 3), ['DevOps', 'Design', 'Designs'])
    const k8s = (await repo.listarTags()).find((t) => t.name === 'Kubernetes')!
    const co = await repo.sugerirTags({ selecionadas: [k8s.id] })
    assert.equal(co[0].name, 'DevOps')
    assert.equal(co[0].motivo, 'coocorrencia')
    const red = await repo.redundanciasTags()
    const pares = red.map((r) => [r.a.name, r.b.name, r.motivo].join('|')).sort()
    assert.ok(pares.includes('Design|Designs|plural'))
    assert.ok(pares.some((p) => p.endsWith('|separadores')))
    assert.equal((await repo.listarTags()).length, 7, 'nada foi mesclado')
  })
  it('categorias: única por nome, reordenar, excluir em uso exige escolha + prévia, links ficam', async () => {
    const t = await repo.criarCategoria({ name: 'Trabalho', icon: '💼' })
    await assert.rejects(repo.criarCategoria({ name: ' trabalho ' }))
    const e = await repo.criarCategoria({ name: 'Estudos' })
    const lista = await repo.reordenarCategorias([e.id, t.id])
    assert.deepEqual(lista.map((c) => c.name), ['Estudos', 'Trabalho'])
    const l1 = await repo.criar({ url: 'https://example.com/1', categoryId: t.id })
    await assert.rejects(repo.excluirCategoria(t.id), /1 link/)
    const prev = await repo.previaCategoria(t.id, e.id)
    assert.equal(prev.links, 1)
    assert.deepEqual(await repo.excluirCategoria(t.id, { destinoId: e.id, token: prev.token }), { links: 1 })
    assert.equal((await repo.obter(l1.id)).categoryId, e.id)
    const prev2 = await repo.previaCategoria(e.id, null)
    await repo.excluirCategoria(e.id, { destinoId: null, token: prev2.token })
    assert.equal((await repo.obter(l1.id)).categoryId, null)
    assert.equal((await repo.listar()).total, 1)
  })
  it('criar categorias sugeridas ignora as existentes', async () => {
    await repo.criarCategoria({ name: 'Trabalho' })
    const r = await repo.criarCategorias([{ name: 'trabalho' }, { name: 'Finanças', icon: '💰' }])
    assert.deepEqual(r.map((c) => c.name), ['Trabalho', 'Finanças'])
  })
})

describe('busca e filtros (LK-106)', () => {
  it('termo em título, URL, domínio, nota, tag, categoria e projeto; sem acento/caixa', async () => {
    const cat = await repo.criarCategoria({ name: 'Infraestrutura' })
    const p = await projeto('Projeto Ômega Sintético')
    await repo.criar({ url: 'https://example.com/a', title: 'Árvore de decisão' })
    await repo.criar({ url: 'https://docs.example.org/guia', note: 'revisar depois' })
    await repo.criar({ url: 'https://example.net/x', tags: ['Programação'] })
    await repo.criar({ url: 'https://example.net/y', categoryId: cat.id })
    await repo.criar({ url: 'https://example.net/z', projectIds: [p] })
    const n = async (termo: string): Promise<number> => (await repo.listar({ termo })).total
    assert.equal(await n('ARVORE'), 1)
    assert.equal(await n('docs.example'), 1)
    assert.equal(await n('revisar'), 1)
    assert.equal(await n('programacao'), 1)
    assert.equal(await n('infra'), 1)
    assert.equal(await n('omega sintetico'), 1)
    assert.equal(await n('example arvore'), 1, 'termos = E')
  })
  it('% _ e \\ são literais', async () => {
    await repo.criar({ url: 'https://example.com/a', title: '100% garantido' })
    await repo.criar({ url: 'https://example.com/b', title: '100 garantido' })
    await repo.criar({ url: 'https://example.com/c', title: 'nome_com_sublinhado' })
    await repo.criar({ url: 'https://example.com/d', title: 'nomeXcomXsublinhado' })
    assert.equal((await repo.listar({ termo: '100%' })).total, 1)
    assert.equal((await repo.listar({ termo: 'nome_com' })).total, 1)
    assert.equal((await repo.listar({ termo: '\\' })).total, 0)
  })
  it('tags qualquer × todas, sem tags, finalidade, categoria, domínio, datas, marcados', async () => {
    repo.definirRelogio(() => new Date('2026-03-01T00:00:00Z'))
    const a = await repo.criar({ url: 'https://example.com/a', tags: ['x', 'y'], purpose: 'primary', checked: true })
    repo.definirRelogio(() => new Date('2026-03-10T00:00:00Z'))
    await repo.criar({ url: 'https://example.com/b', tags: ['x'] })
    await repo.criar({ url: 'https://www.example.org/c' })
    const ts = await repo.listarTags()
    const ids = ts.map((t) => t.id)
    assert.equal((await repo.listar({ tagIds: ids, tagsModo: 'qualquer' })).total, 2)
    assert.equal((await repo.listar({ tagIds: ids, tagsModo: 'todas' })).total, 1)
    assert.equal((await repo.listar({ semTags: true })).total, 1)
    assert.equal((await repo.listar({ finalidades: ['primary'] })).itens[0].id, a.id)
    assert.equal((await repo.listar({ dominio: 'www.example.org' })).total, 1)
    assert.equal((await repo.listar({ criadoDe: '2026-03-05T00:00:00Z' })).total, 2)
    assert.equal((await repo.listar({ criadoAte: '2026-03-05T00:00:00Z' })).total, 1)
    assert.equal((await repo.listar({ marcados: true })).total, 1)
    assert.equal((await repo.listar({ categoriaId: 'nenhuma' })).total, 3)
    await repo.registrarAberturas([a.id])
    assert.equal((await repo.listar({ nuncaAberto: true })).total, 2)
  })
  it('paginação estável com desempate por id e contagens', async () => {
    repo.definirRelogio(() => new Date('2026-04-01T00:00:00Z')) // mesmo createdAt para todos
    for (let i = 0; i < 25; i++) await repo.criar({ url: `https://example.com/${i}`, purpose: i % 2 ? 'later' : 'inbox' })
    const p1 = await repo.listar({}, 'recentes', 10, 0)
    const p2 = await repo.listar({}, 'recentes', 10, 10)
    const p3 = await repo.listar({}, 'recentes', 10, 20)
    const ids = [...p1.itens, ...p2.itens, ...p3.itens].map((l) => l.id)
    assert.equal(new Set(ids).size, 25)
    assert.deepEqual(ids, [...ids].sort((a, b) => b - a))
    const c = await repo.contagens()
    assert.deepEqual([c.total, c.porFinalidade.inbox, c.porFinalidade.later], [25, 13, 12])
  })
  it('consistência após renomear/mesclar/excluir/mudar finalidade', async () => {
    const l = await repo.criar({ url: 'https://example.com', tags: ['antigo'] })
    const t = (await repo.listarTags())[0]
    await repo.atualizarTag(t.id, { name: 'novo' })
    assert.equal((await repo.listar({ termo: 'antigo' })).total, 0)
    assert.equal((await repo.listar({ termo: 'novo' })).total, 1)
    await repo.atualizar(l.id, { purpose: 'library' })
    assert.equal((await repo.listar({ finalidades: ['inbox'] })).total, 0)
    await repo.excluir(l.id)
    assert.equal((await repo.listar({ termo: 'novo' })).total, 0)
  })
})

describe('lote (LK-107)', () => {
  it('prévia + token; mudança entre prévia e confirmação exige nova prévia', async () => {
    const a = await repo.criar({ url: 'https://example.com/a' })
    const b = await repo.criar({ url: 'https://example.com/b', purpose: 'library' })
    const op = { tipo: 'finalidade', valor: 'library' } as const
    const prev = await repo.previaLote([a.id, b.id, 999999], op)
    assert.deepEqual([prev.selecionados, prev.afetados, prev.ausentes], [3, 1, 1])
    await repo.atualizar(a.id, { note: 'mudou' })
    await assert.rejects(repo.aplicarLote([a.id, b.id, 999999], op, prev.token), /prévia|preview|vista previa/i)
    const prev2 = await repo.previaLote([a.id, b.id], op)
    assert.deepEqual(await repo.aplicarLote([a.id, b.id], op, prev2.token), { alterados: 1 })
    assert.equal((await repo.obter(a.id)).purpose, 'library')
  })
  it('todas as operações; nunca tocam em checked', async () => {
    const p = await projeto('P')
    const cat = await repo.criarCategoria({ name: 'C' })
    const ls = await Promise.all([1, 2, 3].map((i) => repo.criar({ url: `https://example.com/${i}`, checked: i === 1 })))
    const ids = ls.map((l) => l.id)
    const aplicar = async (op: Parameters<typeof repo.previaLote>[1]): Promise<number> => (await repo.aplicarLote(ids, op, (await repo.previaLote(ids, op)).token)).alterados
    assert.equal(await aplicar({ tipo: 'categoria', valor: cat.id }), 3)
    assert.equal(await aplicar({ tipo: 'tags_adicionar', nomes: ['Lote', 'lote'] }), 3)
    assert.equal(await aplicar({ tipo: 'tags_adicionar', nomes: ['Lote'] }), 0)
    assert.equal(await aplicar({ tipo: 'projetos_adicionar', projectIds: [p] }), 3)
    const tag = (await repo.listarTags())[0]
    assert.equal(await aplicar({ tipo: 'tags_remover', tagIds: [tag.id] }), 3)
    assert.equal(await aplicar({ tipo: 'projetos_remover', projectIds: [p] }), 3)
    assert.equal(await aplicar({ tipo: 'arquivar' }), 3)
    assert.equal(await aplicar({ tipo: 'restaurar' }), 3)
    const depois = await repo.obterVarios(ids)
    assert.deepEqual(depois.map((l) => l.checked), [true, false, false])
    assert.deepEqual(await tagsJson(ids[0]), [])
    assert.equal(await aplicar({ tipo: 'excluir' }), 3)
    assert.equal((await repo.contagens()).total, 0)
  })
  it('atomicidade: falha no meio não deixa estado parcial', async () => {
    const ls = await Promise.all([1, 2].map((i) => repo.criar({ url: `https://example.com/${i}` })))
    const ids = ls.map((l) => l.id)
    const op = { tipo: 'tags_adicionar' as const, nomes: ['ok', 'x'.repeat(200)] } // segunda tag inválida (longa)
    const prev = await repo.previaLote(ids, op)
    await assert.rejects(repo.aplicarLote(ids, op, prev.token))
    assert.equal((await repo.listarTags()).length, 0, 'tag "ok" desfeita')
    assert.ok((await repo.obterVarios(ids)).every((l) => l.tags.length === 0))
  })
  it('valida operação e tamanho', async () => {
    await assert.rejects(repo.previaLote([], { tipo: 'arquivar' }))
    await assert.rejects(repo.previaLote([1], { tipo: 'apagar_tudo' } as never))
    await assert.rejects(repo.previaLote(Array.from({ length: 5001 }, (_, i) => i + 1), { tipo: 'arquivar' }))
  })
})

describe('persistência', () => {
  it('falha do saveDb chega ao chamador (nada é dado como salvo)', async () => {
    const { dbFilePath, getDb: bancoAberto, recarregarDoArquivo } = await import('../../database/db')
    await repo.criar({ url: 'https://example.com/antes' })
    const arq = dbFilePath()
    const nativo = (await import('../../database/db')).motorDoBanco() === 'nativo'
    // falha REAL de gravação: sql.js — pasta sem escrita (o temporário da gravação atômica falha); nativo — banco
    // somente leitura (o WAL já aberto continuaria gravável numa pasta sem escrita)
    if (nativo) (await bancoAberto()).run('PRAGMA query_only = 1')
    else fs.chmodSync(path.dirname(arq), 0o500)
    try {
      await assert.rejects(repo.criar({ url: 'https://example.com/depois' }), nativo ? /Persistência interrompida.*SQLITE_READONLY/ : /Persistência interrompida.*EACCES/)
    } finally {
      fs.chmodSync(path.dirname(arq), 0o700)
      recarregarDoArquivo() // recuperação explícita (fail-stop)
    }
    const { conexao: getDb } = await import('../../database/sql')
    const n = Object.values((await getDb()).one("SELECT count(*) FROM links WHERE url = 'https://example.com/depois'") ?? {})[0]
    assert.equal(n, 0, 'a criação que falhou não ficou valendo')
  })
})

describe('concorrência (LK-305: desfazer seguro)', () => {
  it('edição/arquivamento condicionais recusam versão antiga e não alteram nada', async () => {
    repo.definirRelogio(() => new Date('2026-05-01T00:00:00Z'))
    const l = await repo.criar({ url: 'https://example.com/cas' })
    repo.definirRelogio(() => new Date('2026-05-02T00:00:00Z'))
    const v1 = await repo.atualizar(l.id, { purpose: 'library' }, { seAtualizadoEm: l.updatedAt })
    assert.equal(v1.purpose, 'library')
    repo.definirRelogio(() => new Date('2026-05-03T00:00:00Z'))
    await repo.atualizar(l.id, { note: 'outro aparelho' }) // mudança posterior
    await assert.rejects(repo.atualizar(l.id, { purpose: 'inbox' }, { seAtualizadoEm: v1.updatedAt }), /outro lugar|somewhere else|otro lugar/)
    await assert.rejects(repo.arquivar(l.id, true, { seAtualizadoEm: v1.updatedAt }))
    const atual = await repo.obter(l.id)
    assert.deepEqual([atual.purpose, atual.archivedAt, atual.note], ['library', null, 'outro aparelho'])
  })
})
