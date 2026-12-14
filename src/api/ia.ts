import type { IdChamadaIa, ParamsDe } from '../../shared/prompts/catalogo'
import { t } from '../i18n'

/**
 * Chamadas do catálogo de IA vistas do front (plataforma): executa pelo gateway (`window.api.ai.executar`) e devolve
 * texto ou o primeiro objeto/array JSON da resposta. `source` identifica quem chamou no registro de uso.
 * Movido de src/modules/projects/lib/ai.ts (Fase 5): o Inbox também usa, e não deve importar Projetos para isso.
 */
export async function executarJson<T, K extends IdChamadaIa = IdChamadaIa>(chamada: K, params: ParamsDe<K>, source: string): Promise<T> {
  const out = await window.api.ai.executar(chamada, params, { source })
  const text = String(out ?? '')
  const start = text.search(/[[{]/)
  if (start < 0) throw new Error(t('common.iaNaoDevolveuJson'))
  const open = text[start]
  const close = open === '{' ? '}' : ']'
  const end = text.lastIndexOf(close)
  if (end <= start) throw new Error(t('common.jsonIncompleto'))
  return JSON.parse(text.slice(start, end + 1)) as T
}

/** Texto livre (markdown) de uma chamada do catálogo de IA. */
export async function executarTexto<K extends IdChamadaIa>(chamada: K, params: ParamsDe<K>, source: string): Promise<string> {
  const out = await window.api.ai.executar(chamada, params, { source })
  return String(out ?? '').trim()
}
