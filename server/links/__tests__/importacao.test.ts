// LK-303 — prévia e confirmação de importação. Banco isolado (pasta temporária) e dados sintéticos.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, beforeEach, describe, it } from 'node:test'
import * as camadaSql from '../../database/sql'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-links-imp-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let imp: typeof import('../importacao')
let repo: typeof import('../repo')
let db: typeof import('../../database/db')
let chamadasIa = 0
const fx = (n: string): string => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8')
let seq = 0
const req = (): string => `req-teste-${String(++seq).padStart(4, '0')}`

before(async () => {
  imp = await import('../importacao')
  repo = await import('../repo')
  db = await import('../../database/db')
  const motores = await import('../../ia/motores')
  motores.definirMotorDeTeste(() => ({ id: 'codex', async executar() { chamadasIa++; return '{}' } }))
})
beforeEach(async () => {
  const d = await camadaSql.conexao()
  for (const t of ['link_tag_map', 'link_projects', 'link_tags', 'links', 'link_categories', 'link_imports']) d.run(`DELETE FROM ${t}`)
})

type Resultado = Awaited<ReturnType<typeof imp.aplicar>>
const ok = (r: Resultado): Exclude<Resultado, { previaMudou: true }> => {
  assert.ok(!('previaMudou' in r), 'prévia não deveria ter mudado')
  return r as Exclude<Resultado, { previaMudou: true }>
}

describe('prévia', () => {
  it('não grava nada e classifica: novo, inválido, duplicado no lote, já existe, possível duplicata', async () => {
    await repo.criar({ url: 'https://example.com/ja-existe', title: 'Existente', note: 'nota minha' })
    await repo.criar({ url: 'https://example.com/parecido' })
    const p = await imp.previaDeTexto(
      ['https://example.com/novo', 'http://[::1', 'https://example.com/novo', 'https://example.com/ja-existe', 'http://www.example.com/parecido/?utm_source=x', 'https://example.org/a', 'https://example.org/a#topo', 'javascript:alert(1)'].join('\n')
    )
    assert.deepEqual(p.erros, [{ linha: 8, motivo: 'linha_sem_url' }], 'javascript: nem chega a ser item')
    assert.equal(p.itens[1].motivo, 'malformada')
    assert.deepEqual(p.itens.map((i) => i.status), ['novo', 'invalido', 'duplicado_lote', 'existente', 'parecido', 'novo', 'parecido'])
    assert.deepEqual(p.contagens, { novo: 2, parecido: 2, existente: 1, duplicado_lote: 1, invalido: 1 })
    assert.equal(p.itens[2].duplicadoDe, 0)
    assert.deepEqual(p.itens[4].parecido?.diferencas.sort(), ['barra_final', 'protocolo', 'rastreamento', 'www'])
    assert.equal(p.itens[6].parecido?.i, 5, 'parecido com item do próprio lote')
    assert.equal(p.itens[3].existente?.title, 'Existente')
    assert.equal((await repo.contagens()).total, 2, 'prévia não grava')
  })
  it('previa expirada/inexistente é erro claro', async () => {
    await assert.rejects(imp.aplicar('nao-existe', { reqId: req(), destino: 'inbox' }), /prévia expirou|preview expired|vista previa expiró/i)
  })
})

