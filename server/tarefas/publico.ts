/**
 * API pública do módulo `tarefas` para outros módulos do servidor (ADR-A02). Criar item no Inbox/TODO e ler a lista;
 * o resto (filtros da página, edição, exclusão) é dos canais `todos:*`.
 */
export {
  concluirTarefaNaTransacao,
  createTodo,
  definirMarcoDaTarefaNaTransacao,
  getTodos,
  inserirTarefaDeProjetoNaTransacao,
  inserirTarefaNaTransacao,
  reatribuirProjetoNaTransacao,
  vincularTarefaNaTransacao,
  type DbTodo,
  type NovaTarefa
} from './repo'
