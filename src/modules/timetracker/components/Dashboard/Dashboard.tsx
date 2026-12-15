import React, { useEffect, useState } from 'react'
import type { DailyStats, TagStats } from '../../../../../shared/timetracker'
import { localDateStr, localDayStartISO, localDayEndISO } from '@/utils/dates'
import { t as tr, getLocale } from '../../../../i18n'
import { emSegundoPlano } from '../../../../utils/segundoPlano'

type Period = 'day' | 'week' | 'month'

function getRange(period: Period, baseDate: Date): { start: string; end: string; label: string } {
  const d = new Date(baseDate)

  if (period === 'day') {
    const dayStr = localDateStr(d)
    const label = d.toLocaleDateString(getLocale(), { day: 'numeric', month: 'long', year: 'numeric' })
    return { start: localDayStartISO(dayStr), end: localDayEndISO(dayStr), label }
  }

  if (period === 'week') {
    const day = d.getDay()
    const monday = new Date(d)
    monday.setDate(d.getDate() - day + (day === 0 ? -6 : 1))
    monday.setHours(0, 0, 0, 0)
    const sunday = new Date(monday)
    sunday.setDate(monday.getDate() + 6)
    sunday.setHours(23, 59, 59, 999)
    const label = tr('timetracker.weekOf', { start: monday.toLocaleDateString(getLocale(), { day: 'numeric', month: 'short' }), end: sunday.toLocaleDateString(getLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })
    return { start: monday.toISOString(), end: sunday.toISOString(), label }
  }

  // month
  const first = new Date(d.getFullYear(), d.getMonth(), 1)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0, 23, 59, 59, 999)
  const label = d.toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })
  return { start: first.toISOString(), end: last.toISOString(), label }
}

function formatHours(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return `${h}h ${m}m`
}

function formatHoursShort(minutes: number): string {
  return (minutes / 60).toFixed(1)
}

