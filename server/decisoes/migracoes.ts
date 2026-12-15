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

/**
 * Decisões pedidas por agentes e respondidas por pessoas. Nunca apagadas pela retenção. O ticket do agente é guardado
 * só como hash. Datas separadas para o que a interface distingue: respondida, consultada pelo agente, entregue à
 * execução controlada e execução retomada.
 */
export const MIGRACAO_DECISOES: MigracaoDeModulo = {
  id: '0002-decisoes',
  descricao: 'Central de Decisões: pedidos de decisão de agentes e respostas humanas',
  sql: [
    `CREATE TABLE IF NOT EXISTS dec_decisoes (
      id TEXT PRIMARY KEY,
      tipo TEXT NOT NULL,
      pergunta TEXT NOT NULL,
      contexto TEXT,
      alternativas TEXT NOT NULL DEFAULT '[]',
      recomendacao TEXT,
      consequencias TEXT,
      bloqueante INTEGER NOT NULL,
      motor TEXT NOT NULL,
      sessao TEXT NOT NULL,
      projetoId INTEGER,
      tarefa TEXT,
      artefato TEXT,
      estado TEXT NOT NULL DEFAULT 'pendente',
      ticketHash TEXT NOT NULL,
      solicitadaPor TEXT NOT NULL,
      criadaEm TEXT NOT NULL,
      respostaAlternativa INTEGER,
      respostaTexto TEXT,
      respondidaPor TEXT,
      respondidaEm TEXT,
      consultadaEm TEXT,
      entregueEm TEXT,
      retomadaEm TEXT,
      canceladaEm TEXT,
      encerradaEm TEXT
    )`,
    'CREATE INDEX IF NOT EXISTS idx_dec_decisoes_estado ON dec_decisoes(estado, bloqueante, criadaEm)',
    'CREATE INDEX IF NOT EXISTS idx_dec_decisoes_sessao ON dec_decisoes(motor, sessao)'
  ]
}

/**
 * Resultados de tarefas de agentes e o que se sabe deles: validação (snapshot) e integração (`npm run integrar`),
 * cada uma presa ao COMMIT do resultado (não à sessão), para que uma validação nunca "aprove" outro resultado.
 * A Central só registra; nada é aplicado por ela. O ref preservado (`refs/rickos/resultados/...`) fica visível para
 * retomar uma integração recusada.
 */
export const MIGRACAO_RESULTADOS: MigracaoDeModulo = {
  id: '0003-resultados',
  descricao: 'Central de Decisões: resultados de tarefas, validação e integração relatadas',
  sql: [
    `CREATE TABLE IF NOT EXISTS dec_resultados (
      id TEXT PRIMARY KEY,
      motor TEXT NOT NULL,
      sessao TEXT NOT NULL,
      tarefa TEXT,
      resultado TEXT NOT NULL,
      refResultado TEXT,
      validacao TEXT,
      validacaoEm TEXT,
      integracao TEXT,
      integracaoEm TEXT,
      alvo TEXT,
      integrado TEXT,
      relatadoEm TEXT NOT NULL,
      criadoEm TEXT NOT NULL,
      atualizadoEm TEXT NOT NULL,
      UNIQUE (motor, sessao, resultado)
    )`,
    'CREATE INDEX IF NOT EXISTS idx_dec_resultados_atualizado ON dec_resultados(atualizadoEm)'
  ]
}
