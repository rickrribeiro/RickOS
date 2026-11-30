/**
 * "Buscar título" (LK-306): só por ação do usuário, nunca grava nada (o usuário decide aplicar). Sem IA.
 * Links internos/privados nunca são buscados pelo servidor.
 */
import { tt } from '../i18n'
import { buscarMetadados, ErroBusca, type MotivoBusca } from './fetchSeguro'
import { obterVarios } from './repo'

export type ResultadoTitulo =
  | { ok: true; id?: number; titulo: string | null; site: string | null; urlFinal: string; atualizadoEm?: string }
  | { ok: false; id?: number; motivo: MotivoBusca; atualizadoEm?: string }

async function buscar(url: string): Promise<Omit<Extract<ResultadoTitulo, { ok: true }>, 'id'> | Extract<ResultadoTitulo, { ok: false }>> {
  try {
    const m = await buscarMetadados(url)
    return { ok: true, ...m }
  } catch (e) {
    return { ok: false, motivo: e instanceof ErroBusca ? e.motivo : 'rede' }
  }
}

export async function buscarTitulo(alvo: { id?: number; url?: string }): Promise<ResultadoTitulo> {
  if (typeof alvo?.id === 'number') {
    const [l] = await obterVarios([alvo.id])
    if (!l) throw new Error(tt('links.erro.naoEncontrado'))
    return { ...(await buscar(l.url)), id: l.id, atualizadoEm: l.updatedAt }
  }
  if (typeof alvo?.url === 'string') return buscar(alvo.url)
  throw new Error(tt('links.erro.dadosInvalidos'))
}

/** Vários de uma vez (no máx. 50; a concorrência é limitada em fetchSeguro). */
export async function buscarTitulos(ids: number[]): Promise<ResultadoTitulo[]> {
  if (!Array.isArray(ids) || ids.length > 50) throw new Error(tt('links.erro.loteGrande', { max: 50 }))
  const links = await obterVarios(ids)
  return Promise.all(links.map(async (l) => ({ ...(await buscar(l.url)), id: l.id, atualizadoEm: l.updatedAt })))
}
