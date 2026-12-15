import React, { useEffect, useRef, useState } from 'react'
import { useTaskStore } from '../../store/taskStore'
import { useTagStore } from '../../store/tagStore'
import { t as tr } from '../../../../i18n'
import { emSegundoPlano } from '../../../../utils/segundoPlano'

const STATE_KEY = 'rickos:pomodoro'
const IDLE_TAG_ID = 1 // seeded default/Idle tag

type Phase = 'idle' | 'work' | 'break'

interface PomoState {
  phase: Phase
  endsAt: number // ms epoch
  title: string
  tagId: number | null
  cycles: number
}

function loadState(): PomoState {
  try {
    const v = JSON.parse(localStorage.getItem(STATE_KEY) || 'null')
    if (v && typeof v === 'object') return { phase: v.phase ?? 'idle', endsAt: v.endsAt ?? 0, title: v.title ?? '', tagId: v.tagId ?? null, cycles: v.cycles ?? 0 }
  } catch {
    // ignore
  }
  return { phase: 'idle', endsAt: 0, title: '', tagId: null, cycles: 0 }
}

function notify(title: string, body: string): void {
  try {
    if (typeof Notification === 'undefined') return
    if (Notification.permission === 'granted') new Notification(title, { body })
    else if (Notification.permission !== 'denied') emSegundoPlano(Notification.requestPermission().then((p) => p === 'granted' && new Notification(title, { body })))
  } catch {
    // ignore
  }
}

function fmt(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/**
 * Pomodoro that drives the real active task: starting a focus session creates the
 * task on the timeline (grows live); when the timer ends the task is stopped
 * (block finalized). Breaks run as a "Pausa" Idle task to keep the timeline
 * continuous. State persists so it survives navigation/reload.
 */
export function PomodoroWidget(): React.ReactElement {
  const { activeTask, startTask, stopActiveTask } = useTaskStore()
  const { tags } = useTagStore()

  const [open, setOpen] = useState(false)
  const [workMin, setWorkMin] = useState(25)
  const [breakMin, setBreakMin] = useState(5)
  const [st, setSt] = useState<PomoState>(loadState)
  const [now, setNow] = useState(Date.now())
  const advancing = useRef(false)

  // refs with the latest values so the single interval can read them without stale closures
  const stRef = useRef(st)
  stRef.current = st
  const breakMinRef = useRef(breakMin)
  breakMinRef.current = breakMin
  const activeRef = useRef(activeTask)
  activeRef.current = activeTask

  // load durations from settings
  useEffect(() => {
    emSegundoPlano(window.api.settings.get('pomodoro_work_minutes').then((v) => { const n = parseInt(v || ''); if (n > 0) setWorkMin(n) }))
    emSegundoPlano(window.api.settings.get('pomodoro_break_minutes').then((v) => { const n = parseInt(v || ''); if (n > 0) setBreakMin(n) }))
  }, [])

  // persist state
  useEffect(() => {
    localStorage.setItem(STATE_KEY, JSON.stringify(st))
  }, [st])

  async function advance(): Promise<void> {
    if (advancing.current) return
    const cur = stRef.current
    advancing.current = true
    try {
      if (cur.phase === 'work') {
        await stopActiveTask()
        notify(tr('timetracker.focoConcluido'), tr('timetracker.horaDaPausa'))
        await startTask('Pausa ☕', IDLE_TAG_ID, null)
        setSt((s) => ({ ...s, phase: 'break', endsAt: Date.now() + breakMinRef.current * 60000, cycles: s.cycles + 1 }))
      } else {
        await stopActiveTask()
        notify(tr('timetracker.pausaAcabou'), tr('timetracker.prontoParaOProximoFoco'))
        setSt((s) => ({ ...s, phase: 'idle', endsAt: 0 }))
      }
    } finally {
      advancing.current = false
    }
  }

  // single ticker: updates the display and fires expiry / manual-stop detection
  useEffect(() => {
    const id = setInterval(() => {
      const cur = stRef.current
      if (cur.phase === 'idle') return
      setNow(Date.now())
      if (advancing.current) return
      // user stopped the task by hand → cancel the session
      if (!activeRef.current) {
        setSt((s) => ({ ...s, phase: 'idle', endsAt: 0 }))
        return
      }
      if (Date.now() >= cur.endsAt) void advance()
    }, 1000)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function startWork(): Promise<void> {
    const title = st.title.trim() || 'Foco'
    await window.api.settings.set('pomodoro_work_minutes', String(workMin))
    await window.api.settings.set('pomodoro_break_minutes', String(breakMin))
    await startTask(title, st.tagId, null)
    setSt((s) => ({ ...s, phase: 'work', endsAt: Date.now() + workMin * 60000, title }))
    setOpen(true)
  }

  async function skip(): Promise<void> {
    await advance()
  }

  async function stopAll(): Promise<void> {
    setSt((s) => ({ ...s, phase: 'idle', endsAt: 0 }))
    if (activeTask) await stopActiveTask()
  }

  const remaining = st.phase === 'idle' ? 0 : st.endsAt - now
  const running = st.phase !== 'idle'

  return (
    <div className="pomodoro-widget">
      <button
        className={`btn btn-sm ${running ? 'btn-primary' : 'btn-secondary'}`}
        onClick={() => setOpen((o) => !o)}
        title={tr('timetracker.pomodoro')}
      >
        🍅 {running ? `${st.phase === 'work' ? 'Foco' : 'Pausa'} ${fmt(remaining)}` : tr('timetracker.pomodoro')}
      </button>

      {open && (
        <div className="pomodoro-panel">
          {!running ? (
            <>
              <div className="editor-field">
                <label>{tr('timetracker.focoEm')}</label>
                <input value={st.title} placeholder={tr('timetracker.oQueVaiFocar')} onChange={(e) => setSt((s) => ({ ...s, title: e.target.value }))} />
              </div>
              <div className="editor-field">
                <label>{tr('timetracker.tag')}</label>
                <select value={st.tagId ?? ''} onChange={(e) => setSt((s) => ({ ...s, tagId: e.target.value ? Number(e.target.value) : null }))}>
                  <option value="">{tr('timetracker.nenhuma')}</option>
                  {tags.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </div>
              <div className="editor-row">
                <div className="editor-field">
                  <label>{tr('timetracker.focoMin')}</label>
                  <input type="number" min={1} value={workMin} onChange={(e) => setWorkMin(Number(e.target.value) || 25)} />
                </div>
                <div className="editor-field">
                  <label>{tr('timetracker.pausaMin')}</label>
                  <input type="number" min={1} value={breakMin} onChange={(e) => setBreakMin(Number(e.target.value) || 5)} />
                </div>
              </div>
              <button className="btn btn-primary btn-sm" style={{ marginTop: 10, width: '100%' }} onClick={startWork}>{tr('timetracker.iniciarFoco')}</button>
              {st.cycles > 0 && <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8, textAlign: 'center' }}>{tr('timetracker.ciclosHoje', { cycles: st.cycles })}</div>}
            </>
          ) : (
            <>
              <div className="pomodoro-count">{fmt(remaining)}</div>
              <div style={{ textAlign: 'center', fontSize: 13, color: 'var(--text-secondary)', marginBottom: 10 }}>
                {st.phase === 'work' ? tr('timetracker.foco', { title: st.title }) : tr('timetracker.pausa')}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-secondary btn-sm" style={{ flex: 1 }} onClick={skip}>{tr('timetracker.pular')}</button>
                <button className="btn btn-danger btn-sm" style={{ flex: 1 }} onClick={stopAll}>{tr('timetracker.parar')}</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
