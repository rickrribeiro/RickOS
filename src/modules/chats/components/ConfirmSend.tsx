import React, { useEffect } from 'react'
import type { ChatSummary } from '../../../../shared/chats'
import { networkInfo } from '../../../../shared/chats'
import { t as tr } from '../../../i18n'

/** Confirmação antes de enviar uma mensagem (usada pelo painel de IA e pelo lote). Saiu de ChatView.tsx sem mudança. */
export function ConfirmSend({ chat, text, onCancel, onConfirm, busy }: { chat: ChatSummary; text: string; onCancel: () => void; onConfirm: () => void; busy?: boolean }): React.ReactElement {
  useEffect(() => {
    const k = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [onCancel])
  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480, width: '100%' }}>
        <h2>{tr('chats.enviarMensagem')}</h2>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
          {tr('chats.para')} <b>{chat.contactName || chat.title}</b> {tr('chats.no2', { icon: networkInfo(chat.network).icon, label: networkInfo(chat.network).label })}
        </p>
        <div className="chats-bubble" style={{ maxWidth: '100%', margin: '8px 0' }}>{text}</div>
        <div className="modal-actions">
          <button className="btn btn-secondary btn-sm" onClick={onCancel}>{tr('chats.cancelar')}</button>
          <button className="btn btn-primary btn-sm" onClick={onConfirm} disabled={busy} autoFocus>{busy ? tr('chats.enviando') : tr('chats.confirmarEnvio')}</button>
        </div>
      </div>
    </div>
  )
}
