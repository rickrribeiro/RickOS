import React, { useEffect, useMemo, useState } from 'react'
import type { Agent } from '../../../../shared/agentes'
import { useAgentStore, useProjetosDosAgentes } from '../store/agentStore'
import { useSkillStore, parseTags } from '../store/skillStore'
import { t as tr } from '../../../i18n'
import '../skills.css'
import { emSegundoPlano } from '../../../utils/segundoPlano'

interface FormState {
  name: string
  description: string
  role: string
  systemPrompt: string
  defaultSkillIds: string[]
  tags: string[]
  projectId: number | null
}
const empty: FormState = { name: '', description: '', role: '', systemPrompt: '', defaultSkillIds: [], tags: [], projectId: null }

function AgentEditor({ agent, onClose }: { agent: Agent | null; onClose: () => void }): React.ReactElement {
  const { create, update } = useAgentStore()
  const { skills } = useSkillStore()
  const { projects } = useProjetosDosAgentes()
  const [form, setForm] = useState<FormState>(
    agent
      ? { name: agent.name, description: agent.description ?? '', role: agent.role ?? '', systemPrompt: agent.systemPrompt, defaultSkillIds: parseTags(agent.defaultSkillIds), tags: parseTags(agent.tags), projectId: agent.projectId ?? null }
      : empty
  )
  const [tagDraft, setTagDraft] = useState('')

  function toggleSkill(id: string): void {
    setForm((f) => ({
      ...f,
      defaultSkillIds: f.defaultSkillIds.includes(id) ? f.defaultSkillIds.filter((x) => x !== id) : [...f.defaultSkillIds, id]
    }))
  }
  function addTag(): void {
    const t = tagDraft.trim()
    if (t && !form.tags.includes(t)) setForm({ ...form, tags: [...form.tags, t] })
    setTagDraft('')
  }

  async function save(): Promise<void> {
    if (!form.name.trim()) return
    const args = [form.name.trim(), form.description.trim() || null, form.role.trim() || null, form.systemPrompt, form.defaultSkillIds, form.tags, form.projectId] as const
    if (agent) await update(agent.id, ...args)
    else await create(...args)
    onClose()
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ minWidth: 460, maxWidth: 640 }}>
        <h2>{agent ? tr('ai.editarAgente') : tr('ai.novoAgente')}</h2>
        <div className="editor-row">
          <div className="editor-field">
            <label>{tr('ai.nome')}</label>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div className="editor-field">
            <label>{tr('ai.papelFuncao')}</label>
            <input value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} />
          </div>
        </div>
        <div className="editor-field">
          <label>{tr('ai.projetoDoAgente')}</label>
          <select value={form.projectId ?? ''} onChange={(e) => setForm({ ...form, projectId: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{tr('ai.agenteGenerico')}</option>
            {projects.filter((p) => !p.archived || p.id === form.projectId).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <div className="editor-field">
          <label>{tr('ai.descricao')}</label>
          <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
        </div>
        <div className="editor-field">
          <label>{tr('ai.systemPrompt')} <span style={{ color: 'var(--text-muted)' }}>{tr('ai.chars', { count: form.systemPrompt.length })}</span></label>
          <textarea rows={6} value={form.systemPrompt} onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })} style={{ resize: 'vertical' }} />
        </div>
        <div className="editor-field">
          <label>{tr('ai.skillsPadrao', { count: form.defaultSkillIds.length })}</label>
          <div className="skill-checklist" style={{ maxHeight: 160 }}>
            {skills.length === 0 && <div className="empty-hint" style={{ padding: 8 }}>{tr('ai.nenhumaSkillCadastrada')}</div>}
            {skills.map((s) => (
              <label key={s.id} className="skill-check-row">
                <input type="checkbox" checked={form.defaultSkillIds.includes(s.id)} onChange={() => toggleSkill(s.id)} />
                <span>{s.name}</span>
              </label>
            ))}
          </div>
        </div>
        <div className="editor-field">
          <label>{tr('ai.tags')}</label>
          <div className="tag-input">
            {form.tags.map((t) => (
              <span key={t} className="project-chip" onClick={() => setForm({ ...form, tags: form.tags.filter((x) => x !== t) })} style={{ cursor: 'pointer' }}>{t} ✕</span>
            ))}
            <input value={tagDraft} onChange={(e) => setTagDraft(e.target.value)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ',') && (e.preventDefault(), addTag())} placeholder={tr('ai.tagEnter')} style={{ flex: 1, minWidth: 100, border: 'none', background: 'transparent', padding: 4 }} />
          </div>
        </div>
        <div className="modal-actions">
          <button className="btn btn-secondary btn-sm" onClick={onClose}>{tr('ai.cancelar')}</button>
          <button className="btn btn-primary btn-sm" onClick={save}>{tr('ai.salvar')}</button>
        </div>
      </div>
    </div>
  )
}

