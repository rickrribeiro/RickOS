export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#6366f1',
    isProductive INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    tagId INTEGER REFERENCES tags(id) ON DELETE SET NULL,
    secondaryTagId INTEGER REFERENCES tags(id) ON DELETE SET NULL,
    startTime TEXT NOT NULL,
    endTime TEXT,
    studyNodeId INTEGER
  );

  INSERT OR IGNORE INTO tags (id, name, color, isProductive)
  VALUES (1, 'Idle', '#6b7280', 0);

  INSERT OR IGNORE INTO tags (id, name, color, isProductive)
  VALUES (2, 'Work', '#3b82f6', 1);

  INSERT OR IGNORE INTO tags (id, name, color, isProductive)
  VALUES (3, 'Break', '#f59e0b', 0);
  CREATE TABLE IF NOT EXISTS day_configs (
    date TEXT PRIMARY KEY,
    isWorkDay INTEGER NOT NULL DEFAULT 0
  );

  -- ── RickOS: Organização ──────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    githubRepoUrl TEXT,
    color TEXT NOT NULL DEFAULT '#6366f1',
    archived INTEGER NOT NULL DEFAULT 0,
    claudeCommand TEXT,
    localPath TEXT,
    stage TEXT NOT NULL DEFAULT 'ideia',   -- ideia|validacao|mvp|lancado|monetizando|morto|trabalho
    businessModel TEXT,
    pricing TEXT,
    audience TEXT
  );

  CREATE TABLE IF NOT EXISTS project_milestones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    targetDate TEXT,
    doneAt TEXT,
    createdAt TEXT NOT NULL
  );

  -- Central de Projetos: ciclos/versões, histórico de decisões e base de conhecimento
  CREATE TABLE IF NOT EXISTS project_cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,                     -- ex: v1.3, Ciclo de novembro
    goal TEXT,                              -- o que este ciclo entrega
    startDate TEXT NOT NULL,                -- YYYY-MM-DD
    dueDate TEXT,                           -- prazo atual (YYYY-MM-DD)
    originalDueDate TEXT,                   -- prazo antes das extensões
    extensions INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'ativo',   -- ativo | concluido | cancelado
    closedAt TEXT,
    retrospective TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS project_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,                     -- status | decisao | proxima_acao | onde_parei | bloqueio | ciclo | marco | revisao | nota
    fromStatus TEXT,
    toStatus TEXT,
    text TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_project_events_project ON project_events(projectId, createdAt);

  CREATE TABLE IF NOT EXISTS project_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL DEFAULT 'nota',      -- nota | link | decisao
    title TEXT NOT NULL,
    body TEXT,
    url TEXT,
    pinned INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  -- Repositórios de um projeto "workspace" (pasta raiz com vários repos: front, back, infra…).
  -- path é relativo ao localPath do projeto. Projeto sem linhas aqui = 1 repo (o próprio localPath).
  CREATE TABLE IF NOT EXISTS project_repos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    path TEXT NOT NULL,
    githubRepoUrl TEXT,
    sortOrder INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_project_repos_project ON project_repos(projectId, sortOrder);

  -- Próximas ações delegadas ao Claude (rodam num worktree isolado, voltam para revisão)
  CREATE TABLE IF NOT EXISTS project_delegations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    action TEXT NOT NULL,
    instructions TEXT,
    repoPath TEXT NOT NULL,
    branch TEXT NOT NULL,
    worktreePath TEXT NOT NULL,
    baseRef TEXT,
    status TEXT NOT NULL DEFAULT 'rodando', -- rodando | pronta | erro | cancelada | aceita | descartada
    output TEXT,
    error TEXT,
    prUrl TEXT,
    createdAt TEXT NOT NULL,
    finishedAt TEXT
  );

  CREATE TABLE IF NOT EXISTS todos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'inbox',   -- inbox | todo | doing | done
    priority INTEGER NOT NULL DEFAULT 0,
    dueDate TEXT,
    projectId INTEGER REFERENCES projects(id) ON DELETE SET NULL,
    source TEXT NOT NULL DEFAULT 'manual',  -- manual | quick-capture | github
    aiGenerated INTEGER NOT NULL DEFAULT 0,
    recurrence TEXT,                        -- JSON: { type, n?, day? } | null
    type TEXT NOT NULL DEFAULT 'projeto',   -- projeto | compra | urgente | lembrete
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS habits (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    frequency TEXT NOT NULL DEFAULT 'daily',
    target INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1
  );

  CREATE TABLE IF NOT EXISTS habit_entries (
    habitId INTEGER NOT NULL REFERENCES habits(id) ON DELETE CASCADE,
    date TEXT NOT NULL,
    completed INTEGER NOT NULL DEFAULT 0,
    completedAt TEXT,
    PRIMARY KEY (habitId, date)
  );

  -- ── RickOS: Finanças ─────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BRL',
    balance REAL NOT NULL DEFAULT 0,
    externalId TEXT,                        -- id da conta no Pluggy (Open Finance)
    syncedAt TEXT                           -- última atualização do saldo pelo Open Finance
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'expense',   -- income | expense
    color TEXT NOT NULL DEFAULT '#6366f1',
    fixedIncome INTEGER NOT NULL DEFAULT 0  -- receita: 1 = fixa (salário); 0 = extra
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    accountId INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    categoryId INTEGER REFERENCES categories(id) ON DELETE SET NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BRL',
    type TEXT NOT NULL DEFAULT 'expense',   -- income | expense
    description TEXT,
    date TEXT NOT NULL,
    ignoredReason TEXT,                     -- não nulo = fora de todos os cálculos (ex.: pagamento de fatura)
    externalId TEXT,                        -- id da transação no Pluggy (importação Open Finance)
    externalSig TEXT,                       -- valor|descrição|data|tipo|status como o banco mandou na última importação
    pending INTEGER NOT NULL DEFAULT 0,     -- 1 = pendente no banco (valor/descrição ainda podem mudar)
    investment INTEGER NOT NULL DEFAULT 0,  -- 1 = aplicação/resgate de investimento (fora de receitas/gastos)
    transfer INTEGER NOT NULL DEFAULT 0,    -- 1 = transferência entre contas próprias (fora de receitas/gastos)
    paymentMethod TEXT,                     -- credito | debito | pix | ted | boleto | transferencia | saque | deposito (null = não identificada)
    recurring INTEGER NOT NULL DEFAULT 0,   -- 1 = recorrente (detecção automática ou exceção do usuário por estabelecimento)
    installmentNumber INTEGER,              -- parcela n (creditCardMetadata do Pluggy); null = à vista/desconhecido
    installmentTotal INTEGER,               -- de N parcelas
    refundOf INTEGER                        -- estorno: id da compra estornada (-1 = usuário pediu para não parear)
  );

  -- Movimentações dos investimentos (Open Finance): BUY = aporte, SELL = resgate/venda,
  -- INTEREST = provento (dividendo, JCP, rendimento de FII, cupom), TAX = imposto (come-cotas)…
  CREATE TABLE IF NOT EXISTS investment_movements (
    externalId TEXT PRIMARY KEY,
    externalInvestmentId TEXT NOT NULL,
    investmentName TEXT,
    investmentKind TEXT,
    date TEXT NOT NULL,                     -- YYYY-MM-DD
    type TEXT NOT NULL,                     -- BUY | SELL | INTEREST | TAX | TRANSFER | AMORTIZATION
    movementType TEXT,                      -- CREDIT | DEBIT
    amount REAL NOT NULL,
    netAmount REAL,
    quantity REAL
  );

  -- Saldo das contas por mês (último saldo sincronizado do Open Finance em cada mês).
  CREATE TABLE IF NOT EXISTS account_balance_history (
    accountId INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    month TEXT NOT NULL,                    -- YYYY-MM
    balance REAL NOT NULL,
    syncedAt TEXT NOT NULL,
    PRIMARY KEY (accountId, month)
  );

  -- Exceções de recorrência por estabelecimento (chave = recurringKey): o usuário corrige a detecção.
  CREATE TABLE IF NOT EXISTS recurring_overrides (
    key TEXT PRIMARY KEY,
    recurring INTEGER NOT NULL              -- 1 = sempre recorrente, 0 = nunca
  );

  -- Regras de categorização automática de transações (Finanças → Regras).
  CREATE TABLE IF NOT EXISTS finance_rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    categoryId INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    keywords TEXT NOT NULL,                 -- separadas por vírgula; casam por "contém" na descrição
    active INTEGER NOT NULL DEFAULT 1,
    position INTEGER NOT NULL DEFAULT 0,    -- menor = mais prioritária
    createdAt TEXT NOT NULL
  );

  -- regras sugeridas pela IA: 'pending' até o usuário decidir; 'rejected' fica para não sugerir de novo
  CREATE TABLE IF NOT EXISTS finance_rule_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    categoryId INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
    keywords TEXT NOT NULL,
    reason TEXT,
    matches INTEGER NOT NULL DEFAULT 0,
    uncategorized INTEGER NOT NULL DEFAULT 0,
    examples TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'pending',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS budgets (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    categoryId INTEGER REFERENCES categories(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    amount REAL NOT NULL
  );

  CREATE TABLE IF NOT EXISTS investments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    type TEXT,
    amount REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'BRL',
    externalId TEXT,                        -- id do investimento no Pluggy (Open Finance)
    externalName TEXT,                      -- nome como o banco mandou (renomear no app não é sobrescrito)
    details TEXT                            -- JSON InvestmentDetails (tipo, taxa, vencimento, bruto, IR/IOF…)
  );

  -- Monthly value snapshot per investment (YYYY-MM). One row per (investmentId, month).
  CREATE TABLE IF NOT EXISTS investment_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    investmentId INTEGER NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    amount REAL NOT NULL DEFAULT 0,
    closed INTEGER NOT NULL DEFAULT 0 -- 1 = encerrado a partir deste mês (carry-forward para aqui)
  );

  -- categorias padrão: semeadas uma vez só, em seedFinanceCategories (db.ts) — aqui voltariam a cada boot

  -- ── RickOS: Viagens ──────────────────────────────────────────────────
  CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    origin TEXT,
    destination TEXT NOT NULL,
    startDate TEXT,
    endDate TEXT,
    budget REAL,
    currency TEXT NOT NULL DEFAULT 'BRL',
    status TEXT NOT NULL DEFAULT 'planned'
  );

  CREATE TABLE IF NOT EXISTS flight_watches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tripId INTEGER REFERENCES trips(id) ON DELETE CASCADE,
    origin TEXT,
    destination TEXT,
    price REAL,
    currency TEXT NOT NULL DEFAULT 'BRL',
    lastChecked TEXT
  );

  -- ── Monitoramento de passagens (server/flights/) ──
  -- Dinheiro em centavos (INTEGER) + moeda; config do monitor = JSON validado em código.
  CREATE TABLE IF NOT EXISTS flight_monitors (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    tripId INTEGER REFERENCES trips(id) ON DELETE SET NULL,
    config TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    lastRunAt TEXT,
    lastSuccessAt TEXT,
    nextRunAt TEXT,
    lastError TEXT,
    extraDisplay INTEGER NOT NULL DEFAULT 0,
    legacyWatchId INTEGER UNIQUE,
    legacy TEXT
  );

  CREATE TABLE IF NOT EXISTS flight_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitorId INTEGER NOT NULL REFERENCES flight_monitors(id) ON DELETE CASCADE,
    trigger TEXT NOT NULL,
    status TEXT NOT NULL,
    startedAt TEXT NOT NULL,
    finishedAt TEXT,
    planned INTEGER NOT NULL DEFAULT 0,
    done INTEGER NOT NULL DEFAULT 0,
    failed INTEGER NOT NULL DEFAULT 0,
    queries INTEGER NOT NULL DEFAULT 0,
    cacheHits INTEGER NOT NULL DEFAULT 0,
    offersFound INTEGER NOT NULL DEFAULT 0,
    aiCalls INTEGER NOT NULL DEFAULT 0,
    tokens INTEGER NOT NULL DEFAULT 0,
    message TEXT
  );

  -- Plano/cobertura: uma linha por consulta atômica; UNIQUE(monitorId, key) = idempotência.
  CREATE TABLE IF NOT EXISTS flight_search_tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitorId INTEGER NOT NULL REFERENCES flight_monitors(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    provider TEXT NOT NULL,
    stage TEXT NOT NULL,
    origin TEXT NOT NULL,
    destination TEXT NOT NULL,
    departDate TEXT NOT NULL,
    returnDate TEXT,
    priority REAL NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    nextAttemptAt TEXT,
    lastError TEXT,
    resultCount INTEGER NOT NULL DEFAULT 0,
    minPriceMinor INTEGER,
    currency TEXT,
    runId INTEGER,
    createdAt TEXT NOT NULL,
    finishedAt TEXT,
    UNIQUE (monitorId, key)
  );
  CREATE INDEX IF NOT EXISTS idx_flight_tasks_status ON flight_search_tasks (monitorId, status, priority);

  -- Ofertas deduplicadas por itinerário (fingerprint independe de provedor e preço).
  CREATE TABLE IF NOT EXISTS flight_offers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitorId INTEGER NOT NULL REFERENCES flight_monitors(id) ON DELETE CASCADE,
    fingerprint TEXT NOT NULL,
    provider TEXT NOT NULL,
    origin TEXT NOT NULL,
    destination TEXT NOT NULL,
    departDate TEXT NOT NULL,
    returnDate TEXT,
    priceMinor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    prevPriceMinor INTEGER,
    prevCurrency TEXT,
    verification TEXT NOT NULL,
    data TEXT NOT NULL,
    sources TEXT NOT NULL DEFAULT '[]',
    firstSeenAt TEXT NOT NULL,
    lastSeenAt TEXT NOT NULL,
    available INTEGER NOT NULL DEFAULT 1,
    favorite INTEGER NOT NULL DEFAULT 0,
    UNIQUE (monitorId, fingerprint)
  );
  CREATE INDEX IF NOT EXISTS idx_flight_offers_monitor ON flight_offers (monitorId, available);

  -- Histórico: toda observação de preço (sobrevive à oferta sumir).
  CREATE TABLE IF NOT EXISTS flight_price_observations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    offerId INTEGER NOT NULL REFERENCES flight_offers(id) ON DELETE CASCADE,
    monitorId INTEGER NOT NULL,
    observedAt TEXT NOT NULL,
    priceMinor INTEGER NOT NULL,
    currency TEXT NOT NULL,
    provider TEXT NOT NULL,
    verification TEXT NOT NULL,
    paxKey TEXT NOT NULL,
    runId INTEGER,
    UNIQUE (offerId, provider, observedAt)
  );
  CREATE INDEX IF NOT EXISTS idx_flight_obs_monitor ON flight_price_observations (monitorId, observedAt);

  -- Alertas já disparados (dedupeKey UNIQUE = sem notificação duplicada).
  CREATE TABLE IF NOT EXISTS flight_alert_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitorId INTEGER NOT NULL REFERENCES flight_monitors(id) ON DELETE CASCADE,
    offerId INTEGER,
    kind TEXT NOT NULL,
    dedupeKey TEXT NOT NULL UNIQUE,
    message TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  -- Combinações rota × datas que o usuário acompanha (entram ao pesquisar no Skyscanner).
  CREATE TABLE IF NOT EXISTS flight_tracked_combos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    monitorId INTEGER NOT NULL REFERENCES flight_monitors(id) ON DELETE CASCADE,
    origin TEXT NOT NULL,
    destination TEXT NOT NULL,
    departDate TEXT NOT NULL,
    returnDate TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL,
    UNIQUE (monitorId, origin, destination, departDate, returnDate)
  );

  -- Cache de respostas de provedores e de rotas terrestres (compartilhado entre monitores).
  CREATE TABLE IF NOT EXISTS flight_cache (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    expiresAt TEXT NOT NULL
  );

  -- Consultas por provedor por dia (cota diária).
  CREATE TABLE IF NOT EXISTS flight_provider_usage (
    provider TEXT NOT NULL,
    day TEXT NOT NULL,
    queries INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (provider, day)
  );

  CREATE TABLE IF NOT EXISTS trip_documents (
    tripId INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    item TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (tripId, item)
  );

  -- ── RickOS: Settings & integrações ───────────────────────────────────
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS github_issues (
    id INTEGER PRIMARY KEY,          -- GitHub's global issue id (negative for local-only)
    number INTEGER NOT NULL,
    title TEXT NOT NULL,
    state TEXT NOT NULL,             -- open | closed
    repo TEXT NOT NULL,              -- owner/name
    url TEXT,                        -- NULL until it exists on GitHub
    labels TEXT,                     -- JSON array of label names
    milestone TEXT,
    updatedAt TEXT,
    local INTEGER NOT NULL DEFAULT 0, -- 1 = created in-app, survives sync
    body TEXT                         -- description (used when creating on GitHub)
  );

  CREATE TABLE IF NOT EXISTS calendar_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    startTime TEXT NOT NULL,         -- ISO
    endTime TEXT,
    location TEXT,
    source TEXT NOT NULL DEFAULT 'manual'  -- manual | google
  );

  -- ── RickOS: IA (skills, agentes, execuções) ──────────────────────────
  CREATE TABLE IF NOT EXISTS skills (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    category TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    content TEXT NOT NULL DEFAULT '',
    isFavorite INTEGER NOT NULL DEFAULT 0,
    usageCount INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS agents (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    role TEXT,
    systemPrompt TEXT NOT NULL DEFAULT '',
    defaultSkillIds TEXT NOT NULL DEFAULT '[]',
    tags TEXT NOT NULL DEFAULT '[]',
    isFavorite INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS prompt_executions (
    id TEXT PRIMARY KEY,
    createdAt TEXT NOT NULL,
    agentId TEXT,
    skillIds TEXT NOT NULL DEFAULT '[]',
    userPrompt TEXT NOT NULL DEFAULT '',
    finalPrompt TEXT NOT NULL DEFAULT '',
    response TEXT
  );

  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    url TEXT NOT NULL,
    checked INTEGER NOT NULL DEFAULT 0,
    tags TEXT NOT NULL DEFAULT '[]',
    lastOpenedAt TEXT,
    createdAt TEXT NOT NULL
  );

  -- ── Links V2 (docs/links/arquitetura.md §3). Colunas novas de \`links\` e seus índices ficam na migração 50:
  -- o SCHEMA roda antes das migrações e não pode citar coluna ainda inexistente.
  CREATE TABLE IF NOT EXISTS link_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    nameKey TEXT NOT NULL UNIQUE,          -- sem acento/caixa/espaços extras (shared/links/url.ts nomeKey)
    color TEXT NOT NULL DEFAULT '#6366f1',
    icon TEXT,
    sortOrder REAL NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS link_tags (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    nameKey TEXT NOT NULL UNIQUE,
    color TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS link_tag_map (
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    tagId INTEGER NOT NULL REFERENCES link_tags(id) ON DELETE CASCADE,
    PRIMARY KEY (linkId, tagId)
  );
  CREATE INDEX IF NOT EXISTS idx_link_tag_map_tag ON link_tag_map(tagId);
  CREATE TABLE IF NOT EXISTS link_projects (
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    createdAt TEXT NOT NULL,
    PRIMARY KEY (linkId, projectId)
  );
  CREATE INDEX IF NOT EXISTS idx_link_projects_project ON link_projects(projectId);
  -- Propostas da IA (LK-307): SÓ os valores sugeridos (compactos), nunca o prompt nem a resposta bruta. Nada muda
  -- no link antes de o usuário aprovar; baseUpdatedAt detecta mudança no link entre a sugestão e a aprovação.
  CREATE TABLE IF NOT EXISTS link_ai_proposals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    jobId TEXT NOT NULL,
    fields TEXT NOT NULL,
    baseUpdatedAt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',   -- pending | applied | partial | rejected | replaced
    createdAt TEXT NOT NULL,
    decidedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_link_ai_proposals_link ON link_ai_proposals(linkId, status);

  -- Filtros salvos (L2b): o mesmo objeto de filtros da lista, com nome; fixáveis na navegação.
  CREATE TABLE IF NOT EXISTS link_saved_filters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    query TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    sortOrder REAL NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  -- Coleções (L5): grupos manuais e ordenados de links. Excluir a coleção não exclui os links.
  CREATE TABLE IF NOT EXISTS link_collections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT,
    icon TEXT,
    color TEXT NOT NULL DEFAULT '#6366f1',
    favorite INTEGER NOT NULL DEFAULT 0,
    sortOrder REAL NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS link_collection_items (
    collectionId INTEGER NOT NULL REFERENCES link_collections(id) ON DELETE CASCADE,
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    position REAL NOT NULL,
    PRIMARY KEY (collectionId, linkId)
  );
  CREATE INDEX IF NOT EXISTS idx_link_collection_items_link ON link_collection_items(linkId);

  -- Sessões (L5): snapshot de navegação. Guarda URL/título/ordem/janela como estavam; o vínculo com um link
  -- permanente é opcional e some (SET NULL) se o link for excluído, sem perder o item.
  CREATE TABLE IF NOT EXISTS link_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    note TEXT,
    source TEXT NOT NULL,
    capturedAt TEXT NOT NULL,
    archivedAt TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS link_session_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sessionId INTEGER NOT NULL REFERENCES link_sessions(id) ON DELETE CASCADE,
    position INTEGER NOT NULL,
    windowIndex INTEGER NOT NULL DEFAULT 0,
    url TEXT NOT NULL,
    title TEXT,
    linkId INTEGER REFERENCES links(id) ON DELETE SET NULL
  );
  CREATE INDEX IF NOT EXISTS idx_link_session_items_session ON link_session_items(sessionId, position);

  -- Enriquecimento (L7): SÓ o resultado compacto (resumo, conceitos, palavras-chave) e metadados técnicos.
  -- Nunca HTML, texto integral, transcrição ou cópia da página.
  CREATE TABLE IF NOT EXISTS link_enrichment (
    linkId INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE,
    summary TEXT NOT NULL,
    keyPoints TEXT NOT NULL,
    keywords TEXT NOT NULL,
    searchText TEXT NOT NULL,
    generatedAt TEXT NOT NULL,
    meta TEXT
  );

  -- Integrações (L8): link ↔ tópico de Estudos; link → tarefa criada no Inbox geral (referência preservada).
  CREATE TABLE IF NOT EXISTS link_study (
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    createdAt TEXT NOT NULL,
    PRIMARY KEY (linkId, topicId)
  );
  CREATE INDEX IF NOT EXISTS idx_link_study_topic ON link_study(topicId);
  CREATE TABLE IF NOT EXISTS link_todos (
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    todoId INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
    createdAt TEXT NOT NULL,
    PRIMARY KEY (linkId, todoId)
  );

  -- Radar (L4): adiamento por link e regra. Não muda finalidade nem estado do link.
  CREATE TABLE IF NOT EXISTS link_radar_state (
    linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    rule TEXT NOT NULL,
    snoozedUntil TEXT,
    PRIMARY KEY (linkId, rule)
  );
  -- Histórico operacional das importações (LK-303): só metadados e contagens, NUNCA o conteúdo importado.
  -- reqId = id do clique de confirmação (reenvio técnico devolve o mesmo resultado sem criar nada).
  CREATE TABLE IF NOT EXISTS link_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reqId TEXT NOT NULL UNIQUE,
    formato TEXT NOT NULL,
    contentHash TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    total INTEGER NOT NULL,
    criados INTEGER NOT NULL,
    reutilizados INTEGER NOT NULL,
    ignorados INTEGER NOT NULL,
    invalidos INTEGER NOT NULL,
    resultado TEXT NOT NULL                 -- JSON: [[índice, resultado, linkId|null], …] (sem URLs nem títulos)
  );

  -- ── Estudos (Learning OS) ──
  CREATE TABLE IF NOT EXISTS study_topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT,
    status TEXT NOT NULL DEFAULT 'studying',  -- studying | planned | paused | completed
    targetDate TEXT,
    priority INTEGER NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#6366f1',
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS study_nodes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    parentId INTEGER,                        -- self-ref; null = raiz
    title TEXT NOT NULL,
    description TEXT,
    status TEXT NOT NULL DEFAULT 'todo',     -- todo | doing | done
    orderIndex INTEGER NOT NULL DEFAULT 0,
    estimatedHours REAL,
    completedAt TEXT,
    createdAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS study_notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER REFERENCES study_nodes(id) ON DELETE CASCADE,  -- null = nota do tópico
    content TEXT NOT NULL DEFAULT '',
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS study_flashcards (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER REFERENCES study_nodes(id) ON DELETE SET NULL,
    front TEXT NOT NULL,
    back TEXT NOT NULL,
    easeFactor REAL NOT NULL DEFAULT 2.5,
    intervalDays INTEGER NOT NULL DEFAULT 0,
    repetitions INTEGER NOT NULL DEFAULT 0,
    nextReviewAt TEXT,
    lastReviewedAt TEXT,
    createdAt TEXT NOT NULL
  );

  -- Log append-only de revisões de flashcards (1 linha por revisão) → heatmap
  CREATE TABLE IF NOT EXISTS study_review_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    flashcardId INTEGER NOT NULL REFERENCES study_flashcards(id) ON DELETE CASCADE,
    topicId INTEGER NOT NULL,
    rating TEXT,                             -- again | hard | good | easy
    reviewedAt TEXT NOT NULL                 -- ISO timestamp
  );

  CREATE TABLE IF NOT EXISTS study_quiz_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    score INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    durationMs INTEGER,
    createdAt TEXT NOT NULL
  );

  -- Estudos v2 (colunas novas das tabelas antigas ficam na migração 45 de db.ts)
  CREATE TABLE IF NOT EXISTS study_card_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    sortOrder INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  -- Agenda SM-2 por direção (forward = reconhecimento/frente→verso; reverse = produção/verso→frente)
  CREATE TABLE IF NOT EXISTS study_card_states (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cardId INTEGER NOT NULL REFERENCES study_flashcards(id) ON DELETE CASCADE,
    direction TEXT NOT NULL DEFAULT 'forward',
    easeFactor REAL NOT NULL DEFAULT 2.5,
    intervalDays INTEGER NOT NULL DEFAULT 0,
    repetitions INTEGER NOT NULL DEFAULT 0,
    nextReviewAt TEXT,
    lastReviewedAt TEXT,
    introducedAt TEXT,
    suspended INTEGER NOT NULL DEFAULT 0,
    UNIQUE (cardId, direction)
  );

  -- Fontes externas (texto colado, TXT/MD importado, link com página/trecho/timestamp)
  CREATE TABLE IF NOT EXISTS study_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER REFERENCES study_nodes(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'text',     -- text | file | link
    title TEXT NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    url TEXT,
    locator TEXT,                          -- página, trecho ou timestamp
    originPath TEXT,                       -- arquivo de origem (importação)
    originHash TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  -- Onde parei (um por tópico/nó/alvo/ref; o mais recente vale para "Continuar")
  CREATE TABLE IF NOT EXISTS study_checkpoints (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER,
    target TEXT NOT NULL DEFAULT 'note',   -- note | source | lesson | cards | test
    refId INTEGER,
    position TEXT,
    whereStopped TEXT,
    updatedAt TEXT NOT NULL
  );

  -- Perguntas salvas (revisão ativa, exercícios, socráticas, erros do quiz) e minhas tentativas
  CREATE TABLE IF NOT EXISTS study_questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER REFERENCES study_nodes(id) ON DELETE SET NULL,
    kind TEXT NOT NULL DEFAULT 'recall',   -- recall | exercise | socratic | quiz
    prompt TEXT NOT NULL,
    reference TEXT,
    hint TEXT,
    origin TEXT NOT NULL DEFAULT 'manual', -- manual | tutor | quiz
    status TEXT NOT NULL DEFAULT 'active', -- active | archived
    revisit INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  -- Anexos do caderno (imagens). Arquivo em <dataDir>/estudos/anexos/<fileName>; a nota guarda
  -- o link relativo estável "anexos/<fileName>" (o mesmo da exportação/Git).
  CREATE TABLE IF NOT EXISTS study_attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sha256 TEXT NOT NULL UNIQUE,
    fileName TEXT NOT NULL UNIQUE,
    originalName TEXT,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    createdAt TEXT NOT NULL
  );

  -- Tutor de Estudos (Codex): cada execução, com perfil, versão dos prompts e assinatura das entradas
  CREATE TABLE IF NOT EXISTS study_ai_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER,
    operation TEXT NOT NULL,             -- masterclass | aula | pacote | secao | revisao | subtopicos
    section TEXT,
    requestKey TEXT NOT NULL,            -- dedupe (clique duplo / duas abas)
    status TEXT NOT NULL DEFAULT 'running', -- running | ok | error | invalid | canceled | timeout
    model TEXT,
    effort TEXT,
    promptVersion TEXT,
    inputSignature TEXT,
    contextChars INTEGER,
    startedAt TEXT NOT NULL,
    finishedAt TEXT,
    durationMs INTEGER,
    inputTokens INTEGER,
    outputTokens INTEGER,
    error TEXT
  );

  -- Roteiros (masterclass): proposta editável → aprovado (vira nós origin='plan')
  CREATE TABLE IF NOT EXISTS study_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    request TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'proposed', -- proposed | approved | discarded | superseded
    content TEXT NOT NULL,               -- JSON (SCHEMA_MASTERCLASS, com as minhas edições)
    runId INTEGER,
    edited INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    approvedAt TEXT
  );

  -- Aula conversacional (prompt B): turnos meus e do tutor, separados da nota autoral
  CREATE TABLE IF NOT EXISTS study_lessons (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER REFERENCES study_nodes(id) ON DELETE SET NULL,
    planId INTEGER,
    title TEXT NOT NULL,
    openQuestion TEXT,
    returnPoint TEXT,
    resumePhrase TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS study_lesson_turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    lessonId INTEGER NOT NULL REFERENCES study_lessons(id) ON DELETE CASCADE,
    role TEXT NOT NULL,                  -- me | tutor
    content TEXT NOT NULL,
    payload TEXT,                        -- JSON do turno do tutor (SCHEMA_AULA)
    clientKey TEXT UNIQUE,               -- idempotência do envio
    runId INTEGER,
    createdAt TEXT NOT NULL
  );

  -- Material do nó (pacote C): última geração VÁLIDA por tópico/nó/seção. nodeKey 0 = tópico inteiro.
  CREATE TABLE IF NOT EXISTS study_materials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeKey INTEGER NOT NULL DEFAULT 0,
    nodeId INTEGER,
    section TEXT NOT NULL,
    content TEXT NOT NULL,               -- JSON da seção (schema da seção)
    runId INTEGER NOT NULL,
    model TEXT,
    effort TEXT,
    promptVersion TEXT,
    inputSignature TEXT,
    noteSignature TEXT,                  -- assinatura da nota quando gerou (detecta "anterior à última edição")
    createdAt TEXT NOT NULL,
    UNIQUE (topicId, nodeKey, section)
  );

  -- Sugestões do tutor que dependem de decisão minha (revisão editorial, subtópicos)
  CREATE TABLE IF NOT EXISTS study_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER,
    kind TEXT NOT NULL,                  -- editorial | subtopic
    fingerprint TEXT NOT NULL,
    payload TEXT NOT NULL,               -- JSON do item
    status TEXT NOT NULL DEFAULT 'pending', -- pending | accepted | rejected | comment | superseded
    runId INTEGER,
    baseSignature TEXT,                  -- versão do material (nota/mapa) sobre a qual foi gerada
    createdAt TEXT NOT NULL,
    decidedAt TEXT
  );

  -- Origem de conteúdo importado (repositório/pasta): reconhece reimportações sem duplicar
  CREATE TABLE IF NOT EXISTS study_origins (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    originKey TEXT NOT NULL UNIQUE,      -- ex.: repo:notas/mandarim/aula-1.md
    hash TEXT NOT NULL,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    nodeId INTEGER REFERENCES study_nodes(id) ON DELETE CASCADE,
    importedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS study_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    questionId INTEGER NOT NULL REFERENCES study_questions(id) ON DELETE CASCADE,
    topicId INTEGER NOT NULL,
    answer TEXT,
    helpUsed TEXT,                         -- hint | reference | null
    outcome TEXT NOT NULL,                 -- ok | partial | miss | skipped
    createdAt TEXT NOT NULL
  );

  -- Estudos v2 (Learning Engine, piloto opt-in por tópico: study_topics.engine = 'v2').
  -- Currículo = fonte de verdade (versões imutáveis); árvore = projeção; Learning State = eventos.
  CREATE TABLE IF NOT EXISTS study_v2_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    operation TEXT NOT NULL,             -- arquiteto | revisor | correcao | diagnostico | aula
    chamada TEXT NOT NULL,
    requestKey TEXT NOT NULL,            -- lógico (o que se quer), ≠ inputHash ≠ id da tentativa
    inputHash TEXT NOT NULL,             -- hash canônico da entrada efetivamente enviada
    targetRef TEXT,                      -- versão alvo que precisa continuar corrente para materializar
    status TEXT NOT NULL,                -- running | ok | invalid | error | timeout | canceled | descartada
    motor TEXT,
    model TEXT,
    effort TEXT,
    promptId TEXT,
    promptSha256 TEXT,
    schemaSha256 TEXT,
    contextChars INTEGER,
    resultUid TEXT,
    validation TEXT,                     -- JSON {erros, avisos}
    error TEXT,
    startedAt TEXT NOT NULL,
    finishedAt TEXT,
    durationMs INTEGER,
    inputTokens INTEGER,
    outputTokens INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_study_v2_runs_req ON study_v2_runs(requestKey, status);
  CREATE TABLE IF NOT EXISTS study_v2_profiles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    content TEXT NOT NULL,               -- JSON PerfilV2 (declarado / evidências / hipóteses)
    origin TEXT NOT NULL,                -- criacao | atualizacao
    createdAt TEXT NOT NULL,
    UNIQUE(topicId, version)
  );
  CREATE TABLE IF NOT EXISTS study_v2_curricula (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    baseId INTEGER REFERENCES study_v2_curricula(id) ON DELETE SET NULL,
    status TEXT NOT NULL,                -- proposto | aprovado | substituido | descartado
    origin TEXT NOT NULL,                -- arquiteto | correcao | edicao | importado
    reason TEXT,
    content TEXT NOT NULL,               -- bytes validados (imutável)
    contentSha256 TEXT NOT NULL,
    revisionMeta TEXT,                   -- JSON: mudanças, mapeamento e pendências da correção
    identityNotes TEXT,                  -- JSON: avisos da confirmação de identidade
    runId INTEGER REFERENCES study_v2_runs(id) ON DELETE SET NULL,
    profileId INTEGER REFERENCES study_v2_profiles(id) ON DELETE SET NULL,
    approvedUnreviewed INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL,
    approvedAt TEXT,
    decidedAt TEXT,
    UNIQUE(topicId, version)
  );
  CREATE TABLE IF NOT EXISTS study_v2_topic_state (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL UNIQUE REFERENCES study_topics(id) ON DELETE CASCADE,
    activeCurriculumId INTEGER REFERENCES study_v2_curricula(id) ON DELETE SET NULL,
    architectProfile TEXT NOT NULL DEFAULT 'sol',
    autoReviewEdits INTEGER NOT NULL DEFAULT 0,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS study_v2_entities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,                  -- unidade | competencia | criterio
    derivedFrom TEXT,                    -- JSON: uids de origem (divisão/fusão)
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS study_v2_curriculum_map (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    curriculumId INTEGER NOT NULL REFERENCES study_v2_curricula(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    localId TEXT NOT NULL,               -- U01, C01, U01/c2, final/c1, C01/dominio (local à versão)
    entityUid TEXT NOT NULL,
    relation TEXT NOT NULL,              -- preservada | alterada | dividida | fundida | nova
    fingerprint TEXT NOT NULL,
    UNIQUE(curriculumId, kind, localId)
  );
  CREATE TABLE IF NOT EXISTS study_v2_reviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    curriculumId INTEGER NOT NULL REFERENCES study_v2_curricula(id) ON DELETE CASCADE,
    baseSha256 TEXT NOT NULL,            -- hash da versão revisada (a revisão vale só para ela)
    verdict TEXT NOT NULL,
    content TEXT NOT NULL,
    validation TEXT,
    runId INTEGER REFERENCES study_v2_runs(id) ON DELETE SET NULL,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS study_v2_findings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    reviewId INTEGER NOT NULL REFERENCES study_v2_reviews(id) ON DELETE CASCADE,
    curriculumId INTEGER NOT NULL REFERENCES study_v2_curricula(id) ON DELETE CASCADE,
    findingId TEXT NOT NULL,
    baseSha256 TEXT NOT NULL,
    category TEXT,
    severity TEXT,
    payload TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pendente', -- pendente | aceito | recusado | incorporado | aplicado | expirado
    studentNote TEXT,
    proposalId INTEGER REFERENCES study_v2_curricula(id) ON DELETE SET NULL,
    decidedAt TEXT,
    UNIQUE(reviewId, findingId)
  );
  CREATE TABLE IF NOT EXISTS study_v2_artifacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    curriculumId INTEGER NOT NULL REFERENCES study_v2_curricula(id) ON DELETE CASCADE,
    unitLocalId TEXT NOT NULL,
    unitUid TEXT NOT NULL,
    kind TEXT NOT NULL,                  -- diagnostico | aula | workshop | pratica
    version INTEGER NOT NULL,
    content TEXT NOT NULL,               -- resposta validada (imutável)
    contentSha256 TEXT NOT NULL,
    inputHash TEXT NOT NULL,
    promptId TEXT,
    runId INTEGER REFERENCES study_v2_runs(id) ON DELETE SET NULL,
    createdAt TEXT NOT NULL,
    UNIQUE(unitUid, kind, version)
  );
  CREATE TABLE IF NOT EXISTS study_v2_current (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    unitUid TEXT NOT NULL,
    kind TEXT NOT NULL,
    artifactId INTEGER NOT NULL REFERENCES study_v2_artifacts(id) ON DELETE CASCADE,
    updatedAt TEXT NOT NULL,
    UNIQUE(unitUid, kind)
  );
  CREATE TABLE IF NOT EXISTS study_v2_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    artifactId INTEGER NOT NULL REFERENCES study_v2_artifacts(id) ON DELETE CASCADE,
    taskId TEXT NOT NULL,
    idempotencyKey TEXT NOT NULL UNIQUE,
    answer TEXT NOT NULL,
    condition TEXT NOT NULL,             -- independente | com-apoio | solucao-visivel
    modality TEXT NOT NULL,
    execution TEXT NOT NULL,             -- observada | simulada | declarada | nao-se-aplica
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS study_v2_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    idempotencyKey TEXT NOT NULL UNIQUE,
    type TEXT NOT NULL,
    origin TEXT NOT NULL,                -- estudante | sistema | avaliador-ia
    supersedesUid TEXT,
    payload TEXT NOT NULL,               -- JSON discriminado por type
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_study_v2_events_topic ON study_v2_events(topicId, createdAt);

  -- Travel Stay Finder (busca de hospedagens)
  CREATE TABLE IF NOT EXISTS travel_stay_favorites (
    id TEXT PRIMARY KEY,
    tripId INTEGER,
    provider TEXT,
    listingUrl TEXT,
    title TEXT,
    pricePerNight REAL,
    currency TEXT,
    data TEXT NOT NULL DEFAULT '{}',
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS travel_stay_watches (
    id TEXT PRIMARY KEY,
    city TEXT NOT NULL,
    filters TEXT NOT NULL DEFAULT '{}',
    currentPrice REAL NOT NULL DEFAULT 0,
    bestPrice REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'BRL',
    lastCheckedAt TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS travel_stay_price_history (
    id TEXT PRIMARY KEY,
    watchId TEXT NOT NULL,
    checkedAt TEXT NOT NULL,
    price REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'BRL'
  );
  CREATE TABLE IF NOT EXISTS travel_stay_search_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filters TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  -- CRM pessoal (manutenção de relações importantes)
  CREATE TABLE IF NOT EXISTS contacts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    location TEXT,             -- cidade/país (texto livre, legado)
    country TEXT,              -- país (dropdown)
    state TEXT,                -- estado/UF (dropdown quando país = Brasil)
    birthday TEXT,             -- MM-DD ou YYYY-MM-DD
    interests TEXT,
    context TEXT,              -- o que está acontecendo na vida dela
    lastContactAt TEXT,        -- ISO da última conversa
    nextFollowUp TEXT,         -- YYYY-MM-DD
    createdAt TEXT NOT NULL
  );

  -- Automações: motor de regras (condição → ação)
  CREATE TABLE IF NOT EXISTS rules (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,            -- idle_productive | budget_threshold | due_flashcards
    enabled INTEGER NOT NULL DEFAULT 1,
    params TEXT NOT NULL DEFAULT '{}',
    lastFiredAt TEXT,
    createdAt TEXT NOT NULL
  );

  -- Automações: agendador de agentes → Inbox
  CREATE TABLE IF NOT EXISTS scheduled_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    prompt TEXT NOT NULL,
    hour INTEGER NOT NULL DEFAULT 7,
    enabled INTEGER NOT NULL DEFAULT 1,
    lastRunAt TEXT,
    createdAt TEXT NOT NULL
  );

  -- Metas mensais (opcionalmente ligadas a um projeto ou tópico de estudo)
  CREATE TABLE IF NOT EXISTS goals (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,            -- YYYY-MM
    title TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'free',  -- free | project | study
    refId INTEGER,                 -- projectId ou study_topicId conforme kind
    target REAL NOT NULL DEFAULT 1,
    current REAL NOT NULL DEFAULT 0,
    unit TEXT,
    done INTEGER NOT NULL DEFAULT 0,
    createdAt TEXT NOT NULL
  );

  -- Uso de tokens das execuções do Claude CLI (por módulo/projeto)
  CREATE TABLE IF NOT EXISTS ai_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    createdAt TEXT NOT NULL,
    source TEXT NOT NULL,          -- módulo de origem (assistente, estudos, agendador…)
    projectId INTEGER,
    model TEXT,
    inputTokens INTEGER NOT NULL DEFAULT 0,
    outputTokens INTEGER NOT NULL DEFAULT 0,
    cacheReadTokens INTEGER NOT NULL DEFAULT 0,
    cacheCreationTokens INTEGER NOT NULL DEFAULT 0,
    costUsd REAL NOT NULL DEFAULT 0,
    durationMs INTEGER,
    numTurns INTEGER,
    isError INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS idx_ai_usage_createdAt ON ai_usage(createdAt);

  -- Configuração por chamada de IA do catálogo (shared/prompts/catalogo.ts). NULL = padrão.
  CREATE TABLE IF NOT EXISTS ai_chamadas (
    id TEXT PRIMARY KEY,            -- id da chamada (ex.: 'estudos.quiz')
    template TEXT,                  -- prompt sobrescrito pelo usuário
    sistema TEXT,                   -- system prompt sobrescrito
    updatedAt TEXT NOT NULL
  );

  -- Central de notificações (sino da sidebar): regras, agentes, IA, sistema
  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    createdAt TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '',
    source TEXT NOT NULL DEFAULT 'sistema', -- automacao | agendador | ia | sistema | …
    page TEXT,                              -- página do app aberta ao clicar (opcional)
    readAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_notifications_createdAt ON notifications(createdAt);

  -- ── Central de Mensagens (server/chats) ────────────────────────────────
  -- Contas do provedor (Beeper etc.). key = <provedor>:<id remoto da conta>
  CREATE TABLE IF NOT EXISTS chat_accounts (
    key TEXT PRIMARY KEY,
    providerId TEXT NOT NULL,
    remoteId TEXT NOT NULL,
    network TEXT NOT NULL,
    displayName TEXT NOT NULL,
    selfId TEXT,
    selfName TEXT,
    status TEXT NOT NULL DEFAULT 'unknown',
    syncEnabled INTEGER NOT NULL DEFAULT 1,
    lastSeenAt TEXT
  );

  -- Metadados das conversas (cache do provedor). O texto das mensagens NÃO é guardado:
  -- só uma prévia curta opcional (chats_store_previews) e flags para a classificação.
  CREATE TABLE IF NOT EXISTS chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key TEXT NOT NULL UNIQUE,               -- <provedor>:<id remoto da conversa>
    providerId TEXT NOT NULL,
    accountKey TEXT NOT NULL,
    remoteId TEXT NOT NULL,
    network TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    type TEXT NOT NULL DEFAULT 'single',    -- single | group
    imgUrl TEXT,
    participantCount INTEGER,
    peerHandle TEXT,                        -- telefone/@usuário do outro lado (reconciliação)
    unreadCount INTEGER,                    -- NULL = provedor não informa
    unreadMentions INTEGER,
    mentionsEstimated INTEGER NOT NULL DEFAULT 0,
    lastActivity TEXT,
    lastMessagePreview TEXT,
    lastMessageFromMe INTEGER,
    lastMessageSender TEXT,
    lastInboundAt TEXT,
    lastOutboundAt TEXT,
    lastInboundClosing INTEGER NOT NULL DEFAULT 0,
    lastInboundQuestion INTEGER NOT NULL DEFAULT 0,
    lastOutboundQuestion INTEGER NOT NULL DEFAULT 0,
    lastInboundRepliesToMe INTEGER NOT NULL DEFAULT 0,
    pendingSince TEXT,
    isMuted INTEGER NOT NULL DEFAULT 0,
    isArchived INTEGER NOT NULL DEFAULT 0,
    scannedActivity TEXT,                   -- lastActivity da última leitura das mensagens
    syncedAt TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_chats_activity ON chats(lastActivity);
  CREATE INDEX IF NOT EXISTS idx_chats_account ON chats(providerId, accountKey);
  CREATE INDEX IF NOT EXISTS idx_chats_peer ON chats(network, peerHandle);

  -- Organização do rickOS (sobrevive à troca/desconexão do provedor)
  CREATE TABLE IF NOT EXISTS chat_org (
    chatId INTEGER PRIMARY KEY REFERENCES chats(id) ON DELETE CASCADE,
    contactId INTEGER REFERENCES contacts(id) ON DELETE SET NULL,
    priority TEXT,                          -- alta | normal | baixa | NULL
    manualState TEXT,                       -- needs_reply | waiting | none | resolved | NULL
    manualAt TEXT,
    snoozeUntil TEXT,
    snoozedAt TEXT,
    reopenOnMessage INTEGER NOT NULL DEFAULT 1,
    reminderNote TEXT,
    reminderNotifiedAt TEXT,
    notes TEXT,
    mentionsReviewedCount INTEGER,
    pinnedAt TEXT,                          -- fixada no topo da lista (só no rickOS)
    updatedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_chat_org_contact ON chat_org(contactId);

  -- Tags genéricas (conversas e pessoas). Separadas das tags do time tracker.
  CREATE TABLE IF NOT EXISTS labels (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    color TEXT NOT NULL DEFAULT '#6366f1',
    createdAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS label_links (
    labelId INTEGER NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    entityType TEXT NOT NULL,               -- chat | contact
    entityId INTEGER NOT NULL,
    PRIMARY KEY (labelId, entityType, entityId)
  );
  CREATE INDEX IF NOT EXISTS idx_label_links_entity ON label_links(entityType, entityId);

  -- TODOs criados a partir de conversas/mensagens
  CREATE TABLE IF NOT EXISTS chat_todos (
    chatId INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    todoId INTEGER NOT NULL REFERENCES todos(id) ON DELETE CASCADE,
    messageId TEXT,
    PRIMARY KEY (chatId, todoId)
  );

  -- Respostas rápidas (modelos pessoais)
  CREATE TABLE IF NOT EXISTS chat_templates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );

  -- Prompt Runner: conversas (sessões do Claude CLI, continuadas com --resume)
  CREATE TABLE IF NOT EXISTS ai_conversations (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL DEFAULT '',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    projectId INTEGER,
    agentId TEXT,
    skillIds TEXT NOT NULL DEFAULT '[]',
    model TEXT NOT NULL DEFAULT '',
    effort TEXT NOT NULL DEFAULT '',
    permissionMode TEXT NOT NULL DEFAULT 'default',
    sessionId TEXT,
    cwd TEXT,
    configDir TEXT,
    claudeCommand TEXT NOT NULL DEFAULT '',
    contextTokens INTEGER NOT NULL DEFAULT 0,
    contextWindow INTEGER NOT NULL DEFAULT 0,
    totalCostUsd REAL NOT NULL DEFAULT 0,
    totalInputTokens INTEGER NOT NULL DEFAULT 0,
    totalOutputTokens INTEGER NOT NULL DEFAULT 0,
    pinned INTEGER NOT NULL DEFAULT 0,
    archived INTEGER NOT NULL DEFAULT 0,
    origin TEXT NOT NULL DEFAULT 'rickos',
    useWorktree INTEGER NOT NULL DEFAULT 0,
    worktreeBranch TEXT,
    repoPath TEXT,
    baseRef TEXT,
    forkFrom TEXT,
    seenAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_ai_conversations_updated ON ai_conversations(updatedAt);
  CREATE INDEX IF NOT EXISTS idx_ai_conversations_session ON ai_conversations(sessionId);

  -- Um turno = mensagem do usuário + resposta (blocos de texto/ferramentas em JSON)
  CREATE TABLE IF NOT EXISTS ai_conv_turns (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversationId TEXT NOT NULL REFERENCES ai_conversations(id) ON DELETE CASCADE,
    createdAt TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    blocks TEXT NOT NULL DEFAULT '[]',
    status TEXT NOT NULL DEFAULT 'done',
    error TEXT,
    costUsd REAL NOT NULL DEFAULT 0,
    inputTokens INTEGER NOT NULL DEFAULT 0,
    outputTokens INTEGER NOT NULL DEFAULT 0,
    contextTokens INTEGER NOT NULL DEFAULT 0,
    durationMs INTEGER,
    attachments TEXT NOT NULL DEFAULT '[]'
  );
  CREATE INDEX IF NOT EXISTS idx_ai_conv_turns_conv ON ai_conv_turns(conversationId, id);

  -- ── Memória Pessoal (docs/memoria/arquitetura.md) ──
  CREATE TABLE IF NOT EXISTS memory_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    slug TEXT NOT NULL,
    name TEXT NOT NULL,
    icon TEXT NOT NULL DEFAULT '•',
    description TEXT NOT NULL DEFAULT '',
    defaultSensitivity TEXT NOT NULL DEFAULT 'NORMAL',
    sortOrder INTEGER NOT NULL DEFAULT 0,
    archivedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    UNIQUE(ownerId, slug)
  );

  CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    categoryId INTEGER REFERENCES memory_categories(id) ON DELETE SET NULL,
    tags TEXT NOT NULL DEFAULT '[]',
    type TEXT NOT NULL DEFAULT 'FACT',
    layer TEXT NOT NULL DEFAULT 'semantic',
    status TEXT NOT NULL DEFAULT 'active',
    pinned INTEGER NOT NULL DEFAULT 0,
    importance INTEGER NOT NULL DEFAULT 3,
    extractionConfidence REAL,
    reliability TEXT NOT NULL DEFAULT 'stated',
    stability TEXT NOT NULL DEFAULT 'stable',
    origin TEXT NOT NULL DEFAULT 'manual',
    originRef TEXT,
    scope TEXT NOT NULL DEFAULT 'geral',
    sensitivity TEXT NOT NULL DEFAULT 'NORMAL',
    occurredAt TEXT,
    validFrom TEXT,
    validUntil TEXT,
    confirmedAt TEXT,
    lastUsedAt TEXT,
    useCount INTEGER NOT NULL DEFAULT 0,
    normKey TEXT NOT NULL,
    searchText TEXT NOT NULL DEFAULT '',
    version INTEGER NOT NULL DEFAULT 1,
    supersededById INTEGER,
    embedding BLOB,
    embeddingModel TEXT,
    embeddingVersion INTEGER,
    embeddedAt TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_memories_owner_status ON memories(ownerId, status);
  CREATE INDEX IF NOT EXISTS idx_memories_owner_cat ON memories(ownerId, categoryId);
  CREATE INDEX IF NOT EXISTS idx_memories_owner_norm ON memories(ownerId, normKey);

  CREATE TABLE IF NOT EXISTS memory_revisions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    memoryId INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    changeKind TEXT NOT NULL,
    actor TEXT NOT NULL DEFAULT 'user',
    reason TEXT,
    suggestionId INTEGER,
    snapshot TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_memory_revisions_mem ON memory_revisions(memoryId, id);

  CREATE TABLE IF NOT EXISTS memory_evidence (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    memoryId INTEGER REFERENCES memories(id) ON DELETE CASCADE,
    suggestionId INTEGER REFERENCES memory_suggestions(id) ON DELETE CASCADE,
    sourceKind TEXT NOT NULL,
    sourceRef TEXT,
    excerpt TEXT NOT NULL,
    contentHash TEXT NOT NULL,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_memory_evidence_mem ON memory_evidence(memoryId);
  CREATE INDEX IF NOT EXISTS idx_memory_evidence_sug ON memory_evidence(suggestionId);

  CREATE TABLE IF NOT EXISTS memory_relations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    fromId INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    toId INTEGER NOT NULL REFERENCES memories(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    note TEXT,
    createdAt TEXT NOT NULL,
    UNIQUE(fromId, toId, kind)
  );
  CREATE INDEX IF NOT EXISTS idx_memory_relations_to ON memory_relations(toId);

  CREATE TABLE IF NOT EXISTS memory_suggestions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    op TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    payload TEXT,
    question TEXT,
    targetIds TEXT NOT NULL DEFAULT '[]',
    targetSnapshot TEXT NOT NULL DEFAULT '[]',
    rationale TEXT NOT NULL DEFAULT '',
    benefit TEXT NOT NULL DEFAULT '',
    extractionConfidence REAL,
    reliability TEXT NOT NULL DEFAULT 'inferred',
    sensitivity TEXT NOT NULL DEFAULT 'NORMAL',
    sourceKind TEXT NOT NULL,
    sourceRef TEXT,
    dedupeKey TEXT NOT NULL,
    snoozedUntil TEXT,
    resultMemoryIds TEXT NOT NULL DEFAULT '[]',
    undo TEXT,
    batchId TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    resolvedAt TEXT,
    UNIQUE(ownerId, dedupeKey)
  );
  CREATE INDEX IF NOT EXISTS idx_memory_suggestions_status ON memory_suggestions(ownerId, status);

  CREATE TABLE IF NOT EXISTS memory_feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    suggestionId INTEGER,
    verdict TEXT NOT NULL,
    note TEXT,
    normKey TEXT,
    op TEXT,
    createdAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_memory_feedback_norm ON memory_feedback(ownerId, normKey);

  CREATE TABLE IF NOT EXISTS memory_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    useCase TEXT NOT NULL,
    purpose TEXT NOT NULL DEFAULT '',
    queryHash TEXT,
    queryPreview TEXT,
    simulated INTEGER NOT NULL DEFAULT 0,
    blocked TEXT,
    selected TEXT NOT NULL DEFAULT '[]',
    discarded TEXT NOT NULL DEFAULT '[]',
    tokens INTEGER NOT NULL DEFAULT 0,
    budget INTEGER NOT NULL DEFAULT 0,
    durationMs INTEGER NOT NULL DEFAULT 0,
    vector INTEGER NOT NULL DEFAULT 0,
    policyVersion INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS idx_memory_usage_created ON memory_usage(ownerId, createdAt);

  CREATE TABLE IF NOT EXISTS memory_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    producer TEXT NOT NULL,
    payload TEXT NOT NULL,
    sourceRef TEXT,
    dedupeKey TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    attempts INTEGER NOT NULL DEFAULT 0,
    error TEXT,
    createdAt TEXT NOT NULL,
    processedAt TEXT,
    UNIQUE(ownerId, dedupeKey)
  );
  CREATE INDEX IF NOT EXISTS idx_memory_events_status ON memory_events(ownerId, status);

  CREATE TABLE IF NOT EXISTS memory_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    kind TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    dedupeKey TEXT NOT NULL,
    params TEXT NOT NULL DEFAULT '{}',
    attempts INTEGER NOT NULL DEFAULT 0,
    maxAttempts INTEGER NOT NULL DEFAULT 3,
    runAfter TEXT NOT NULL,
    startedAt TEXT,
    finishedAt TEXT,
    error TEXT,
    stats TEXT NOT NULL DEFAULT '{}',
    createdAt TEXT NOT NULL,
    UNIQUE(ownerId, dedupeKey)
  );
  CREATE INDEX IF NOT EXISTS idx_memory_jobs_status ON memory_jobs(status, runAfter);

  CREATE TABLE IF NOT EXISTS memory_gaps (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    topic TEXT NOT NULL,
    categoryId INTEGER REFERENCES memory_categories(id) ON DELETE SET NULL,
    why TEXT NOT NULL DEFAULT '',
    beneficiaries TEXT NOT NULL DEFAULT '[]',
    priority INTEGER NOT NULL DEFAULT 2,
    sensitivity TEXT NOT NULL DEFAULT 'NORMAL',
    question TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    normKey TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    resolvedAt TEXT,
    UNIQUE(ownerId, normKey)
  );

  CREATE TABLE IF NOT EXISTS memory_interviews (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    topic TEXT NOT NULL,
    categoryId INTEGER REFERENCES memory_categories(id) ON DELETE SET NULL,
    status TEXT NOT NULL DEFAULT 'open',
    turns TEXT NOT NULL DEFAULT '[]',
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    endedAt TEXT
  );

  CREATE TABLE IF NOT EXISTS memory_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    kind TEXT NOT NULL,
    sourceHash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'done',
    stats TEXT NOT NULL DEFAULT '{}',
    createdAt TEXT NOT NULL,
    UNIQUE(ownerId, kind, sourceHash)
  );

  -- Exclusões definitivas: só o fato, nunca o conteúdo
  CREATE TABLE IF NOT EXISTS memory_tombstones (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ownerId TEXT NOT NULL,
    memoryId INTEGER NOT NULL,
    deletedAt TEXT NOT NULL
  );

  -- ── Entretenimento (Pessoal → Entretenimento; docs/entretenimento.md) ─────────
  CREATE TABLE IF NOT EXISTS ent_franchises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    altTitles TEXT NOT NULL DEFAULT '[]',
    notes TEXT,
    favorite INTEGER NOT NULL DEFAULT 0,
    cover TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ent_works (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    franchiseId INTEGER REFERENCES ent_franchises(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,                 -- anime | serie | filme | manga | livro
    title TEXT NOT NULL,
    altTitles TEXT NOT NULL DEFAULT '[]',
    year INTEGER,
    genres TEXT NOT NULL DEFAULT '[]',
    author TEXT,
    status TEXT NOT NULL DEFAULT 'quero',           -- status pessoal
    externalStatus TEXT NOT NULL DEFAULT 'desconhecido',
    rating INTEGER,                     -- 1–5, opcional
    favorite INTEGER NOT NULL DEFAULT 0,
    priority INTEGER NOT NULL DEFAULT 0,
    monitor INTEGER NOT NULL DEFAULT 1,
    wantsSequels INTEGER NOT NULL DEFAULT 0,
    continueUrl TEXT,
    notes TEXT,
    cover TEXT,                         -- arquivo local em <dataDir>/entretenimento/capas/
    externalIds TEXT NOT NULL DEFAULT '{}',
    radarCheckedAt TEXT,
    radarOutcome TEXT,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_ent_works_franchise ON ent_works(franchiseId);

  -- Ciclo de consumo (assistir/ler uma vez). O progresso mora aqui; reassistir = ciclo novo.
  CREATE TABLE IF NOT EXISTS ent_cycles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workId INTEGER NOT NULL REFERENCES ent_works(id) ON DELETE CASCADE,
    number INTEGER NOT NULL,
    startedAt TEXT NOT NULL,
    endedAt TEXT,
    outcome TEXT,                       -- null = ativo | concluido | abandonado | interrompido
    progress TEXT NOT NULL DEFAULT '{}',
    UNIQUE(workId, number)
  );

  -- Eventos de consumo/progresso (Histórico): valor anterior e novo
  CREATE TABLE IF NOT EXISTS ent_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workId INTEGER NOT NULL REFERENCES ent_works(id) ON DELETE CASCADE,
    cycleId INTEGER REFERENCES ent_cycles(id) ON DELETE SET NULL,
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    before TEXT,
    after TEXT,
    note TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_ent_events_at ON ent_events(at);
  CREATE INDEX IF NOT EXISTS idx_ent_events_work ON ent_events(workId);

  -- Informação externa: lançamentos conhecidos (lançado × anunciado), manuais ou confirmados da IA
  CREATE TABLE IF NOT EXISTS ent_releases (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workId INTEGER NOT NULL REFERENCES ent_works(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    state TEXT NOT NULL,                -- lancado | anunciado
    title TEXT,
    season INTEGER,
    episode INTEGER,
    episodeAbs INTEGER,
    chapterNum REAL,
    date TEXT,
    datePrecision TEXT NOT NULL DEFAULT 'desconhecida',
    sources TEXT NOT NULL DEFAULT '[]',
    origin TEXT NOT NULL DEFAULT 'manual',
    dedupKey TEXT NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    UNIQUE(workId, dedupKey)
  );

  -- Consultas de IA (sempre manuais): modelo, duração, tokens, custo, resultado validado
  CREATE TABLE IF NOT EXISTS ent_ai_queries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,                 -- radar | enriquecer | continuar | franquia | ordem | recomendacoes | importacao
    status TEXT NOT NULL DEFAULT 'rodando',  -- rodando | ok | parcial | erro
    workIds TEXT NOT NULL DEFAULT '[]',
    model TEXT,
    startedAt TEXT NOT NULL,
    finishedAt TEXT,
    durationMs INTEGER,
    inputTokens INTEGER,
    outputTokens INTEGER,
    costUsd REAL,
    outcomes TEXT NOT NULL DEFAULT '{}',     -- { obraId: desfecho }
    result TEXT,                        -- JSON validado
    error TEXT
  );

  -- Novidades encontradas pela IA (Radar, obras relacionadas): o usuário vê, dispensa ou adiciona
  CREATE TABLE IF NOT EXISTS ent_news (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    workId INTEGER REFERENCES ent_works(id) ON DELETE CASCADE,
    queryId INTEGER REFERENCES ent_ai_queries(id) ON DELETE SET NULL,
    kind TEXT NOT NULL,
    state TEXT NOT NULL,                -- lancado | anunciado
    title TEXT NOT NULL,
    summary TEXT,
    season INTEGER,
    episode INTEGER,
    episodeAbs INTEGER,
    chapterNum REAL,
    date TEXT,
    datePrecision TEXT NOT NULL DEFAULT 'desconhecida',
    sources TEXT NOT NULL DEFAULT '[]',
    uncertainty TEXT,
    suggestedWork TEXT,                 -- obra relacionada sugerida (JSON), só cadastrada com confirmação
    dedupKey TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'nova',     -- nova | vista | dispensada | adicionada
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    UNIQUE(workId, dedupKey)
  );
`;
