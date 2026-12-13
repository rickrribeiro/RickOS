import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { before, beforeEach, describe, it } from 'node:test'

process.env.RICKOS_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-ent-e02-'))

/* eslint-disable @typescript-eslint/consistent-type-imports */
let repo: typeof import('../repo')
let capas: typeof import('../capas')
let rpc: typeof import('../rpc')

before(async () => {
  repo = await import('../repo')
  capas = await import('../capas')
  rpc = await import('../rpc')
})
beforeEach(async () => {
  const { conexao: getDb } = await import('../../database/sql')
  await (await import('../../database/sql')).tx((db) => {
    for (const t of ['ent_news', 'ent_ai_queries', 'ent_releases', 'ent_events', 'ent_cycles', 'ent_works', 'ent_franchises']) db.run(`DELETE FROM ${t}`)
  })
  repo.definirRelogio(null)
})

/** PNG válido mínimo (w×h, 1 cor), gerado na hora. */
function png(w: number, h: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Buffer): number => {
    let c = 0xffffffff
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4)
    len.writeUInt32BE(data.length)
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const c = Buffer.alloc(4)
    c.writeUInt32BE(crc(td))
    return Buffer.concat([len, td, c])
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const raw = Buffer.alloc((w * 3 + 1) * h)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
/** Cabeçalho JPEG com SOF0 (o validador só lê o cabeçalho). */
function jpeg(w: number, h: number): Buffer {
  const app0 = Buffer.from([0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00])
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1])
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app0, sof, Buffer.from([0xff, 0xd9])])
}

describe('desfazer progresso acidental', () => {
  it('+1 episódio desfeito volta o progresso e apaga o evento da ação (histórico fiel)', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'andamento', progresso: { temporada: 1, episodio: 4 } })
    const eventosAntes = (await repo.obterObra(o.id)).eventos.length
    const r = await repo.avancarProgresso(o.id, 'episodio')
    assert.equal(r.obra.ciclo?.progresso.episodio, 5)
    assert.ok(r.desfazer)
    const d = await repo.desfazer(r.desfazer!)
    assert.equal(d.ciclo?.progresso.episodio, 4)
    assert.equal((await repo.obterObra(o.id)).eventos.length, eventosAntes)
  })
  it('primeiro clique numa obra "quero" desfeito: some o ciclo criado e volta o status', async () => {
    const o = await repo.criarObra({ titulo: 'Berserk', tipo: 'manga' })
    const r = await repo.avancarProgresso(o.id, 'capitulo')
    assert.equal(r.obra.status, 'andamento')
    const d = await repo.desfazer(r.desfazer!)
    assert.equal(d.status, 'quero')
    assert.equal(d.ciclos, 0)
    assert.equal((await repo.obterObra(o.id)).eventos.length, 0)
  })
  it('filme assistido desfeito reabre (status e ciclo)', async () => {
    const o = await repo.criarObra({ titulo: 'Dune 2', tipo: 'filme' })
    const r = await repo.avancarProgresso(o.id, 'assistido')
    assert.equal(r.obra.status, 'concluido')
    const d = await repo.desfazer(r.desfazer!)
    assert.equal(d.status, 'quero')
    assert.equal(d.ciclo, null)
  })
  it('só desfaz a última ação; token usado ou vencido é recusado', async () => {
    const o = await repo.criarObra({ titulo: 'Dark', tipo: 'serie', status: 'andamento' })
    const a = await repo.avancarProgresso(o.id, 'episodio')
    const b = await repo.avancarProgresso(o.id, 'episodio')
    await assert.rejects(repo.desfazer(a.desfazer!)) // houve outra mudança depois
    await repo.desfazer(b.desfazer!)
    await assert.rejects(repo.desfazer(b.desfazer!)) // já usado
    repo.definirRelogio(() => new Date(Date.now() + 11 * 60_000))
    const c = await repo.avancarProgresso(o.id, 'episodio')
    repo.definirRelogio(() => new Date(Date.now() + 30 * 60_000))
    await assert.rejects(repo.desfazer(c.desfazer!))
  })
  it('mudança sem efeito não oferece desfazer', async () => {
    const o = await repo.criarObra({ titulo: 'X', tipo: 'serie', status: 'andamento', progresso: { temporada: 1, episodio: 2 } })
    const r = await repo.definirProgresso(o.id, { temporada: 1, episodio: 2 })
    assert.equal(r.desfazer, null)
  })
})

describe('idempotência (duplo clique / reenvio)', () => {
  it('mesmo reqId executa uma vez e devolve o mesmo resultado', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime', status: 'andamento' })
    const go = (): Promise<unknown> => rpc.umaVez('req-12345678', () => repo.avancarProgresso(o.id, 'episodio'))
    const [x, y] = await Promise.all([go(), go()])
    assert.equal(x, y)
    await go()
    assert.equal((await repo.obterResumo(o.id)).ciclo?.progresso.episodio, 1)
  })
  it('falha libera o reqId para uma nova tentativa', async () => {
    let n = 0
    await assert.rejects(rpc.umaVez('req-falha-0001', async () => {
      n++
      throw new Error('rede')
    }))
    await rpc.umaVez('req-falha-0001', async () => void n++)
    assert.equal(n, 2)
  })
})

