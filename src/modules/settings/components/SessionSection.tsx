import React, { useState } from 'react'
import { sairDoRickos } from '../../../api/transport'
import { t } from '../../../i18n'

/**
 * Encerrar a sessão do rickOS (fim da aba Preferências). Só a sessão deste navegador/dispositivo:
 * integrações conectadas, como a conta ChatGPT, não são desconectadas.
 */
export function SessionSection(): React.ReactElement {
  const [saindo, setSaindo] = useState(false)
  const desktop = typeof window !== 'undefined' && !!(window as unknown as { desktop?: unknown }).desktop

  const sairAgora = async (): Promise<void> => {
    if (!window.confirm(t('settings.sessao.confirmar'))) return
    setSaindo(true)
    await sairDoRickos()
  }

  return (
    <div className="chart-section" style={{ maxWidth: 560, marginTop: 16 }}>
      <div className="chart-title">🔒 {t('settings.sessao.title')}</div>
      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '6px 0 12px' }}>
        {t('settings.sessao.descricao')}
        {desktop && <> {t('settings.sessao.desktop')}</>}
      </p>
      <button className="btn btn-secondary btn-sm" onClick={() => void sairAgora()} disabled={saindo} aria-busy={saindo}>
        {saindo ? t('settings.sessao.saindo') : t('settings.sessao.sair')}
      </button>
    </div>
  )
}
