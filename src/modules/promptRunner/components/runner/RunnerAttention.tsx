import React, { useEffect } from 'react'
import { useConvStore, useRunnerAttention } from '../../store/convStore'
import { t } from '../../../../i18n'

/**
 * Mantém a lista de conversas do Prompt Runner atualizada no app inteiro (SSE), para
 * marcar respostas não lidas mesmo com você em outra página.
 */
export function RunnerWatcher(): null {
  useRunnerFavicon()
  useEffect(() => {
    const st = useConvStore.getState()
    st.listen()
    st.refresh().catch(() => {
      // servidor fora / sem token: a página tenta de novo ao abrir
    })
  }, [])
  return null
}

/** Contador no menu: pedidos esperando você (🤚) ou respostas não lidas. */
export function RunnerNavBadge({ compact = false }: { compact?: boolean }): React.ReactElement | null {
  const { unseen, pending } = useRunnerAttention()
  if (!unseen && !pending) return null
  const title = [pending ? t('ai.attention.pending', { n: pending }) : '', unseen ? t('ai.attention.unseen', { n: unseen }) : ''].filter(Boolean).join(' · ')
  if (compact) return <span className={`runner-nav-dot ${pending ? 'attn' : ''}`} title={title} />
  return (
    <span className={`runner-nav-badge ${pending ? 'attn' : ''}`} title={title}>
      {pending ? `🤚 ${pending}` : unseen}
    </span>
  )
}

type FaviconState = 'idle' | 'running' | 'unseen' | 'pending'

/**
 * Favicon da aba (e selo do Dock no app desktop) conforme as execuções em paralelo, com esta prioridade:
 * pergunta esperando você (amarelo) > resposta pronta e não lida (azul) > rodando (laranja girando) > ícone normal.
 */
function useRunnerFavicon(): void {
  const { unseen, pending } = useRunnerAttention()
  const running = useConvStore((s) => s.conversations.some((c) => c.running))
  const state: FaviconState = pending ? 'pending' : unseen ? 'unseen' : running ? 'running' : 'idle'

  // app desktop: não há aba, então o equivalente vai no selo do Dock
  const badge = pending ? `🤚${pending > 1 ? pending : ''}` : unseen ? String(unseen) : running ? '⋯' : ''
  useEffect(() => {
    window.desktop?.setBadge?.(badge)
  }, [badge])

  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) return
    const original = link.dataset.original ?? link.href
    link.dataset.original = original
    if (state === 'idle') {
      link.href = original
      return
    }
    if (state !== 'running') {
      link.href = faviconUrl(state, 0)
      return () => { link.href = original }
    }
    // SVG animado não anima como favicon no Chrome: troca quadros (em aba de fundo o navegador desacelera, tudo bem)
    let frame = 0
    link.href = faviconUrl('running', 0)
    const timer = window.setInterval(() => {
      frame = (frame + 1) % SPIN_FRAMES
      link.href = faviconUrl('running', frame)
    }, 120)
    return () => {
      window.clearInterval(timer)
      link.href = original
    }
  }, [state])
}

const SPIN_FRAMES = 12
const RING = '<rect width="512" height="512" fill="#18181b"/><circle cx="256" cy="256" r="168" fill="none" stroke="#22c55e" stroke-width="36"/>'
const DIAMOND = '<path d="M256 128 L292 256 L256 384 L220 256 Z" fill="#22c55e"/><circle cx="256" cy="256" r="22" fill="#18181b"/>'

function faviconUrl(state: Exclude<FaviconState, 'idle'>, frame: number): string {
  let body: string
  if (state === 'running') {
    // arco laranja girando em volta do ponteiro
    const angle = (360 / SPIN_FRAMES) * frame
    body =
      '<rect width="512" height="512" fill="#18181b"/>' +
      '<circle cx="256" cy="256" r="168" fill="none" stroke="#3f3f46" stroke-width="36"/>' +
      `<g transform="rotate(${angle} 256 256)">` +
      '<circle cx="256" cy="256" r="168" fill="none" stroke="#f97316" stroke-width="44" stroke-linecap="round" stroke-dasharray="300 756"/>' +
      '<path d="M256 128 L292 256 L256 384 L220 256 Z" fill="#f97316"/></g>' +
      '<circle cx="256" cy="256" r="22" fill="#18181b"/>'
  } else {
    // ícone normal + bolinha no canto: azul (pronta) ou amarela (esperando você)
    const color = state === 'pending' ? '#facc15' : '#3b82f6'
    body = RING + DIAMOND + `<circle cx="400" cy="400" r="104" fill="${color}" stroke="#18181b" stroke-width="28"/>`
  }
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${body}</svg>`)
}
