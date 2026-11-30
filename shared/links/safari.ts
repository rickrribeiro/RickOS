/**
 * Links V2 — captura de abas do Safari (LK-308, ADR-L10). Tipos, validação de argumentos e o PLANO DE FECHAMENTO,
 * puros e testáveis. A execução (JXA) fica no processo principal do Electron (electron/main/safari.ts) e só é
 * acessível pelo app desktop — nunca por RPC, PWA ou cliente remoto.
 *
 * Regras de fechamento (docs/links/safari-capture.md):
 * - só abas cujo salvamento foi confirmado (gravado no arquivo) e cujo fechamento foi autorizado nesta captura;
 * - identidade = janela (id) + URL + título no momento do fechamento; a posição NUNCA basta sozinha;
 * - se a aba mudou de URL/título, sumiu, a janela fechou, ou há mais abas iguais do que as pedidas → fica aberta;
 * - nunca esvazia uma janela (a última aba restante fica aberta: fechar todas fecharia a janela);
 * - fecha da maior posição para a menor, e o script revalida URL e título de cada aba imediatamente antes.
 */

export interface JanelaSafari {
  /** id da janela no Safari (estável enquanto a janela existir). */
  id: number
  /** Ordem atual (0 = a da frente). */
  ordem: number
  /** Quantidade de abas visíveis (do grupo de abas atual). */
  abas: number
}

export interface AbaSafari {
  janelaId: number
  posicao: number
  url: string
  titulo: string
}

export type ErroSafari = 'safari_fechado' | 'permissao' | 'timeout' | 'indisponivel' | 'janela_inexistente' | 'falha'

export type ResultadoSafari<T> = { ok: true; dados: T } | { ok: false; erro: ErroSafari }

/** Pedido de fechamento de uma aba salva. */
export interface PedidoFechar {
  janelaId: number
  url: string
  titulo: string
}

export type MotivoMantida = 'janela_fechada' | 'mudou_ou_fechada' | 'duplicada_ambigua' | 'ultima_aba_da_janela' | 'mudou_antes_de_fechar' | 'falha'

export interface PlanoFechamento {
  /** Por janela: abas a fechar (posição + URL/título esperados), em ordem decrescente de posição. */
  fechar: Array<{ janelaId: number; posicao: number; url: string; titulo: string }>
  manter: Array<{ pedido: PedidoFechar; motivo: MotivoMantida }>
}

export const LIMITES_SAFARI = { janelas: 50, abasPorLeitura: 2000, pedidos: 2000, url: 8192, titulo: 1000 } as const

const chave = (url: string, titulo: string): string => `${url}\u0000${titulo}`

/**
 * Plano a partir do estado ATUAL das janelas (lido logo antes de fechar) e dos pedidos (abas salvas e autorizadas).
 */
export function planejarFechamento(estado: Map<number, AbaSafari[]>, pedidos: PedidoFechar[]): PlanoFechamento {
  const plano: PlanoFechamento = { fechar: [], manter: [] }
  const porJanela = new Map<number, PedidoFechar[]>()
  for (const p of pedidos) porJanela.set(p.janelaId, [...(porJanela.get(p.janelaId) ?? []), p])

  for (const [janelaId, lista] of porJanela) {
    const abas = estado.get(janelaId)
    if (!abas) {
      for (const p of lista) plano.manter.push({ pedido: p, motivo: 'janela_fechada' })
      continue
    }
    const pedidosPorChave = new Map<string, PedidoFechar[]>()
    for (const p of lista) pedidosPorChave.set(chave(p.url, p.titulo), [...(pedidosPorChave.get(chave(p.url, p.titulo)) ?? []), p])
    const fecharAqui: AbaSafari[] = []
    for (const [k, ps] of pedidosPorChave) {
      const iguais = abas.filter((a) => chave(a.url, a.titulo) === k)
      if (iguais.length === 0) {
        for (const p of ps) plano.manter.push({ pedido: p, motivo: 'mudou_ou_fechada' })
      } else if (iguais.length > ps.length) {
        // há mais abas iguais do que as salvas: não dá para saber qual é qual
        for (const p of ps) plano.manter.push({ pedido: p, motivo: 'duplicada_ambigua' })
      } else {
        fecharAqui.push(...iguais)
        // pedidos a mais que as abas atuais: essas já foram fechadas por fora
        for (const p of ps.slice(iguais.length)) plano.manter.push({ pedido: p, motivo: 'mudou_ou_fechada' })
      }
    }
    fecharAqui.sort((a, b) => b.posicao - a.posicao)
    // nunca esvaziar a janela: a última aba fica aberta
    if (fecharAqui.length >= abas.length && fecharAqui.length > 0) {
      const poupada = fecharAqui.pop()!
      plano.manter.push({ pedido: { janelaId, url: poupada.url, titulo: poupada.titulo }, motivo: 'ultima_aba_da_janela' })
    }
    plano.fechar.push(...fecharAqui.map((a) => ({ janelaId, posicao: a.posicao, url: a.url, titulo: a.titulo })))
  }
  return plano
}

// ── validação de argumentos vindos do renderer (o processo principal confia só nisto) ──

export function validarIdsJanelas(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > LIMITES_SAFARI.janelas) return null
  if (!v.every((x) => Number.isSafeInteger(x) && x > 0)) return null
  return [...new Set(v as number[])]
}

export function validarPedidos(v: unknown): PedidoFechar[] | null {
  if (!Array.isArray(v) || v.length === 0 || v.length > LIMITES_SAFARI.pedidos) return null
  const out: PedidoFechar[] = []
  for (const p of v) {
    if (!p || typeof p !== 'object') return null
    const { janelaId, url, titulo } = p as PedidoFechar
    if (!Number.isSafeInteger(janelaId) || janelaId <= 0) return null
    if (typeof url !== 'string' || !url || url.length > LIMITES_SAFARI.url) return null
    if (typeof titulo !== 'string' || titulo.length > LIMITES_SAFARI.titulo) return null
    out.push({ janelaId, url, titulo })
  }
  return out
}
