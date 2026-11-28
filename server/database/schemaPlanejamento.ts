/**
 * Tabelas do planejamento curricular hierárquico (Estudo guiado → "Planejamento detalhado por fases").
 *
 * GATED: só são criadas quando `RICKOS_PLANEJAMENTO_HIERARQUICO=1`. Mesmo assim passam pela guarda
 * fail-closed de migração de `db.ts` (objetos novos num banco EXISTENTE exigem
 * `RICKOS_AUTORIZAR_MIGRACAO` exato e geram a cópia `pre-migracao-*.db` antes de gravar). Sem a flag,
 * nenhum banco muda — inclusive o real, enquanto a migração real não for autorizada.
 *
 * Desenho (docs/studies/PROPOSTA-PLANEJAMENTO-HIERARQUICO.md §12):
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
    profileId INTEGER,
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

  -- Integridade referencial INDEPENDENTE do PRAGMA foreign_keys: o db.export() do sql.js (saveDb) reabre a
  -- conexão e o pragma volta a 0, então as FKs declaradas acima não são aplicadas no banco vivo. Estes
  -- gatilhos reproduzem a existência do pai e as ações ON DELETE (no-op quando a FK nativa já agiu).
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plans_fk BEFORE INSERT ON study_v2_plans
  WHEN NOT EXISTS (SELECT 1 FROM study_topics WHERE id = NEW.topicId)
  BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY: tópico inexistente'); END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_fk BEFORE INSERT ON study_v2_plan_parts
  WHEN NOT EXISTS (SELECT 1 FROM study_v2_plans WHERE id = NEW.planId)
  BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY: plano inexistente'); END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plans_cascata AFTER DELETE ON study_topics
  BEGIN DELETE FROM study_v2_plans WHERE topicId = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_cascata AFTER DELETE ON study_v2_plans
  BEGIN DELETE FROM study_v2_plan_parts WHERE planId = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_run_nulo AFTER DELETE ON study_v2_runs
  BEGIN UPDATE study_v2_plan_parts SET runId = NULL WHERE runId = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plans_curriculo_nulo AFTER DELETE ON study_v2_curricula
  BEGIN UPDATE study_v2_plans SET curriculumId = NULL WHERE curriculumId = OLD.id; END;
`

export const planejamentoHabilitado = (): boolean => process.env.RICKOS_PLANEJAMENTO_HIERARQUICO === '1'