export function Dashboard(): React.ReactElement {
  const [period, setPeriod] = useState<Period>('week')
  const [baseDate, setBaseDate] = useState(new Date())
  const [dailyStats, setDailyStats] = useState<DailyStats[]>([])
  const [tagStats, setTagStats] = useState<TagStats[]>([])
  const [loading, setLoading] = useState(false)

  const range = getRange(period, baseDate)

  useEffect(() => {
    setLoading(true)
    emSegundoPlano(Promise.all([
      window.api.stats.daily(range.start, range.end),
      window.api.stats.byTag(range.start, range.end)
    ]).then(([daily, tags]) => {
      setDailyStats(daily)
      setTagStats(tags)
      setLoading(false)
    }))
  }, [period, baseDate])

  const handlePrev = () => {
    const next = new Date(baseDate)
    if (period === 'day') next.setDate(next.getDate() - 1)
    else if (period === 'week') next.setDate(next.getDate() - 7)
    else next.setMonth(next.getMonth() - 1)
    setBaseDate(next)
  }

  const handleNext = () => {
    const next = new Date(baseDate)
    if (period === 'day') next.setDate(next.getDate() + 1)
    else if (period === 'week') next.setDate(next.getDate() + 7)
    else next.setMonth(next.getMonth() + 1)
    if (next <= new Date()) setBaseDate(next)
  }

  const isAtPresent = (() => {
    const now = new Date()
    if (period === 'day') return localDateStr(baseDate) === localDateStr(now)
    if (period === 'week') return getRange('week', now).start === range.start
    return baseDate.getFullYear() === now.getFullYear() && baseDate.getMonth() === now.getMonth()
  })()

  const totalMinutes = dailyStats.reduce((a, b) => a + b.totalMinutes, 0)
  // total = trabalho ativo + IA rodando; as faixas de produtividade (e o banco de horas) contam só o trabalho ativo
  const aiMinutes = dailyStats.reduce((a, b) => a + (b.autonomousAIMinutes || 0), 0)
  const activeMinutes = totalMinutes - aiMinutes
  const productiveMinutes = dailyStats.reduce((a, b) => a + b.productiveMinutes, 0)
  const productiveErosMinutes = dailyStats.reduce((a, b) => a + (b.productiveErosMinutes || 0), 0)
  const semiProductiveMinutes = dailyStats.reduce((a, b) => a + (b.semiProductiveMinutes || 0), 0)
  const prodPlusSemiMinutes = productiveMinutes + semiProductiveMinutes + productiveErosMinutes
  const productivePercent =
    totalMinutes > 0 ? Math.round((productiveMinutes / totalMinutes) * 100) : 0
  const prodPlusSemiPercent =
    totalMinutes > 0 ? Math.round((prodPlusSemiMinutes / totalMinutes) * 100) : 0

  const activeDays = dailyStats.filter((d) => d.totalMinutes > 0).length

  // Banco de horas: mesmo cálculo do calendário — horas produtivas menos 8h por dia útil marcado.
  const workDays = dailyStats.filter((d) => d.isWorkDay === 1).length
  const bankMinutes = productiveMinutes - workDays * 8 * 60
  const semiBankMinutes = prodPlusSemiMinutes - workDays * 8 * 60

  const maxDayMinutes = Math.max(...dailyStats.map((d) => d.totalMinutes), 1)
  const maxTagMinutes = Math.max(...tagStats.map((t) => t.totalMinutes), 1)

  return (
    <div className="dashboard-page">
      <div className="dashboard-header">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <h2 className="dashboard-title">
            {tr('timetracker.statistics')}{' '}
            <span style={{ fontSize: 14, fontWeight: 400, color: 'var(--text-muted)' }}>
              {tr('timetracker.activeDays', { activeDays })} {activeDays === 1 ? tr('timetracker.day') : tr('timetracker.days')})
            </span>
          </h2>
          <div className="period-navigation">
            <button className="date-nav-btn" onClick={handlePrev}>‹</button>
            <span className="current-range">{range.label}</span>
            <button className="date-nav-btn" onClick={handleNext} disabled={isAtPresent} style={{ opacity: isAtPresent ? 0.3 : 1 }}>›</button>
          </div>
        </div>
        <div className="period-selector">
          {(['day', 'week', 'month'] as Period[]).map((p) => (
            <button
              key={p}
              className={`period-btn ${period === p ? 'active' : ''}`}
              onClick={() => { setPeriod(p); setBaseDate(new Date()) }}
            >
              {tr(`timetracker.period.${p}`)}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div style={{ color: 'var(--text-muted)', textAlign: 'center', padding: 40 }}>
          {tr('timetracker.loading')}
        </div>
      ) : (
        <>
          <div className="stats-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
            
            <div className="stat-card">
              <div className="stat-card-label">{tr('timetracker.workPersonalProjectsStudy')}</div>
              <div className="stat-card-value">{formatHoursShort(totalMinutes)}<span style={{ fontSize: 18, color: 'var(--text-muted)' }}>{tr('timetracker.h2')}</span></div>
              <div className="stat-card-sub">{formatHours(totalMinutes)}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">{tr('timetracker.trabalhoAtivo')}</div>
              <div className="stat-card-value">{formatHoursShort(activeMinutes)}<span style={{ fontSize: 18, color: 'var(--text-muted)' }}>{tr('timetracker.h2')}</span></div>
              <div className="stat-card-sub">🤖 {tr('timetracker.iaRodandoHoras', { horas: formatHours(aiMinutes) })}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">{tr('timetracker.work')}</div>
              <div className="stat-card-value">{formatHoursShort(productiveMinutes)}<span style={{ fontSize: 18, color: 'var(--text-muted)' }}>{tr('timetracker.h2')}</span></div>
              <div className="stat-card-sub">{productivePercent}{tr('timetracker.ofTrackedTime')}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">{tr('timetracker.prodSemi')}</div>
              <div className="stat-card-value">{formatHoursShort(prodPlusSemiMinutes)}<span style={{ fontSize: 18, color: 'var(--text-muted)' }}>{tr('timetracker.h2')}</span></div>
              <div className="stat-card-sub">{prodPlusSemiPercent}{tr('timetracker.ofTrackedTime')}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">{tr('timetracker.activeDays2')}</div>
              <div className="stat-card-value">{activeDays}</div>
              <div className="stat-card-sub">{dailyStats.length} {tr('timetracker.daysInPeriod')}</div>
            </div>
            <div className="stat-card">
              <div className="stat-card-label">{tr('timetracker.bancoDeHoras')}</div>
              <div className="stat-card-value" style={{ color: bankMinutes < 0 ? 'var(--danger)' : 'var(--success)' }}>
                {bankMinutes < 0 ? '−' : '+'}{formatHoursShort(Math.abs(bankMinutes))}
                <span style={{ fontSize: 18, color: 'var(--text-muted)' }}>{tr('timetracker.h2')}</span>
              </div>
              <div className="stat-card-sub">{workDays} {workDays === 1 ? tr('timetracker.diaUtil') : tr('timetracker.diasUteis')} {tr('timetracker.8h')}</div>
              <div className="stat-card-sub">{tr('timetracker.semi')} {semiBankMinutes < 0 ? '−' : '+'}{formatHoursShort(Math.abs(semiBankMinutes))}</div>

              
            </div>
          </div>

          {dailyStats.length > 0 && (
            <div className="chart-section">
              <div className="chart-title">{tr('timetracker.dailyBreakdown')}</div>
              <div style={{ position: 'relative' }}>
                <div className="bar-chart">
                  {dailyStats.map((d) => {
                    const heightPct = (d.totalMinutes / maxDayMinutes) * 100
                    const prodPct = d.totalMinutes > 0 ? (d.productiveMinutes / d.totalMinutes) * 100 : 0
                    const erosPct = d.totalMinutes > 0 ? ((d.productiveErosMinutes || 0) / d.totalMinutes) * 100 : 0
                    const semiPct = d.totalMinutes > 0 ? ((d.semiProductiveMinutes || 0) / d.totalMinutes) * 100 : 0
                    const aiPct = d.totalMinutes > 0 ? ((d.autonomousAIMinutes || 0) / d.totalMinutes) * 100 : 0
                    const dateLabel = d.date.slice(5)
                    return (
                      <div
                        key={d.date}
                        className="bar-chart-bar"
                        style={{ height: `${Math.max(2, heightPct)}%`, background: 'var(--accent)', position: 'relative' }}
                        title={tr('timetracker.prodErosSemi', { date: d.date, p1: formatHours(d.totalMinutes), p2: Math.round(prodPct), p3: Math.round(erosPct), p4: Math.round(semiPct) }) + (aiPct > 0 ? ` · 🤖 ${Math.round(aiPct)}%` : '')}
                      >
                        <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, height: `${prodPct}%`, background: '#22c55e', borderRadius: 'inherit', zIndex: 3 }} />
                        <div style={{ position: 'absolute', bottom: `${prodPct}%`, left: 0, right: 0, height: `${erosPct}%`, background: '#fb7185', zIndex: 2 }} />
                        <div style={{ position: 'absolute', bottom: `${prodPct + erosPct}%`, left: 0, right: 0, height: `${semiPct}%`, background: '#a855f7', zIndex: 1 }} />
                        <div className="bar-chart-ai" style={{ bottom: `${prodPct + erosPct + semiPct}%`, height: `${aiPct}%` }} />
                        <div className="bar-chart-label">{dateLabel}</div>
                      </div>
                    )
                  })}
                </div>
                <div style={{ marginTop: 28, display: 'flex', gap: 16, fontSize: 11, color: 'var(--text-muted)' }}>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--accent)', display: 'inline-block' }} /> {tr('timetracker.total')}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: '#22c55e', display: 'inline-block' }} /> {tr('timetracker.productive2')}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: '#a855f7', display: 'inline-block' }} /> {tr('timetracker.semiProductive2')}
                  </span>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ width: 10, height: 10, borderRadius: 2, background: 'var(--warning)', display: 'inline-block' }} /> {tr('timetracker.iaRodando')}
                  </span>
                </div>
              </div>
            </div>
          )}

          {tagStats.length > 0 && (
            <div className="chart-section">
              <div className="chart-title">{tr('timetracker.byTag')}</div>
              <div className="tag-stats-list">
                {tagStats.map((ts) => (
                  <div key={ts.tagId ?? 'null'} className="tag-stat-row">
                    <div className="tag-stat-color" style={{ background: ts.tagColor || '#6b7280' }} />
                    <span className="tag-stat-name">{ts.tagName || tr('timetracker.noTag')}</span>
                    <div className="tag-stat-bar-wrap">
                      <div
                        className="tag-stat-bar"
                        style={{ width: `${(ts.totalMinutes / maxTagMinutes) * 100}%`, background: ts.tagColor || '#6b7280' }}
                      />
                    </div>
                    <span className="tag-stat-hours">{formatHoursShort(ts.totalMinutes)}{tr('timetracker.h2')}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tagStats.length === 0 && dailyStats.length === 0 && (
            <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 60 }}>
              {tr('timetracker.noDataForThisPeriod')}
            </div>
          )}
        </>
      )}
    </div>
  )
}
