/**
 * Propriedade dos dados (Fase 3, entrega 3.6): domínio dono de cada tabela do banco principal e de cada grupo de
 * chaves de `settings`. Fonte única para o teste de arquitetura (escrita em tabela de outro domínio) e para
 * docs/arquitetura/propriedade-dados.md. Só descreve: nada aqui muda schema, FK ou valor de configuração.
 *
 * Dono = único escritor autorizado. Outro domínio que precisa ler ou escrever usa a API pública do dono; o que
 * hoje é feito por SQL direto está na baseline (`baseline-violacoes.json`, regra `escrita-em-tabela-alheia`).
 */
export interface Tabela {
  dono: string
  /** tabela de ligação entre o dono e outro(s) domínio(s) */
  ligacao?: string[]
  nota?: string
}

const de = (dono: string, nomes: string[], extra: Omit<Tabela, 'dono'> = {}): [string, Tabela][] => nomes.map((n) => [n, { dono, ...extra }])

export const TABELAS: Record<string, Tabela> = Object.fromEntries([
  ...de('agentes', ['agents', 'skills', 'prompt_executions']),
  ...de('automacoes', ['rules', 'scheduled_jobs']),
  ...de('calendario', ['calendar_events']),
  ...de('decisoes', ['dec_sessoes', 'dec_eventos'], { nota: 'Central de Decisões: sessões observadas e eventos mínimos (migração decisoes:0001-observacao)' }),
  ...de('decisoes', ['dec_resultados'], { nota: 'Central de Decisões: resultados de tarefas com validação e integração relatadas, por commit (decisoes:0003-resultados)' }),
  ...de('decisoes', ['dec_decisoes'], { nota: 'Central de Decisões: pedidos de agentes e respostas humanas; nunca apagados pela retenção (decisoes:0002-decisoes)' }),
  ...de('entretenimento', ['ent_ai_queries', 'ent_cycles', 'ent_events', 'ent_franchises', 'ent_news', 'ent_releases', 'ent_works']),
  ...de('estudos', [
    'study_ai_runs', 'study_attachments', 'study_attempts', 'study_card_categories', 'study_card_states', 'study_checkpoints', 'study_flashcards', 'study_lesson_turns',
    'study_lessons', 'study_materials', 'study_nodes', 'study_notes', 'study_origins', 'study_plans', 'study_questions', 'study_quiz_attempts', 'study_review_log',
    'study_sources', 'study_suggestions', 'study_topics', 'study_v2_artifacts', 'study_v2_attempts', 'study_v2_current', 'study_v2_curricula', 'study_v2_curriculum_map',
    'study_v2_entities', 'study_v2_events', 'study_v2_findings', 'study_v2_plan_decisions', 'study_v2_plan_parts', 'study_v2_plans', 'study_v2_profiles', 'study_v2_reviews',
    'study_v2_runs', 'study_v2_topic_state',
  ]),
  ...de('financas', [
    'accounts', 'account_balance_history', 'account_reserved_history', 'budgets', 'categories', 'finance_rule_suggestions', 'finance_rules', 'investment_groups',
    'investment_history', 'investment_movements', 'investments', 'recurring_overrides', 'transactions',
  ]),
  ...de('habitos', ['goals', 'habits', 'habit_entries']),
  ...de('links', ['links', 'link_ai_proposals', 'link_categories', 'link_collection_items', 'link_collections', 'link_enrichment', 'link_imports', 'link_radar_state', 'link_saved_filters', 'link_session_items', 'link_sessions', 'link_tag_map', 'link_tags']),
  ...de('links', ['link_projects'], { ligacao: ['projetos'] }),
  ...de('links', ['link_study'], { ligacao: ['estudos'] }),
  ...de('links', ['link_todos'], { ligacao: ['tarefas'] }),
  ...de('memoria', ['memories', 'memory_categories', 'memory_events', 'memory_evidence', 'memory_feedback', 'memory_gaps', 'memory_imports', 'memory_interviews', 'memory_jobs', 'memory_relations', 'memory_revisions', 'memory_suggestions', 'memory_tombstones', 'memory_usage']),
  ...de('mensagens', ['chats', 'chat_accounts', 'chat_org', 'chat_templates', 'contacts', 'labels', 'label_links']),
  ...de('mensagens', ['chat_todos'], { ligacao: ['tarefas'] }),
  ...de('passagens', ['flight_alert_events', 'flight_cache', 'flight_monitors', 'flight_offers', 'flight_price_observations', 'flight_provider_usage', 'flight_runs', 'flight_search_tasks', 'flight_tracked_combos', 'flight_watches']),
  ...de('projetos', ['projects', 'project_cycles', 'project_events', 'project_milestones', 'project_notes', 'project_repos', 'github_issues']),
  ...de('projetos', ['project_delegations'], { nota: 'delegação de próxima ação a uma conversa do Prompt Runner' }),
  ...de('promptRunner', ['ai_conversations', 'ai_conv_turns']),
  ...de('tarefas', ['todos']),
  ...de('timetracker', ['tasks', 'tags', 'day_configs']),
  ...de('viagens', ['trips', 'trip_documents', 'travel_stay_favorites', 'travel_stay_price_history', 'travel_stay_search_history', 'travel_stay_watches']),
  ...de('plataforma:ia', ['ai_chamadas', 'ai_usage'], { nota: 'configuração de prompts e registro de uso do gateway de IA' }),
  ...de('plataforma:servidor', ['notifications', 'settings'], { nota: 'settings: chave-valor de vários donos (ver SETTINGS)' }),
  ...de('plataforma:banco', ['rickos_migracoes'], { nota: 'registro das migrações por módulo (server/database/migracoesDeModulos.ts)' }),
])

