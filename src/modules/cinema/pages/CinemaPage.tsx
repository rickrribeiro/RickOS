import React from 'react'
import { t } from '../../../i18n'

/** Cinema (módulo Pessoal): página vazia por enquanto. */
export function CinemaPage(): React.ReactElement {
  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{t('nav.page.cinema')}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{t('misc.cinemaEmBreve')}</p>
        </div>
      </div>
    </div>
  )
}
