/**
 * Server → client push events, delivered over SSE (`GET /api/events`).
 * Channels: ai:chunk, ai:done, conv:update, calendar:updated, inbox:updated, jobs:updated (estado de um agente agendado mudou), notify, notifications:updated, db:replaced, flights:updated,
 * chats:updated, chats:status, chats:ai, memory:updated, memory:job, news:updated, ent:updated (Entretenimento),
 * estudos:updated (dados de Estudos mudaram), estudos:ia (execução do tutor), estudos:sync (Sincronizar),
 * estudos:v2ia (execução do Learning Engine v2, piloto; ids próprios, separados do tutor),
 * chatgpt:estado / chatgpt:run / chatgpt:delta (Sign in with ChatGPT: conexão, execuções e texto ao vivo; nunca tokens).
 * links:changed (Links V2: algum link, tag ou categoria mudou; payload vazio, o cliente recarrega),
 * links:ia (Links V2: progresso de uma classificação por IA pedida pelo usuário; só contagens).
 * decisoes:update (Central de Decisões: sessão, decisão ou resultado mudou; só tipo e id, o cliente recarrega).
 */
export type EventListener = (channel: string, payload: unknown) => void

const listeners = new Set<EventListener>()

export function subscribe(fn: EventListener): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function broadcast(channel: string, payload: unknown): void {
  for (const fn of listeners) {
    try {
      fn(channel, payload)
    } catch {
      // a broken listener must not stop the others
    }
  }
}
