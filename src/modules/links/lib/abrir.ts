import type { LinkV2 } from '../../../../shared/links/tipos'
import { hojeLocal } from '../../../../shared/links/recorrencia'

/** Acima disto, abrir em lote pede confirmação com a contagem (CA-SEC-2). */
export const LIMITE_SEM_CONFIRMAR = 10

export interface ResultadoAbertura {
  abertos: number[]
  /** Sem URL abrível (esquema recusado). */
  recusados: number[]
  /** O navegador não aceitou o pedido (ex.: bloqueio de pop-ups). */
  bloqueados: number[]
  cancelado: boolean
}

/**
 * Abre links pedindo ao navegador/sistema e registra no servidor SÓ os pedidos aceitos (abrir não prova
 * visita nem consumo). Nunca chama IA.
 */
export async function abrirLinks(links: LinkV2[], confirmar: (quantidade: number) => boolean): Promise<ResultadoAbertura> {
  const r: ResultadoAbertura = { abertos: [], recusados: [], bloqueados: [], cancelado: false }
  const alvo = links.filter((l) => {
    if (!l.abrir) r.recusados.push(l.id)
    return !!l.abrir
  })
  if (alvo.length > LIMITE_SEM_CONFIRMAR && !confirmar(alvo.length)) {
    r.cancelado = true
    return r
  }
  for (const l of alvo) {
    const ok = await window.api.app.openExternal(l.abrir!)
    ;(ok ? r.abertos : r.bloqueados).push(l.id)
  }
  // com o dia do aparelho: abrir resolve a ocorrência de hoje de um Primário recorrente
  if (r.abertos.length) await window.api.links.opened(r.abertos, hojeLocal())
  return r
}
