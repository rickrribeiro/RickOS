// LK-306 — busca segura de metadados. Servidor HTTP local de teste; a política de IP é injetada só para permitir
// 127.0.0.1 nos casos que precisam de uma resposta real. Nenhuma requisição sai da máquina.
import assert from 'node:assert/strict'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { after, before, describe, it } from 'node:test'
import { buscarMetadados, ErroBusca, type OpcoesBusca } from '../fetchSeguro'

let servidor: http.Server
let porta = 0
let simultaneas = 0
let picoSimultaneas = 0
const cabecalhosVistos: http.IncomingHttpHeaders[] = []

before(async () => {
  servidor = http.createServer((req, res) => {
    cabecalhosVistos.push(req.headers)
    const u = new URL(req.url ?? '/', 'http://x')
    switch (u.pathname) {
      case '/ok':
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end('<html><head><title>Título &amp; Teste</title><meta property="og:site_name" content="Site Sintético"></head><body>CONTEUDO-SENTINELA</body></html>')
      case '/og':
        res.writeHead(200, { 'content-type': 'text/html' })
        return res.end('<head><meta property="og:title" content="Título OG"><title>Outro</title></head>')
      case '/latin1':
        res.writeHead(200, { 'content-type': 'text/html; charset=iso-8859-1' })
        return res.end(Buffer.from('<head><title>Ação é útil</title></head>', 'latin1'))
      case '/pdf':
        res.writeHead(200, { 'content-type': 'application/pdf' })
        return res.end('%PDF')
      case '/404':
        res.writeHead(404, { 'content-type': 'text/html' })
        return res.end('nada')
      case '/r1':
        res.writeHead(302, { location: '/r2' })
        return res.end()
      case '/r2':
        res.writeHead(301, { location: `http://site.example.com:${porta}/ok` })
        return res.end()
      case '/loop':
        res.writeHead(302, { location: '/loop' })
        return res.end()
      case '/para-privado':
        res.writeHead(302, { location: `http://privado.example.com:${porta}/ok` })
        return res.end()
      case '/para-metadados':
        res.writeHead(302, { location: 'http://169.254.169.254/latest/meta-data' })
        return res.end()
      case '/grande':
        res.writeHead(200, { 'content-type': 'text/html' })
        res.write('<html><body>')
        for (let k = 0; k < 400; k++) res.write('x'.repeat(10_000))
        return res.end('</body></html>')
      case '/lento':
        simultaneas++
        picoSimultaneas = Math.max(picoSimultaneas, simultaneas)
        setTimeout(() => {
          simultaneas--
          res.writeHead(200, { 'content-type': 'text/html' })
          res.end('<head><title>lento</title></head>')
        }, 150)
        return
      case '/nunca':
        return // nunca responde
      default:
        res.writeHead(404)
        res.end()
    }
  })
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', () => ok()))
  porta = (servidor.address() as AddressInfo).port
})
after(() => servidor.close())

/** "site.example.com" → 127.0.0.1 (permitido só neste teste); "privado.example.com" → 10.0.0.1 (privado). */
const opcoes = (extra: Partial<OpcoesBusca> = {}): OpcoesBusca => ({
  portas: [porta],
  resolver: async (h) => (h === 'privado.example.com' ? [{ address: '10.0.0.1', family: 4 }] : [{ address: '127.0.0.1', family: 4 }]),
  ipPermitido: (ip) => ip === '127.0.0.1',
  ...extra
})
const motivo = async (p: Promise<unknown>): Promise<string> => {
  try {
    await p
    return 'ok'
  } catch (e) {
    return e instanceof ErroBusca ? e.motivo : `outro:${String(e)}`
  }
}
const url = (caminho: string): string => `http://site.example.com:${porta}${caminho}`

