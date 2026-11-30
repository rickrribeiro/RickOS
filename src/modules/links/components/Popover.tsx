import React, { useEffect, useId, useRef, useState } from 'react'

/**
 * Menu/painel flutuante simples: abre por clique ou toque, fecha com Esc, clique/toque fora ou ao escolher.
 * No celular vira uma folha presa à base da tela (CSS em responsive.css), sem rolagem horizontal.
 */
export function Popover({
  rotulo,
  conteudo,
  children,
  className,
  alinhar = 'direita',
  titulo
}: {
  /** Texto acessível do botão. */
  rotulo: string
  /** Conteúdo do botão. */
  conteudo: React.ReactNode
  children: (fechar: () => void) => React.ReactNode
  className?: string
  alinhar?: 'direita' | 'esquerda'
  titulo?: string
}): React.ReactElement {
  const [aberto, setAberto] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const id = useId()
  useEffect(() => {
    if (!aberto) return
    const fora = (e: Event): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) setAberto(false)
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setAberto(false)
      }
    }
    document.addEventListener('pointerdown', fora)
    window.addEventListener('keydown', esc, true)
    return () => {
      document.removeEventListener('pointerdown', fora)
      window.removeEventListener('keydown', esc, true)
    }
  }, [aberto])
  return (
    <div className={`lk-pop ${className ?? ''}`} ref={ref}>
      <button
        type="button"
        className="lk-pop-botao"
        aria-haspopup="menu"
        aria-expanded={aberto}
        aria-controls={id}
        aria-label={rotulo}
        title={titulo ?? rotulo}
        onClick={() => setAberto(!aberto)}
      >
        {conteudo}
      </button>
      {aberto && (
        <div className={`lk-pop-painel lk-pop-${alinhar}`} id={id} role="menu">
          {children(() => setAberto(false))}
        </div>
      )}
    </div>
  )
}

/** Item de menu (botão de largura total, alvo de toque confortável). */
export function ItemMenu({ onClick, children, perigo, desativado }: { onClick: () => void; children: React.ReactNode; perigo?: boolean; desativado?: boolean }): React.ReactElement {
  return (
    <button type="button" role="menuitem" className={`lk-pop-item ${perigo ? 'perigo' : ''}`} onClick={onClick} disabled={desativado}>
      {children}
    </button>
  )
}
