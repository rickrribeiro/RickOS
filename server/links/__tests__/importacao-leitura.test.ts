// LK-301/302 — leitores de importação. Fixtures 100% sintéticas (domínios reservados) em ./fixtures.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { decodificarEntidades, detectarFormato, LIMITES_IMPORTACAO, lerColado, lerHtmlFavoritos, lerImportacao, lerJson, lerOneTab } from '../../../shared/links/importacao'

const fx = (n: string): string => fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8')

describe('detecção de formato', () => {
  it('reconhece cada fixture', () => {
    assert.equal(detectarFormato(fx('amostra-colar.txt')), 'colar')
    assert.equal(detectarFormato(fx('amostra-texto-onetab.txt')), 'onetab')
    assert.equal(detectarFormato(fx('amostra-netscape-safari.html')), 'html')
    assert.equal(detectarFormato(fx('amostra-netscape-chrome.html')), 'html')
    assert.equal(detectarFormato(fx('amostra-netscape-firefox.html')), 'html')
    assert.equal(detectarFormato(fx('amostra-netscape-corrompido.html')), 'html')
    assert.equal(detectarFormato(fx('amostra-rickos.json')), 'json')
    assert.equal(detectarFormato(''), 'colar')
  })
})

describe('colar', () => {
  const r = lerColado(fx('amostra-colar.txt'))
  it('extrai URLs, títulos fornecidos e markdown; uma linha ruim não derruba as outras', () => {
    const pares = r.itens.map((i) => [i.url, i.titulo])
    assert.deepEqual(pares, [
      ['https://example.com/artigo-um', null],
      ['https://docs.example.org/guia?v=2', 'Guia de referência'],
      ['https://blog.example.net/post', 'Post com título depois'],
      ['https://example.com/docs', 'Documentação de exemplo'],
      ['https://a.example.com/1', null],
      ['https://b.example.com/2', null],
      ['https://c.example.com/3', null],
      ['example.org/sem-esquema', null],
      ['https://example.com/artigo-um', null]
    ])
    assert.deepEqual(r.erros.map((e) => [e.linha, e.motivo]), [
      [8, 'linha_sem_url'],
      [10, 'linha_sem_url']
    ])
    assert.deepEqual(r.itens.map((i) => i.ordem), r.itens.map((_, k) => k), 'ordem preservada')
  })
  it('javascript: nunca vira item (vira erro de linha)', () => {
    assert.ok(!r.itens.some((i) => i.url.startsWith('javascript')))
  })
})

describe('OneTab', () => {
  const r = lerOneTab(fx('amostra-texto-onetab.txt'))
  it('URL | título, título com " | ", grupos por linha em branco, linha sem URL vira erro', () => {
    assert.deepEqual(
      r.itens.map((i) => [i.url, i.titulo, i.grupo]),
      [
        ['https://example.com/pesquisa/a', 'Pesquisa A — introdução', 'Grupo 1'],
        ['https://example.org/pesquisa/b', 'Título com | barra vertical', 'Grupo 1'],
        ['https://example.net/pesquisa/c?utm_source=onetab', 'C', 'Grupo 1'],
        ['https://www.example.com/leitura/1', 'Leitura 1', 'Grupo 2'],
        ['https://example.com/leitura/2', null, 'Grupo 2'],
        ['https://example.com/pesquisa/a', 'Pesquisa A — repetida', 'Grupo 2']
      ]
    )
    assert.deepEqual(r.erros, [{ linha: 7, motivo: 'linha_sem_url' }])
    assert.deepEqual(r.grupos, [{ nome: 'Grupo 1', quantidade: 3 }, { nome: 'Grupo 2', quantidade: 3 }])
  })
  it('CRLF e linhas em branco extras', () => {
    const t = lerOneTab('https://example.com/1 | Um\r\n\r\n\r\nhttps://example.com/2 | Dois\r\n')
    assert.deepEqual(t.itens.map((i) => i.grupo), ['Grupo 1', 'Grupo 2'])
  })
})

