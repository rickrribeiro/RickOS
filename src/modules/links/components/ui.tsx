import React, { useEffect, useState } from 'react'
import { t } from '../../../i18n'

/** Componentes pequenos do módulo (ADR-L11: dentro do módulo, mesmos padrões do Entretenimento). */

export function useEsc(onClose: () => void): void {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onClose])
}

export function Modal({ titulo, onClose, children, largo }: { titulo: string; onClose: () => void; children: React.ReactNode; largo?: boolean }): React.ReactElement {
  useEsc(onClose)
  return (
    <div className="modal-overlay lk-modal-fundo" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal lk-modal ${largo ? 'largo' : ''}`} role="dialog" aria-modal="true" aria-label={titulo}>
        <h2>{titulo}</h2>
        {children}
      </div>
    </div>
  )
}

/** Confirmação: diz exatamente o que acontece. `perigo=false` → botão principal comum. */
export function Confirmar({
  titulo,
  texto,
  detalhe,
  acao,
  onConfirm,
  onClose,
  perigo = true
}: {
  titulo: string
  texto: string
  detalhe?: React.ReactNode
  acao: string
  onConfirm: () => Promise<void> | void
  onClose: () => void
  perigo?: boolean
}): React.ReactElement {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState<string | null>(null)
  return (
    <Modal titulo={titulo} onClose={onClose}>
      <p className="lk-confirma">{texto}</p>
      {detalhe}
      {erro && (
        <p className="lk-erro" role="alert">
          {erro}
        </p>
      )}
      <div className="modal-actions">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {t('links.acao.cancelar')}
        </button>
        <button
          type="button"
          className={`btn ${perigo ? 'btn-danger' : 'btn-primary'}`}
          disabled={ocupado}
          onClick={async () => {
            setOcupado(true)
            try {
              await onConfirm()
              onClose()
            } catch (e) {
              setErro(e instanceof Error ? e.message : t('links.erro.generico'))
              setOcupado(false)
            }
          }}
        >
          {acao}
        </button>
      </div>
    </Modal>
  )
}

/** Avatar com a inicial do domínio e cor derivada dele: nenhuma requisição de rede (ADR-L13). */
export function Avatar({ dominio, titulo }: { dominio: string | null; titulo: string }): React.ReactElement {
  const base = (dominio || titulo || '?').replace(/^www\./, '')
  let h = 0
  for (const c of base) h = (h * 31 + c.charCodeAt(0)) % 360
  return (
    <span className="lk-avatar" aria-hidden="true" style={{ background: `hsl(${h} 55% 45%)` }}>
      {base.charAt(0).toUpperCase()}
    </span>
  )
}

/** Mensagem de erro de uma ação (exceção do servidor já vem traduzida). */
export const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('links.erro.generico'))
