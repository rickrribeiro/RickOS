import React, { useEffect, useState } from 'react'
import { t, getLocale } from '../../../i18n'
import type { BackupEstado, BackupTentativa } from '../../../../shared/backup'

function quando(iso?: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return isNaN(d.getTime()) ? iso : d.toLocaleString(getLocale(), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Estado do backup criptografado (server/backup/): último sucesso, última tentativa e execução manual. */
export function BackupSection(): React.ReactElement {
  const [estado, setEstado] = useState<BackupEstado | null>(null)
  const [rodando, setRodando] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const carregar = (): void => {
    window.api.backup.estado().then(setEstado, (e: Error) => setErro(e.message))
  }
  useEffect(carregar, [])

  async function executar(): Promise<void> {
    setRodando(true)
    setErro(null)
    try {
      const r: BackupTentativa = await window.api.backup.executar()
      if (!r.ok) setErro(r.erro ?? '')
    } catch (e) {
      setErro((e as Error).message)
    } finally {
      setRodando(false)
      carregar()
    }
  }

  const falhou = estado?.ultimaTentativa && !estado.ultimaTentativa.ok
  return (
    <div className="chart-section" style={{ maxWidth: 560, marginTop: 16 }}>
      <div className="chart-title">{t('settings.backupTitulo')}</div>
      {!estado ? null : !estado.configurado ? (
        <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '6px 0 0' }}>{t('settings.backupNaoConfigurado')}</p>
      ) : (
        <>
          <div className="list-stack" style={{ marginTop: 8 }}>
            <div className="list-row">
              <span className="list-row-title">{t('settings.backupUltimoSucesso')}</span>
              <span className="project-chip">{quando(estado.ultimoSucesso?.quando)}</span>
            </div>
            <div className="list-row">
              <span className="list-row-title">{t('settings.backupUltimaTentativa')}</span>
              <span className="project-chip" style={falhou ? { color: 'var(--danger, var(--accent))' } : undefined}>
                {quando(estado.ultimaTentativa?.quando)} · {estado.ultimaTentativa ? (estado.ultimaTentativa.ok ? t('settings.backupOk') : t('settings.backupFalhou')) : '—'}
              </span>
            </div>
            <div className="list-row">
              <span className="list-row-title">{t('settings.backupAgendamento')}</span>
              <span className="project-chip">{estado.ativo && estado.intervaloHoras ? t('settings.backupACadaHoras', { count: estado.intervaloHoras }) : t('settings.backupSoManual')}</span>
            </div>
          </div>
          {falhou && <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '8px 0 0' }}>{estado.ultimaTentativa?.erro}</p>}
          <button className="btn btn-secondary btn-sm" style={{ marginTop: 10 }} disabled={rodando} onClick={executar}>
            {rodando ? t('settings.backupExecutando') : t('settings.backupExecutarAgora')}
          </button>
        </>
      )}
      {erro && <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: '8px 0 0' }}>{erro}</p>}
    </div>
  )
}
