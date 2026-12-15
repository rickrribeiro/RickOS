import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { CHAVE_RECARGA, ehErroDeChunk, JANELA_MS, recarregarUmaVez } from '../../shared/recargaDeChunk'

/** Páginas sob demanda (Fase 3, 3.10): chunk ausente depois de trocar o build → uma recarga, nunca um laço. */
describe('front · recarga quando um chunk some', () => {
  const memoria = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
  }

  it('reconhece as mensagens de chunk ausente dos navegadores e não confunde com erro de código', () => {
    for (const msg of [
      'Failed to fetch dynamically imported module: http://127.0.0.1/assets/X-abc.js', // Chromium
      'Importing a module script failed.', // Safari
      'error loading dynamically imported module: http://127.0.0.1/assets/X.js', // Firefox
      'Unable to preload CSS for /assets/X.css' // Vite
    ])
      assert.equal(ehErroDeChunk(new TypeError(msg)), true, msg)
    assert.equal(ehErroDeChunk(new TypeError("Cannot read properties of undefined (reading 'id')")), false)
  })

  it('primeira falha recarrega; a segunda dentro da janela não (mostra o erro); depois da janela, recarrega de novo', () => {
    const s = memoria()
    let recargas = 0
    const r = () => recargas++
    assert.equal(recarregarUmaVez(1_000_000, s, r), true)
    assert.equal(recarregarUmaVez(1_000_000 + JANELA_MS - 1, s, r), false)
    assert.equal(recargas, 1)
    assert.equal(recarregarUmaVez(1_000_000 + JANELA_MS, s, r), true)
    assert.equal(recargas, 2)
    assert.equal(s.m.get(CHAVE_RECARGA), String(1_000_000 + JANELA_MS))
  })

  it('sem como gravar a marca (armazenamento bloqueado): não recarrega, para não arriscar um laço', () => {
    let recargas = 0
    const bloqueado = { getItem: () => null, setItem: () => { throw new Error('bloqueado') } }
    assert.equal(recarregarUmaVez(1, bloqueado, () => recargas++), false)
    assert.equal(recargas, 0)
  })
})
