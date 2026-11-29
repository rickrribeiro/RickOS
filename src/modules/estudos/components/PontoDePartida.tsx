import React from 'react'
import { START_MODES, type StartMode } from '../../../../shared/estudos'
import { t } from '../../../i18n'

export interface PontoValue {
  startMode: StartMode | null
  startText: string
}

/**
 * "O que você já consegue fazer sozinho nesse assunto?" — curto e opcional, sem IA. Separa o ponto de
 * partida (o que faço HOJE na habilidade) do objetivo (destino) e da experiência vizinha. Se eu já
 * descrevi meu nível no pedido, posso deixar em branco.
 */
export function PontoDePartidaField({ value, onChange, compact }: { value: PontoValue; onChange: (v: PontoValue) => void; compact?: boolean }): React.ReactElement {
  return (
    <div className="editor-field ponto-field">
      <label>{t('est.pontoRotulo')}</label>
      <div className="ponto-chips" role="radiogroup">
        {START_MODES.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={value.startMode === m}
            className={`btn btn-sm ${value.startMode === m ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onChange({ ...value, startMode: value.startMode === m ? null : m })}
          >
            {t(`est.ponto.${m}`)}
          </button>
        ))}
      </div>
      <input value={value.startText} onChange={(e) => onChange({ ...value, startText: e.target.value })} placeholder={t('est.pontoPlaceholder')} maxLength={500} />
      {!compact && <span className="study-hint">{t('est.pontoDica')}</span>}
    </div>
  )
}

export const pontoDoTopico = (t: { startMode?: StartMode | null; startText?: string | null } | null | undefined): PontoValue => ({ startMode: t?.startMode ?? null, startText: t?.startText ?? '' })
export const pontoIgual = (a: PontoValue, b: PontoValue): boolean => a.startMode === b.startMode && a.startText.trim() === b.startText.trim()
