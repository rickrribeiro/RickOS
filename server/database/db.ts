import type { Database, SqlJsStatic } from 'sql.js'
import { ambiente, dataDir } from '../config'
import path from 'path'
import fs from 'fs'
import crypto from 'crypto'
import os from 'os'
import { SCHEMA } from './schema'
import { seedAiLibrary } from './aiSeeds'
import { detectPaymentMethod, INVESTMENT_GROUPS } from '../../shared/finance'
import { DDL_PLANEJAMENTO, exigirIntegridadeParaPlanejamento, marcarPlanejamento, planejamentoHabilitado } from './schemaPlanejamento'
import { endurecerPermissoes } from '../permissoes'
import type { BancoSql } from './bancoSql'
import { adquirirTrava, arquivoCanonico, detemTrava, exigirTrava, liberarTrava } from './trava'
import { exigirPastaNaoSincronizada } from './pastaSincronizada'
import * as nativo from './nativo'
import { aplicarMigracoesDeModulos, migracoesDeModulos, passoDeMigracaoLegada, prepararMigracoesDeModulos } from './migracoesDeModulos'

/** sql.js (em memória, arquivo inteiro a cada gravação) ou node:sqlite (nativo, WAL). Ver motorDoBanco(). */
export type MotorBanco = 'sqljs' | 'nativo'
const MOTOR_PADRAO: MotorBanco = 'nativo'

/**
 * Motor do banco deste processo: o nativo. `RICKOS_MOTOR_BANCO=sqljs` existe só em Development/testes, enquanto o
 * motor sql.js é mantido temporariamente (testes diferenciais e produção de bancos "do sql.js" para os testes de
 * conversão; critérios de remoção em docs/operacao/persistencia.md). Nunca há troca automática de um motor para o
 * outro depois de uma falha. No Stable a variável é recusada (o motor é o do release; o sql.js nem está instalado).
 */
export function motorDoBanco(): MotorBanco {
  const v = process.env.RICKOS_MOTOR_BANCO
  if (!v) return MOTOR_PADRAO
  if (v !== 'sqljs' && v !== 'nativo') throw new Error(`[rickOS] RICKOS_MOTOR_BANCO="${v}" inválido (sqljs ou nativo)`)
  if (v !== MOTOR_PADRAO && ambiente() === 'stable') throw new Error('[rickOS] RICKOS_MOTOR_BANCO não é aceito no Stable: o motor é o do release.')
  return v
}

let db: Database | null = null
let dbPath: string
/** Motor nativo: a conexão de escrita (única) e a mesma conexão vista como BancoSql. */
let nativa: nativo.DatabaseSync | null = null
let nativaSql: BancoSql | null = null
/** Identidade do arquivo aberto pelo motor nativo: troca/remoção por fora é detectada antes de cada escrita. */
let identidade: { dev: number; ino: number } | null = null

/**
 * Lightweight migration runner keyed on `PRAGMA user_version`.
 * `SCHEMA` (CREATE TABLE IF NOT EXISTS) handles fresh databases; migrations
 * below carry schema changes to tables that already exist in older databases.
 * Each `run` must be idempotent (guarded) so re-runs are safe.
 */
