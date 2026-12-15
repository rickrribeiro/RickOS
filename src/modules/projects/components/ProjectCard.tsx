import React from 'react'
import type { Project, ProjectOverview, ProjectStatus } from '../../../../shared/projetos'
import { useUIStore } from '../../../store/uiStore'
import { reposOf, useProjectStore } from '../store/projectStore'
import { PULSE, STATUSES, areaLabel, fmtDate, fmtMinutes, stageLabel, sizeDef, workDaysLabel, isProjectDay } from '../lib/constants'
import { timeAgo } from '../../../utils/dates'
import { t } from '../../../i18n'

interface Props {
  project: Project
  ov?: ProjectOverview
  compact?: boolean
  onStatus: (p: Project, to: ProjectStatus) => void
  onCompleteAction: (p: Project) => void
  onSetAction: (p: Project) => void
}

/** Card do cockpit: pulso, progresso, próxima ação, onde parei, bloqueio e ações rápidas. */
export function ProjectCard({ project: p, ov, compact, onStatus, onCompleteAction, onSetAction }: Props): React.ReactElement {
  const { openProject } = useUIStore()
  const { startWorking, delegations } = useProjectStore()
  const repoCount = useProjectStore((s) => reposOf(p.id, s.repos).length)
  const deleg = delegations.find((d) => d.projectId === p.id && (d.status === 'rodando' || d.status === 'pronta'))
  const size = sizeDef(p.nextActionSize)
  const today = isProjectDay(p)
  const pulse = ov ? PULSE[ov.pulse] : PULSE.parado
  const worst = ov?.alerts.find((a) => a.severity === 'alta') ?? ov?.alerts.find((a) => a.severity === 'media')
  const stop = (e: React.SyntheticEvent): void => e.stopPropagation()

  return (
    <div
      className={`ph-card ${compact ? 'compact' : ''}`}
      style={{ ['--pc' as string]: p.color }}
      draggable
      onDragStart={(e) => e.dataTransfer.setData('text/plain', String(p.id))}
      onClick={() => openProject(p.id)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && openProject(p.id)}
    >
      <div className="ph-card-head">
        <span className="ph-pulse" style={{ background: pulse.color }} title={t('projects.sinalDeVida', { label: pulse.label, p1: ov?.lastActivityAt ? ` · última atividade (${ov.lastActivitySource}) há ${timeAgo(ov.lastActivityAt)}` : '' })} />
        <span className="ph-card-name">{p.name}</span>
        {ov && ov.alerts.length > 0 && (
          <span className={`ph-alert-badge sev-${worst?.severity ?? 'baixa'}`} title={ov.alerts.map((a) => a.text).join('\n')}>
            {ov.alerts.length}
          </span>
        )}
      </div>

      {!compact && (
        <div className="ph-card-meta">
          <span>{areaLabel(p.area)}</span>
          {p.stage && <span>{stageLabel(p.stage)}</span>}
          {ov?.activeCycle && <span>🔁 {ov.activeCycle.name}{ov.activeCycle.dueDate ? ` · ${fmtDate(ov.activeCycle.dueDate)}` : ''}</span>}
          {p.workDays && workDaysLabel(p.workDays) && <span className={today ? 'ph-today' : ''}>📅 {today ? t('projects.hoje') : ''}{workDaysLabel(p.workDays)}</span>}
        </div>
      )}
      {deleg && (
        <div className={`ph-deleg-status ${deleg.status === 'rodando' ? 'run' : 'ready'}`} title={deleg.action}>
          🤖 {deleg.status === 'rodando' ? t('projects.claudeTrabalhando') : t('projects.delegacaoProntaPRevisao')}
        </div>
      )}

      {ov && (ov.milestonesTotal > 0 || ov.openTodos + ov.doneTodos > 0) && (
        <div className="ph-progress" title={`${ov.progress}% — ${ov.milestonesTotal ? `${ov.milestonesDone}/${ov.milestonesTotal} marcos` : `${ov.doneTodos}/${ov.openTodos + ov.doneTodos} tarefas`}`}>
          <div style={{ width: `${ov.progress}%` }} />
        </div>
      )}

      {p.blocker && <div className="ph-card-blocker">🧱 {p.blocker}</div>}

      {(p.status === 'foco' || p.status === 'fila' || p.status === 'baixa') && (
        <div className={`ph-card-next ${p.nextAction ? '' : 'missing'}`} onClick={stop}>
          {p.nextAction ? (
            <>
              <button className="ph-tick" title={t('projects.concluirProximaAcao')} onClick={() => onCompleteAction(p)}>○</button>
              <span onClick={() => onSetAction(p)}>{p.nextAction}</span>
              {size && <span className="ph-size" title={size.label}>{size.icon}</span>}
            </>
          ) : (
            <button className="ph-linkbtn" onClick={() => onSetAction(p)}>{t('projects.definirProximaAcao')}</button>
          )}
        </div>
      )}

      {!compact && p.whereLeftOff && p.status === 'foco' && <div className="ph-card-where">📍 {p.whereLeftOff}</div>}

      {p.status === 'pausado' && (
        <div className="ph-card-where">
          ⏸ {p.pauseReason ?? t('projects.semMotivo')}
          {(p.resumeAt || p.resumeCondition) && <> {t('projects.retomar')} {p.resumeAt ? t('projects.em2', { p0: fmtDate(p.resumeAt) }) : t('projects.quando', { resumeCondition: p.resumeCondition })}</>}
        </div>
      )}

      <div className="ph-card-foot" onClick={stop}>
        <span className="ph-muted" title={t('projects.horasNosUltimos7Dias')}>
          ⏱ {fmtMinutes(ov?.minutes7d ?? 0)} <span className="ph-dim">/ {fmtMinutes(ov?.minutesTotal ?? 0)}</span>
        </span>
        {ov && ov.commits7d > 0 && <span className="ph-muted" title={t('projects.commitsNosUltimos7Dias')}>⎇ {ov.commits7d}</span>}
        {repoCount > 0 && (
          <span className="ph-muted" title={t('projects.projetoWorkspaceCommitsBranchesE')}>
            {t('projects.repos', { repoCount })}
          </span>
        )}
        <span style={{ flex: 1 }} />
        {(p.status === 'foco' || p.status === 'fila' || p.status === 'baixa') && (
          <button className="btn btn-primary btn-sm" onClick={() => startWorking(p)} title={t('projects.iniciaOTimerVinculadoA')}>
            {t('projects.trabalhar')}
          </button>
        )}
        <select
          className="ph-status-select"
          value=""
          onChange={(e) => e.target.value && onStatus(p, e.target.value as ProjectStatus)}
          title={t('projects.mudarSituacao')}
          aria-label={t('projects.mudarSituacao')}
        >
          <option value="">⋯</option>
          {STATUSES.filter((s) => s.key !== p.status).map((s) => (
            <option key={s.key} value={s.key}>{s.icon} {s.label}</option>
          ))}
        </select>
      </div>
    </div>
  )
}
