// LK-101 — utilitários puros de URL. Só dados sintéticos (example.com, IPs de documentação).
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  chaveParecida, classificarRisco, diferencasEntre, dominio, escaparLike, esquemaDe, ipPrivado, nomeKey,
  normalizarTexto, podeAbrir, redigir, textoDeBusca, tituloProvisorio, urlAbrir, urlKey, validarUrl
} from '../../../shared/links/url'

describe('validarUrl / urlAbrir', () => {
  it('preserva o original (só trim) e prefixa https quando não há esquema', () => {
    const v = validarUrl('  example.com/Docs?q=1#sec  ')
    assert.equal(v.ok, true)
    if (!v.ok) return
    assert.equal(v.original, 'example.com/Docs?q=1#sec')
    assert.equal(v.abrir, 'https://example.com/Docs?q=1#sec')
    assert.equal(urlAbrir('http://example.com'), 'http://example.com/')
  })
  it('host:porta sem esquema não é confundido com esquema', () => {
    assert.equal(esquemaDe('localhost:3000/x'), null)
    assert.equal(esquemaDe('example.com:8080'), null)
    assert.equal(urlAbrir('localhost:3000/x'), 'https://localhost:3000/x')
    assert.equal(esquemaDe('mailto:a@example.com'), 'mailto')
  })
  it('recusa esquemas perigosos, inclusive disfarçados', () => {
    for (const u of [
      'javascript:alert(1)', 'JAVASCRIPT:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>', 'vbscript:msgbox(1)', 'file:///etc/passwd', 'blob:https://example.com/x',
      'about:blank', 'view-source:https://example.com'
    ]) {
      const v = validarUrl(u)
      assert.equal(v.ok, false, u)
      if (!v.ok) assert.equal(v.motivo, 'esquema_perigoso', u)
      assert.equal(urlAbrir(u), null)
    }
    // nem pela allowlist do usuário
    assert.equal(validarUrl('javascript:alert(1)', ['javascript']).ok, false)
  })
  it('outros esquemas só com allowlist', () => {
    const v = validarUrl('mailto:a@example.com')
    assert.equal(v.ok, false)
    if (!v.ok) assert.equal(v.motivo, 'esquema_nao_permitido')
    assert.equal(validarUrl('mailto:a@example.com', ['mailto']).ok, true)
    assert.equal(validarUrl('obsidian://open?vault=x', ['obsidian']).ok, true)
    assert.equal(validarUrl('ftp://example.com').ok, false)
  })
  it('malformadas, vazias e longas demais', () => {
    for (const [u, motivo] of [['', 'vazia'], ['   ', 'vazia'], ['http://', 'malformada'], ['https://exa mple.com', 'malformada'], ['http://[::1', 'malformada']] as const) {
      const v = validarUrl(u)
      assert.equal(v.ok, false, u)
      if (!v.ok) assert.equal(v.motivo, motivo, u)
    }
    const longa = validarUrl('https://example.com/' + 'a'.repeat(9000))
    assert.equal(longa.ok, false)
  })
  it('podeAbrir exige esquema explícito e permitido', () => {
    assert.equal(podeAbrir('https://example.com/'), true)
    assert.equal(podeAbrir('example.com'), false)
    assert.equal(podeAbrir('javascript:alert(1)'), false)
    assert.equal(podeAbrir('mailto:a@example.com', ['mailto']), true)
  })
  it('IDN vira punycode no href', () => {
    assert.equal(urlAbrir('https://exämple.test/ç'), 'https://xn--exmple-cua.test/%C3%A7')
  })
})

describe('urlKey (duplicata exata, conservadora)', () => {
  it('iguala só equivalências de definição', () => {
    assert.equal(urlKey('HTTPS://EXAMPLE.COM'), urlKey('https://example.com/'))
    assert.equal(urlKey('https://example.com:443/a'), urlKey('https://example.com/a'))
    assert.equal(urlKey('example.com/a'), urlKey('https://example.com/a'))
    assert.equal(urlKey('https://exämple.test/'), urlKey('https://xn--exmple-cua.test/'))
  })
  it('mantém distintos protocolo, fragmento, query, ordem, path, barra final e credenciais', () => {
    const base = 'https://example.com/a?x=1&y=2'
    for (const outra of [
      'http://example.com/a?x=1&y=2',
      'https://example.com/a?x=1&y=2#sec',
      'https://example.com/a?x=1&y=3',
      'https://example.com/a?y=2&x=1',
      'https://example.com/a?x=1&y=2&utm_source=n',
      'https://example.com/a/?x=1&y=2',
      'https://example.com/b?x=1&y=2',
      'https://u:p@example.com/a?x=1&y=2',
      'https://www.example.com/a?x=1&y=2'
    ]) assert.notEqual(urlKey(base), urlKey(outra), outra)
    assert.notEqual(urlKey('https://example.com/#/rota1'), urlKey('https://example.com/#/rota2'))
  })
  it('inválida: só iguala texto idêntico', () => {
    assert.equal(urlKey('  não é url  '), 'não é url')
  })
})

