/**
 * Proteção dos canais `chatgpt:*` em modo local (sem RICKOS_TOKEN). O servidor ecoa qualquer
 * Origin no CORS e, sem token, aceita qualquer chamada: sem esta checagem, um site aberto no
 * navegador poderia gastar o plano ChatGPT, ler respostas ou desconectar a conta.
 * Aceita: Origin ausente, "null" (renderer do Electron em file://), loopback (qualquer porta) ou a
 * URL pública configurada; e Host loopback ou o da URL pública (barra DNS rebinding).
 * Limite conhecido: um iframe sandbox de um site malicioso também envia Origin "null" — fechar isso
 * exige token também no modo local (recomendação para o app inteiro, fora do escopo da POC).
 */
const LOOPBACK_HOST = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i
const LOOPBACK_ORIGIN = /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i

export function origemLocalConfiavel(h: { host?: string; origin?: string }, publicUrl = ''): boolean {
  let pub: URL | null = null
  try {
    pub = publicUrl ? new URL(publicUrl) : null
  } catch {
    pub = null
  }
  const host = (h.host ?? '').trim()
  const hostOk = LOOPBACK_HOST.test(host) || (!!pub && host.toLowerCase() === pub.host.toLowerCase())
  const origin = h.origin?.trim()
  const originOk = !origin || origin === 'null' || LOOPBACK_ORIGIN.test(origin) || (!!pub && origin === pub.origin)
  return hostOk && originOk
}
