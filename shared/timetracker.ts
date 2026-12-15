/**
 * Tipos públicos do Time Tracker (módulo `timetracker`; tabelas tags, tasks e day_configs). Movidos de
 * src/types/index.ts e de server/database/queries.ts (Fase 5): front, servidor e outros módulos usam os mesmos.
 */
export interface Tag {
  id: number
  name: string
  color: string
  isProductive: number // 1 = true, 0 = false, 2 = semi-productive, 3 = productive-eros
  projectId?: number | null // tarefas com este tag contam horas para o projeto
}

export interface Task {
  id: number
  title: string
  tagId: number | null
  secondaryTagId: number | null
  startTime: string
  endTime: string | null
  studyNodeId: number | null
  projectId?: number | null
  /** Modo de execução do intervalo: 1 = IA rodando sozinha (usuário afastado), 0 = trabalho ativo (padrão). */
  isAutonomousAI: number
}

export interface TaskWithTag extends Task {
  projectName?: string | null
  projectColor?: string | null
  tagName: string | null
  tagColor: string | null
  tagIsProductive: number | null
  secondaryTagName: string | null
  secondaryTagColor: string | null
  studyNodeTitle: string | null
  studyTopicId: number | null
  studyTopicName: string | null
  studyTopicColor: string | null
}

export interface StudyTopicHours {
  topicId: number
  topicName: string
  minutes: number
}

export interface DailyStats {
  date: string
  /** Tempo total registrado: trabalho ativo + IA rodando. */
  totalMinutes: number
  /** Faixas de produtividade (pela tag): só trabalho ativo, porque medem esforço humano (e o banco de horas). */
  productiveMinutes: number
  semiProductiveMinutes: number
  productiveErosMinutes: number
  /** Parte do total com a IA rodando sozinha; trabalho ativo = total − isto. */
  autonomousAIMinutes: number
  isWorkDay: number
}

export interface DayConfig {
  date: string
  isWorkDay: number
}

export interface TagStats {
  tagId: number | null
  tagName: string | null
  tagColor: string | null
  isProductive: number | null
  totalMinutes: number
}
