import React, { useEffect, useState } from 'react'
import type { PainelV2, RunV2View } from '../../../../shared/estudosV2'
import { t } from '../../../i18n'

/** Execução em andamento e seu status (Formação, Currículo e Unidade). Saiu de FormacaoV2.tsx sem mudança. */
export function rodando(painel: PainelV2 | null, operation: RunV2View['operation']): RunV2View | null {
  return painel?.runs.find((r) => r.operation === operation && r.status === 'running') ?? null
}

/** Tempo desde o início da execução, atualizado a cada segundo (mostra que a geração está viva). */
function Decorrido({ desde }: { desde: string }): React.ReactElement {
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setAgora(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const s = Math.max(0, Math.floor((agora - Date.parse(desde)) / 1000))
  const tempo = s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${String(s % 60).padStart(2, '0')}s`
  return <span className="mp-dica">({t('mp.decorrido', { tempo })})</span>
}

export function StatusRun({ run, onCancelar, onTentar, nota }: { run: RunV2View | null | undefined; onCancelar?: () => void; onTentar?: () => void; nota?: string }): React.ReactElement | null {
  if (!run) return null
  if (run.status === 'running')
    return (
      <div className="mp-status mp-status-rodando">
        <span className="mp-spin" aria-hidden /> {t('mp.gerando')} <Decorrido desde={run.startedAt} />
        {onCancelar && (
          <button className="btn btn-secondary btn-sm" onClick={onCancelar}>
            {t('mp.cancelarGeracao')}
          </button>
        )}
        <span className="mp-dica mp-status-nota">{nota ?? t('mp.segundoPlano')}</span>
      </div>
    )
  if (run.status === 'ok' || run.status === 'canceled') return null
  return (
    <div className="mp-status mp-status-erro">
      {run.status === 'descartada' ? t('mp.descartada') : t('mp.falhou', { erro: run.error ?? run.status })}
      {onTentar && (
        <button className="btn btn-secondary btn-sm" onClick={onTentar}>
          {t('mp.tentarDeNovo')}
        </button>
      )}
    </div>
  )
}
