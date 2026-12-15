import { contratoGoals, contratoHabits } from '../../shared/habitosContrato'
import { registrarContrato, type Handle } from '../contratos'
import * as repo from './repo'

/** Canais `habits:*` e `goals:*`, definidos em shared/habitosContrato.ts (argumentos já validados na fronteira). */
export function registerHabitosRpc(handle: Handle): void {
  registrarContrato(handle, contratoHabits, {
    getAll: () => repo.getHabits(),
    getEntries: (date) => repo.getHabitEntries(date),
    getEntriesRange: (inicio, fim) => repo.getHabitEntriesForRange(inicio, fim),
    completionsForDate: (date) => repo.getHabitCompletionsForDate(date),
    create: (name, frequency, target) => repo.createHabit(name, frequency, target),
    update: (id, name, frequency, target, active) => repo.updateHabit(id, name, frequency, target, active),
    delete: (id) => repo.deleteHabit(id),
    toggleEntry: (habitId, date, completed) => repo.toggleHabitEntry(habitId, date, completed)
  })
  registrarContrato(handle, contratoGoals, {
    getForMonth: (month) => repo.getGoals(month),
    create: (month, title, kind, refId, target, unit) => repo.createGoal(month, title, kind, refId, target, unit),
    update: (id, title, target, current, unit, done) => repo.updateGoal(id, title, target, current, unit, done),
    delete: (id) => repo.deleteGoal(id)
  })
}