interface Migration {
  version: number
  label: string
  run: (db: BancoSql) => void
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    label: 'tasks.secondaryTagId',
    run: (db) => {
      try {
        db.run('ALTER TABLE tasks ADD COLUMN secondaryTagId INTEGER REFERENCES tags(id) ON DELETE SET NULL;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 2,
    label: 'projects.claudeCommand',
    run: (db) => {
      try {
        db.run('ALTER TABLE projects ADD COLUMN claudeCommand TEXT;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 3,
    label: 'github_issues.local + body',
    run: (db) => {
      try {
        db.run('ALTER TABLE github_issues ADD COLUMN local INTEGER NOT NULL DEFAULT 0;')
      } catch {
        // column already exists
      }
      try {
        db.run('ALTER TABLE github_issues ADD COLUMN body TEXT;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 4,
    label: 'investment_history + backfill current month',
    run: (db) => {
      db.run(`CREATE TABLE IF NOT EXISTS investment_history (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        investmentId INTEGER NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
        month TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0
      );`)
      // Seed one snapshot for the current month from each investment's existing amount,
      // so the evolution chart has a starting point on already-populated databases.
      try {
        const now = new Date()
        const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
        db.run(
          `INSERT INTO investment_history (investmentId, month, amount)
           SELECT id, ?, amount FROM investments
           WHERE id NOT IN (SELECT investmentId FROM investment_history WHERE month = ?);`,
          [month, month]
        )
      } catch {
        // best-effort backfill
      }
    }
  },
  {
    version: 5,
    label: 'links.tags',
    run: (db) => {
      try {
        db.run("ALTER TABLE links ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';")
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 6,
    label: 'todos.aiGenerated',
    run: (db) => {
      try {
        db.run('ALTER TABLE todos ADD COLUMN aiGenerated INTEGER NOT NULL DEFAULT 0;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 7,
    label: 'tasks.studyNodeId',
    run: (db) => {
      try {
        db.run('ALTER TABLE tasks ADD COLUMN studyNodeId INTEGER;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 8,
    label: 'habit_entries.completedAt',
    run: (db) => {
      try {
        db.run('ALTER TABLE habit_entries ADD COLUMN completedAt TEXT;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 9,
    label: 'todos.recurrence',
    run: (db) => {
      try {
        db.run('ALTER TABLE todos ADD COLUMN recurrence TEXT;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 10,
    label: 'links.lastOpenedAt',
    run: (db) => {
      try {
        db.run('ALTER TABLE links ADD COLUMN lastOpenedAt TEXT;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 11,
    label: 'projects.localPath',
    run: (db) => {
      try {
        db.run('ALTER TABLE projects ADD COLUMN localPath TEXT;')
      } catch {
        // column already exists
      }
    }
  },
  {
    version: 12,
    label: 'projects business pipeline fields',
    run: (db) => {
      // existing projects (work repos) default to the "trabalho" stage
      try { db.run("ALTER TABLE projects ADD COLUMN stage TEXT NOT NULL DEFAULT 'trabalho';") } catch { /* exists */ }
      try { db.run('ALTER TABLE projects ADD COLUMN businessModel TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE projects ADD COLUMN pricing TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE projects ADD COLUMN audience TEXT;') } catch { /* exists */ }
    }
  },
  {
    version: 13,
    label: 'todos.type',
    run: (db) => {
      // existing tasks default to the "projeto" kind
      try { db.run("ALTER TABLE todos ADD COLUMN type TEXT NOT NULL DEFAULT 'projeto';") } catch { /* exists */ }
    }
  },
  {
    version: 14,
    label: 'study_review_log backfill from lastReviewedAt',
    run: (db) => {
      // Seed the append-only review log with one row per already-reviewed card,
      // so the heatmap isn't empty for existing databases. New reviews append going forward.
      try {
        db.run(
          `INSERT INTO study_review_log (flashcardId, topicId, rating, reviewedAt)
           SELECT id, topicId, NULL, lastReviewedAt
           FROM study_flashcards
           WHERE lastReviewedAt IS NOT NULL AND lastReviewedAt <> ''`
        )
      } catch {
        // table missing or already seeded
      }
    }
  },
  {
    version: 15,
    label: 'contacts.country + contacts.state',
    run: (db) => {
      try { db.run('ALTER TABLE contacts ADD COLUMN country TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE contacts ADD COLUMN state TEXT;') } catch { /* exists */ }
    }
  },
  {
    version: 16,
    label: 'Central de Projetos: situação, área, foco, ciclos, vínculos com timer/todos',
    run: (db) => {
      const cols: [string, string][] = [
        ['status', "TEXT NOT NULL DEFAULT 'incubadora'"], // incubadora|fila|foco|pausado|concluido|encerrado
        ['area', "TEXT NOT NULL DEFAULT 'pessoal'"], // pessoal | profissional
        ['priority', 'INTEGER NOT NULL DEFAULT 0'],
        ['finishLine', 'TEXT'],
        ['scope', 'TEXT'],
        ['futureIdeas', 'TEXT'],
        ['nextAction', 'TEXT'],
        ['nextActionAt', 'TEXT'],
        ['whereLeftOff', 'TEXT'],
        ['whereLeftOffAt', 'TEXT'],
        ['blocker', 'TEXT'],
        ['blockerNeed', 'TEXT'],
        ['pauseReason', 'TEXT'],
        ['resumeAt', 'TEXT'],
        ['resumeCondition', 'TEXT'],
        ['closeReason', 'TEXT'],
        ['retrospective', 'TEXT'],
        ['closedAt', 'TEXT'],
        ['statusChangedAt', 'TEXT'],
        ['continuous', 'INTEGER NOT NULL DEFAULT 0'],
        ['triagedAt', 'TEXT'],
        ['lastReviewedAt', 'TEXT'],
        ['createdAt', 'TEXT']
      ]
      for (const [c, def] of cols) {
        try { db.run(`ALTER TABLE projects ADD COLUMN ${c} ${def};`) } catch { /* exists */ }
      }
      try { db.run('ALTER TABLE project_milestones ADD COLUMN cycleId INTEGER;') } catch { /* exists */ }
      try { db.run('ALTER TABLE project_milestones ADD COLUMN description TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE tasks ADD COLUMN projectId INTEGER;') } catch { /* exists */ }
      try { db.run('ALTER TABLE tags ADD COLUMN projectId INTEGER;') } catch { /* exists */ }
      try { db.run('ALTER TABLE todos ADD COLUMN milestoneId INTEGER;') } catch { /* exists */ }
      try { db.run('ALTER TABLE todos ADD COLUMN doneAt TEXT;') } catch { /* exists */ }
      // Dados existentes: "trabalho" era área disfarçada de estágio → estágio indefinido (triagem decide).
      // "morto"/arquivado → encerrado. Projetos antigos entram na incubadora até a triagem.
      const now = new Date().toISOString()
      try {
        db.run("UPDATE projects SET status = 'encerrado', closedAt = COALESCE(closedAt, ?) WHERE archived = 1 OR stage = 'morto'", [now])
        db.run("UPDATE projects SET stage = '' WHERE stage IN ('trabalho', 'morto')")
        db.run('UPDATE projects SET createdAt = ? WHERE createdAt IS NULL', [now])
        db.run('UPDATE projects SET statusChangedAt = ? WHERE statusChangedAt IS NULL', [now])
        db.run("UPDATE todos SET doneAt = createdAt WHERE status = 'done' AND doneAt IS NULL")
      } catch {
        // best-effort backfill
      }
    }
  },
  {
    version: 17,
    label: 'Projetos: tamanho da próxima ação, dias da semana, changelog de ciclo',
    run: (db) => {
      const cols: [string, string, string][] = [
        ['projects', 'nextActionSize', 'TEXT'], // rapida (⚡ 15 min) | longa (🧠 2 h)
        ['projects', 'workDays', 'TEXT'], // JSON: [2,4] (0=dom … 6=sáb)
        ['projects', 'workStart', 'TEXT'], // HH:MM do bloco
        ['projects', 'workMinutes', 'INTEGER'],
        ['projects', 'calendarEventId', 'TEXT'], // evento recorrente no Google
        ['projects', 'calendarAccount', 'TEXT'],
        ['project_cycles', 'changelog', 'TEXT']
      ]
      for (const [t, c, def] of cols) {
        try { db.run(`ALTER TABLE ${t} ADD COLUMN ${c} ${def};`) } catch { /* exists */ }
      }
    }
  },
  {
    version: 18,
    label: 'Pessoas: prioridade e VIP (Central de Mensagens)',
    run: (db) => {
      const cols: [string, string][] = [
        ['priority', "TEXT NOT NULL DEFAULT 'normal'"], // alta | normal | baixa
        ['vip', 'INTEGER NOT NULL DEFAULT 0']
      ]
      for (const [c, def] of cols) {
        try { db.run(`ALTER TABLE contacts ADD COLUMN ${c} ${def};`) } catch { /* exists */ }
      }
    }
  },
  {
    version: 19,
    label: 'Prompt Runner: worktree por conversa, ramificação e anexos',
    run: (db) => {
      const cols: [string, string, string][] = [
        ['ai_conversations', 'useWorktree', 'INTEGER NOT NULL DEFAULT 0'],
        ['ai_conversations', 'worktreeBranch', 'TEXT'],
        ['ai_conversations', 'repoPath', 'TEXT'],
        ['ai_conversations', 'baseRef', 'TEXT'],
        ['ai_conversations', 'forkFrom', 'TEXT'],
        ['ai_conv_turns', 'attachments', "TEXT NOT NULL DEFAULT '[]'"]
      ]
      for (const [t, c, def] of cols) {
        try { db.run(`ALTER TABLE ${t} ADD COLUMN ${c} ${def};`) } catch { /* exists */ }
      }
    }
  },
  {
    version: 20,
    label: 'Prompt Runner: "visto" por conversa (resposta não lida, sincronizado entre aparelhos)',
    run: (db) => {
      try { db.run('ALTER TABLE ai_conversations ADD COLUMN seenAt TEXT;') } catch { /* exists */ }
      // o que já existia conta como lido
      try { db.run('UPDATE ai_conversations SET seenAt = updatedAt WHERE seenAt IS NULL;') } catch { /* tabela nova */ }
    }
  },
  {
    version: 21,
    label: 'Projetos: tags usadas ao "Trabalhar nisso"',
    run: (db) => {
      for (const c of ['workTagId', 'workTagId2']) {
        try { db.run(`ALTER TABLE projects ADD COLUMN ${c} INTEGER;`) } catch { /* exists */ }
      }
    }
  },
  {
    version: 22,
    label: 'Pessoas: tags padrão (só uma vez; apagar uma não a recria)',
    run: (db) => {
      const defaults: [string, string][] = [
        ['Familia', '#ef4444'],
        ['Profissional', '#6366f1'],
        ['Amigo', '#22c55e'],
        ['Das antigas', '#64748b'],
        ['Squad Busters', '#f59e0b'],
        ['Jogos', '#a855f7'],
        ['Facul', '#06b6d4'],
        ['Viagem', '#ec4899']
      ]
      const now = new Date().toISOString()
      for (const [name, color] of defaults) {
        try {
          const st = db.prepare('INSERT OR IGNORE INTO labels (name, color, createdAt) VALUES (?, ?, ?)')
          st.run([name, color, now])
          st.free()
        } catch { /* tabela ausente */ }
      }
    }
  },
  {
    version: 23,
    label: 'Notificações: "Execução de IA concluída/falhou" vão para a aba Claude',
    run: (db) => {
      try {
        db.run("UPDATE notifications SET source = 'claude' WHERE source = 'ia' AND title LIKE '%Execução de IA%';")
      } catch { /* tabela ausente */ }
    }
  },
  {
    version: 24,
    label: 'Projetos: próxima ação vinculada a uma tarefa',
    run: (db) => {
      try { db.run('ALTER TABLE projects ADD COLUMN nextActionTodoId INTEGER;') } catch { /* exists */ }
    }
  },
  {
    version: 25,
    label: 'Central de Mensagens: fixar conversa no topo',
    run: (db) => {
      try { db.run('ALTER TABLE chat_org ADD COLUMN pinnedAt TEXT;') } catch { /* exists ou tabela ausente */ }
    }
  },
  {
    version: 26,
    label: 'Investimentos: encerrar a partir de um mês (snapshot closed)',
    run: (db) => {
      try { db.run('ALTER TABLE investment_history ADD COLUMN closed INTEGER NOT NULL DEFAULT 0;') } catch { /* exists */ }
    }
  },
  {
    version: 27,
    label: 'Transações: ignorar lançamento nos cálculos (ex.: pagamento de fatura)',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN ignoredReason TEXT;') } catch { /* exists */ }
    }
  },
  {
    version: 28,
    label: 'Transações: id externo (Pluggy), assinatura do banco e status pendente',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN externalId TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE transactions ADD COLUMN externalSig TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE transactions ADD COLUMN pending INTEGER NOT NULL DEFAULT 0;') } catch { /* exists */ }
      try { db.run('CREATE INDEX IF NOT EXISTS idx_transactions_external ON transactions(externalId);') } catch { /* tabela ausente */ }
    }
  },
  {
    version: 29,
    label: 'Transações: movimentação de investimento (aplicação/resgate) fora de receitas/gastos',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN investment INTEGER NOT NULL DEFAULT 0;') } catch { /* exists */ }
    }
  },
  {
    version: 30,
    label: 'Transações: transferência entre contas próprias fora de receitas/gastos',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN transfer INTEGER NOT NULL DEFAULT 0;') } catch { /* exists */ }
    }
  },
  {
    version: 31,
    label: 'Transações: forma de pagamento (preenche as existentes pela descrição)',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN paymentMethod TEXT;') } catch { /* exists */ }
      try {
        const sel = db.prepare('SELECT id, description FROM transactions WHERE paymentMethod IS NULL')
        const rows: { id: number; description: string | null }[] = []
        while (sel.step()) rows.push(sel.getAsObject() as unknown as { id: number; description: string | null })
        sel.free()
        const upd = db.prepare('UPDATE transactions SET paymentMethod = ? WHERE id = ?')
        for (const r of rows) {
          const pm = detectPaymentMethod(r.description)
          if (pm) upd.run([pm, r.id])
        }
        upd.free()
      } catch { /* tabela ausente */ }
    }
  },
  {
    version: 32,
    label: 'Transações: desfaz "depósito" detectado em nome de loja (regra mais estrita)',
    run: (db) => {
      try {
        const sel = db.prepare("SELECT id, description FROM transactions WHERE paymentMethod = 'deposito' AND externalId IS NULL")
        const ids: number[] = []
        while (sel.step()) {
          const r = sel.getAsObject() as unknown as { id: number; description: string | null }
          if (detectPaymentMethod(r.description) !== 'deposito') ids.push(r.id)
        }
        sel.free()
        for (const id of ids) db.run('UPDATE transactions SET paymentMethod = NULL WHERE id = ?', [id])
      } catch { /* tabela ausente */ }
    }
  },
  {
    version: 33,
    label: 'Investimentos: vínculo com o Open Finance (id externo, nome original e detalhes)',
    run: (db) => {
      try { db.run('ALTER TABLE investments ADD COLUMN externalId TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE investments ADD COLUMN externalName TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE investments ADD COLUMN details TEXT;') } catch { /* exists */ }
    }
  },
  {
    version: 34,
    label: 'Categorias: receita fixa (salário) × extra; "Salário" já marcada',
    run: (db) => {
      try { db.run('ALTER TABLE categories ADD COLUMN fixedIncome INTEGER NOT NULL DEFAULT 0;') } catch { /* exists */ }
      try { db.run("UPDATE categories SET fixedIncome = 1 WHERE id = 1 AND type = 'income';") } catch { /* tabela ausente */ }
    }
  },
  {
    version: 35,
    label: 'Transações: recorrente (detecção automática + exceções por estabelecimento)',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN recurring INTEGER NOT NULL DEFAULT 0;') } catch { /* exists */ }
    }
  },
  {
    version: 36,
    label: 'Transações: número da parcela (n de N) vindo do Open Finance',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN installmentNumber INTEGER;') } catch { /* exists */ }
      try { db.run('ALTER TABLE transactions ADD COLUMN installmentTotal INTEGER;') } catch { /* exists */ }
    }
  },
  {
    version: 37,
    label: 'Contas: vínculo com a conta do Open Finance (id externo e última sincronização)',
    run: (db) => {
      try { db.run('ALTER TABLE accounts ADD COLUMN externalId TEXT;') } catch { /* exists */ }
      try { db.run('ALTER TABLE accounts ADD COLUMN syncedAt TEXT;') } catch { /* exists */ }
    }
  },
  {
    version: 38,
    label: 'Transações: estorno pareado com a compra (refundOf; -1 = não parear)',
    run: (db) => {
      try { db.run('ALTER TABLE transactions ADD COLUMN refundOf INTEGER;') } catch { /* exists */ }
    }
  },
  {
    version: 39,
    label: 'Contas: saldo por mês (histórico) — registra o saldo atual das contas do Open Finance no mês da última sync',
    run: (db) => {
      try {
        db.run(`CREATE TABLE IF NOT EXISTS account_balance_history (
          accountId INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          month TEXT NOT NULL,
          balance REAL NOT NULL,
          syncedAt TEXT NOT NULL,
          PRIMARY KEY (accountId, month)
        );`)
        db.run(`INSERT OR IGNORE INTO account_balance_history (accountId, month, balance, syncedAt)
                SELECT id, substr(syncedAt, 1, 7), balance, syncedAt FROM accounts WHERE externalId IS NOT NULL AND syncedAt IS NOT NULL;`)
      } catch { /* tabela ausente */ }
    }
  },
  {
    version: 40,
    label: 'Investimentos: movimentações do Open Finance (aportes, resgates, proventos, impostos)',
    run: (db) => {
      try {
        db.run(`CREATE TABLE IF NOT EXISTS investment_movements (
          externalId TEXT PRIMARY KEY,
          externalInvestmentId TEXT NOT NULL,
          investmentName TEXT,
          investmentKind TEXT,
          date TEXT NOT NULL,
          type TEXT NOT NULL,
          movementType TEXT,
          amount REAL NOT NULL,
          netAmount REAL,
          quantity REAL
        );`)
      } catch { /* exists */ }
    }
  },
  {
    version: 41,
    label: 'Investimentos: grupos dinâmicos (padrão + criados pelo usuário) e grupo escolhido por investimento',
    run: (db) => {
      try {
        db.run(`CREATE TABLE IF NOT EXISTS investment_groups (
          key TEXT PRIMARY KEY,
          label TEXT NOT NULL,
          icon TEXT NOT NULL DEFAULT '📦',
          sortOrder INTEGER NOT NULL DEFAULT 0,
          builtin INTEGER NOT NULL DEFAULT 0
        );`)
      } catch { /* exists */ }
      INVESTMENT_GROUPS.forEach((g, i) => {
        const stmt = db.prepare('INSERT OR IGNORE INTO investment_groups (key, label, icon, sortOrder, builtin) VALUES (?, ?, ?, ?, 1)')
        stmt.run([g.id, g.label, g.icon, g.id === 'outros' ? 1000 : (i + 1) * 10])
        stmt.free()
      })
      try {
        db.run('ALTER TABLE investments ADD COLUMN groupKey TEXT')
      } catch { /* exists */ }
    }
  },
  {
    version: 42,
    label: 'Contas: saldo separado (manual, por mês) — o Open Finance do Nubank não manda',
    run: (db) => {
      try {
        db.run(`CREATE TABLE IF NOT EXISTS account_reserved_history (
          accountId INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
          month TEXT NOT NULL,
          amount REAL NOT NULL,
          updatedAt TEXT NOT NULL,
          PRIMARY KEY (accountId, month)
        );`)
      } catch { /* exists */ }
    }
  },
  {
    version: 43,
    label: 'Chamadas de IA: motor escolhido pelo usuário (claude-code | codex | gemini)',
    run: (db) => {
      try {
        db.run('ALTER TABLE ai_chamadas ADD COLUMN motor TEXT')
      } catch { /* exists */ }
    }
  },
  {
    version: 44,
    label: 'Chamadas de IA: modelo e effort escolhidos pelo usuário (valem para o motor em uso)',
    run: (db) => {
      try {
        db.run('ALTER TABLE ai_chamadas ADD COLUMN modelo TEXT')
      } catch { /* exists */ }
      try {
        db.run('ALTER TABLE ai_chamadas ADD COLUMN effort TEXT')
      } catch { /* exists */ }
    }
  },
  {
    version: 45,
    label: 'Estudos v2: idiomas, cartões por direção, categorias, origem dos nós',
    run: (db) => {
      const add = (sql: string): void => {
        try {
          db.run(sql)
        } catch { /* exists */ }
      }
      add("ALTER TABLE study_topics ADD COLUMN kind TEXT NOT NULL DEFAULT 'general'")
      add('ALTER TABLE study_topics ADD COLUMN targetLanguage TEXT')
      add('ALTER TABLE study_topics ADD COLUMN explanationLanguage TEXT')
      add('ALTER TABLE study_topics ADD COLUMN goal TEXT')
      add('ALTER TABLE study_topics ADD COLUMN reviewWhenArchived INTEGER NOT NULL DEFAULT 0')
      add("ALTER TABLE study_topics ADD COLUMN readingMode TEXT NOT NULL DEFAULT 'hidden'")
      add("ALTER TABLE study_nodes ADD COLUMN origin TEXT NOT NULL DEFAULT 'manual'")
      add('ALTER TABLE study_nodes ADD COLUMN planId INTEGER')
      add("ALTER TABLE study_flashcards ADD COLUMN cardType TEXT NOT NULL DEFAULT 'basic'")
      add('ALTER TABLE study_flashcards ADD COLUMN categoryId INTEGER')
      add('ALTER TABLE study_flashcards ADD COLUMN language TEXT')
      add('ALTER TABLE study_flashcards ADD COLUMN example TEXT')
      add('ALTER TABLE study_flashcards ADD COLUMN reading TEXT')
      add('ALTER TABLE study_flashcards ADD COLUMN variants TEXT')
      add('ALTER TABLE study_flashcards ADD COLUMN drill TEXT')
      add("ALTER TABLE study_flashcards ADD COLUMN status TEXT NOT NULL DEFAULT 'active'")
      add('ALTER TABLE study_review_log ADD COLUMN direction TEXT')
      add('ALTER TABLE study_review_log ADD COLUMN stateId INTEGER')
      // Agenda existente vira a direção "forward" de cada cartão, com o histórico SM-2 intacto.
      // introducedAt: cartão já revisado conta como introduzido (não consome a cota de novos).
      db.run(`INSERT OR IGNORE INTO study_card_states
        (cardId, direction, easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, introducedAt, suspended)
        SELECT id, 'forward', easeFactor, intervalDays, repetitions, nextReviewAt, lastReviewedAt, lastReviewedAt, 0
        FROM study_flashcards`)
      db.run("UPDATE study_review_log SET direction = 'forward' WHERE direction IS NULL")
      const now = new Date().toISOString()
      ;['vocabulário', 'expressão', 'gramática', 'escrita', 'pronúncia', 'conceito'].forEach((name, i) => {
        const st = db.prepare('INSERT OR IGNORE INTO study_card_categories (name, sortOrder, createdAt) VALUES (?, ?, ?)')
        st.run([name, (i + 1) * 10, now])
        st.free()
      })
    }
  },
  {
    version: 46,
    label: 'Estudos: uid estável do tópico (pasta na exportação/Git e restauração sem duplicar)',
    run: (db) => {
      try {
        db.run('ALTER TABLE study_topics ADD COLUMN uid TEXT')
      } catch { /* exists */ }
      db.run("UPDATE study_topics SET uid = lower(hex(randomblob(8))) WHERE uid IS NULL OR uid = ''")
    }
  },
  {
    version: 47,
    label: 'Estudos: ponto de partida do tópico (o que já consigo fazer sozinho nesse assunto)',
    run: (db) => {
      for (const sql of ['ALTER TABLE study_topics ADD COLUMN startMode TEXT', 'ALTER TABLE study_topics ADD COLUMN startText TEXT']) {
        try {
          db.run(sql)
        } catch { /* exists */ }
      }
    }
  },
  {
    version: 48,
    label: 'Estudos v2 (piloto): motor pedagógico por tópico e projeção das unidades na árvore',
    run: (db) => {
      // As tabelas study_v2_* nascem no SCHEMA (CREATE IF NOT EXISTS); aqui só colunas em tabelas existentes.
      for (const sql of [
        'ALTER TABLE study_topics ADD COLUMN engine TEXT',
        'ALTER TABLE study_nodes ADD COLUMN v2EntityUid TEXT',
        'ALTER TABLE study_nodes ADD COLUMN v2CurriculumId INTEGER',
        'ALTER TABLE study_nodes ADD COLUMN v2Archived INTEGER NOT NULL DEFAULT 0'
      ]) {
        try {
          db.run(sql)
        } catch { /* exists */ }
      }
    }
  },
  {
    version: 49,
    label: 'Entretenimento: favorito e capa da franquia',
    run: (db) => {
      for (const sql of ['ALTER TABLE ent_franchises ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0', 'ALTER TABLE ent_franchises ADD COLUMN cover TEXT']) {
        try {
          db.run(sql)
        } catch { /* exists */ }
      }
    }
  },
  {
    version: 50,
    label: 'Links V2: finalidade, arquivamento, metadados, busca e tags reutilizáveis (LK-102)',
    // Aditiva, num SAVEPOINT; erro inesperado propaga (nada de try/catch genérico). Código: server/links/migracao.ts,
    // entregue pelo manifesto do módulo links (passosDeMigracaoLegada), para o banco não importar o domínio.
    run: (db) => passoDeMigracaoLegada(50)(db)
  },
  {
    version: 51,
    label: 'Links V2: origem das importações (importId, originGroup) (LK-303)',
    run: (db) => passoDeMigracaoLegada(51)(db)
  },
  {
    version: 52,
    label: 'Links V2: recorrência, consumo e fila prioritária (L4)',
    run: (db) => passoDeMigracaoLegada(52)(db)
  },
  {
    version: 53,
    label: 'Agentes: projeto opcional (agrupamento por projeto; sem projeto = genérico)',
    run: (db) => {
      try {
        db.run('ALTER TABLE agents ADD COLUMN projectId INTEGER')
      } catch { /* exists */ }
    }
  }
]

function getUserVersion(database: BancoSql): number {
  const res = database.exec('PRAGMA user_version')
  const v = res[0]?.values?.[0]?.[0]
  return typeof v === 'number' ? v : 0
}

function runMigrations(database: BancoSql): void {
  const current = getUserVersion(database)
  const target = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0)
  if (current >= target) return
  for (const m of MIGRATIONS) {
    if (m.version > current) m.run(database)
  }
  // target is derived from our own literal array → safe to inline (PRAGMA can't bind params)
  database.run(`PRAGMA user_version = ${target}`)
}

/**
 * Categorias padrão de Finanças. Antes ficavam no SCHEMA com INSERT OR IGNORE e voltavam a cada
 * boot depois de apagadas. Agora: banco novo (sem categorias) recebe as padrão uma vez e grava a
 * marca `finance_categories_seeded`; banco existente só ganha a marca. "Outros" (id 6) é a
 * exceção: é a categoria padrão das importações e das regras (FALLBACK_CATEGORY_ID), então
 * continua garantida.
 */
function seedFinanceCategories(database: BancoSql): void {
  const flag = database.exec("SELECT 1 FROM settings WHERE key = 'finance_categories_seeded'")
  if (!flag[0]?.values?.length) {
    const any = database.exec('SELECT 1 FROM categories LIMIT 1')
    if (!any[0]?.values?.length) {
      database.run(`
        INSERT OR IGNORE INTO categories (id, name, type, color) VALUES (1, 'Salário', 'income', '#22c55e');
        INSERT OR IGNORE INTO categories (id, name, type, color) VALUES (2, 'Alimentação', 'expense', '#f59e0b');
        INSERT OR IGNORE INTO categories (id, name, type, color) VALUES (3, 'Transporte', 'expense', '#3b82f6');
        INSERT OR IGNORE INTO categories (id, name, type, color) VALUES (4, 'Moradia', 'expense', '#8b5cf6');
        INSERT OR IGNORE INTO categories (id, name, type, color) VALUES (5, 'Lazer', 'expense', '#ec4899');
      `)
      // banco novo: o Salário semeado já nasce como receita fixa (como a migração faz nos antigos)
      database.run("UPDATE categories SET fixedIncome = 1 WHERE id = 1 AND type = 'income'")
    }
    database.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('finance_categories_seeded', '1')")
  }
  database.run("INSERT OR IGNORE INTO categories (id, name, type, color) VALUES (6, 'Outros', 'expense', '#6b7280')")
}

// Abertura em andamento: chamadas simultâneas na primeira vez esperam a MESMA abertura.
// (Sem isso, cada uma criava sua própria instância e as escritas de uma se perdiam.)
let opening: Promise<unknown> | null = null

/** Operação que tornou o banco temporariamente indisponível (substituição em andamento), ou null. */
let bloqueio: string | null = null
/** Só server/database/substituicao.ts: impede aberturas/gravações enquanto troca o arquivo. */
export function bloquearBanco(motivo: string | null): void {
  bloqueio = motivo
}

/** Banco aberto (abre na primeira chamada), no formato BancoSql — só server/database/** e infraestrutura. */
export async function getDb(): Promise<BancoSql> {
  return motorDoBanco() === 'nativo' ? (await abrirNativa(), nativaSql!) : getDbSqlJs()
}

/** Conexão nativa aberta (motor nativo). */
export async function abrirNativa(): Promise<nativo.DatabaseSync> {
  if (bloqueio) throw new Error(`[rickOS] ${bloqueio}: o banco está temporariamente indisponível; tente de novo em instantes.`)
  if (encerrado) throw new Error('[rickOS] O servidor está encerrando: o banco já foi fechado e não reabre neste processo.')
  if (falhaPersistencia) throw erroDePersistencia()
  if (nativa) return nativa
  if (!opening) opening = openDb().finally(() => (opening = null))
  await opening
  return nativa!
}

/** O banco do sql.js (motor sql.js). */
export async function getDbSqlJs(): Promise<Database> {
  if (bloqueio) throw new Error(`[rickOS] ${bloqueio}: o banco está temporariamente indisponível; tente de novo em instantes.`)
  if (encerrado) throw new Error('[rickOS] O servidor está encerrando: o banco já foi fechado e não reabre neste processo.')
  if (falhaPersistencia) throw erroDePersistencia()
  if (db) return db
  if (!opening) {
    opening = openDb().finally(() => {
      opening = null
    })
  }
  return opening as Promise<Database>
}

/**
 * Motor sql.js: carregado sob demanda e só em Development/testes (dependência de desenvolvimento; o release
 * Stable não o instala). Mantido temporariamente — ver "Motor sql.js: situação" em docs/operacao/persistencia.md.
 */
async function carregarSql(): Promise<SqlJsStatic> {
  let mod: { default: (c?: { locateFile?: () => string }) => Promise<SqlJsStatic> }
  try {
    mod = await import('sql.js')
  } catch {
    throw new Error('[rickOS] o motor sql.js não está instalado neste build (só existe em Development/testes); use o motor nativo.')
  }
  const wasmPath = path.join(path.dirname(require.resolve('sql.js')), 'sql-wasm.wasm')
  return mod.default({ locateFile: () => wasmPath })
}

/** SCHEMA, migrações e (com o planejamento ligado) as tabelas do planejamento — o que a abertura aplica. */
function aplicarSchema(database: BancoSql, integridade = integridadeReferencial()): void {
  database.run(SCHEMA)
  runMigrations(database)
  // migrações por módulo (manifestos; server/database/migracoesDeModulos.ts): nada pendente = nada muda
  aplicarMigracoesDeModulos(database, VERSAO_LEGADA, migracoesDeModulos())
  // tabelas do planejamento por fases: só com a flag (e com a cópia pré-migração)
  exigirIntegridadeParaPlanejamento(integridade)
  if (planejamentoHabilitado()) database.run(DDL_PLANEJAMENTO)
}

// ── Marcas no próprio banco (2026-11-29) ──────────────────────────────────────
// A integridade referencial e o planejamento por fases, uma vez ativados neste banco (abertura com a variável
// = 1 e, para a integridade, foreign_key_check = 0), ficam registrados em `settings` e valem em qualquer forma
// de iniciar (dev:web, Electron, servidor embutido) sem depender de lembrar a variável. Rollback explícito:
// a variável = 0 desliga nesta execução; apagar a linha em settings desliga de vez.
const MARCA_INTEGRIDADE = 'rickos_integridade_referencial'
const MARCA_PLANEJAMENTO = 'rickos_planejamento_hierarquico'
let integridadeMarcada = false
const lerMarca = (database: BancoSql, chave: string): boolean => {
  try {
    return database.exec(`SELECT value FROM settings WHERE key = '${chave}'`)[0]?.values?.[0]?.[0] === '1'
  } catch {
    return false
  }
}
const gravarMarca = (database: BancoSql, chave: string): void => void database.run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [chave, '1'])

async function openDb(): Promise<unknown> {
  await prepararMigracoesDeModulos() // antes de tudo: a compatibilidade depende do nível de schema deste build
  // caminho canônico: um link simbólico para a pasta ou para o arquivo dá a mesma trava e o mesmo destino
  dbPath = arquivoCanonico(dbFilePath())
  const motor = motorDoBanco()
  const SQL = motor === 'sqljs' ? await carregarSql() : null
  falhaPersistencia = null

  // um único processo escritor por arquivo, sempre (independe da integridade referencial): recusa antes de ler
  const jaDetinha = detemTrava(dbPath)
  adquirirTrava(dbPath)
  ultimaMarca = null
  endurecerPermissoes(path.dirname(dbPath)) // só o dono lê banco, chave, sessões, cópias e logs
  try {
    return SQL ? abrirComTrava(SQL) : abrirNativoComTrava()
  } catch (e) {
    // falha de inicialização não deixa trava presa (nem banco meio aberto)
    db = null
    nativa = null
    nativaSql = null
    if (!jaDetinha) liberarTrava(dbPath)
    throw e
  }
}

function abrirComTrava(SQL: SqlJsStatic): Database {
  const existia = fs.existsSync(dbPath)
  const bytes = existia ? fs.readFileSync(dbPath) : null
  // compatibilidade ANTES de qualquer migração, seed, criação de tabela, settings ou gravação
  if (bytes) exigirCompatibilidade(avaliarCabecalho(bytes), ambiente())
  const fresh = bytes ? new SQL.Database(bytes) : new SQL.Database()
  ultimaMarca = marca(dbPath) // o que foi lido: mudança por fora até a 1ª gravação também é divergência
  // banco existente corrompido nunca é migrado nem regravado (o export o substituiria): quick_check antes de tudo
  if (bytes) {
    let qc: string
    try {
      qc = String(fresh.exec('PRAGMA quick_check')[0]?.values?.[0]?.[0] ?? '')
    } catch (e) {
      qc = e instanceof Error ? e.message : String(e)
    }
    if (qc !== 'ok') {
      fresh.close()
      throw new ErroDeCompatibilidade(`O banco não passou no quick_check (${qc.slice(0, 200)}): recusado para não regravar um arquivo corrompido.`)
    }
  }
  integridadeMarcada = lerMarca(fresh, MARCA_INTEGRIDADE)
  marcarPlanejamento(lerMarca(fresh, MARCA_PLANEJAMENTO))

  configurarConexao(fresh, true)
  const antes = { versao: getUserVersion(fresh), objetos: objetosDoSchema(fresh) }
  aplicarSchema(fresh)
  // Banco EXISTENTE que muda de schema (migração nova ou objeto novo do SCHEMA): cópia do arquivo
  // antes do primeiro save, para poder voltar atrás.
  const mudanca = existia ? mudancaDeSchema(antes, { versao: getUserVersion(fresh), objetos: objetosDoSchema(fresh) }) : null
  if (mudanca) {
    const copia = backupAntesDaMigracao(dbPath, mudanca)
    console.log(`[rickOS] schema ${mudanca.de}->${mudanca.para}${mudanca.objetosNovos.length ? ` (+${mudanca.objetosNovos.length} objeto(s))` : ''}; cópia anterior em ${copia}`)
    avisarFimDaReversaoDeMotor(mudanca, copia)
  }
  seedFinanceCategories(fresh)
  seedAiLibrary(fresh)

  // ativação persistente (só pela variável = 1; nunca por conta própria)
  if (process.env.RICKOS_INTEGRIDADE_REFERENCIAL === '1' && !integridadeMarcada) {
    const violacoes = fresh.exec('PRAGMA foreign_key_check')[0]?.values.length ?? 0
    if (violacoes === 0) {
      gravarMarca(fresh, MARCA_INTEGRIDADE)
      integridadeMarcada = true
    } else console.warn(`[rickOS] integridade referencial ligada só nesta execução: ${violacoes} violação(ões) de FK impedem registrá-la no banco.`)
  }
  if (process.env.RICKOS_PLANEJAMENTO_HIERARQUICO === '1' && !lerMarca(fresh, MARCA_PLANEJAMENTO) && objetosDoSchema(fresh).includes('table:study_v2_plans')) {
    gravarMarca(fresh, MARCA_PLANEJAMENTO)
    marcarPlanejamento(true)
  }

  db = fresh
  saveDb()

  return fresh
}

/** Os 100 bytes do cabeçalho (sem ler o banco inteiro). */
function lerCabecalho(arquivo: string): Uint8Array {
  const fd = fs.openSync(arquivo, 'r')
  try {
    const b = Buffer.alloc(100)
    return b.subarray(0, fs.readSync(fd, b, 0, 100, 0))
  } finally {
    fs.closeSync(fd)
  }
}

const valorPragma = (d: nativo.DatabaseSync, sql: string): unknown => Object.values((d.prepare(sql).get() as object | undefined) ?? {})[0]

/**
 * Abertura pelo motor nativo (node:sqlite, WAL). Mesmas guardas e mesma ordem da abertura do sql.js:
 *  1. disco local (o WAL não roda em sistema de arquivos remoto) e fora de pasta sincronizada (iCloud, File Provider…);
 *  2. cabeçalho (vazio, não-SQLite, schema futuro; Stable sem autorização) ANTES de abrir;
 *  3. com o arquivo aberto: user_version autoritativo (um WAL pendente pode ter versão mais nova que o cabeçalho)
 *     e quick_check — recusa sem gravar nada;
 *  4. ensaio do schema/migrações numa transação desfeita (ROLLBACK), ainda no journal mode original, para saber
 *     se o schema muda (uma migração que falha aqui deixa o arquivo intacto); se muda, cópia pré-migração consistente;
 *  5. banco que ainda não está em WAL (vindo do sql.js): cópia `pre-conversao-nativo-*.db` antes de ativar o WAL;
 *  6. WAL + durabilidade do perfil (nativo.configurarDurabilidade);
 *  7. schema, migrações, seeds e marcas numa ÚNICA transação (queda no meio = nada aplicado);
 *  8. PRAGMA foreign_keys conforme a política (integridadeReferencial()), nunca o padrão do driver.
 */
function abrirNativoComTrava(): BancoSql {
  nativo.exigirSistemaDeArquivosLocal(path.dirname(dbPath))
  exigirPastaNaoSincronizada(path.dirname(dbPath)) // iCloud/Dropbox/File Provider: o WAL não pode ser separado do banco
  const existia = fs.existsSync(dbPath)
  if (existia) exigirCompatibilidade(avaliarCabecalho(lerCabecalho(dbPath)), ambiente())
  // durante schema e migrações as FKs ficam ligadas (como na abertura do sql.js); depois, a política
  const d = nativo.abrir(dbPath, { fk: true })
  try {
    const b = nativo.bancoSql(d)
    if (existia) {
      exigirCompatibilidade({ situacao: 'ok', versao: getUserVersion(b) }, ambiente())
      let qc: string
      try {
        qc = String(valorPragma(d, 'PRAGMA quick_check') ?? '')
      } catch (e) {
        qc = e instanceof Error ? e.message : String(e)
      }
      if (qc !== 'ok') throw new ErroDeCompatibilidade(`O banco não passou no quick_check (${qc.slice(0, 200)}): recusado para não regravar um arquivo corrompido.`)
    }
    integridadeMarcada = lerMarca(b, MARCA_INTEGRIDADE)
    marcarPlanejamento(lerMarca(b, MARCA_PLANEJAMENTO))

    // ensaio ANTES de qualquer mudança no arquivo (inclusive a do journal mode): uma migração que falha aqui
    // deixa o arquivo byte a byte como estava
    const antes = { versao: getUserVersion(b), objetos: objetosDoSchema(b) }
    let mudanca: MudancaDeSchema | null = null
    d.exec('BEGIN IMMEDIATE')
    try {
      aplicarSchema(b)
      mudanca = existia ? mudancaDeSchema(antes, { versao: getUserVersion(b), objetos: objetosDoSchema(b) }) : null
    } finally {
      d.exec('ROLLBACK')
    }
    if (mudanca) {
      const copia = backupAntesDaMigracao(dbPath, mudanca, d)
      console.log(`[rickOS] schema ${mudanca.de}->${mudanca.para}${mudanca.objetosNovos.length ? ` (+${mudanca.objetosNovos.length} objeto(s))` : ''}; cópia anterior em ${copia}`)
      avisarFimDaReversaoDeMotor(mudanca, copia)
    }
    if (existia && String(valorPragma(d, 'PRAGMA journal_mode')).toLowerCase() !== 'wal') {
      const copia = path.join(path.dirname(dbPath), `pre-conversao-nativo-${carimboLocal()}-${crypto.randomBytes(3).toString('hex')}.db`)
      nativo.copiaConsistente(d, copia)
      console.log(`[rickOS] primeira abertura pelo motor nativo: cópia do banco anterior em ${copia}`)
    }
    nativo.configurarDurabilidade(d)

    d.exec('BEGIN IMMEDIATE')
    try {
      aplicarSchema(b)
      seedFinanceCategories(b)
      seedAiLibrary(b)
      if (process.env.RICKOS_INTEGRIDADE_REFERENCIAL === '1' && !integridadeMarcada) {
        const violacoes = b.exec('PRAGMA foreign_key_check')[0]?.values.length ?? 0
        if (violacoes === 0) {
          gravarMarca(b, MARCA_INTEGRIDADE)
          integridadeMarcada = true
        } else console.warn(`[rickOS] integridade referencial ligada só nesta execução: ${violacoes} violação(ões) de FK impedem registrá-la no banco.`)
      }
      if (process.env.RICKOS_PLANEJAMENTO_HIERARQUICO === '1' && !lerMarca(b, MARCA_PLANEJAMENTO) && objetosDoSchema(b).includes('table:study_v2_plans')) {
        gravarMarca(b, MARCA_PLANEJAMENTO)
        marcarPlanejamento(true)
      }
      d.exec('COMMIT')
    } catch (e) {
      try {
        d.exec('ROLLBACK')
      } catch {
        /* já desfeita */
      }
      throw e
    }
    d.exec(`PRAGMA foreign_keys = ${integridadeReferencial() ? 'ON' : 'OFF'}`)
    if (integridadeReferencial() && valorPragma(d, 'PRAGMA foreign_keys') !== 1) throw new Error('[rickOS] PRAGMA foreign_keys não ficou ativo na conexão.')
    // banco, WAL e índice compartilhado: só o dono lê (o SQLite cria -wal/-shm com o modo do banco)
    for (const f of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) if (fs.existsSync(f)) fs.chmodSync(f, fs.statSync(f).mode & 0o600)
    const st = fs.statSync(dbPath)
    identidade = { dev: st.dev, ino: st.ino }
    nativa = d
    nativaSql = b
    return b
  } catch (e) {
    try {
      d.close()
    } catch {
      /* já fechada */
    }
    throw e
  }
}

export const carimboLocal = (): string => {
  const now = new Date()
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
}

/** PRAGMAs efetivos da conexão nativa aberta (null no motor sql.js ou com o banco fechado). */
export const pragmasDoBanco = (): Record<string, unknown> | null => (nativa ? nativo.pragmasEfetivos(nativa) : null)

/**
 * O que abrir este arquivo mudaria no schema, sem gravar nada no arquivo: tira uma cópia consistente (VACUUM INTO,
 * inclui o que está no WAL) numa pasta temporária, aplica nela o mesmo SCHEMA/migrações/DDL numa transação
 * desfeita e apaga a cópia. Serve para ver o conjunto exato antes de abrir. Vale para banco do sql.js e do nativo.
 */
export async function previsaoDeMigracao(arquivo: string): Promise<MudancaDeSchema | null> {
  await prepararMigracoesDeModulos()
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-previsao-'))
  try {
    const copia = path.join(pasta, 'previsao.db')
    const origem = nativo.abrir(arquivo, { fk: false, somenteLeitura: true })
    try {
      origem.prepare('VACUUM INTO ?').run(copia)
    } finally {
      origem.close()
    }
    const d = nativo.abrir(copia, { fk: true })
    try {
      const b = nativo.bancoSql(d)
      const antes = { versao: getUserVersion(b), objetos: objetosDoSchema(b) }
      // a integridade deste ARQUIVO: variável ou a marca gravada nele (como a abertura faria)
      const env = process.env.RICKOS_INTEGRIDADE_REFERENCIAL
      d.exec('BEGIN')
      try {
        aplicarSchema(b, env === '0' ? false : env === '1' || lerMarca(b, MARCA_INTEGRIDADE))
        return mudancaDeSchema(antes, { versao: getUserVersion(b), objetos: objetosDoSchema(b) })
      } finally {
        d.exec('ROLLBACK')
      }
    } finally {
      d.close()
    }
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
}

// ── Migrações: cópia automática ───────────────────────────────────────────────
//
// Abrir um banco EXISTENTE cujo schema muda (user_version menor que o alvo, ou objeto novo criado pelo
// SCHEMA) grava antes `pre-migracao-v<de>-v<para>-<data>.db` ao lado do arquivo. Até 2026-11-30 isso
// também exigia RICKOS_AUTORIZAR_MIGRACAO (guarda fail-closed); a exigência foi removida a pedido.

/**
 * Última migração CENTRAL (MIGRATIONS, congeladas: migração nova vai para o manifesto do módulo). É o nível que o
 * 341ee46 (degrau 1 da reversão de motor) abre.
 */
export const VERSAO_LEGADA = MIGRATIONS.reduce((max, m) => Math.max(max, m.version), 0)

/**
 * Nível de schema deste build: VERSAO_LEGADA + migrações de módulo declaradas nos manifestos. Exige
 * `prepararMigracoesDeModulos()` (a abertura do banco já chama). Sem migração de módulo: igual a VERSAO_LEGADA.
 */
export function versaoAlvo(): number {
  return VERSAO_LEGADA + migracoesDeModulos().length
}

export { prepararMigracoesDeModulos }
/** Versões declaradas em MIGRATIONS, na ordem do array (o teste de invariantes confere que são 1..N, sem lacunas). */
export const VERSOES_MIGRACOES: readonly number[] = MIGRATIONS.map((m) => m.version)

export interface MudancaDeSchema {
  de: number
  para: number
  objetosNovos: string[]
}

function objetosDoSchema(database: BancoSql): string[] {
  const r = database.exec("SELECT type || ':' || name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY 1")
  return (r[0]?.values ?? []).map((v) => String(v[0]))
}

export function mudancaDeSchema(antes: { versao: number; objetos: string[] }, depois: { versao: number; objetos: string[] }): MudancaDeSchema | null {
  const objetosNovos = depois.objetos.filter((o) => !antes.objetos.includes(o))
  if (depois.versao === antes.versao && !objetosNovos.length) return null
  return { de: antes.versao, para: depois.versao, objetosNovos }
}

/**
 * A primeira migração por módulo leva o banco acima de VERSAO_LEGADA: a partir daí o 341ee46 (e a reversão de motor
 * com --schema-maximo 53) recusa este arquivo. O caminho de volta é a cópia pré-migração (runbook:
 * docs/operacao/migracoes-por-modulo.md).
 */
function avisarFimDaReversaoDeMotor(m: MudancaDeSchema, copia: string): void {
  if (m.de <= VERSAO_LEGADA && m.para > VERSAO_LEGADA)
    console.warn(`[rickOS] AVISO: primeira migração por módulo neste banco (v${m.de} -> v${m.para}). Builds até o nível v${VERSAO_LEGADA}, inclusive a reversão de motor para o sql.js (341ee46), passam a recusar este arquivo. Para voltar: ${copia}`)
}

function backupAntesDaMigracao(arquivo: string, m: MudancaDeSchema, d?: nativo.DatabaseSync): string {
  const alvo = path.join(path.dirname(fs.realpathSync(arquivo)), `pre-migracao-v${m.de}-v${m.para}-${carimboLocal()}.db`)
  // nativo: instantâneo consistente (inclui o WAL); sql.js: o arquivo ainda não foi tocado por esta abertura
  if (d) nativo.copiaConsistente(d, alvo)
  else fs.copyFileSync(arquivo, alvo)
  return alvo
}

// ── Compatibilidade de schema (antes de abrir) ───────────────────────────────
//
// Lê só o cabeçalho do arquivo (bytes 0–99): assinatura "SQLite format 3\0" e user_version (offset 60, 4 bytes
// big-endian). Um build nunca abre para escrita um banco de schema MAIS NOVO que o que ele conhece, nem um
// arquivo vazio ou que não é SQLite (o arquivo fica intacto). Schema mais antigo: Development migra (com a
// cópia pré-migração); Stable só migra com RICKOS_AUTORIZAR_MIGRACAO=v<de>-v<para> (dada pelo fluxo de
// promoção depois do backup pré-atualização).

export interface Cabecalho {
  situacao: 'vazio' | 'invalido' | 'ok'
  versao: number | null
}

const ASSINATURA = Buffer.from('SQLite format 3\0', 'latin1')

export function avaliarCabecalho(bytes: Uint8Array): Cabecalho {
  if (bytes.length === 0) return { situacao: 'vazio', versao: null }
  if (bytes.length < 100 || !Buffer.from(bytes.buffer, bytes.byteOffset, 16).equals(ASSINATURA)) return { situacao: 'invalido', versao: null }
  return { situacao: 'ok', versao: Buffer.from(bytes.buffer, bytes.byteOffset, 100).readUInt32BE(60) }
}

export class ErroDeCompatibilidade extends Error {
  constructor(mensagem: string) {
    super(`[rickOS] ${mensagem} Nada foi lido além do cabeçalho nem gravado.`)
    this.name = 'ErroDeCompatibilidade'
  }
}

export function exigirCompatibilidade(c: Cabecalho, amb: string, autorizacao = process.env.RICKOS_AUTORIZAR_MIGRACAO ?? ''): void {
  const alvo = versaoAlvo()
  if (c.situacao === 'vazio') throw new ErroDeCompatibilidade('O arquivo do banco está vazio (0 bytes): recusado para não substituí-lo por um banco novo.')
  if (c.situacao === 'invalido' || c.versao === null) throw new ErroDeCompatibilidade('O arquivo do banco não é um banco SQLite válido.')
  if (c.versao > alvo) throw new ErroDeCompatibilidade(`O banco está no schema v${c.versao}, mais novo que o deste build (v${alvo}). Use um build compatível (o mais novo) ou restaure um backup compatível.`)
  if (amb === 'stable' && c.versao < alvo && autorizacao !== `v${c.versao}-v${alvo}`)
    throw new ErroDeCompatibilidade(`O banco está no schema v${c.versao} e este build migraria para v${alvo}. No Stable a migração só roda pelo fluxo de promoção, depois do backup pré-atualização (RICKOS_AUTORIZAR_MIGRACAO=v${c.versao}-v${alvo}).`)
}

/** Absolute path of the live database file. */
export function dbFilePath(): string {
  return path.join(dataDir(), 'timetracker.db')
}

/**
 * Funções SQL próprias. O db.export() do sql.js fecha e reabre a conexão e descarta as funções
 * registradas, então isto roda na abertura e depois de cada export.
 */
function registerFunctions(database: Database): void {
  // lower() do SQLite só trata ASCII: buscas com acento ("Ação") usam esta
  database.create_function('ulower', (s: unknown) => (s == null ? null : String(s).toLowerCase()))
}

/**
 * Configuração POR CONEXÃO. O `db.export()` do sql.js (1.14) faz sqlite3_close_v2 + sqlite3_open: tudo o que
 * vive na conexão some — `PRAGMA foreign_keys` volta a 0 e as funções registradas desaparecem (o que fica
 * no arquivo, como `user_version`, sobrevive). Até 2026-11-29 o pragma só era ligado na abertura, então
 * depois do primeiro save nenhuma FK nem ON DELETE do app era aplicada. Isto roda na abertura e depois de
 * cada export, sempre fora de transação (dentro de uma, `PRAGMA foreign_keys` é ignorado em silêncio).
 */
function configurarConexao(database: Database, abertura = false): void {
  // Implantação controlada: até a aprovação (órfãos tratados), o banco real mantém o comportamento antigo —
  // FKs ligadas só na abertura. Com RICKOS_INTEGRIDADE_REFERENCIAL=1 (ambiente isolado e, depois, o real),
  // a integridade vale em todas as conexões, inclusive depois de cada export.
  if (abertura || integridadeReferencial()) database.run('PRAGMA foreign_keys = ON;')
  registerFunctions(database)
  if (integridadeReferencial() && database.exec('PRAGMA foreign_keys')[0]?.values?.[0]?.[0] !== 1) throw new Error('[rickOS] PRAGMA foreign_keys não ficou ativo na conexão.')
}

/** Ligada pela variável (= 1) ou pela marca no banco; `RICKOS_INTEGRIDADE_REFERENCIAL=0` desliga (rollback). */
export const integridadeReferencial = (): boolean => (process.env.RICKOS_INTEGRIDADE_REFERENCIAL === '0' ? false : process.env.RICKOS_INTEGRIDADE_REFERENCIAL === '1' || integridadeMarcada)

/** Há transação aberta nesta conexão? (BEGIN falha dentro de outra transação; fora, abre e fecha vazia.) */
function emTransacao(database: Database): boolean {
  try {
    database.run('BEGIN')
  } catch {
    return true
  }
  database.run('COMMIT')
  return false
}

export function saveDb(): void {
  if (nativa) {
    // nativo: cada COMMIT já está no arquivo (WAL, synchronous do perfil); aqui só as recusas
    exigirSemFalha()
    if (bloqueio) throw new Error(`[rickOS] ${bloqueio}: gravação recusada durante a operação.`)
    return
  }
  if (!db || !dbPath) return
  if (bloqueio) throw new Error(`[rickOS] ${bloqueio}: gravação recusada durante a operação.`)
  salvarProtegido(db, dbPath)
}

/**
 * Captura do banco para backup: grava o estado em memória (protegido) e devolve os bytes do arquivo, no mesmo
 * tick síncrono — nenhuma outra operação do servidor intercala (sql.js é single-thread). Persistência
 * interrompida = recusa (o estado em memória não é confiável).
 */
export function capturarBancoSincrono(): Uint8Array {
  if (falhaPersistencia) throw erroDePersistencia()
  if (!db || !dbPath) throw new Error('[rickOS] banco não está aberto: nada a capturar.')
  salvarProtegido(db, dbPath)
  return fs.readFileSync(dbPath)
}

/**
 * Grava em `destino` (que não pode existir) uma cópia consistente e autossuficiente do banco aberto, de forma
 * SÍNCRONA (o chamador pode copiar anexos no mesmo tick e ter tudo do mesmo instante). Nativo: VACUUM INTO (inclui
 * o que está no WAL; nunca a cópia do arquivo principal sozinho). sql.js: gravação protegida + bytes.
 */
export function capturarBancoPara(destino: string): void {
  exigirSemFalha()
  if (nativa) return nativo.copiaConsistente(nativa, destino)
  const bytes = capturarBancoSincrono()
  fs.writeFileSync(destino, bytes, { mode: 0o600, flag: 'wx' })
}

/**
 * Arquivo com o banco inteiro para a rota de exportação. Nativo: cópia consistente temporária (o chamador chama
 * `descartar()` depois de enviar); sql.js: o próprio arquivo, já gravado.
 */
export function arquivoParaExportar(): { arquivo: string; descartar: () => void } {
  exigirSemFalha()
  if (nativa) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rickos-exportacao-'))
    const arquivo = path.join(dir, 'timetracker.db')
    nativo.copiaConsistente(nativa, arquivo)
    return { arquivo, descartar: () => fs.rmSync(dir, { recursive: true, force: true }) }
  }
  saveDb()
  return { arquivo: dbPath, descartar: () => {} }
}

/** Tamanho do banco em disco (nativo: arquivo principal + WAL). */
export function tamanhoDoBanco(): number {
  const t = (f: string): number => fs.statSync(f, { throwIfNoEntry: false })?.size ?? 0
  const arq = dbPath || dbFilePath()
  return t(arq) + (nativa ? t(`${arq}-wal`) : 0)
}

// ── motor nativo: fail-stop ───────────────────────────────────────────────────
//
// O SQLite garante atomicidade por transação; o que muda em relação ao sql.js é QUANDO a falha aparece:
//  - antes do COMMIT (BEGIN, comandos da transação): a transação é desfeita, nada desta operação foi gravado;
//  - no COMMIT ou num comando fora de transação (autocommit): o resultado é INDETERMINADO (a escrita pode ou não
//    ter chegado ao disco; a próxima abertura recupera um estado consistente, com ou sem ela);
//  - depois do COMMIT (checkpoint automático): o dado já está no WAL e é durável; não afeta a operação.
// Falha GRAVE (disco cheio, E/S, somente leitura, corrompido, arquivo sumiu/trocado) = fail-stop: a operação não é
// confirmada, toda leitura/escrita seguinte falha e o encerramento não tenta mais gravar. Erro normal (constraint,
// SQL, código) e banco ocupado por outro processo (BUSY) NÃO param o app: só a operação falha.

export type MomentoNativo = 'leitura' | 'inicio' | 'transacao' | 'commit' | 'comando' | 'rollback'

/** Converte um erro do driver nativo: grave → fail-stop (devolve o erro de persistência); o resto volta como veio. */
export function falhaNativa(e: unknown, momento: MomentoNativo): unknown {
  if (falhaPersistencia) return erroDePersistencia()
  if (nativo.gravidade(e) !== 'grave') return e
  const efeito =
    momento === 'commit' || momento === 'comando'
      ? 'o resultado desta escrita é INDETERMINADO (pode ou não ter sido gravada; a próxima abertura recupera um estado consistente)'
      : momento === 'leitura'
        ? 'falha ao ler o banco'
        : 'a transação foi desfeita; nada desta operação foi gravado'
  falhaPersistencia = `${nativo.nomeDoErro(e)} (${momento}): ${efeito}`
  console.error(`[rickOS] PERSISTÊNCIA INTERROMPIDA: ${falhaPersistencia}`)
  return erroDePersistencia()
}

/**
 * Só testes: a próxima operação nativa no momento indicado falha com o código SQLite dado (ex.: 778 =
 * SQLITE_IOERR_WRITE). `commit-depois` executa o COMMIT e então falha (o dado FOI gravado, mas o chamador recebe
 * erro: é o caso "indeterminado" visto de fora). Disco cheio e somente leitura reais são testados sem injeção.
 */
export type FalhaNativaInjetada = { momento: 'inicio' | 'comando' | 'commit-antes' | 'commit-depois'; errcode: number }
let falhaNativaInjetada: FalhaNativaInjetada | null = null
export function injetarFalhaNativa(f: FalhaNativaInjetada | null): void {
  falhaNativaInjetada = f
}
/** Consome a falha injetada para este momento (se houver), devolvendo o erro no formato do node:sqlite. */
export function falhaInjetadaPara(momento: FalhaNativaInjetada['momento']): Error | null {
  if (falhaNativaInjetada?.momento !== momento) return null
  const { errcode } = falhaNativaInjetada
  falhaNativaInjetada = null
  return Object.assign(new Error('disk I/O error (injetado)'), { code: 'ERR_SQLITE_ERROR', errcode, errstr: 'disk I/O error' })
}

function exigirSemFalha(): void {
  if (falhaPersistencia) throw erroDePersistencia()
}

/**
 * Antes de cada escrita do motor nativo (início de transação ou comando fora dela): sem fail-stop, sem bloqueio,
 * trava de escritor ainda nossa e o arquivo no caminho ainda é o que abrimos (substituído ou removido por fora =
 * as escritas iriam para um arquivo desvinculado: fail-stop, nada é gravado).
 */
export function exigirGravavel(): void {
  exigirSemFalha()
  if (bloqueio) throw new Error(`[rickOS] ${bloqueio}: gravação recusada durante a operação.`)
  try {
    exigirTrava(dbPath)
    const st = fs.statSync(dbPath, { throwIfNoEntry: false })
    if (!st || !identidade || st.ino !== identidade.ino || st.dev !== identidade.dev)
      throw new Error('o arquivo do banco foi substituído ou removido fora deste processo desde a abertura (outro escritor ou restauração manual); nada foi gravado')
  } catch (e) {
    falhaPersistencia = (e instanceof Error ? e.message : String(e)).replace(/^\[rickOS\] /, '')
    console.error(`[rickOS] PERSISTÊNCIA INTERROMPIDA: ${falhaPersistencia}`)
    throw erroDePersistencia()
  }
}

/** Checkpoint completo (TRUNCATE): todo o WAL vai para o arquivo principal. Devolve se completou. */
function checkpointCompleto(d: nativo.DatabaseSync): boolean {
  const r = d.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get() as { busy: number; log: number; checkpointed: number } | undefined
  return !!r && r.busy === 0 && (r.log === -1 || r.log === r.checkpointed)
}

/** Fecha a conexão nativa. `checkpoint`: tenta incorporar o WAL antes (encerramento limpo). Não mexe na trava. */
function fecharNativa(checkpoint: boolean): { checkpoint: 'ok' | 'incompleto' | 'pulado' | string } {
  const d = nativa
  nativa = null
  nativaSql = null
  identidade = null
  if (!d) return { checkpoint: 'pulado' }
  let resultado: string = 'pulado'
  if (checkpoint) {
    try {
      resultado = checkpointCompleto(d) ? 'ok' : 'incompleto'
    } catch (e) {
      resultado = nativo.nomeDoErro(e)
    }
  }
  try {
    d.close() // fecha também transação aberta (desfeita) — nada pendente é confirmado aqui
  } catch {
    /* já fechada */
  }
  return { checkpoint: resultado }
}

/**
 * Grava o estado atual e fecha o banco em memória SEM liberar a trava (a substituição continua dona do arquivo).
 * Lança se a gravação falhar (aí nada deve ser substituído).
 */
export function fecharMantendoTrava(): void {
  if (nativa) {
    exigirSemFalha()
    const { checkpoint } = fecharNativa(true)
    // a substituição troca o arquivo principal: um WAL que sobrou seria aplicado ao arquivo novo na próxima abertura
    if (checkpoint !== 'ok' || (fs.statSync(`${dbPath}-wal`, { throwIfNoEntry: false })?.size ?? 0) > 0)
      throw new Error(`[rickOS] o WAL não pôde ser incorporado ao banco (checkpoint: ${checkpoint}); nada foi substituído`)
    return
  }
  if (!db || !dbPath) return
  salvarProtegido(db, dbPath)
  db.close()
  db = null
}

// ── Persistência protegida (sempre; independe da integridade referencial) ─────
//
// O banco vive em memória (sql.js) e é gravado inteiro a cada save. Sempre (desde a Fase 1, com ou sem a
// integridade referencial — esta só decide as FKs):
// 1. transação aberta → recusa (o export a descartaria);
// 2. a configuração da conexão é reaplicada depois do export MESMO se a gravação falhar (try/finally);
// 3. gravação atômica: temporário exclusivo (600) na mesma pasta + escrita completa + fsync + rename + fsync da
//    pasta (um arquivo truncado nunca substitui o bom; ver escreverAtomico);
// 4. um único processo escritor: trava `<banco>.lock` (server/database/trava.ts), conferida a cada gravação;
// 5. divergência: se o arquivo mudou fora deste processo desde a última leitura/gravação (outro escritor,
//    restauração manual), NÃO sobrescreve — falha alto e mantém o que está em memória.
// Qualquer falha é fail-stop: a operação não é confirmada, nenhuma leitura/gravação seguinte acontece e o
// encerramento não grava nada (ver falhaPersistencia).

interface MarcaArquivo {
  ino: number
  size: number
  mtimeMs: number
}
let ultimaMarca: MarcaArquivo | null = null
const marca = (arquivo: string): MarcaArquivo | null => {
  try {
    const st = fs.statSync(arquivo)
    return { ino: st.ino, size: st.size, mtimeMs: st.mtimeMs }
  } catch {
    return null
  }
}
const mesmaMarca = (a: MarcaArquivo | null, b: MarcaArquivo | null): boolean => (!a && !b) || (!!a && !!b && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs)

/**
 * Falha de persistência depois de uma alteração em memória (gravação falhou, trava perdida, arquivo alterado
 * por fora): a operação NÃO foi salva e o estado em memória deixou de ser confiável. O banco fica
 * interrompido — toda leitura e gravação seguinte falha com a mesma mensagem, nada é sobrescrito e nada
 * continua em silêncio — até reiniciar (ou `recarregarDoArquivo()`), que volta ao último estado gravado.
 */
let falhaPersistencia: string | null = null
const erroDePersistencia = (): Error => new Error(`[rickOS] Persistência interrompida: ${falhaPersistencia}. As alterações desde a última gravação NÃO foram salvas; reinicie o app (o arquivo tem o último estado salvo).`)
export const estadoPersistencia = (): { ok: boolean; falha: string | null } => ({ ok: !falhaPersistencia, falha: falhaPersistencia })

/** Descarta o banco em memória SEM gravar e volta a ler o arquivo na próxima abertura (mantém a trava). */
export function recarregarDoArquivo(): void {
  fecharNativa(false)
  try {
    db?.close()
  } catch {
    /* já fechado */
  }
  db = null
  falhaPersistencia = null
  ultimaMarca = null
}

function salvarProtegido(database: Database, arquivo: string): void {
  if (falhaPersistencia) throw erroDePersistencia()
  // export fecha a conexão: uma transação aberta seria descartada em silêncio (e o arquivo gravado sem ela)
  if (emTransacao(database)) throw new Error('[rickOS] saveDb() chamado com uma transação aberta; grave depois do COMMIT.')
  try {
    exigirTrava(arquivo)
    if (ultimaMarca && !mesmaMarca(ultimaMarca, marca(arquivo)))
      throw new Error('o arquivo do banco mudou fora deste processo desde a última gravação (outro escritor ou restauração manual); nada foi sobrescrito')
    let data: Uint8Array
    try {
      data = database.export()
    } finally {
      configurarConexao(database)
    }
    escreverAtomico(arquivo, data)
    ultimaMarca = marca(arquivo)
  } catch (e) {
    falhaPersistencia = (e instanceof Error ? e.message : String(e)).replace(/^\[rickOS\] /, '')
    console.error(`[rickOS] PERSISTÊNCIA INTERROMPIDA: ${falhaPersistencia}`)
    throw erroDePersistencia()
  }
}

/** Etapas da gravação, para injetar falhas nos testes e para dizer na mensagem onde a falha ocorreu. */
export type EtapaGravacao = 'criar-temporario' | 'escrever' | 'fsync' | 'rename' | 'fsync-pasta'
let falhaInjetada: { etapa: EtapaGravacao; codigo: string } | null = null
/** Só testes: a próxima gravação falha na etapa indicada com o código de erro dado (ENOSPC, EIO, EACCES…). */
export function injetarFalhaDeGravacao(f: { etapa: EtapaGravacao; codigo: string } | null): void {
  falhaInjetada = f
}
const talvezFalhe = (etapa: EtapaGravacao): void => {
  if (falhaInjetada?.etapa !== etapa) return
  const e = Object.assign(new Error(`${falhaInjetada.codigo}: falha injetada (${etapa})`), { code: falhaInjetada.codigo })
  falhaInjetada = null
  throw e
}
const codigoDe = (e: unknown): string => (e as NodeJS.ErrnoException)?.code ?? 'erro'

/**
 * Grava `data` em `arquivo` de forma atômica. Antes da troca (criar/escrever/fsync/rename), uma falha deixa o
 * arquivo anterior INTACTO e remove só o temporário desta operação. Depois da troca, a falha do fsync da pasta
 * deixa o arquivo novo no lugar, mas com durabilidade indeterminada (pode não sobreviver a uma queda de
 * energia) — a mensagem diz qual dos dois casos ocorreu. Nunca há fallback para gravação não atômica.
 *
 * Durabilidade: `fs.fsyncSync` do Node (libuv) usa F_FULLFSYNC no macOS (descarrega o cache do próprio disco;
 * se o sistema de arquivos não suportar, cai para F_BARRIERFSYNC e depois fsync). Em Linux é fsync(2); no Windows,
 * FlushFileBuffers. O sincronismo da PASTA (rename durável) não existe no Windows (abrir a pasta dá EISDIR → tratado como
 * não suportado).
 */
export function escreverAtomico(arquivo: string, data: Uint8Array): void {
  // temporário exclusivo desta operação, na MESMA pasta (mesmo sistema de arquivos → rename atômico), 600 desde a criação
  const tmp = `${arquivo}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`
  let etapa: EtapaGravacao = 'criar-temporario'
  let fd: number | null = null
  try {
    talvezFalhe(etapa)
    fd = fs.openSync(tmp, 'wx', 0o600)
    etapa = 'escrever'
    talvezFalhe(etapa)
    for (let feito = 0; feito < data.length; ) feito += fs.writeSync(fd, data, feito, data.length - feito)
    etapa = 'fsync'
    talvezFalhe(etapa)
    fs.fsyncSync(fd)
    fs.closeSync(fd)
    fd = null
    etapa = 'rename'
    talvezFalhe(etapa)
    fs.renameSync(tmp, arquivo)
  } catch (e) {
    if (fd !== null) {
      try {
        fs.closeSync(fd)
      } catch {
        /* já fechado */
      }
    }
    if (etapa !== 'criar-temporario') fs.rmSync(tmp, { force: true }) // só o NOSSO temporário
    throw new Error(`gravação falhou em "${etapa}" (${codigoDe(e)}) antes da troca; o arquivo anterior ficou intacto`)
  }
  etapa = 'fsync-pasta'
  try {
    talvezFalhe(etapa)
    const dir = fs.openSync(path.dirname(arquivo), 'r')
    try {
      fs.fsyncSync(dir)
    } finally {
      fs.closeSync(dir)
    }
  } catch (e) {
    // fsync de pasta não suportado neste sistema de arquivos: não é falha de durabilidade conhecida
    if (['EINVAL', 'ENOTSUP', 'EOPNOTSUPP', 'EISDIR'].includes(codigoDe(e))) return
    throw new Error(`o arquivo novo já substituiu o anterior, mas a sincronização da pasta falhou (${codigoDe(e)}): durabilidade indeterminada`)
  }
}

let encerrado = false
/**
 * Encerramento definitivo do processo: grava, fecha e libera a trava; depois disso getDb() recusa (nenhum job
 * atrasado reabre o banco). Se a persistência estava interrompida ou a gravação final falha, LANÇA — o
 * processo deve sair com erro, sabendo que o arquivo tem o último estado gravado (nada foi sobrescrito).
 */
export function encerrarPersistencia(): void {
  encerrado = true
  if (falhaPersistencia) {
    const erro = erroDePersistencia()
    recarregarDoArquivo()
    if (dbPath) liberarTrava(dbPath)
    throw erro
  }
  closeDb()
}

export function closeDb(): void {
  if (nativa) {
    // encerramento limpo: checkpoint (o WAL vai para o arquivo principal), fecha, libera a trava. Checkpoint que
    // não completa (leitor externo segurando o WAL) não perde nada: o confirmado continua no WAL e a próxima
    // abertura o usa. Com fail-stop, fecha sem checkpoint (não toca mais no arquivo).
    const { checkpoint } = fecharNativa(!falhaPersistencia)
    if (dbPath) liberarTrava(dbPath)
    if (checkpoint !== 'ok' && checkpoint !== 'pulado') console.warn(`[rickOS] checkpoint no encerramento: ${checkpoint}; os dados confirmados continuam no WAL (seguros) e entram no arquivo principal na próxima abertura.`)
    if (falhaPersistencia) recarregarDoArquivo()
    return
  }
  if (falhaPersistencia) return recarregarDoArquivo() // nada a salvar com segurança: o arquivo tem o último estado bom
  if (db) {
    saveDb()
    db.close()
    db = null
    if (dbPath) liberarTrava(dbPath)
  }
}

/** Backup avulso do banco inteiro em `<dataDir>/<prefixo>-<data-hora>.db` (fora da rotação de snapshots). */
export function backupDbFile(prefix: string): string | null {
  if (!dbPath) return null
  // carimbo com precisão de segundo: dois backups no mesmo segundo ganham sufixo (-2, -3…). Antes, o segundo
  // falhava no nativo (cópia recusada: já existe) e, no sql.js, sobrescrevia o primeiro.
  const carimbo = carimboLocal()
  let target = path.join(dataDir(), `${prefix}-${carimbo}.db`)
  for (let i = 2; fs.existsSync(target); i++) target = path.join(dataDir(), `${prefix}-${carimbo}-${i}.db`)
  if (nativa) {
    exigirSemFalha()
    nativo.copiaConsistente(nativa, target)
    return target
  }
  saveDb()
  fs.copyFileSync(dbPath, target)
  return target
}

// ── Daily local snapshots (versioning) ────────────────────────────────────────
const SNAP_KEEP = 3

function snapshotsDir(): string {
  const dir = path.join(dataDir(), 'snapshots')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}

export interface SnapshotInfo {
  name: string
  path: string
  date: string // ISO (mtime)
  size: number
}

export function listSnapshots(): SnapshotInfo[] {
  const dir = snapshotsDir()
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sqlite'))
    .map((f) => {
      const p = path.join(dir, f)
      const s = fs.statSync(p)
      return { name: f, path: p, date: s.mtime.toISOString(), size: s.size }
    })
    .sort((a, b) => b.name.localeCompare(a.name))
}

/** Copy the current DB to snapshots/ once per day (YYYY-MM-DD), pruning to SNAP_KEEP. */
export function snapshotDailyIfNeeded(): void {
  if (!dbPath || !fs.existsSync(dbPath)) return
  const now = new Date()
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const dir = snapshotsDir()
  const target = path.join(dir, `timetracker_${day}.sqlite`)
  try {
    if (!fs.existsSync(target)) {
      if (nativa) nativo.copiaConsistente(nativa, target)
      else {
        saveDb()
        fs.copyFileSync(dbPath, target)
      }
    }
    // prune oldest beyond SNAP_KEEP
    const all = listSnapshots()
    for (const old of all.slice(SNAP_KEEP)) {
      try {
        fs.unlinkSync(old.path)
      } catch {
        // ignore
      }
    }
  } catch {
    // best-effort; never block boot
  }
}

/** Caminho de um snapshot pelo nome, só se ele estiver dentro de snapshots/ (o nome vem do cliente). */
export function arquivoDoSnapshot(snapPath: string): string | null {
  const resolved = path.resolve(snapshotsDir(), path.basename(snapPath))
  if (path.dirname(resolved) !== path.resolve(snapshotsDir()) || !fs.existsSync(resolved)) return null
  return resolved
}
