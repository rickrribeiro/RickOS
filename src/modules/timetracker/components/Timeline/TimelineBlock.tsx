import React, { useRef } from 'react'
import type { TaskWithTag } from '../../../../../shared/timetracker'
import { t } from '../../../../i18n'

interface Props {
  task: TaskWithTag
  pixelsPerMinute: number
  dayStart: Date
  selected: boolean
  onClick: () => void
  onUpdate: (startTime: string, endTime: string | null) => void
}

function toMinutes(date: Date, base: Date): number {
  return (date.getTime() - base.getTime()) / 60000
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

export function TimelineBlock({
  task,
  pixelsPerMinute,
  dayStart,
  selected,
  onClick,
  onUpdate
}: Props): React.ReactElement {
  const startMin = toMinutes(new Date(task.startTime), dayStart)
  const endMin = task.endTime
    ? toMinutes(new Date(task.endTime), dayStart)
    : toMinutes(new Date(), dayStart)

  const top = Math.max(0, startMin * pixelsPerMinute)
  const height = Math.max(4, (endMin - startMin) * pixelsPerMinute)

  const color = task.tagColor || '#6366f1'

  const dragRef = useRef<{ startY: number; origStart: Date; origEnd: Date | null } | null>(null)
  const resizeRef = useRef<{ startY: number; origEnd: Date } | null>(null)

  const handleDragStart = (e: React.MouseEvent) => {
    e.stopPropagation()
    dragRef.current = {
      startY: e.clientY,
      origStart: new Date(task.startTime),
      origEnd: task.endTime ? new Date(task.endTime) : null
    }

    const onMove = (ev: MouseEvent) => {
      if (!dragRef.current) return
      const deltaMin = (ev.clientY - dragRef.current.startY) / pixelsPerMinute
      const newStart = new Date(dragRef.current.origStart.getTime() + deltaMin * 60000)
      const newEnd = dragRef.current.origEnd
        ? new Date(dragRef.current.origEnd.getTime() + deltaMin * 60000)
        : null
      // Clamp to day
      if (newStart < dayStart) return
      onUpdate(newStart.toISOString(), newEnd?.toISOString() ?? null)
    }

    const onUp = () => {
      dragRef.current = null
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  const handleResizeStart = (e: React.MouseEvent) => {
    e.stopPropagation()
    if (!task.endTime) return
    resizeRef.current = {
      startY: e.clientY,
      origEnd: new Date(task.endTime)
    }

    const onMove = (ev: MouseEvent) => {
      if (!resizeRef.current) return
      const deltaMin = (ev.clientY - resizeRef.current.startY) / pixelsPerMinute
      const newEnd = new Date(resizeRef.current.origEnd.getTime() + deltaMin * 60000)
      const start = new Date(task.startTime)
      if (newEnd.getTime() - start.getTime() < 60000) return // min 1 min
      onUpdate(task.startTime, newEnd.toISOString())
    }

    const onUp = () => {
      resizeRef.current = null
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }

    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
  }

  return (
    <div
      className={`timeline-block ${selected ? 'selected' : ''} ${task.isAutonomousAI ? 'ai-mode' : ''}`}
      title={task.isAutonomousAI ? t('timetracker.iaRodando') : undefined}
      style={{
        top,
        height,
        backgroundColor: color,
        opacity: task.endTime ? 1 : 0.9
      }}
      onClick={onClick}
      onMouseDown={handleDragStart}
    >
      <div className="timeline-block-content">
        {height > 20 && (
          <div className="timeline-block-title">
            {task.isAutonomousAI === 1 && <span aria-label={t('timetracker.iaRodando')}>🤖 </span>}
            {task.studyNodeId != null && <span title={task.studyTopicName ? t('timetracker.estudo2', { studyTopicName: task.studyTopicName }) : t('timetracker.estudo3')}>📖 </span>}
            {task.title}
          </div>
        )}
        {height > 40 && (task.tagName || task.secondaryTagName) && (
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 2 }}>
            {task.tagName && (
              <span style={{ fontSize: 9, background: 'rgba(255,255,255,0.2)', padding: '1px 4px', borderRadius: 4 }}>
                {task.tagName}
              </span>
            )}
            {task.secondaryTagName && (
              <span style={{ fontSize: 9, background: 'rgba(255,255,255,0.2)', padding: '1px 4px', borderRadius: 4 }}>
                {task.secondaryTagName}
              </span>
            )}
          </div>
        )}
        {height > 50 && (
          <div className="timeline-block-time">
            {formatTime(task.startTime)}
            {task.endTime ? ` – ${formatTime(task.endTime)}` : t('timetracker.active2')}
          </div>
        )}
      </div>
      {task.endTime && (
        <div className="timeline-block-resize" onMouseDown={handleResizeStart} />
      )}
    </div>
  )
}
