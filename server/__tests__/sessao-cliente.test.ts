import assert from 'node:assert/strict'
import path from 'node:path'
import { describe, it } from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

/**
 * Sair do rickOS (Configurações → Preferências): encerra só a sessão do rickOS (DELETE /api/session, que
 * invalida a sessão e apaga o cookie HttpOnly) e volta ao fluxo de autenticação. Não chama nenhuma
 * integração: a conta ChatGPT, por exemplo, continua conectada. A invalidação no servidor é coberta em
 * seguranca-http.test.ts ("logout invalida o cookie").
 */
const RAIZ = path.resolve(__dirname, '../..')

/** O front importa i18n/transport, que tocam document/localStorage ao carregar: stub mínimo (sem jsdom). */
function stubDoNavegador(): void {
  const g = globalThis as unknown as Record<string, unknown>
  if (g.document) return
  ;(require as unknown as { extensions: Record<string, () => void> }).extensions['.css'] = () => undefined
  const mem = new Map<string, string>()
  g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => mem.set(k, v), removeItem: (k: string) => mem.delete(k) }
  g.document = { documentElement: { lang: 'pt-BR', dataset: {} } }
  g.window = g
}

type Chamada = { url: string; init?: RequestInit }
function stubFetch(falhar = false): Chamada[] {
  const chamadas: Chamada[] = []
  ;(globalThis as unknown as { fetch: unknown }).fetch = async (url: string, init?: RequestInit) => {
    chamadas.push({ url, init })
    if (falhar) throw new Error('offline')
    return { ok: true, json: async () => ({ ok: true }) }
  }
  return chamadas
}

/** transport.ts é do front (fora do tsconfig do servidor): import por caminho, tipado aqui. */
const TRANSPORTE = path.join(RAIZ, 'src/api/transport.ts')
const transporte = async (): Promise<{ sairDoRickos: (recarregar?: () => void) => Promise<void> }> => {
  stubDoNavegador()
  return import(TRANSPORTE)
}

describe('sair do rickOS', () => {
  it('encerra só a sessão (DELETE /api/session, mesma origem) e volta ao login; nenhuma integração é chamada', async () => {
    const { sairDoRickos } = await transporte()
    const chamadas = stubFetch()
    let recarregou = 0
    await sairDoRickos(() => void recarregou++)
    assert.equal(chamadas.length, 1, 'uma única requisição')
    assert.equal(chamadas[0].url, '/api/session')
    assert.equal(chamadas[0].init?.method, 'DELETE')
    assert.equal(chamadas[0].init?.credentials, 'same-origin')
    assert.ok(!chamadas.some((c) => /rpc|chatgpt/i.test(c.url)), 'não desconecta integrações')
    assert.equal(recarregou, 1, 'recarregar leva ao AuthGate')
  })

  it('sem rede, ainda volta ao fluxo de autenticação (sem exceção)', async () => {
    const { sairDoRickos } = await transporte()
    stubFetch(true)
    let recarregou = 0
    await sairDoRickos(() => void recarregou++)
    assert.equal(recarregou, 1)
  })

  it('a seção mostra o botão e explica que integrações continuam conectadas', async () => {
    stubDoNavegador()
    const { SessionSection } = (await import(path.join(RAIZ, 'src/modules/settings/components/SessionSection.tsx'))) as { SessionSection: () => React.ReactElement }
    const { t } = (await import(path.join(RAIZ, 'src/i18n/index.ts'))) as { t: (k: string) => string }
    const html = renderToStaticMarkup(React.createElement(SessionSection))
    assert.ok(html.includes(t('settings.sessao.sair')))
    assert.ok(html.includes('<button'))
    assert.match(t('settings.sessao.descricao'), /ChatGPT/)
    assert.ok(!html.includes(t('settings.sessao.desktop')), 'aviso do desktop só no app desktop')
  })
})