describe('confirmação', () => {
  it('padrões: cria novos e parecidos, reutiliza existente, ignora duplicado e inválido; nunca altera o existente', async () => {
    const ex = await repo.criar({ url: 'https://example.com/ja-existe', title: 'Meu título', note: 'nota minha', tags: ['minha'] })
    const p = await imp.previaDeTexto('https://example.com/novo | Novo com título\nhttps://example.com/novo\nhttps://example.com/ja-existe | Título vindo da importação\nhttp://example.com/ja-existe\nnada')
    const r = ok(await imp.aplicar(p.id, { reqId: req(), destino: 'later' }))
    assert.deepEqual([r.criados, r.reutilizados, r.ignorados, r.invalidos], [2, 1, 1, 0])
    const depois = await repo.obter(ex.id)
    assert.deepEqual([depois.title, depois.note, depois.tags.map((t) => t.name), depois.updatedAt], [ex.title, ex.note, ['minha'], ex.updatedAt], 'existente intacto')
    const novos = await repo.listar({ importId: r.importId })
    assert.equal(novos.total, 2)
    assert.ok(novos.itens.every((l) => l.purpose === 'later' && l.source === 'colar' && l.importId === r.importId))
    assert.ok(novos.itens.some((l) => l.title === 'Novo com título'), 'título fornecido preservado')
  })
  it('escolhas explícitas: manter ambos, importar duplicado do lote, completar título provisório, ignorar, título corrigido', async () => {
    const prov = await repo.criar({ url: 'https://example.com/provisorio' }) // título provisório
    const real = await repo.criar({ url: 'https://example.com/titulado', title: 'Título do usuário' })
    const p = await imp.previaDeTexto('https://example.com/provisorio | Título bom\nhttps://example.com/titulado | Outro\nhttps://example.com/titulado\nhttps://example.com/x\nhttps://example.com/x\nhttps://example.com/y')
    const r = ok(
      await imp.aplicar(p.id, {
        reqId: req(),
        destino: 'inbox',
        itens: [
          { i: 0, acao: 'completar_existente' },
          { i: 1, acao: 'completar_existente' },
          { i: 2, acao: 'manter_ambos' },
          { i: 4, acao: 'importar' },
          { i: 5, acao: 'ignorar' },
          { i: 3, titulo: 'Corrigido à mão' }
        ]
      })
    )
    assert.equal((await repo.obter(prov.id)).title, 'Título bom', 'completa só título provisório')
    assert.equal((await repo.obter(real.id)).title, 'Título do usuário', 'nunca sobrescreve título do usuário')
    assert.deepEqual([r.criados, r.completados, r.reutilizados, r.ignorados], [3, 1, 1, 1])
    const todos = await repo.listar({ termo: 'titulado' })
    assert.equal(todos.total, 2, 'duplicata intencional mantida')
    assert.ok((await repo.listar({ termo: 'corrigido a mao' })).total === 1)
  })
  it('reenvio técnico (mesmo reqId) não cria nada; nova importação dos mesmos links vira "já existe"', async () => {
    const p = await imp.previaDeTexto('https://example.com/1\nhttps://example.com/2')
    const id = req()
    const r1 = ok(await imp.aplicar(p.id, { reqId: id, destino: 'inbox' }))
    const r2 = ok(await imp.aplicar(p.id, { reqId: id, destino: 'inbox' }))
    assert.equal(r2.repetida, true)
    assert.deepEqual(r2.porItem, r1.porItem)
    assert.equal((await repo.contagens()).total, 2)
    const p2 = await imp.previaDeTexto('https://example.com/1\nhttps://example.com/2')
    assert.deepEqual(p2.itens.map((i) => i.status), ['existente', 'existente'])
    const r3 = ok(await imp.aplicar(p2.id, { reqId: req(), destino: 'inbox' }))
    assert.deepEqual([r3.criados, r3.reutilizados], [0, 2])
    assert.equal((await repo.contagens()).total, 2)
  })
  it('mudança concorrente entre prévia e confirmação: nada gravado, prévia nova volta', async () => {
    const p = await imp.previaDeTexto('https://example.com/c1\nhttps://example.com/c2')
    await repo.criar({ url: 'https://example.com/c2' }) // outro aparelho salvou no meio
    const r = await imp.aplicar(p.id, { reqId: req(), destino: 'inbox' })
    assert.ok('previaMudou' in r)
    if ('previaMudou' in r) assert.deepEqual(r.previa.itens.map((i) => i.status), ['novo', 'existente'])
    assert.equal((await repo.contagens()).total, 1, 'nada da importação foi gravado')
    const r2 = ok(await imp.aplicar(p.id, { reqId: req(), destino: 'inbox' }))
    assert.deepEqual([r2.criados, r2.reutilizados], [1, 1])
  })
  it('falha ao gravar o arquivo: erro (nada é dado como salvo); o reenvio com o mesmo reqId conclui', async () => {
    const p = await imp.previaDeTexto('https://example.com/f1')
    const id = req()
    const arq = db.dbFilePath()
    const nativo = process.env.RICKOS_MOTOR_BANCO === 'nativo'
    const antes = fs.readFileSync(arq)
    // falha real: sql.js — pasta sem escrita (o temporário da gravação atômica falha, EACCES); nativo — banco somente
    // leitura (SQLITE_READONLY; a transação é desfeita)
    if (nativo) (await db.getDb()).run('PRAGMA query_only = 1')
    else fs.chmodSync(path.dirname(arq), 0o500)
    try {
      await assert.rejects(imp.aplicar(p.id, { reqId: id, destino: 'inbox' }), nativo ? /Persistência interrompida.*SQLITE_READONLY/ : /Persistência interrompida.*EACCES/)
    } finally {
      fs.chmodSync(path.dirname(arq), 0o700)
    }
    if (!nativo) assert.deepEqual(fs.readFileSync(arq), antes, 'o arquivo anterior ficou intacto')
    // fail-stop: nada roda até a recuperação explícita, que volta ao último estado gravado
    await assert.rejects(camadaSql.conexao(), /Persistência interrompida/)
    db.recarregarDoArquivo()
    const r = ok(await imp.aplicar(p.id, { reqId: id, destino: 'inbox' }))
    assert.equal(r.criados, 1)
    // está no arquivo de verdade
    // conexão própria, somente leitura: vê o arquivo e, no nativo, o WAL — o que a próxima abertura veria
    const { DatabaseSync } = await import('node:sqlite')
    const noDisco = new DatabaseSync(arq, { readOnly: true })
    assert.equal((noDisco.prepare("SELECT count(*) AS n FROM links WHERE url = 'https://example.com/f1'").get() as { n: number }).n, 1)
    noDisco.close()
  })
  it('link_imports guarda só metadados (sem URLs nem títulos)', async () => {
    const p = await imp.previaDeTexto('https://example.com/segredo-sintetico | Título sintético secreto')
    ok(await imp.aplicar(p.id, { reqId: req(), destino: 'inbox' }))
    const d = await camadaSql.conexao()
    const linha = JSON.stringify(d.all('SELECT * FROM link_imports').map((r) => Object.values(r)))
    assert.ok(!linha.includes('segredo-sintetico') && !linha.includes('secreto'))
  })
})

