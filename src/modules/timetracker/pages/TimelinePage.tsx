import React, { useEffect, useCallback, useState } from 'react'
import { useUIStore } from '@/store/uiStore'
import { useTaskStore } from '../store/taskStore'
import { useTagStore } from '../store/tagStore'
import { Timeline } from '../components/Timeline/Timeline'
import type { CalendarEvent } from '../../calendar/publico'
import type { HabitCompletion } from '../../../../shared/habitos'
import { localDateStr, localDayStartISO, localDayEndISO } from '@/utils/dates'
import { t as tr, getLocale } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

function formatDateDisplay(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00')
  const todayStr = localDateStr()
  const yesterday = new Date()
  yesterday.setDate(yesterday.getDate() - 1)
  const yesterdayStr = localDateStr(yesterday)

  if (dateStr === todayStr) return tr('timetracker.today')
  if (dateStr === yesterdayStr) return tr('timetracker.yesterday')
  return d.toLocaleDateString(getLocale(), { weekday: 'short', month: 'short', day: 'numeric' })
}

function offsetDate(dateStr: string, days: number): string {
  const d = new Date(dateStr + 'T12:00:00')
  d.setDate(d.getDate() + days)
  return d.toISOString().split('T')[0]
}

export function TimelinePage(): React.ReactElement {
  const { selectedDate, setSelectedDate } = useUIStore()
  const { todayTasks, refreshTasks, startTask, activeTask } = useTaskStore()
  useTagStore()
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [habitMarks, setHabitMarks] = useState<HabitCompletion[]>([])

  const load = useCallback(() => {
    emSegundoPlano(refreshTasks(selectedDate))
    emSegundoPlano(window.api.habits.completionsForDate(selectedDate).then(setHabitMarks))
  }, [selectedDate])

  const loadEvents = useCallback(async () => {
    const ev = await window.api.calendar.range(localDayStartISO(selectedDate), localDayEndISO(selectedDate))
    setEvents(ev)
  }, [selectedDate])

  useEffect(() => {
    load()
  }, [load])

  // Calendar events for the day (+ live refresh when the daily Google sync lands)
  useEffect(() => {
    emSegundoPlano(loadEvents())
    return window.api.on.calendarUpdated(() => loadEvents())
  }, [loadEvents])

  // Refresh task list when active task changes (start/stop from the ActiveTask bar)
  const activeTaskId = activeTask?.id ?? null
  useEffect(() => {
    emSegundoPlano(refreshTasks(selectedDate))
  }, [activeTaskId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Quick-start: most used task titles from today + yesterday
  const recentTitles = Array.from(
    new Set(todayTasks.map((t) => t.title).filter((t) => t !== 'Idle'))
  ).slice(0, 5)

  return (
    <div className="timeline-page">
      <div className="timeline-header">
        <div className="date-nav">
          <button className="date-nav-btn" onClick={() => setSelectedDate(offsetDate(selectedDate, -1))}>
            ‹
          </button>
          <span className="date-display">{formatDateDisplay(selectedDate)}</span>
          <button className="date-nav-btn" onClick={() => setSelectedDate(offsetDate(selectedDate, 1))}>
            ›
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {recentTitles.length > 0 && (
            <div className="quick-start">
              {recentTitles.map((title) => {
                const task = todayTasks.find((t) => t.title === title)
                return (
                  <button
                    key={title}
                    className="quick-start-btn"
                    onClick={() => startTask(title, task?.tagId ?? null)}
                    title={tr('timetracker.quickStart', { title })}
                  >
                    {task?.tagColor && (
                      <span className="quick-start-dot" style={{ background: task.tagColor }} />
                    )}
                    {title}
                  </button>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <Timeline tasks={todayTasks} events={events} habitMarks={habitMarks} selectedDate={selectedDate} onRefresh={load} />
    </div>
  )
}