export function AgentsPage(): React.ReactElement {
  const { agents, refresh, remove, toggleFavorite, duplicate, exportOne, importOne } = useAgentStore()
  const { skills, refresh: refreshSkills } = useSkillStore()
  const { projects, refresh: refreshProjects } = useProjetosDosAgentes()
  const [search, setSearch] = useState('')
  const [projectFilter, setProjectFilter] = useState('all')
  const [editing, setEditing] = useState<Agent | null>(null)
  const [showForm, setShowForm] = useState(false)

  useEffect(() => {
    emSegundoPlano(refresh())
    emSegundoPlano(refreshSkills())
    if (projects.length === 0) emSegundoPlano(refreshProjects())
  }, [])

  const skillName = (id: string): string => skills.find((s) => s.id === id)?.name ?? '?'

  const projectName = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects])
  /** Chave do grupo: id do projeto (se ainda existir) ou 'none' = genéricos. */
  const groupKey = (a: Agent): string => (a.projectId != null && projectName.has(a.projectId) ? String(a.projectId) : 'none')

  const list = useMemo(() => {
    const q = search.trim().toLowerCase()
    return agents
      .filter((a) => projectFilter === 'all' || groupKey(a) === projectFilter)
      .filter((a) => !q || a.name.toLowerCase().includes(q) || (a.description ?? '').toLowerCase().includes(q))
      .sort((a, b) => (a.isFavorite !== b.isFavorite ? b.isFavorite - a.isFavorite : b.updatedAt.localeCompare(a.updatedAt)))
  }, [agents, search, projectFilter, projectName])

  /** Grupos por projeto (ordem alfabética) e "Genéricos" por último. */
  const groups = useMemo(() => {
    const m = new Map<string, Agent[]>()
    for (const a of list) m.set(groupKey(a), [...(m.get(groupKey(a)) ?? []), a])
    return [...m.entries()]
      .map(([key, items]) => ({ key, label: key === 'none' ? tr('ai.agentesGenericos') : `📁 ${projectName.get(Number(key))}`, items }))
      .sort((a, b) => (a.key === 'none' ? 1 : b.key === 'none' ? -1 : a.label.localeCompare(b.label)))
  }, [list, projectName])

  const filterOptions = useMemo(
    () =>
      [...new Set(agents.map(groupKey))]
        .filter((k) => k !== 'none')
        .map((k) => ({ key: k, label: projectName.get(Number(k)) ?? '' }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [agents, projectName]
  )

  return (
    <div className="module-page">
      <div className="module-header">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{tr('ai.agentes')}</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{agents.length} {tr('ai.agentes2')}</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-secondary btn-sm" onClick={importOne}>{tr('ai.importar')}</button>
          <button className="btn btn-primary btn-sm" onClick={() => { setEditing(null); setShowForm(true) }}>{tr('ai.novoAgente2')}</button>
        </div>
      </div>

      <div className="todo-toolbar">
        <input type="text" placeholder={tr('ai.buscar')} value={search} onChange={(e) => setSearch(e.target.value)} style={{ flex: 1, minWidth: 120 }} />
        <select value={projectFilter} onChange={(e) => setProjectFilter(e.target.value)}>
          <option value="all">{tr('ai.todosOsProjetos')}</option>
          {filterOptions.map((o) => <option key={o.key} value={o.key}>📁 {o.label}</option>)}
          <option value="none">{tr('ai.agentesGenericos')}</option>
        </select>
      </div>

      {list.length === 0 && <div className="empty-hint">{tr('ai.nenhumAgente')}</div>}
      {groups.map((g) => (
        <div key={g.key} style={{ marginBottom: 18 }}>
          <h3 className="cc-skill-group">
            {g.label} <span>{g.items.length}</span>
          </h3>
          <div className="cards-grid">
            {g.items.map((a) => {
              const skillIds = parseTags(a.defaultSkillIds)
              return (
                <div key={a.id} className="stat-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span className="stat-card-value" style={{ fontSize: 15 }}>
                      <button className="star-btn" onClick={() => toggleFavorite(a.id)} title={tr('ai.favoritar')}>{a.isFavorite ? '★' : '☆'}</button> {a.name}
                    </span>
                    {a.role && <span className="cat-chip">{a.role}</span>}
                  </div>
                  {a.description && <div className="stat-card-sub">{a.description}</div>}
                  <div className="stat-card-sub" style={{ marginTop: 6 }}>{tr('ai.skills2', { count: skillIds.length })}{skillIds.length > 0 ? `: ${skillIds.map(skillName).join(', ')}` : ''}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    <button className="btn btn-secondary btn-sm" onClick={() => { setEditing(a); setShowForm(true) }}>{tr('ai.editar')}</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => duplicate(a)}>{tr('ai.duplicar')}</button>
                    <button className="btn btn-secondary btn-sm" onClick={() => exportOne(a.id)}>{tr('ai.exportar')}</button>
                    <button className="btn btn-danger btn-sm" onClick={() => confirm(tr('ai.excluir3', { name: a.name })) && remove(a.id)}>{tr('ai.excluir2')}</button>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ))}

      {showForm && <AgentEditor agent={editing} onClose={() => setShowForm(false)} />}
    </div>
  )
}