describe('favoritos HTML (Netscape)', () => {
  it('Safari: pastas aninhadas, entidades, Lista de Leitura com descrição', () => {
    const r = lerHtmlFavoritos(fx('amostra-netscape-safari.html'))
    assert.deepEqual(
      r.itens.map((i) => [i.url, i.titulo, i.grupo]),
      [
        ['https://example.com/', 'Início & Notícias', 'Favoritos'],
        ['https://docs.example.org/api?x=1&y=2', 'API <v2>', 'Favoritos'],
        ['https://tools.example.net/editor', 'Editor online', 'Barra de Favoritos / Ferramentas'],
        ['https://blog.example.com/artigo-longo', 'Artigo longo para ler', 'Lista de Leitura']
      ]
    )
    assert.equal(r.itens[3].descricao, 'Resumo opcional do item da lista de leitura')
  })
  it('Chrome: datas em segundos e milissegundos, ícone ignorado, script não executado, bookmarklet só como texto', () => {
    const r = lerHtmlFavoritos(fx('amostra-netscape-chrome.html'))
    assert.equal(r.itens.length, 4)
    assert.equal(r.itens[0].adicionadoEm, new Date(1700000050 * 1000).toISOString())
    assert.equal(r.itens[3].adicionadoEm, new Date(1700000300 * 1000).toISOString())
    assert.equal(r.itens[1].titulo, '<script>alert(1)</script> título inofensivo', 'texto decodificado, nunca interpretado')
    assert.equal(r.itens[2].url, 'javascript:alert(document.cookie)', 'o leitor não valida; a prévia recusa')
    assert.ok(!JSON.stringify(r).includes('base64'), 'ícone embutido descartado')
    assert.equal(r.itens[0].grupo, 'Barra de favoritos')
  })
  it('Firefox: TAGS e descrição; place: só como texto', () => {
    const r = lerHtmlFavoritos(fx('amostra-netscape-firefox.html'))
    assert.deepEqual(r.itens[0].tags, ['leitura', 'referência'])
    assert.equal(r.itens[0].descricao, 'Descrição do Firefox — com entidade')
    assert.equal(r.itens[1].url.startsWith('place:'), true)
  })
  it('arquivo corrompido: lê o que dá, href sem aspas, item sem href vira erro', () => {
    const r = lerHtmlFavoritos(fx('amostra-netscape-corrompido.html'))
    assert.deepEqual(r.itens.map((i) => i.url), ['https://example.com/ok-1', 'https://example.com/sem-aspas', 'https://example.com/ok-2'])
    assert.ok(r.erros.some((e) => e.motivo === 'item_invalido'))
  })
  it('HTML qualquer sem favoritos: formato desconhecido', () => {
    const r = lerHtmlFavoritos('<html><body><p>nada</p></body></html>')
    assert.equal(r.itens.length, 0)
    assert.deepEqual(r.erros, [{ motivo: 'formato_desconhecido' }])
  })
})

describe('JSON próprio', () => {
  it('lê itens, categorias e tags; item inválido vira erro', () => {
    const r = lerJson(fx('amostra-rickos.json'))
    assert.equal(r.itens.length, 3)
    assert.deepEqual(r.erros, [{ linha: 3, motivo: 'item_invalido' }])
    assert.equal(r.itens[0].json?.finalidade, 'primary')
    assert.equal(r.itens[0].json?.marcado, true)
    assert.equal(r.itens[0].json?.aberturas, 3)
    assert.deepEqual(r.json?.categorias.map((c) => c.nome), ['Trabalho', 'Estudos'])
  })
  it('JSON inválido, formato errado e versão futura', () => {
    assert.deepEqual(lerJson('{x').erros, [{ motivo: 'json_invalido' }])
    assert.deepEqual(lerJson('{"a":1}').erros, [{ motivo: 'formato_desconhecido' }])
    assert.deepEqual(lerJson('{"formato":"rickos-links","versao":99,"links":[]}').erros, [{ motivo: 'versao_nao_suportada' }])
  })
})

describe('limites e entradas hostis', () => {
  it('limite de itens: para e avisa', () => {
    const muitos = Array.from({ length: LIMITES_IMPORTACAO.itens + 5 }, (_, i) => `https://example.com/${i}`).join('\n')
    const r = lerColado(muitos)
    assert.equal(r.itens.length, LIMITES_IMPORTACAO.itens)
    assert.equal(r.truncado, true)
  })
  it('limite de tamanho: recusa sem processar', () => {
    const r = lerImportacao('x'.repeat(LIMITES_IMPORTACAO.tamanho + 1), 'colar')
    assert.deepEqual(r.erros, [{ motivo: 'limite_tamanho' }])
  })
  it('título enorme é cortado; controles removidos', () => {
    const r = lerOneTab(`https://example.com/x | ${'a'.repeat(5000)}\u0007`)
    assert.ok(r.itens[0].titulo!.length <= LIMITES_IMPORTACAO.titulo)
    assert.ok(!r.itens[0].titulo!.includes('\u0007'))
  })
  it('entidades: numéricas, inválidas e desconhecidas', () => {
    assert.equal(decodificarEntidades('&#65;&#x42;&amp;&bogus;&#0;&#xD800;'), 'AB&&bogus;&#0;&#xD800;')
  })
  it('HTML gigante e aninhado não trava (desempenho linear)', () => {
    const corpo = Array.from({ length: 5000 }, (_, i) => `<DT><H3>P${i}</H3><DL><p><DT><A HREF="https://example.com/${i}">T${i}</A></DL><p>`).join('\n')
    const t0 = Date.now()
    const r = lerHtmlFavoritos(`<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>${corpo}</DL>`)
    assert.equal(r.itens.length, 5000)
    assert.ok(Date.now() - t0 < 3000, `${Date.now() - t0} ms`)
  })
})