describe('chaveParecida + diferencasEntre (possíveis duplicatas)', () => {
  it('agrupa variações e explica as diferenças', () => {
    const a = 'https://example.com/a?x=1&y=2'
    const b = 'http://www.example.com/a/?y=2&x=1&utm_source=n&fbclid=z#topo'
    assert.equal(chaveParecida(a), chaveParecida(b))
    assert.deepEqual(diferencasEntre(a, b).sort(), ['barra_final', 'fragmento', 'ordem_parametros', 'protocolo', 'rastreamento', 'www'])
    assert.deepEqual(diferencasEntre(a, a), [])
    assert.ok(diferencasEntre('https://example.com/', 'https://u@example.com/').includes('credenciais'))
  })
  it('não aproxima conteúdo diferente', () => {
    assert.notEqual(chaveParecida('https://example.com/watch?v=1'), chaveParecida('https://example.com/watch?v=2'))
    assert.notEqual(chaveParecida('https://example.com/a'), chaveParecida('https://example.com/b'))
    assert.notEqual(chaveParecida('https://example.com:8443/a'), chaveParecida('https://example.com/a'))
  })
})

describe('dominio', () => {
  it('sem www, minúsculo, null sem host', () => {
    assert.equal(dominio('https://WWW.Example.com/x'), 'example.com')
    assert.equal(dominio('example.org'), 'example.org')
    assert.equal(dominio('javascript:alert(1)'), null)
  })
})

describe('classificarRisco', () => {
  const interno = (u: string): boolean => classificarRisco(u).interno
  it('hosts internos', () => {
    for (const u of [
      'http://localhost:3000', 'http://127.0.0.1', 'http://127.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://10.1.2.3',
      'http://172.16.0.1', 'http://172.31.255.255', 'http://192.168.0.10', 'http://169.254.169.254/latest', 'http://100.64.0.1',
      'http://0.0.0.0', 'http://[::1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:10.0.0.1]/',
      'http://nas/', 'http://painel-sintetico.local', 'http://app.internal/x', 'http://router.home.arpa', 'http://box.tailnet-x.ts.net', 'http://localhost./'
    ]) assert.equal(interno(u), true, u)
  })
  it('hosts públicos', () => {
    for (const u of ['https://example.com', 'http://172.32.0.1', 'http://8.8.8.8', 'http://[2001:4860::8888]/', 'http://100.128.0.1', 'https://sub.example.org/x']) {
      assert.equal(interno(u), false, u)
    }
  })
  it('sensível: userinfo e parâmetros de credencial (query e fragmento)', () => {
    assert.equal(classificarRisco('https://user:pass@example.com/').sensivel, true)
    assert.equal(classificarRisco('https://example.com/cb?code=abc&state=x').sensivel, true)
    assert.equal(classificarRisco('https://example.com/f?X-Amz-Signature=abc').sensivel, true)
    assert.equal(classificarRisco('https://example.com/f?my_api_key=abc').sensivel, true)
    assert.equal(classificarRisco('https://example.com/#access_token=abc&type=bearer').sensivel, true)
    assert.equal(classificarRisco('https://example.com/watch?v=1&t=30').sensivel, false)
    assert.equal(classificarRisco('http://localhost:3000').sensivel, false)
  })
  it('ipPrivado direto', () => {
    assert.equal(ipPrivado('192.168.1.1'), true)
    assert.equal(ipPrivado('203.0.113.5'), true) // documentação
    assert.equal(ipPrivado('93.184.216.34'), false)
    assert.equal(ipPrivado('64:ff9b::a00:1'), true) // NAT64 → 10.0.0.1
    assert.equal(ipPrivado('::'), true)
  })
})

describe('redigir', () => {
  it('remove credenciais e mascara só os valores sensíveis', () => {
    assert.equal(redigir('https://user:pass@example.com/a?token=SEGREDO&v=1#x'), 'https://•••@example.com/a?token=•••&v=1#x')
    assert.equal(redigir('https://example.com/#access_token=SEGREDO&type=bearer'), 'https://example.com/#access_token=•••&type=bearer')
    assert.equal(redigir('https://example.com/a?v=1'), 'https://example.com/a?v=1')
    assert.ok(!redigir('https://example.com/?client_secret=XYZ').includes('XYZ'))
  })
})

describe('texto e busca', () => {
  it('normaliza acento, caixa e espaços', () => {
    assert.equal(normalizarTexto('  Árvore   de DECISÃO '), 'arvore de decisao')
    assert.equal(nomeKey(' Inteligência  Artificial '), 'inteligencia artificial')
  })
  it('escaparLike', () => {
    assert.equal(escaparLike('100%_a\\b'), '100\\%\\_a\\\\b')
  })
  it('textoDeBusca nunca carrega credenciais nem valores sensíveis', () => {
    const t = textoDeBusca({ title: 'Painel Ação', url: 'https://user:SENHA@example.com/x?token=SEGREDO&q=busca', note: 'Nota' })
    assert.ok(t.includes('painel acao'))
    assert.ok(t.includes('example.com'))
    assert.ok(t.includes('q=busca'))
    assert.ok(!t.includes('senha'))
    assert.ok(!t.includes('segredo'))
  })
  it('tituloProvisorio', () => {
    assert.equal(tituloProvisorio('https://www.example.com/'), 'example.com')
    assert.equal(tituloProvisorio('https://example.com/docs/guia%20rapido/'), 'example.com/docs/guia rapido')
  })
})