/**
 * Chaves de `settings` (chave-valor no banco). Dono pelo prefixo; natureza: credencial = SENSITIVE_KEYS de
 * server/services/secrets.ts (cifradas com AES-GCM ao salvar), estado interno = marcas que o próprio módulo grava
 * (última sincronização, último erro), flag = liga/desliga, o resto é configuração do domínio ou da infraestrutura.
 * Chaves do navegador (`rickos:*`, localStorage) não são settings e ficam fora.
 */
export type NaturezaSetting = 'infraestrutura' | 'dominio' | 'estado-interno' | 'credencial' | 'flag'
export const PREFIXOS_SETTINGS: [RegExp, string][] = [
  [/^automacoes_/, 'automacoes'],
  [/^chats_/, 'mensagens'],
  [/^decisoes_/, 'decisoes'],
  [/^(claude_|codex_)/, 'plataforma:ia'],
  [/^(finance_|pluggy_)/, 'financas'],
  [/^(flights_|skyscanner_)/, 'passagens'],
  [/^(git_|github_|projects_)/, 'projetos'],
  [/^google_/, 'calendario'],
  [/^memory_/, 'memoria'],
  [/^(news_|gemini_api_key$)/, 'noticias'],
  [/^prompt_runner_/, 'promptRunner'],
  [/^(study_|estudos\.|knowledge_base$)/, 'estudos'],
  [/^weekly_review_/, 'home'],
  [/^language$/, 'plataforma:servidor'],
  [/^plataforma_jobs$/, 'plataforma:servidor'],
]
const ESTADO_INTERNO = /(_last(_sync|_review|_error)?|_last_sync_error|_error_at|_autosync_month|_pending|_report|_reads|_ignored|_today_focus)$/
const FLAG = /(_enabled|_auto|_realtime|_autosync)$/

export function donoDoSetting(chave: string, sensiveis: Set<string>): { dono: string; natureza: NaturezaSetting } | null {
  const p = PREFIXOS_SETTINGS.find(([re]) => re.test(chave))
  if (!p) return null
  const dono = p[1]
  const natureza: NaturezaSetting = sensiveis.has(chave) ? 'credencial' : ESTADO_INTERNO.test(chave) ? 'estado-interno' : FLAG.test(chave) ? 'flag' : dono.startsWith('plataforma:') ? 'infraestrutura' : 'dominio'
  return { dono, natureza }
}
