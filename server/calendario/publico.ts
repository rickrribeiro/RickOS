/**
 * API pública do Calendário para outros módulos do servidor: os blocos recorrentes no Google Calendar que a agenda
 * de um projeto (Projetos) cria e remove.
 */
export { deleteRecurringBlock, upsertRecurringBlock } from '../services/google'
