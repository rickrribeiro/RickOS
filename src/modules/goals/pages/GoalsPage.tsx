import React, { useEffect, useState } from 'react'
import type { Goal } from '../../../../shared/habitos'

/** Projeto ou tópico de estudo ao qual a meta se refere (só o que a página usa; vem de window.api.projects/study). */
interface Referencia {
  id: number
  name: string
}
import { useUIStore } from '../../../store/uiStore'
import { t as tr, getLocale } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

function currentMonth(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  return new Date(y, m - 1, 1).toLocaleDateString(getLocale(), { month: 'long', year: 'numeric' })
}

interface Draft {
  title: string
  kind: 'free' | 'project' | 'study'
  refId: number | null
  target: string
  unit: string
}
const EMPTY: Draft = { title: '', kind: 'free', refId: null, target: '1', unit: '' }

export function GoalsPage(): React.ReactElement {
  const { setPage } = useUIStore()
  const [month, setMonth] = useState(currentMonth())
  const [goals, setGoals] = useState<Goal[]>([])
  const [projects, setProjects] = useState<Referencia[]>([])
  const [topics, setTopics] = useState<Referencia[]>([])
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft>(EMPTY)

  async function refresh(): Promise<void> {
    setGoals(await window.api.goals.getForMonth(month))
  }

  useEffect(() => {
    emSegundoPlano(refresh())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month])

  useEffect(() => {
    emSegundoPlano(window.api.projects.getAll().then((p) => setProjects(p.filter((x) => x.archived !== 1))))
    emSegundoPlano(window.api.study.topics().then(setTopics))
  }, [])

  const refName = (g: Goal): string | null => {
    if (g.kind === 'project') return projects.find((p) => p.id === g.refId)?.name ?? null
    if (g.kind === 'study') return topics.find((t) => t.id === g.refId)?.name ?? null
    return null
  }

  async function addGoal(): Promise<void> {
    if (!draft.title.trim()) return
    const target = parseFloat(draft.target) || 1
    await window.api.goals.create(month, draft.title.trim(), draft.kind, draft.kind === 'free' ? null : draft.refId, target, draft.unit.trim() || null)
    setDraft(EMPTY)
    setAdding(false)
    emSegundoPlano(refresh())
  }

  async function patch(g: Goal, next: Partial<Goal>): Promise<void> {
    const m = { ...g, ...next }
    await window.api.goals.update(g.id, m.title, m.target, m.current, m.unit, m.done)
    emSegundoPlano(refresh())
  }

  const doneCount = goals.filter((g) => g.done === 1).length

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{tr('goals.metas')}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {tr('goals.concluidas', { doneCount, count: goals.length })}
          </p>
        </div>
        <div className="date-nav">
          <button className="date-nav-btn" onClick={() => setMonth(shiftMonth(month, -1))}>‹</button>
          <span className="date-display" style={{ minWidth: 160, textTransform: 'capitalize' }}>{monthLabel(month)}</span>
          <button className="date-nav-btn" onClick={() => setMonth(shiftMonth(month, 1))}>›</button>
        </div>
      </div>

      <div style={{ marginBottom: 12 }}>
        {!adding ? (
          <button className="btn btn-primary btn-sm" onClick={() => setAdding(true)}>{tr('goals.meta')}</button>
        ) : (
          <div className="chart-section">
            <div className="goal-form">
              <label className="goal-field" style={{ flex: 1, minWidth: 200 }}>
                <span>{tr('goals.meta2')}</span>
                <input placeholder={tr('goals.exTerminarRoadmapDeK8s')} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
              </label>
              <label className="goal-field">
                <span>{tr('goals.tipo')}</span>
                <select value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as Draft['kind'], refId: null })}>
                  <option value="free">{tr('goals.livre')}</option>
                  <option value="project">{tr('goals.projeto')}</option>
                  <option value="study">{tr('goals.estudo')}</option>
                </select>
              </label>
              {draft.kind !== 'free' && (
                <label className="goal-field">
                  <span>{draft.kind === 'project' ? tr('goals.projeto') : tr('goals.topicoDeEstudo')}</span>
                  <select value={draft.refId ?? ''} onChange={(e) => setDraft({ ...draft, refId: e.target.value ? Number(e.target.value) : null })}>
                    <option value="">{tr('goals.vincular')}</option>
                    {(draft.kind === 'project' ? projects.map((p) => ({ id: p.id, name: p.name })) : topics.map((t) => ({ id: t.id, name: t.name }))).map((o) => (
                      <option key={o.id} value={o.id}>{o.name}</option>
                    ))}
                  </select>
                </label>
              )}
              <label className="goal-field" style={{ width: 90 }}>
                <span>{tr('goals.quantidade')}</span>
                <input type="number" min={1} value={draft.target} onChange={(e) => setDraft({ ...draft, target: e.target.value })} title={tr('goals.quantoPrecisaAtingirNoMes')} />
              </label>
              <label className="goal-field" style={{ width: 90 }}>
                <span>{tr('goals.unidade')}</span>
                <input placeholder={tr('goals.cardsH')} value={draft.unit} onChange={(e) => setDraft({ ...draft, unit: e.target.value })} title={tr('goals.unidadeExCardsHItens')} />
              </label>
              <div className="goal-form-actions">
                <button className="btn btn-primary btn-sm" onClick={addGoal}>{tr('goals.adicionar')}</button>
                <button className="btn btn-secondary btn-sm" onClick={() => { setAdding(false); setDraft(EMPTY) }}>{tr('goals.cancelar')}</button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="list-stack">
        {goals.length === 0 && <div className="empty-hint">{tr('goals.nenhumaMetaPara', { p0: monthLabel(month) })}</div>}
        {goals.map((g) => {
          const pct = g.target > 0 ? Math.min(100, Math.round((g.current / g.target) * 100)) : 0
          const linked = refName(g)
          return (
            <div key={g.id} className="list-row" style={{ alignItems: 'center' }}>
              <input type="checkbox" checked={g.done === 1} onChange={(e) => patch(g, { done: e.target.checked ? 1 : 0 })} title={tr('goals.concluida')} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span className="list-row-title" style={{ textDecoration: g.done ? 'line-through' : 'none', color: g.done ? 'var(--text-muted)' : 'var(--text-primary)' }}>{g.title}</span>
                  {g.kind !== 'free' && (
                    <button
                      className="project-chip"
                      style={{ cursor: 'pointer' }}
                      onClick={() => setPage(g.kind === 'project' ? 'issues' : 'estudos')}
                      title={tr('goals.irPara', { p0: g.kind === 'project' ? 'Projetos' : 'Estudos' })}
                    >
                      {g.kind === 'project' ? '📁' : '🎓'} {linked ?? '—'}
                    </button>
                  )}
                </div>
                <div className="bar-track" style={{ marginTop: 4 }}>
                  <div className="bar-fill" style={{ width: `${pct}%`, background: g.done ? 'var(--success)' : 'var(--accent)' }} />
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                <input
                  type="number"
                  value={g.current}
                  onChange={(e) => patch(g, { current: Number(e.target.value) || 0 })}
                  style={{ width: 64, textAlign: 'right' }}
                />
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>/ {g.target}{g.unit ? ` ${g.unit}` : ''}</span>
              </div>
              <button className="btn btn-danger btn-sm" onClick={() => window.api.goals.delete(g.id).then(refresh)}>✕</button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
