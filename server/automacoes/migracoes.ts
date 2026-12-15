import type { MigracaoDeModulo } from '../database/migracoesDeModulos'

/**
 * Migrações do módulo `automacoes` (docs/operacao/migracoes-por-modulo.md). Uma por mudança lógica atômica; ids e SQL
 * nunca mudam depois de publicados (o checksum do SQL normalizado é conferido).
 */

/**
 * Estado da última execução de cada agente agendado (Fase 6E.1; docs/operacao/confiabilidade.md). Separa a tentativa
 * registrada (`reivindicado`), a chamada iniciada (`em-execucao`), o sucesso, a falha confirmada e o resultado
 * desconhecido (queda no meio da chamada). Só metadado: nada do prompt nem da resposta; o erro é curto.
 */
export const MIGRACAO_ESTADO_DOS_AGENDADOS: MigracaoDeModulo = {
  id: '0001-estado-dos-agendados',
  descricao: 'Agentes agendados: estado da última execução (reivindicado, em execução, sucesso, falha, desconhecido), último sucesso e erro curto',
  sql: [
    'ALTER TABLE scheduled_jobs ADD COLUMN estado TEXT',
    'ALTER TABLE scheduled_jobs ADD COLUMN estadoEm TEXT',
    'ALTER TABLE scheduled_jobs ADD COLUMN ultimoSucessoEm TEXT',
    'ALTER TABLE scheduled_jobs ADD COLUMN ultimoErro TEXT'
  ]
}
