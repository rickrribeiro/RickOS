import React from 'react'
import { t } from '../../../i18n'

/** Entretenimento (módulo Pessoal): séries, animes, filmes, mangás e livros. Ver docs/entretenimento.md. */
export function EntretenimentoPage(): React.ReactElement {
  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{t('nav.page.entretenimento')}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{t('ent.subtitulo')}</p>
        </div>
      </div>
    </div>
  )
}
