/**
 * Tabelas do planejamento curricular hierárquico (Estudo guiado → "Planejamento detalhado por fases").
 *
 * GATED: só são criadas quando `RICKOS_PLANEJAMENTO_HIERARQUICO=1`. Mesmo assim passam pela guarda
 * fail-closed de migração de `db.ts` (objetos novos num banco EXISTENTE exigem
 * `RICKOS_AUTORIZAR_MIGRACAO` exato e geram a cópia `pre-migracao-*.db` antes de gravar). Sem a flag,
 * nenhum banco muda — inclusive o real, enquanto a migração real não for autorizada.
 *
 * Desenho (docs/studies/LEARNING-ENGINE.md §9; operação em docs/banco-integridade-e-operacao.md):
 * - um plano por tópico ativo (índice único parcial); planos cancelados/publicados ficam no histórico;
 * - cada resultado concluído (mapa, expansão de fase, composição) é uma PARTE imutável: o conteúdo, os
 *   hashes, a origem, o prompt e os problemas não mudam (gatilho); só o status avança
 *   (vigente → substituida | invalidada; invalida → substituida);
 * - no máximo uma parte vigente por (plano, tipo, fase) (índice único parcial);
 * - execuções em andamento vivem em `study_v2_runs` (cerca, cancelamento e recuperação no boot do
 *   executor do v2); uma parte só nasce na transação que materializa uma execução ainda válida;
 * - nada aqui é currículo: o currículo composto só existe ao ser PUBLICADO como proposta em
 *   `study_v2_curricula` (origin = 'planejamento'), e só é aprovado pelo estudante.
 */
