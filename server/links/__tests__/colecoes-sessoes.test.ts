// L5 — coleções e sessões. Banco temporário, dados sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import * as camadaSql from '../../database/sql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-l5-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let col: typeof import('../colecoes')
let ses: typeof import('../sessoes')
let repo: typeof import('../repo')
let db: typeof import('../../database/db')

before(async () => {
  col = await import('../colecoes')
  ses = await import('../sessoes')
  repo = await import('../repo')
  db = await import('../../database/db')
})
beforeEach(async () => {
  const d = await camadaSql.conexao()
  for (const t of ['link_session_items', 'link_sessions', 'link_collection_items', 'link_collections', 'links']) d.run(`DELETE FROM ${t}`)
})

describe('coleções', () => {
  it('link em várias coleções; ordem manual; remover; filtro por coleção; excluir não apaga links', async () => {
    const [a, b, c] = await Promise.all(['a', 'b', 'c'].map((n) => repo.criar({ url: `https://example.com/${n}` })))
    const x = await col.criarColecao({ name: 'Leituras', color: '#112233', favorite: true }, [a.id, b.id])
    const y = await col.criarColecao({ name: 'Ferramentas' }, [a.id])
    assert.equal(await col.adicionarMembros(x.id, [b.id, c.id]), 1, 'quem já é membro não duplica')
    await col.reordenarMembros(x.id, [c.id, a.id, b.id])
    assert.deepEqual((await col.membros(x.id)).map((l) => l.id), [c.id, a.id, b.id])
    assert.deepEqual((await col.colecoesDoLink(a.id)).sort(), [x.id, y.id].sort())
    assert.deepEqual((await repo.listar({ colecaoId: y.id })).itens.map((l) => l.id), [a.id])
    await col.removerMembros(x.id, [a.id])
    assert.equal((await col.listarColecoes()).find((k) => k.id === x.id)?.count, 2)
    await col.excluirColecao(x.id)
    assert.equal((await repo.listar({ arquivados: 'todos' })).total, 3, 'links continuam')
    await assert.rejects(col.criarColecao({ name: 'Cor ruim', color: 'red' }))
  })
  it('conversão explícita dos marcados não desmarca nada', async () => {
    const a = await repo.criar({ url: 'https://example.com/m1', checked: true })
    await repo.criar({ url: 'https://example.com/m2' })
    const c = await col.colecaoDosMarcados({ name: 'Marcados' })
    assert.deepEqual((await col.membros(c.id)).map((l) => l.id), [a.id])
    assert.equal((await repo.obter(a.id)).checked, true)
  })
})

describe('sessões', () => {
  it('preserva URL, título e ordem mesmo se o link for editado ou excluído; não cria links', async () => {
    const a = await repo.criar({ url: 'https://example.com/s1', title: 'Original A' })
    const b = await repo.criar({ url: 'https://example.com/s2', title: 'Original B' })
    const s = await ses.sessaoDeLinks('Pesquisa', 'contexto sintético', [b.id, a.id])
    await repo.atualizar(a.id, { title: 'Editado', url: 'https://example.com/outro' })
    await repo.excluir(b.id)
    const itens = await ses.itensDaSessao(s.id)
    assert.deepEqual(itens.map((i) => [i.url, i.title]), [['https://example.com/s2', 'Original B'], ['https://example.com/s1', 'Original A']])
    assert.deepEqual([itens[0].linkId, itens[1].linkId], [null, a.id])
    assert.equal((await repo.listar({})).total, 1)
  })
  it('captura do Safari: janelas, URLs perigosas descartadas, renomear/arquivar/excluir', async () => {
    const s = await ses.criarSessao({
      name: 'Janela de trabalho',
      source: 'safari',
      itens: [
        { url: 'https://example.com/1', title: 'Um', windowIndex: 0 },
        { url: 'javascript:alert(1)', title: 'x', windowIndex: 0 },
        { url: 'https://example.org/2', title: 'Dois', windowIndex: 1 }
      ]
    })
    assert.deepEqual([s.itens, s.janelas], [2, 2])
    assert.equal((await repo.listar({})).total, 0, 'salvar sessão não cria links')
    await ses.atualizarSessao(s.id, { name: 'Renomeada', arquivada: true })
    assert.equal((await ses.listarSessoes()).length, 0)
    assert.equal((await ses.listarSessoes(true))[0].name, 'Renomeada')
    await ses.excluirSessao(s.id)
    assert.equal((await ses.listarSessoes(true)).length, 0)
    await assert.rejects(ses.criarSessao({ name: 'Vazia', source: 'safari', itens: [{ url: 'javascript:void(0)' }] }))
  })
  it('itens → links (só os escolhidos; reaproveita existente) e → coleção', async () => {
    const ex = await repo.criar({ url: 'https://example.com/ja-existe' })
    const s = await ses.criarSessao({ name: 'S', source: 'safari', itens: ['ja-existe', 'novo-1', 'novo-2'].map((n) => ({ url: `https://example.com/${n}`, title: n })) })
    const itens = await ses.itensDaSessao(s.id)
    assert.equal(itens[0].linkId, ex.id, 'mesma URL reconhecida')
    const r = await ses.itensParaLinks(s.id, [itens[0].id, itens[1].id], 'later')
    assert.deepEqual([r.criados, r.existentes], [1, 1])
    assert.equal((await repo.listar({})).total, 2, 'o item não escolhido não virou link')
    const c = await col.criarColecao({ name: 'Da sessão' })
    const r2 = await ses.itensParaColecao(s.id, [itens[1].id, itens[2].id], c.id)
    assert.deepEqual([r2.criados, r2.adicionados], [1, 2])
  })
})
