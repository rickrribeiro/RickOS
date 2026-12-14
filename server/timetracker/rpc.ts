import { contratoDayConfig, contratoStats, contratoTags, contratoTasks } from '../../shared/timetrackerContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as repo from './repo'

/** Canais do Time Tracker, definidos em shared/timetrackerContrato.ts (argumentos já validados na fronteira). */
export function registerTimetrackerRpc(handle: Handle): void {
  registrarContrato(handle, contratoTags, {
    getAll: () => repo.getAllTags(),
    create: (name, color, isProductive) => repo.createTag(name, color, isProductive),
    update: (id, name, color, isProductive) => repo.updateTag(id, name, color, isProductive),
    delete: (id) => repo.deleteTag(id)
  })
  registrarContrato(handle, contratoTasks, {
    getAll: () => repo.getAllTasks(),
    getForRange: (inicio, fim) => repo.getTasksForRange(inicio, fim),
    getActive: () => repo.getActiveTask(),
    start: async (title, tagId, secondaryTagId, startTime, studyNodeId, projectId) => {
      const now = startTime || new Date().toISOString()
      await repo.stopAllActiveTasks(now)
      return repo.createTask(title, tagId, secondaryTagId, now, null, studyNodeId ?? null, projectId ?? null)
    },
    setProject: (taskId, projectId) => repo.setTaskProject(taskId, projectId),
    stop: async (id, endTime) => {
      const now = endTime || new Date().toISOString()
      await repo.stopTask(id, now)
    },
    update: (id, title, tagId, secondaryTagId, startTime, endTime) => repo.updateTask(id, title, tagId, secondaryTagId, startTime, endTime),
    delete: (id) => repo.deleteTask(id),
    add: (title, tagId, secondaryTagId, startTime, endTime, studyNodeId) => repo.createTask(title, tagId, secondaryTagId, startTime, endTime, studyNodeId ?? null),
    stopAll: (endTime) => repo.stopAllActiveTasks(endTime),
    studyHours: () => repo.getStudyHoursByTopic()
  })
  registrarContrato(handle, contratoStats, {
    daily: (inicio, fim) => repo.getDailyStats(inicio, fim),
    byTag: (inicio, fim) => repo.getTagStats(inicio, fim)
  })
  registrarContrato(handle, contratoDayConfig, {
    update: (date, isWorkDay) => repo.updateDayConfig(date, isWorkDay)
  })
}
