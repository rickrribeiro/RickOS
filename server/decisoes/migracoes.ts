import type { MigracaoDeModulo } from '../database/migracoesDeModulos'

/**
 * Migrações do módulo `decisoes` (Central de Decisões, Fase 6B.2; docs/operacao/migracoes-por-modulo.md). Uma por
 * mudança lógica atômica; ids e SQL nunca mudam depois de publicados (o checksum do SQL normalizado é conferido).
 *
 * Sem chave estrangeira para tabelas de outros módulos (projects, ai_conversations, project_delegations): são
 * correlações, e apagar um projeto ou conversa não pode apagar o histórico de decisões. Nada de prompt, resposta
 * completa, argumento de ferramenta ou transcrição: só metadado mínimo (shared/decisoes/modelo.ts).
 */

/** Sessões observadas e o registro mínimo de eventos (deduplicação por sessão + id do evento). */
export const MIGRACAO_OBSERVACAO: MigracaoDeModulo = {
  id: '0001-observacao',
  descricao: 'Central de Decisões: sessões de agentes observadas e eventos mínimos (deduplicação, ordem, retenção)',
  sql: [
    `CREATE TABLE IF NOT EXISTS dec_sessoes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      motor TEXT NOT NULL,
      sessao TEXT NOT NULL,
      origem TEXT NOT NULL,
      fonte TEXT NOT NULL,
      estado TEXT NOT NULL DEFAULT 'desconhecido',
      estadoEm TEXT,
      subagentesAtivos INTEGER NOT NULL DEFAULT 0,
      projetoId INTEGER,
      workspace TEXT,
      tarefa TEXT,
      conversaId TEXT,
      delegacaoId INTEGER,
      ultimoEventoTipo TEXT,
      ultimoEventoEm TEXT,
      eventos INTEGER NOT NULL DEFAULT 0,
      criadaEm TEXT NOT NULL,
      atualizadaEm TEXT NOT NULL,
      UNIQUE (motor, sessao)
    )`,
    `CREATE TABLE IF NOT EXISTS dec_eventos (
      sessaoId INTEGER NOT NULL REFERENCES dec_sessoes(id) ON DELETE CASCADE,
      eventoId TEXT NOT NULL,
      tipo TEXT NOT NULL,
      em TEXT NOT NULL,
      recebidoEm TEXT NOT NULL,
      fonte TEXT NOT NULL,
      atrasado INTEGER NOT NULL DEFAULT 0,
      meta TEXT NOT NULL DEFAULT '{}',
      PRIMARY KEY (sessaoId, eventoId)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_dec_eventos_recebido ON dec_eventos(recebidoEm)',
    'CREATE INDEX IF NOT EXISTS idx_dec_sessoes_atualizada ON dec_sessoes(atualizadaEm)'
  ]
}
