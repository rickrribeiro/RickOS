/**
 * API pública do Time Tracker para outros módulos do servidor (ADR-A02): leitura das tarefas cronometradas de um
 * intervalo, com a tag (inclui `tagIsProductive`) e o projeto efetivo; e o vínculo de uma tag com um projeto (feito
 * pela Central de Projetos). As demais escritas são dos canais do módulo.
 */
export { getTasksForRange, setTagProject, TASK_WITH_TAG_SQL, type DbTaskWithTag } from './repo'
