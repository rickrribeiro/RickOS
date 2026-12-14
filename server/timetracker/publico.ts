/**
 * API pública do Time Tracker para outros módulos do servidor (ADR-A02): leitura das tarefas cronometradas de um
 * intervalo, com a tag (inclui `tagIsProductive`) e o projeto efetivo. Escritas continuam nos canais do módulo.
 */
export { getTasksForRange, type DbTaskWithTag } from './repo'
