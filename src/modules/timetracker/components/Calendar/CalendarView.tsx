import React, { useEffect, useState } from 'react'
import type { DailyStats } from '../../../../../shared/timetracker'
import { localDateStr, localDayStartISO } from '@/utils/dates'
import { useHabitosDoDia } from '../../../habits/publico'
import { useContatos } from '../../../crm/publico'
import { t } from '../../../../i18n'
import { emSegundoPlano } from '../../../../utils/segundoPlano'

interface Props {
  year: number
  month: number
  selectedDate: string
  onSelectDate: (date: string) => void
  onPrevMonth: () => void
  onNextMonth: () => void
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'
]

function heatmapColor(minutes: number, maxMinutes: number): string {
  if (minutes === 0 || maxMinutes === 0) return 'var(--bg-secondary)'
  const ratio = minutes / maxMinutes
  const alpha = 0.2 + ratio * 0.8
  // Mistura com a superfície (opaca) em vez de transparente: assim o CSS consegue
  // derivar do próprio fundo uma cor de texto legível (ver .calendar-day.heat).
  return `color-mix(in srgb, var(--accent) ${Math.round(alpha * 100)}%, var(--bg-secondary))`
}

export function CalendarView({
  year,
  month,
  selectedDate,
  onSelectDate,
  onPrevMonth,
  onNextMonth
}: Props): React.ReactElement {
  const [statsMap, setStatsMap] = useState<Record<string, DailyStats>>({})
  const [maxMinutes, setMaxMinutes] = useState(0)
  const [eventDays, setEventDays] = useState<Record<string, number>>({})

  const refreshStats = () => {
    const startStr = localDayStartISO(localDateStr(new Date(year, month, 1)))
    const endStr = localDayStartISO(localDateStr(new Date(year, month + 1, 1)))
    emSegundoPlano(window.api.stats.daily(startStr, endStr).then((stats) => {
      const map: Record<string, DailyStats> = {}
      let max = 0
      for (const s of stats) {
        map[s.date] = s
        if (s.totalMinutes > max) max = s.totalMinutes
      }
      setStatsMap(map)
      setMaxMinutes(max)
    }))
    // Calendar events overlay (manual + Google) for this month
    emSegundoPlano(window.api.calendar.range(startStr, endStr).then((events) => {
      const byDay: Record<string, number> = {}
      for (const e of events) {
        const d = localDateStr(new Date(e.startTime))
        byDay[d] = (byDay[d] || 0) + 1
      }
      setEventDays(byDay)
    }))
  }

  useEffect(() => {
    refreshStats()
  }, [year, month])

  // Today's habits (always "today", independent of the month being viewed)
  const { habits, isDone, refresh: refreshHabits } = useHabitosDoDia()
  useEffect(() => {
    emSegundoPlano(refreshHabits())
  }, [])
  const activeHabits = habits.filter((h) => h.active === 1)
  const habitsTotal = activeHabits.length
  const habitsDone = activeHabits.filter((h) => isDone(h.id)).length
  const habitsAllDone = habitsTotal > 0 && habitsDone === habitsTotal
  const habitsPending = activeHabits.filter((h) => !isDone(h.id)).map((h) => h.name)

  // Aniversários dos contatos do CRM (MM-DD ou AAAA-MM-DD), por dia do mês exibido
  const { contacts, refresh: refreshContacts } = useContatos()
  useEffect(() => {
    emSegundoPlano(refreshContacts())
  }, [])
  const [bdayOpen, setBdayOpen] = useState<string | null>(null)
  useEffect(() => {
    if (!bdayOpen) return
    const close = () => setBdayOpen(null)
    document.addEventListener('click', close)
    return () => document.removeEventListener('click', close)
  }, [bdayOpen])
  const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0
  const birthdaysOn = (date: string): string[] => {
    const [y, mm, dd] = date.split('-')
    const names: string[] = []
    for (const c of contacts) {
      const m = /^(?:(\d{4})-)?(\d{2})-(\d{2})$/.exec(c.birthday?.trim() ?? '')
      if (!m) continue
      // 29/02 cai em 28/02 nos anos não bissextos
      const md = m[2] === '02' && m[3] === '29' && !isLeap(Number(y)) ? '02-28' : `${m[2]}-${m[3]}`
      if (md !== `${mm}-${dd}`) continue
      const age = m[1] ? Number(y) - Number(m[1]) : 0
      names.push(age > 0 ? `${c.name} (${age} anos)` : c.name)
    }
    return names
  }

  const toggleWorkDay = async (date: string, current: number) => {
    const next = current === 1 ? 0 : 1
    await window.api.dayConfig.update(date, next)
    setStatsMap(prev => ({
      ...prev,
      [date]: { ...(prev[date] || { date, totalMinutes: 0, productiveMinutes: 0, semiProductiveMinutes: 0, productiveErosMinutes: 0, autonomousAIMinutes: 0 }), isWorkDay: next }
    }))
  }

  const firstDay = new Date(year, month, 1)
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const startOffset = firstDay.getDay()
  const today = localDateStr()

  const cells: { date: string; day: number; otherMonth: boolean }[] = []

  // Prev month padding
  const prevMonthDays = new Date(year, month, 0).getDate()
  for (let i = startOffset - 1; i >= 0; i--) {
    cells.push({
      date: localDateStr(new Date(year, month - 1, prevMonthDays - i)),
      day: prevMonthDays - i,
      otherMonth: true
    })
  }

  // Current month
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({ date: localDateStr(new Date(year, month, d)), day: d, otherMonth: false })
  }

  // Next month padding
  const remaining = 42 - cells.length
  for (let d = 1; d <= remaining; d++) {
    cells.push({ date: localDateStr(new Date(year, month + 1, d)), day: d, otherMonth: true })
  }

  const weeks: (typeof cells)[] = []
  for (let i = 0; i < cells.length; i += 7) {
    weeks.push(cells.slice(i, i + 7))
  }

  function formatHours(minutes: number): string {
    if (!minutes) return ''
    const h = Math.floor(minutes / 60)
    const m = minutes % 60
    if (h === 0) return `${m}m`
    if (m === 0) return `${h}h`
    return `${h}h${m}m`
  }

  return (
    <div className="calendar-page">
      <div className="calendar-header">
        <button className="date-nav-btn" onClick={onPrevMonth}>‹</button>
        <h2 className="calendar-title">{MONTH_NAMES[month]} {year}</h2>
        <button className="date-nav-btn" onClick={onNextMonth}>›</button>
      </div>

      <div className="calendar-grid" style={{ gridTemplateColumns: 'repeat(8, 1fr)' }}>
        {WEEKDAYS.map((d) => (
          <div key={d} className="calendar-day-header">{d}</div>
        ))}
        <div className="calendar-day-header">{t('timetracker.bancoDeHoras')}</div>

        {weeks.map((week, weekIdx) => {
          let weekProd = 0
          let weekWorkDays = 0

          const dayCells = week.map((cell, i) => {
            const stats = cell.date ? statsMap[cell.date] : null
            const mins = stats?.totalMinutes || 0
            const isWork = stats?.isWorkDay === 1
            const bg = cell.date && !cell.otherMonth ? heatmapColor(mins, maxMinutes) : undefined

            if (stats && !cell.otherMonth) {
              weekProd += stats.productiveMinutes
              if (isWork) weekWorkDays++
            }

            return (
              <div
                key={i}
                className={[
                  'calendar-day',
                  cell.otherMonth ? 'other-month' : '',
                  cell.date === today ? 'today' : '',
                  cell.date === selectedDate ? 'selected' : '',
                  bg && mins > 0 ? 'heat' : ''
                ].join(' ')}
                style={bg ? ({ background: bg, '--day-bg': bg } as React.CSSProperties) : {}}
                onClick={() => cell.date && onSelectDate(cell.date)}
              >
                <div className="calendar-day-top">
                  <span className="cal-day-num-wrap">
                    <span className="calendar-day-num">{cell.day}</span>
                    {(() => {
                      if (cell.otherMonth) return null
                      const bdays = birthdaysOn(cell.date)
                      if (bdays.length === 0) return null
                      const open = bdayOpen === cell.date
                      return (
                        <span className="cal-bday">
                          <button
                            type="button"
                            className="cal-bday-btn"
                            aria-label={t('timetracker.aniversarios', { p0: bdays.join(', ') })}
                            onClick={(e) => {
                              e.stopPropagation()
                              setBdayOpen(open ? null : cell.date)
                            }}
                          >
                            🎂
                          </button>
                          {open && (
                            <span
                              className={`cal-bday-pop ${i >= 4 ? 'align-right' : ''}`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <strong>{t('timetracker.aniversario')}</strong>
                              {bdays.map((n) => (
                                <span key={n}>{n}</span>
                              ))}
                            </span>
                          )}
                        </span>
                      )
                    })()}
                  </span>
                  {!cell.otherMonth && eventDays[cell.date] > 0 && (
                    <span className="cal-event-badge" title={t('timetracker.eventoS', { p0: eventDays[cell.date] })}>
                      📅 {eventDays[cell.date]}
                    </span>
                  )}
                  {cell.date === today && habitsTotal > 0 && (
                    <span
                      className={`cal-habit-badge ${habitsAllDone ? 'done' : ''}`}
                      title={
                        habitsAllDone
                          ? t('timetracker.todosOsHabitosDeHoje')
                          : t('timetracker.habitosPendentes', { p0: habitsPending.join(', ') })
                      }
                    >
                      {habitsAllDone ? '✅' : '🔥'} {habitsDone}/{habitsTotal}
                    </span>
                  )}
                  {!cell.otherMonth && (
                    <input
                      type="checkbox"
                      checked={isWork}
                      onChange={(e) => {
                        e.stopPropagation()
                        emSegundoPlano(toggleWorkDay(cell.date, isWork ? 1 : 0))
                      }}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      title={t('timetracker.workDay')}
                      style={{ width: 18, height: 18, cursor: 'pointer', zIndex: 10 }}
                    />
                  )}
                </div>
                {mins > 0 && stats && (
                  <div className="calendar-day-hours">
                    <div>{t('timetracker.t')} {formatHours(mins)}</div>
                    <div>{t('timetracker.productive')} {formatHours(stats.productiveMinutes)}</div>
                    {stats.productiveErosMinutes > 0 && <div>{t('timetracker.productiveeros')} {formatHours(stats.productiveErosMinutes)}</div>}
                    <div>{t('timetracker.semiProductive')} {formatHours(stats.productiveMinutes + (stats.semiProductiveMinutes || 0) + (stats.productiveErosMinutes || 0))}</div>
                    {stats.autonomousAIMinutes > 0 && <div>{t('timetracker.iaRodandoCurto')} {formatHours(stats.autonomousAIMinutes)}</div>}
                  </div>
                )}
              </div>
            )
          })

          const balanceMins = weekProd - (weekWorkDays * 8 * 60)
          const absBalance = Math.abs(balanceMins)
          const balanceStr = formatHours(absBalance) || '0m'
          const balancePrefix = balanceMins < 0 ? '-' : '+'

          return (
            <React.Fragment key={weekIdx}>
              {dayCells}
              <div className="calendar-week-stats">
                <div className="week-stat-group">
                  <div className="week-stat-label">{t('timetracker.productive2')}</div>
                  <div className="week-stat-value">
                    {formatHours(weekProd) || t('timetracker.0m')}{t('timetracker.h', { p0: weekWorkDays * 8 })}
                  </div>
                </div>
                <div className="week-stat-group" style={{ marginTop: 8 }}>
                  <div className="week-stat-label">{t('timetracker.saldo')}</div>
                  <div className="week-stat-value" style={{ color: balanceMins < 0 ? '#ef4444' : '#10b981' }}>
                    {balancePrefix}{balanceStr}
                  </div>
                </div>
              </div>
            </React.Fragment>
          )
        })}
      </div>
    </div>
  )
}
