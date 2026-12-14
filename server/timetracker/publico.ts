/**
 * API pública do Time Tracker para outros módulos do servidor (ADR-A02): leitura das tarefas cronometradas de um
 * intervalo ou de um projeto, com a tag (inclui `tagIsProductive`) e o projeto efetivo; e o vínculo de uma tag com um
 * projeto (feito pela Central de Projetos). As demais escritas são dos canais do módulo. O SQL das leituras fica
 * privado do módulo (até a Fase 5b era exportado para Projetos montar a própria consulta).
 */
export { getTasksForProject, getTasksForRange, reatribuirProjetoNaTransacao, setTagProject, type DbTaskWithTag } from './repo'
