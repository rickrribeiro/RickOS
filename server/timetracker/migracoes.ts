import type { MigracaoDeModulo } from '../database/migracoesDeModulos'

/**
 * Migrações do módulo `timetracker` (docs/operacao/migracoes-por-modulo.md). Uma por mudança lógica atômica; ids e SQL
 * nunca mudam depois de publicados (o checksum do SQL normalizado é conferido).
 */

/**
 * Modo de execução de cada intervalo cronometrado: 0 = trabalho ativo (o usuário no computador), 1 = IA rodando sozinha
 * (o usuário afastado). Classificação manual do intervalo, não detecção de processo. NOT NULL DEFAULT 0: toda linha
 * anterior vira trabalho ativo, sem reescrever dados.
 */
export const MIGRACAO_MODO_IA_AUTONOMA: MigracaoDeModulo = {
  id: '0001-modo-ia-autonoma',
  descricao: 'Tarefas cronometradas: modo de execução do intervalo (trabalho ativo ou IA rodando sozinha), padrão trabalho ativo',
  sql: ['ALTER TABLE tasks ADD COLUMN isAutonomousAI INTEGER NOT NULL DEFAULT 0']
}
