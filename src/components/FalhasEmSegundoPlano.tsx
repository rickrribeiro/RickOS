import React from 'react'
import { t } from '../i18n'
import { useFalhasEmSegundoPlano } from '../utils/segundoPlano'

/** Avisos curtos de operações em segundo plano que falharam (src/utils/segundoPlano.ts). Some sozinho. */
export function FalhasEmSegundoPlano(): React.ReactElement | null {
  const falhas = useFalhasEmSegundoPlano((s) => s.falhas)
  const dispensar = useFalhasEmSegundoPlano((s) => s.dispensar)
  if (!falhas.length) return null
  return (
    <div className="falhas-segundo-plano" role="status" aria-live="polite">
      {falhas.map((f) => (
        <div key={f.id} className="falha-segundo-plano">
          <span>
            {t('common.falhaEmSegundoPlano')} {f.mensagem}
            {f.vezes > 1 ? ` (×${f.vezes})` : ''}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={() => dispensar(f.id)} aria-label={t('common.close')}>
            ✕
          </button>
        </div>
      ))}
    </div>
  )
}
