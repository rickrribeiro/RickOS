import React, { useEffect, useState } from 'react'
import type { Project } from '../../../../shared/projetos'
import { useContextPromptStore } from '../store/contextPromptStore'
import { useProjectStore } from '../store/projectStore'
import { fmtMinutes } from '../lib/constants'
import { projectContext, runText } from '../lib/ai'
import { t } from '../../../i18n'
import { emSegundoPlano } from '../../../utils/segundoPlano'

/** Aparece ao encerrar uma sessão do timer vinculada a um projeto: "onde parei" + próximo passo. */
export function SaveContextModal(): React.ReactElement | null {
  const { prompt, dismiss } = useContextPromptStore()
  const { patch } = useProjectStore()
  const [project, setProject] = useState<Project | null>(null)
  const [where, setWhere] = useState('')
  const [next, setNext] = useState('')
  const [aiRunning, setAiRunning] = useState(false)

  useEffect(() => {
    if (!prompt) return
    setWhere('')
    emSegundoPlano(window.api.projects.get(prompt.projectId).then((p) => {
      setProject(p)
      setNext(p?.nextAction ?? '')
    }))
  }, [prompt])

  if (!prompt || !project) return null

  async function draft(): Promise<void> {
    if (!project || !prompt) return
    setAiRunning(true)
    try {
      const ctx = await projectContext(project)
      const txt = await runText(
        'projetos.ondePareiTimer', { minutos: prompt.minutes, tarefa: prompt.taskTitle, contexto: ctx }
      )
      setWhere(txt)
    } catch {
      // IA indisponível: segue manual
    } finally {
      setAiRunning(false)
    }
  }

  async function save(): Promise<void> {
    if (!project) return
    const fields: Record<string, string | null> = {}
    if (where.trim()) fields.whereLeftOff = where.trim()
    if (next.trim() !== (project.nextAction ?? '')) fields.nextAction = next.trim() || null
    if (Object.keys(fields).length) await patch(project.id, fields)
    dismiss()
  }

  return (
    <div className="modal-overlay" onClick={dismiss}>
      <div className="modal ph-modal" onClick={(e) => e.stopPropagation()}>
        <h2>{t('projects.salvarContexto')} {project.name}</h2>
        <p className="ph-muted">
          {t('projects.sessaoDeEmDeixeUm', { p0: fmtMinutes(prompt.minutes), taskTitle: prompt.taskTitle })}
        </p>
        <label className="ph-label">{t('projects.ondeParei')}</label>
        <textarea autoFocus rows={3} value={where} onChange={(e) => setWhere(e.target.value)} placeholder={project.whereLeftOff ?? t('projects.exLoginFuncionandoFaltaTratar')} />
        <button className="btn btn-secondary btn-sm" style={{ marginTop: 6 }} onClick={draft} disabled={aiRunning}>
          {aiRunning ? t('projects.escrevendo') : t('projects.rascunhoPelaIa')}
        </button>
        <label className="ph-label">{t('projects.proximoPasso')}</label>
        <input value={next} onChange={(e) => setNext(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
        <div className="modal-actions">
          <button className="btn btn-secondary btn-sm" onClick={dismiss}>{t('projects.agoraNao')}</button>
          <button className="btn btn-primary btn-sm" onClick={save}>{t('projects.salvar')}</button>
        </div>
      </div>
    </div>
  )
}