describe('formatos e grupos', () => {
  it('OneTab: grupos só viram tag quando escolhidos', async () => {
    const p = await imp.previaDeTexto(fx('amostra-texto-onetab.txt'))
    assert.equal(p.formato, 'onetab')
    assert.deepEqual(p.grupos.map((g) => g.nome), ['Grupo 1', 'Grupo 2'])
    const r = ok(await imp.aplicar(p.id, { reqId: req(), destino: 'inbox', gruposComoTag: ['Grupo 2'] }))
    const tags = await repo.listarTags()
    assert.deepEqual(tags.map((t) => [t.name, t.count]), [['Grupo 2', 2]], 'só o grupo escolhido virou tag; o repetido do lote não conta')
    const l = (await repo.listar({ importId: r.importId })).itens
    assert.ok(l.every((x) => x.originGroup?.startsWith('Grupo ')), 'grupo de origem preservado')
  })
  it('favoritos HTML: pastas preservadas, nenhuma categoria/tag criada sozinha, bookmarklet recusado', async () => {
    const p = await imp.previaDeTexto(fx('amostra-netscape-chrome.html'))
    assert.equal(p.itens.find((i) => i.url.startsWith('javascript'))?.status, 'invalido')
    ok(await imp.aplicar(p.id, { reqId: req(), destino: 'library', categoriaId: null }))
    assert.equal((await repo.listarCategorias()).length, 0)
    assert.equal((await repo.listarTags()).length, 0)
    const l = await repo.listar({})
    assert.ok(l.itens.every((x) => x.purpose === 'library'))
    assert.ok(l.itens.some((x) => x.originGroup === 'Barra de favoritos'))
  })
  it('lote com categoria e tags escolhidas; tags da fonte só se pedidas', async () => {
    const cat = await repo.criarCategoria({ name: 'Pesquisa' })
    const p = await imp.previaDeTexto(fx('amostra-netscape-firefox.html'))
    ok(await imp.aplicar(p.id, { reqId: req(), destino: 'inbox', categoriaId: cat.id, tags: ['Importado'], tagsDaFonte: true }))
    const l = await repo.listar({ termo: 'favorito com tags' })
    assert.equal(l.itens[0].categoryId, cat.id)
    assert.deepEqual(l.itens[0].tags.map((t) => t.name).sort(), ['Importado', 'leitura', 'referência'])
  })
  it('JSON próprio: restaurar classificações é escolha explícita', async () => {
    const p1 = await imp.previaDeTexto(fx('amostra-rickos.json'))
    assert.deepEqual(p1.restauracao, { categoriasNovas: ['Trabalho'], tagsNovas: ['Documentação', 'Vídeo', 'Nova'] })
    ok(await imp.aplicar(p1.id, { reqId: req(), destino: 'inbox' }))
    assert.equal((await repo.listarCategorias()).length, 0, 'sem restaurar: nada criado')
    assert.ok((await repo.listar({ arquivados: 'todos' })).itens.every((l) => l.purpose === 'inbox' && !l.archivedAt))
    const d = await camadaSql.conexao()
    for (const t of ['link_tag_map', 'link_tags', 'links', 'link_categories']) d.run(`DELETE FROM ${t}`)
    const p2 = await imp.previaDeTexto(fx('amostra-rickos.json'))
    ok(await imp.aplicar(p2.id, { reqId: req(), destino: 'inbox', restaurarJson: true }))
    const todos = await repo.listar({ arquivados: 'todos' }, 'titulo')
    const a = todos.itens.find((l) => l.url === 'https://example.com/a')!
    assert.deepEqual([a.purpose, a.note, a.checked, a.openCount, a.createdAt, a.tags.map((t) => t.name)], ['primary', 'nota sintética', true, 3, '2025-12-01T10:00:00.000Z', ['Documentação']])
    assert.ok(todos.itens.find((l) => l.url === 'https://example.org/b')!.archivedAt)
    assert.equal(todos.itens.find((l) => l.url === 'https://example.net/c')!.purpose, 'inbox', 'finalidade desconhecida → destino')
  })
})