describe('fetchSeguro: sucesso', () => {
  it('extrai título (entidades) e nome do site; não devolve o corpo', async () => {
    const m = await buscarMetadados(url('/ok'), opcoes())
    assert.deepEqual([m.titulo, m.site], ['Título & Teste', 'Site Sintético'])
    assert.ok(!JSON.stringify(m).includes('CONTEUDO-SENTINELA'))
  })
  it('og:title tem precedência; charset latin1', async () => {
    assert.equal((await buscarMetadados(url('/og'), opcoes())).titulo, 'Título OG')
    assert.equal((await buscarMetadados(url('/latin1'), opcoes())).titulo, 'Ação é útil')
  })
  it('segue até 3 redirecionamentos revalidando cada um', async () => {
    const m = await buscarMetadados(url('/r1'), opcoes())
    assert.equal(m.titulo, 'Título & Teste')
  })
  it('sem cookies nem credenciais; User-Agent genérico', async () => {
    cabecalhosVistos.length = 0
    await buscarMetadados(url('/ok'), opcoes())
    const h = cabecalhosVistos[0]
    assert.equal(h.cookie, undefined)
    assert.equal(h.authorization, undefined)
    assert.match(String(h['user-agent']), /rickOS-links/)
  })
  it('corpo grande: para no limite sem erro', async () => {
    const m = await buscarMetadados(url('/grande'), opcoes({ maxBytes: 64 * 1024 }))
    assert.equal(m.titulo, null)
  })
})

describe('fetchSeguro: recusas', () => {
  it('destinos privados, reservados e internos (sem conectar)', async () => {
    for (const u of ['http://10.0.0.1/', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://[fd00::1]/', 'http://localhost/', 'http://nas/', 'http://painel.local/', 'http://2130706433/']) {
      assert.equal(await motivo(buscarMetadados(u)), 'interno', u)
    }
  })
  it('DNS que aponta para IP privado (inclusive misturado com público)', async () => {
    assert.equal(await motivo(buscarMetadados(url('/ok'), opcoes({ resolver: async () => [{ address: '10.0.0.5', family: 4 }] }))), 'ip_privado')
    assert.equal(await motivo(buscarMetadados(url('/ok'), opcoes({ resolver: async () => [{ address: '127.0.0.1', family: 4 }, { address: '192.168.0.9', family: 4 }] }))), 'ip_privado')
    assert.equal(await motivo(buscarMetadados(url('/ok'), opcoes({ resolver: async () => [{ address: '::ffff:10.0.0.1', family: 6 }] }))), 'ip_privado')
  })
  it('DNS rebinding: resolve uma única vez por conexão e conecta no endereço validado', async () => {
    let chamadas = 0
    const resolver = async (): Promise<Array<{ address: string; family: number }>> => (++chamadas === 1 ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '10.9.9.9', family: 4 }])
    const m = await buscarMetadados(url('/ok'), opcoes({ resolver }))
    assert.equal(m.titulo, 'Título & Teste')
    assert.equal(chamadas, 1, 'sem segunda resolução que pudesse trocar o destino')
  })
  it('redirecionamento para destino privado ou de metadados é recusado', async () => {
    assert.equal(await motivo(buscarMetadados(url('/para-privado'), opcoes())), 'ip_privado')
    assert.equal(await motivo(buscarMetadados(url('/para-metadados'), opcoes())), 'interno')
  })
  it('laço de redirecionamentos, porta, credenciais, esquema, tipo, status, timeout', async () => {
    assert.equal(await motivo(buscarMetadados(url('/loop'), opcoes())), 'redirecionamentos')
    assert.equal(await motivo(buscarMetadados('http://example.com:8080/', opcoes({ portas: [80, 443] }))), 'porta')
    assert.equal(await motivo(buscarMetadados(`http://u:p@site.example.com:${porta}/ok`, opcoes())), 'credenciais')
    assert.equal(await motivo(buscarMetadados('javascript:alert(1)')), 'url_invalida')
    assert.equal(await motivo(buscarMetadados(url('/pdf'), opcoes())), 'tipo')
    assert.equal(await motivo(buscarMetadados(url('/404'), opcoes())), 'status')
    assert.equal(await motivo(buscarMetadados(url('/nunca'), opcoes({ timeoutMs: 300 }))), 'timeout')
  })
  it('no máximo 4 buscas simultâneas', async () => {
    picoSimultaneas = 0
    await Promise.all(Array.from({ length: 10 }, () => buscarMetadados(url('/lento'), opcoes())))
    assert.ok(picoSimultaneas <= 4, `pico ${picoSimultaneas}`)
  })
})
