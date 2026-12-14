import React, { useEffect, useState } from 'react'
import type { RecalibracaoView, RunRow, TopicRow } from '../../../../shared/estudos'
import { renderMarkdown } from '../markdown'
import { IaDiagnostico } from './IaSettings'
import { PontoDePartidaField, pontoDoTopico, type PontoValue } from './PontoDePartida'
import { t } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

type Acao = 'manter' | 'adiar' | 'remover'

/**
 * "Ficou avançado demais?" sobre o roteiro APROVADO: pedir (1 chamada) → ver o que muda (zero) →
 * aplicar com a minha aprovação. Não duplica a árvore: entra uma parte de entrada antes do roteiro;
 * notas, aulas, progresso e marcos avançados que fazem sentido ficam.
 */
export function RecalibrarPanel({ topic, prefill, onApplied }: { topic: TopicRow; prefill?: string; onApplied: (lessonId: number | null) => void }): React.ReactElement {
  const [texto, setTexto] = useState(prefill ?? '')
  const [ponto, setPonto] = useState<PontoValue>(pontoDoTopico(topic))
  const [run, setRun] = useState<RunRow | null>(null)
  const [view, setView] = useState<RecalibracaoView | null>(null)
  const [escolhas, setEscolhas] = useState<Record<number, Acao>>({})
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(!!prefill)

  async function load(): Promise<void> {
    const [v, runs] = await Promise.all([window.api.estudos.recalibracao(topic.id), window.api.estudos.iaRuns({ topicId: topic.id, limit: 10 })])
    setView(v)
    setRun(runs.find((r) => r.operation === 'recalibrar') ?? null)
    if (v) setOpen(true)
  }
  useEffect(() => {
    emSegundoPlano(load())
    return window.api.estudos.onIa((e) => e.operation === 'recalibrar' && e.topicId === topic.id && load())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topic.id])

  async function pedir(): Promise<void> {
    setError('')
    try {
      setRun(await window.api.estudos.recalibrar(topic.id, texto, { startMode: ponto.startMode, startText: ponto.startText.trim() || null }))
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  async function aplicar(): Promise<void> {
    if (!view) return
    setBusy(true)
    setError('')
    try {
      const r = await window.api.estudos.aplicarRecalibracao(view.id, escolhas)
      onApplied(r.lessonId)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const running = run?.status === 'running'
  const failed = run && ['error', 'invalid', 'timeout'].includes(run.status) && !view

  if (!open) {
    return (
      <button className="link-btn recal-open" onClick={() => setOpen(true)}>
        {t('est.recalAbrir')}
      </button>
    )
  }

  return (
    <div className="source-form recal-panel">
      <strong>{t('est.recalTitulo')}</strong>
      {!view && (
        <>
          <p className="study-hint">{t('est.recalExplica')}</p>
          <PontoDePartidaField value={ponto} onChange={setPonto} compact />
          <div className="editor-field">
            <label>{t('est.recalTextoRotulo')}</label>
            <textarea rows={2} value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={t('est.recalTextoPlaceholder')} />
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-primary btn-sm" disabled={running} onClick={pedir}>{running ? t('est.recalGerando') : t('est.recalPedir')}</button>
            {running && run && <button className="btn btn-secondary btn-sm" onClick={() => window.api.estudos.iaCancel(run.id)}>{t('est.cancelar')}</button>}
          </div>
          {running && <p className="study-hint">{t('est.podeNavegar')}</p>}
        </>
      )}
      {failed && run && (
        <div className="study-error">
          {t(`est.run.${run.status}` as 'est.run.error', { erro: run.error ?? '' })}
          <IaDiagnostico />
        </div>
      )}
      {view && (
        <div className="recal-view">
          {view.mapaMudou && <div className="study-hint">⚠ {t('est.recalMapaMudou')}</div>}
          <div className="plan-brief">
            <div><strong>{t('est.recalDiagnostico')}</strong> {view.diagnostico}</div>
            {view.pontoDePartida.destino && <div><strong>{t('est.ppDestino')}</strong> {view.pontoDePartida.destino}</div>}
            {view.pontoDePartida.autonomiaAtual && <div><strong>{t('est.ppHoje')}</strong> {view.pontoDePartida.autonomiaAtual}</div>}
            {view.pontoDePartida.adjacentes?.length ? <div><strong>{t('est.ppAdjacentes')}</strong> {view.pontoDePartida.adjacentes.join(' · ')}</div> : null}
            {view.pontoDePartida.exigeParaAcompanhar?.length ? <div><strong>{t('est.ppExige')}</strong> {view.pontoDePartida.exigeParaAcompanhar.join(' · ')}</div> : null}
          </div>
          <div className="plan-part recal-entrada">
            <div><span className="project-chip">{t('est.recalNovo')}</span> <strong>{view.entrada.titulo}</strong> <span className="study-hint">{t('est.recalAntesDoRoteiro')}</span></div>
            {view.entrada.porque && <div className="study-hint">{view.entrada.porque}</div>}
            {view.entrada.modulos.map((m, i) => (
              <div key={i} className="plan-module">
                {i + 1}. {m.titulo} {m.minutos ? <span className="project-chip">{t('est.min', { count: m.minutos })}</span> : null}
                {m.perguntaCentral && <div className="plan-details">{m.perguntaCentral}</div>}
              </div>
            ))}
          </div>
          {view.ajustes.length > 0 && (
            <div className="plan-part">
              <strong>{t('est.recalAjustes')}</strong>
              {view.ajustes.map((a) => (
                <div key={a.id} className="import-row">
                  <span className="import-path" title={a.titulo}>{a.titulo}</span>
                  {a.protegido && <span className="project-chip" title={t('est.recalProtegidoDica')}>🔒</span>}
                  <select value={escolhas[a.id] ?? a.acao} onChange={(e) => setEscolhas({ ...escolhas, [a.id]: e.target.value as Acao })}>
                    <option value="manter">{t('est.recal.manter')}</option>
                    <option value="adiar">{t('est.recal.adiar')}</option>
                    <option value="remover" disabled={a.protegido}>{t('est.recal.remover')}</option>
                  </select>
                  <div className="study-hint" style={{ width: '100%' }}>{a.motivo}</div>
                </div>
              ))}
            </div>
          )}
          <div className="study-hint">{t('est.recalIntactos', { count: view.intactos })}</div>
          <details open>
            <summary><strong>{t('est.recalNovaAbertura')}</strong></summary>
            <div className="md-preview-pane plan-lesson-body">{renderMarkdown(view.aberturaMd)}</div>
          </details>
          <p className="study-hint">{t('est.recalGarantia')}</p>
          <div className="modal-actions">
            <button className="btn btn-secondary btn-sm" onClick={() => window.api.estudos.descartarRecalibracao(view.id).then(() => { setView(null); setEscolhas({}) })}>{t('est.recalDescartar')}</button>
            <button className="btn btn-primary btn-sm" disabled={busy} onClick={aplicar}>{t('est.recalAplicar')}</button>
          </div>
        </div>
      )}
      {error && <div className="study-error">{error}</div>}
    </div>
  )
}