describe('franquias: favorito e capa', () => {
  it('favoritar e editar a franquia; excluir não apaga as obras', async () => {
    const f = await repo.criarFranquia({ titulo: 'One Piece', favorito: true })
    assert.equal(f.favorito, true)
    assert.equal((await repo.atualizarFranquia(f.id, { favorito: false })).favorito, false)
    const o = await repo.criarObra({ titulo: 'One Piece', tipo: 'anime', franquiaId: f.id, status: 'andamento' })
    await repo.avancarProgresso(o.id, 'episodio')
    await repo.excluirFranquia(f.id)
    const r = await repo.obterResumo(o.id)
    assert.equal(r.franquiaId, null)
    assert.equal(r.ciclo?.progresso.episodio, 1) // histórico e ciclos preservados
  })
  it('mover entre franquias e desvincular preserva ciclos e eventos', async () => {
    const a = await repo.criarFranquia({ titulo: 'A' })
    const b = await repo.criarFranquia({ titulo: 'B' })
    const o = await repo.criarObra({ titulo: 'X', tipo: 'serie', franquiaId: a.id, status: 'andamento' })
    await repo.avancarProgresso(o.id, 'episodio')
    const ev = (await repo.obterObra(o.id)).eventos.length
    assert.equal((await repo.atualizarObra(o.id, { franquiaId: b.id })).franquiaTitulo, 'B')
    assert.equal((await repo.atualizarObra(o.id, { franquiaId: null })).franquiaId, null)
    assert.equal((await repo.obterObra(o.id)).eventos.length, ev)
  })
})

describe('capas', () => {
  it('detecta formato pelo conteúdo e lê dimensões', () => {
    const p = png(300, 450)
    assert.equal(capas.detectarFormato(p)?.ext, 'png')
    assert.deepEqual(capas.dimensoes(p, 'png'), { w: 300, h: 450 })
    const j = jpeg(600, 900)
    assert.equal(capas.detectarFormato(j)?.ext, 'jpg')
    assert.deepEqual(capas.dimensoes(j, 'jpg'), { w: 600, h: 900 })
    assert.equal(capas.detectarFormato(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')), null)
  })
  it('recusa vazio, formato estranho, resolução e proporção fora do limite', () => {
    assert.throws(() => capas.validarCapa(Buffer.alloc(0)))
    assert.throws(() => capas.validarCapa(Buffer.from('GIF? não')))
    assert.throws(() => capas.validarCapa(png(32, 48)))
    assert.throws(() => capas.validarCapa(jpeg(7000, 9000)))
    assert.throws(() => capas.validarCapa(png(1000, 100)))
    assert.throws(() => capas.validarCapa(Buffer.alloc(capas.MAX_CAPA_BYTES + 1, 0xff)))
  })
  it('salva com nome do hash, substitui, remove e apaga o arquivo órfão', async () => {
    const o = await repo.criarObra({ titulo: 'Frieren', tipo: 'anime' })
    const n1 = await capas.definirCapa('obra', o.id, png(200, 300).toString('base64'))
    assert.match(n1, /^[a-f0-9]{24}\.png$/)
    assert.ok(capas.arquivoDaCapa(n1))
    assert.equal((await repo.obterResumo(o.id)).capa, n1)
    const n2 = await capas.definirCapa('obra', o.id, png(210, 300).toString('base64'))
    assert.notEqual(n1, n2)
    assert.equal(capas.arquivoDaCapa(n1), null) // a antiga ficou órfã e saiu
    await capas.removerCapa('obra', o.id)
    assert.equal((await repo.obterResumo(o.id)).capa, null)
    assert.equal(capas.arquivoDaCapa(n2), null)
  })
  it('a mesma imagem em duas obras: remover de uma não apaga da outra', async () => {
    const a = await repo.criarObra({ titulo: 'A', tipo: 'filme' })
    const f = await repo.criarFranquia({ titulo: 'F' })
    const b64 = png(200, 300).toString('base64')
    const n = await capas.definirCapa('obra', a.id, b64)
    await capas.definirCapa('franquia', f.id, b64)
    await capas.removerCapa('obra', a.id)
    assert.ok(capas.arquivoDaCapa(n))
    assert.equal((await repo.listarFranquias())[0].capa, n)
    await capas.limparCapa(await repo.excluirFranquia(f.id))
    assert.equal(capas.arquivoDaCapa(n), null)
  })
  it('nomes que não são nossos nunca viram caminho', () => {
    for (const nome of ['../timetracker.db', 'abc.png', '..%2F..%2Fetc', 'a'.repeat(24) + '.svg']) assert.equal(capas.arquivoDaCapa(nome), null)
  })
  it('alvo inválido é recusado', async () => {
    await assert.rejects(capas.definirCapa('usuario' as never, 1, png(200, 300).toString('base64')))
    await assert.rejects(capas.definirCapa('obra', 99999, png(200, 300).toString('base64')))
  })
})
