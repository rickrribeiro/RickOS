import { podeAbrir } from '../../../shared/links/url'

/**
 * Abre uma URL fora do app: navegador do sistema no desktop, nova aba na web. Só esquema explícito
 * http/https/mailto (o processo principal do Electron aplica a mesma regra); `javascript:`, `data:` etc. nunca.
 * Devolve `false` quando o pedido não pôde ser feito de forma detectável (URL recusada, pop-up bloqueado).
 */
export function openExternal(url: string): boolean {
  if (!podeAbrir(url, ['mailto'])) return false
  if (window.desktop) {
    window.desktop.openExternal(url)
    return true
  }
  if (/^mailto:/i.test(url)) {
    window.location.href = url
    return true
  }
  // 'noopener' faria window.open devolver sempre null (bloqueio indetectável): abre em branco, corta o
  // opener antes de navegar e então carrega a URL.
  const w = window.open('about:blank', '_blank')
  if (!w) return false
  try {
    w.opener = null
    w.location.replace(url)
    return true
  } catch {
    w.close()
    return false
  }
}
