/**
 * API pública do módulo `tarefas` para outros módulos do servidor (ADR-A02). Criar item no Inbox/TODO e ler a lista;
 * o resto (filtros da página, edição, exclusão) é dos canais `todos:*`.
 */
export { createTodo, getTodos, inserirTarefaNaTransacao, type DbTodo, type NovaTarefa } from './repo'