export const DDL_PLANEJAMENTO = `
  CREATE TABLE IF NOT EXISTS study_v2_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    strategy TEXT NOT NULL DEFAULT 'por-fases' CHECK (strategy IN ('por-fases')),
    status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'publicado', 'cancelado', 'arquivado')),
    plannerPromptId TEXT NOT NULL,
    designerPromptId TEXT NOT NULL,
    profileId INTEGER REFERENCES study_v2_profiles(id) ON DELETE SET NULL,
    inputSha256 TEXT NOT NULL,
    mapApprovedSha256 TEXT,
    mapApprovedAt TEXT,
    canceledAt TEXT,
    curriculumId INTEGER REFERENCES study_v2_curricula(id) ON DELETE SET NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_study_v2_plans_ativo ON study_v2_plans(topicId) WHERE status = 'ativo';
  CREATE INDEX IF NOT EXISTS idx_study_v2_plans_topic ON study_v2_plans(topicId, id);

  CREATE TABLE IF NOT EXISTS study_v2_plan_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    planId INTEGER NOT NULL REFERENCES study_v2_plans(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('mapa', 'fase', 'composicao')),
    phaseId TEXT NOT NULL DEFAULT '',
    seq INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('vigente', 'invalida', 'substituida', 'invalidada')),
    origin TEXT NOT NULL CHECK (origin IN ('ia', 'cache', 'edicao', 'composicao')),
    promptId TEXT,
    inputHash TEXT,
    contractSha256 TEXT,
    content TEXT NOT NULL,
    contentSha256 TEXT NOT NULL,
    problems TEXT NOT NULL DEFAULT '[]',
    runId INTEGER REFERENCES study_v2_runs(id) ON DELETE SET NULL,
    reusesUid TEXT,
    basedOnUid TEXT,
    createdAt TEXT NOT NULL,
    UNIQUE (planId, kind, phaseId, seq)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_study_v2_plan_parts_vigente ON study_v2_plan_parts(planId, kind, phaseId) WHERE status = 'vigente';
  CREATE INDEX IF NOT EXISTS idx_study_v2_plan_parts_cache ON study_v2_plan_parts(kind, inputHash);

  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_imutavel BEFORE UPDATE ON study_v2_plan_parts
  WHEN NEW.uid IS NOT OLD.uid OR NEW.planId IS NOT OLD.planId OR NEW.kind IS NOT OLD.kind OR NEW.phaseId IS NOT OLD.phaseId
    OR NEW.seq IS NOT OLD.seq OR NEW.origin IS NOT OLD.origin OR NEW.promptId IS NOT OLD.promptId OR NEW.inputHash IS NOT OLD.inputHash
    OR NEW.contractSha256 IS NOT OLD.contractSha256 OR NEW.content IS NOT OLD.content OR NEW.contentSha256 IS NOT OLD.contentSha256
    OR NEW.problems IS NOT OLD.problems OR NEW.reusesUid IS NOT OLD.reusesUid OR NEW.basedOnUid IS NOT OLD.basedOnUid OR NEW.createdAt IS NOT OLD.createdAt
    OR (NEW.runId IS NOT OLD.runId AND NEW.runId IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'parte do plano é imutável'); END;

  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_status BEFORE UPDATE OF status ON study_v2_plan_parts
  WHEN NOT (NEW.status = OLD.status OR (OLD.status = 'vigente' AND NEW.status IN ('substituida', 'invalidada')) OR (OLD.status = 'invalida' AND NEW.status = 'substituida'))
  BEGIN SELECT RAISE(ABORT, 'transição de status inválida para parte do plano'); END;

  -- Decisão humana sobre uma proposta de revisão do mapa (o mapa aprovado nunca muda sozinho). Chave =
  -- conteúdo da parte + índice: regenerar a fase gera propostas novas, sem herdar decisões.
  CREATE TABLE IF NOT EXISTS study_v2_plan_decisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    planId INTEGER NOT NULL REFERENCES study_v2_plans(id) ON DELETE CASCADE,
    partId INTEGER NOT NULL REFERENCES study_v2_plan_parts(id) ON DELETE CASCADE,
    proposalKey TEXT NOT NULL,
    decision TEXT NOT NULL CHECK (decision IN ('resolvida', 'rejeitada')),
    note TEXT,
    mapSha256 TEXT,
    createdAt TEXT NOT NULL,
    UNIQUE (planId, proposalKey)
  );

  -- Integridade referencial pelas FKs NATIVAS (com o PRAGMA foreign_keys reaplicado depois de cada export em
  -- db.ts). Os gatilhos que emulavam FK na primeira versão deste DDL só cobriam INSERT e duplicavam as ações
  -- ON DELETE; saem para não haver dois mecanismos divergentes.
  DROP TRIGGER IF EXISTS trg_study_v2_plans_fk;
  DROP TRIGGER IF EXISTS trg_study_v2_plan_parts_fk;
  DROP TRIGGER IF EXISTS trg_study_v2_plans_cascata;
  DROP TRIGGER IF EXISTS trg_study_v2_plan_parts_cascata;
  DROP TRIGGER IF EXISTS trg_study_v2_plan_parts_run_nulo;
  DROP TRIGGER IF EXISTS trg_study_v2_plans_curriculo_nulo;
`

let planejamentoMarcado = false
/** Marca lida do banco na abertura (db.ts): o planejamento já ativado neste banco vale em qualquer forma de iniciar. */
export const marcarPlanejamento = (v: boolean): void => void (planejamentoMarcado = v)
/** Ligado pela variável (= 1) ou pela marca no banco; `RICKOS_PLANEJAMENTO_HIERARQUICO=0` desliga. */
export const planejamentoHabilitado = (): boolean => (process.env.RICKOS_PLANEJAMENTO_HIERARQUICO === '0' ? false : process.env.RICKOS_PLANEJAMENTO_HIERARQUICO === '1' || planejamentoMarcado)

/**
 * O planejamento depende das FKs nativas: só é habilitado junto com a integridade referencial corrigida
 * (RICKOS_INTEGRIDADE_REFERENCIAL=1). Sem ela, a abertura recusa a flag do planejamento.
 */
export function exigirIntegridadeParaPlanejamento(integridade: boolean): void {
  if (planejamentoHabilitado() && !integridade) throw new Error('[rickOS] RICKOS_PLANEJAMENTO_HIERARQUICO=1 exige RICKOS_INTEGRIDADE_REFERENCIAL=1 (as tabelas do planejamento dependem das FKs nativas).')
}