describe('em massa', () => {
  it('800 itens com duplicatas: prévia e confirmação rápidas, backup acima de 200 com retenção de 3', async () => {
    const linhas = Array.from({ length: 800 }, (_, i) => `https://site${i % 40}.example.com/item-${i % 760} | Item sintético ${i}`).join('\n')
    let t0 = performance.now()
    const p = await imp.previaDeTexto(linhas)
    const tPrevia = performance.now() - t0
    assert.equal(p.contagens.novo + p.contagens.duplicado_lote + p.contagens.parecido, 800)
    const dir = path.dirname(db.dbFilePath())
    for (let k = 0; k < 4; k++) fs.writeFileSync(path.join(dir, `pre-importacao-links-2000010${k}-000000.db`), 'x')
    t0 = performance.now()
    const r = ok(await imp.aplicar(p.id, { reqId: req(), destino: 'inbox' }))
    const tAplicar = performance.now() - t0
    process.stdout.write(`# bench importação 800 itens: prévia ${tPrevia.toFixed(0)} ms, confirmação ${tAplicar.toFixed(0)} ms (criados ${r.criados})\n`)
    assert.equal(r.criados, p.contagens.novo + p.contagens.parecido)
    const backups = fs.readdirSync(dir).filter((f) => f.startsWith('pre-importacao-links-'))
    assert.equal(backups.length, 3, 'retenção: só os 3 mais recentes')
    assert.ok(tPrevia < 5000 && tAplicar < 10000)
  })
})

describe('zero IA', () => {
  it('nenhuma chamada de IA em toda a importação', () => {
    assert.equal(chamadasIa, 0)
  })
})
