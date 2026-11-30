# Auditoria L0 do módulo Links

Data: 2026-12-01. Base: `main` em `d426264`. Tudo aqui foi lido no código ou medido; o que é palpite está marcado
como tal.

## 1. O módulo hoje

| Camada | Onde | O que faz |
|---|---|---|
| Tabela | `server/database/schema.ts:515` | `links(id, title NOT NULL, url NOT NULL, checked INTEGER, tags TEXT JSON '[]', lastOpenedAt, createdAt)` |
| Migrações | `server/database/db.ts` v5 (`links.tags`) e v10 (`links.lastOpenedAt`) | só `ALTER ADD COLUMN`. Banco está em `user_version = 49` |
| Queries | `server/database/queries.ts:2155-2201` | `getLinks` (tudo, `ORDER BY id`), `createLink`, `updateLink`, `setLinkChecked`, `setLinkOpened`, `deleteLink` |
| RPC | `server/rpc.ts:1197-1202` | `links:getAll/create/update/setChecked/markOpened/delete`. Nenhum `broadcast` |
| API/tipos | `src/api/createApi.ts:576-582`, `src/types/index.ts:613-621` (`Link`), `:1330-1337` | `tags` trafega como **string JSON** |
| Store | `src/modules/links/store/linkStore.ts` (57 linhas) | refetch completo após cada escrita; `normalizeUrl` só prefixa `https://` |
| Página | `src/modules/links/pages/LinksPage.tsx` (221 linhas) | uma tela: quick-add (título + URL + tags obrigatórios), filtro por uma tag (`<select>`), lista, editor modal, "Abrir marcados", "Abrir por tag" |
| Navegação | `src/navigation.ts:124` (item avulso), `App.tsx:103`, ícone `links: '🔗'` em `src/icons/packs/default.ts:14` | ocultável em Módulos (`hidden_modules`) |
| i18n | `src/i18n/locales/*/misc.ts:47-73` | chaves `misc.*` misturadas com genéricas (`misc.salvar`…) |

Semântica atual das marcações:

- **`checked`**: checkbox persistente com o título "Incluir em Abrir marcados". É um **conjunto salvo para abrir em
  lote**, não um favorito nem uma seleção temporária. É o comportamento a preservar.
- **`tags`**: array JSON de strings livres, sem normalização (o `TagEditor` só evita repetição exata na mesma linha).
- **`lastOpenedAt`**: gravado quando o rickOS manda abrir (`window.api.app.openExternal`). Não há contagem.
- Exclusão: botão ✕ **sem confirmação**.
- Ninguém mais lê a tabela: Jarvis, Memória, Home, automações, exportações por módulo e QuickCapture não
  referenciam `links`.

## 2. Dados existentes

Volume e conteúdo dos dados reais **não são registrados** na documentação (repositório público; ver
"Privacidade" no `CLAUDE.md`). A migração deve preservar integralmente os dados legados, qualquer que seja o
volume, e é testada com dados sintéticos que cobrem os casos gerais: tags variadas, JSON de tags inválido,
variações de caixa/espaço, URLs sem esquema, duplicatas, `checked` misto, datas nulas.

**Ambiente**: nenhum servidor pode rodar sobre o banco real enquanto `schema.ts`/`MIGRATIONS` são editados
(regra do `CLAUDE.md`, incidente da migração 48). L1 trabalha sempre com `RICKOS_DATA_DIR` e porta próprios.

## 3. Pontos de integração

### Gateway de IA (`server/ia/`, `shared/prompts/`)

- Chamada nova = `shared/prompts/links/<nome>.ts` com `definirChamada` + entrada em `DEFINICOES`
  (`shared/prompts/catalogo.ts:76`) + `'links'` no union `ModuloIa` (`shared/prompts/definicao.ts:10-28`) + rótulo
  `settings.iaChamada.<id>` em 3 idiomas + `MANIFESTO` em `server/ia/__tests__/guardrails.test.ts`.
- Execução no servidor: `executarChamada(id, params, opts)` (`server/ia/gateway.ts:82`) → `criarMotor(motor)`
  (Claude Code, Codex, ChatGPT).
- Teste de "zero IA" já tem molde: `definirMotorDeTeste` (`server/ia/motores/index.ts:18-21`), usado em
  `server/entretenimento/__tests__/repo.test.ts` (`gatewayChamado === 0`) e `server/estudos/__tests__/etapa4.test.ts`.

### Retenção de prompts (crítico para L7)

| Onde | O que fica gravado |
|---|---|
| Claude Code (motor padrão) | `server/ia/motores/claudeCode.ts` **não** passa `--no-session-persistence`: cada `claude -p` grava o transcript (prompt + resposta) em `~/.claude*/projects/`. O flag só é usado no laboratório de Estudos (`server/estudos/lab/ambientes.ts:26`). Dá para injetar por chamada via `opts.claudeArgs` |
| Codex | `--ephemeral` sempre (`motores/codex.ts:13`): não grava sessão |
| ChatGPT | `store: false` (`motores/chatgpt.ts`); só números em `ai_usage` |
| `prompt_executions` | grava prompt final e resposta **completos**, mas só via `ai:start` com `save !== false` (`server/rpc.ts:1527`). `executarChamada` direto não grava |
| `ai_usage` | só números (tokens, custo, duração) |
| `aiRuns` em memória / SSE `ai:chunk` | texto completo, transitório (10 min em memória) |
| Logs | Fastify sem logger; erro de CLI pode carregar stderr na mensagem transmitida |

Não existe opção global de "retenção reduzida". Ver ADR-L09.

### Propostas de IA aguardando aprovação (molde reutilizável)

`memory_suggestions` (Inbox da memória), `finance_rule_suggestions`, `study_suggestions`, `ent_news` +
`ent_ai_queries` (radar do Entretenimento: plano mostrado e confirmado antes de chamar). A classificação do Inbox
geral (`InboxPage.tsx:45`, `runJson('inbox.classificar')`) guarda propostas só em estado React, sem tabela.

### Cancelamento e progresso

`ai:start` devolve `runId`, transmite por SSE e aceita `ai:cancel` (mata o processo), mas roda com
`ferramentas: 'padrao'` e `cwd` de projeto (ferramentas ligadas) e grava `prompt_executions`. `runJson`/`runText`
(`ai:executar`) não têm progresso nem cancelamento. Não há fila genérica de jobs de IA com cancelamento.

### Segurança do servidor (`server/seguranca.ts`, `docs/seguranca.md`)

- Chave de acesso (`RICKOS_TOKEN` ou `<dataDir>/access.key`); `Authorization: Bearer` ou cookie de sessão.
- Allowlist de `Host` e de `Origin`. **Uma origem `safari-web-extension://…` é recusada com 403** (`guarda`,
  `server/seguranca.ts:271`) mesmo com Bearer válido, e `normOrigem` (`:87`) só aceita http/https, então nem dá
  para liberá-la por `RICKOS_ALLOWED_ORIGINS` (valor inválido derruba o boot).
- Precedente de cliente de fora do navegador: rotas do agente da Central de Mensagens (`/api/chats/agent/*`, chave
  própria `X-RickOS-Agent-Key`, isentas da sessão mas só depois da checagem de Origin, `:283`) e o hook do Claude
  (`server/services/claudeHook.ts:57`, Bearer).
- Rate limit só no login. `bodyLimit` global de 200 MB.

### Abertura de URLs

- Desktop: `electron/main/index.ts:114-116` só abre `http(s)`/`mailto`; `setWindowOpenHandler` e `will-navigate`
  também filtram.
- **Web/PWA: `openExternal` (`src/api/createApi.ts:58-61`) chama `window.open(url)` sem checar esquema.** Hoje o
  `normalizeUrl` do store transforma `javascript:x` em `https://javascript:x` (inofensivo por acaso), mas não há
  validação explícita. Corrigido em L1 (LK-105).

### Busca de URL no servidor

Não existe fetcher genérico, nem de título/favicon, nem guarda SSRF para URLs públicas. O que existe é o inverso
(`validateBeeperUrl`, `server/chats/transport.ts:73-110`, que só aceita endereços privados). Padrões aproveitáveis:
timeouts com `AbortSignal.timeout` e limite de bytes com detecção por assinatura (`server/entretenimento/capas.ts`).

### Projetos, Estudos, Inbox geral, Jarvis

- `projects` (`schema.ts:33`) com `status` de ciclo de vida (incubadora…encerrado) e broadcast `projects:updated`.
  `project_notes.kind = 'link'` já guarda URLs soltas por projeto (sobreposição a decidir em L8).
- Estudos: `study_topics`, `study_nodes`, `study_sources` (`kind = 'link'`, `url`).
- Inbox geral: `todos` com `status = 'inbox'`; `createTodo(...)` (`queries.ts:571`).
- **Jarvis** (`src/modules/jarvis/pages/JarvisPage.tsx`): monta contexto no cliente a partir dos stores e chama
  `ai.start('assistente.livre')`. **Não há registro de ferramentas, camada de consulta determinística nem fluxo de
  aprovação de ações.**

### UI e design system

- Não há biblioteca de componentes compartilhada: `src/components` tem só `AuthGate`, `ExportDbModal`,
  `NotificationBell`. Modal, gaveta, confirmação, toast de desfazer estão em `src/modules/entretenimento/components/ui.tsx`;
  estado vazio e chips em `src/modules/memory/components/ui.tsx`.
- Abas internas: cada módulo faz a sua (`.ent-abas`, `.mem-tabs`, `.study-tabs`), com aba salva em `localStorage`
  (`rickos:<módulo>:aba`). Hash routing só tem `#/<page>` e `?id=N` (para `project` e `flight-monitor`).
- Sem virtualização, sem toast global, sem helper de atalhos; drag-and-drop é HTML5 nativo
  (`projects/pages/ProjectsPage.tsx`, `estudos/components/RoadmapTree.tsx`); barra de seleção em lote em
  `chats/components/TriageView.tsx`.
- Mobile: `src/styles/responsive.css` (≤899 px quebra `.list-row`, modal quase tela cheia; ≤640 px inputs 16 px,
  botões 40 px). Não há bottom sheet; a gaveta do Entretenimento vira tela cheia.

### Banco

- sql.js **sem FTS5** (`no such module: fts5`); **FTS4 disponível**.
- `PRAGMA foreign_keys = ON` mantido (`db.ts:905`); `saveDb()` exporta o arquivo inteiro e não pode rodar dentro de
  transação (`db.ts:983`): importações devem ser uma transação e um `saveDb()` no fim.
- Backup antes de operação arriscada: `backupDbFile(prefixo)` (`db.ts:1084`), já usado pela importação do
  Entretenimento. Migração de schema grava `pre-migracao-*.db` sozinha.

## 4. Medições

Benchmark sintético em sql.js (Node 24, 20 repetições, consulta de substring em título+URL+nota):

| Links | `LIKE '%termo%'` em 3 colunas | FTS4 `MATCH 'termo*'` | Tamanho do banco de teste |
|---|---|---|---|
| 1.000 | 0,24 ms | 0,10 ms | 0,35 MB |
| 5.000 | 0,76 ms | 0,11 ms | 1,6 MB |
| 20.000 | 3,12 ms | 0,32 ms | 6,2 MB (com índice FTS) |

Conclusão: `LIKE` sobre uma coluna de busca desnormalizada basta para a escala pessoal (milhares); FTS4 fica como
otimização futura se a medida real pedir (ADR-L06).

## Divergências

| # | O briefing diz | A realidade | Encaminhamento |
|---|---|---|---|
| D1 | "Migrar tags em texto preservando associações" | Tags são JSON livre sem normalização | Migração geral (normalização, deduplicação por `nameKey`, JSON inválido) testada com sintéticos |
| D2 | Jarvis "respeitando o padrão de aprovação existente" | Jarvis não tem ferramentas nem aprovação de ações; é prompt livre com contexto montado no cliente | L8 desenha consultas determinísticas expostas ao Jarvis como contexto/ação explícita; pedir aprovação do desenho |
| D3 | "Registro de chamadas" do gateway | O gateway só registra números (`ai_usage`); o que guarda texto é o transcript do Claude CLI e `prompt_executions` via `ai:start` | ADR-L09: chamadas de Links usam `executarChamada` (não `ai:start`) e, no Claude Code, `--no-session-persistence` |
| D4 | "Base de Conhecimento pessoal" | Chama-se Memória Pessoal (`server/memory/`) | Nenhuma integração (RQ-G7); nada a registrar em `policy.ts` |
| D5 | "Reutilizar componentes do design system" | Não há design system compartilhado; componentes vivem em módulos | ADR-L11: criar os componentes do Links em `src/modules/links/components/ui/`, copiando os padrões; sem mexer nos outros módulos |
| D6 | "Temas claro, escuro e personalizados" | 2 skins × claro/escuro, via variáveis CSS | Usar só variáveis (`--bg-*`, `--text-*`, `--accent`, `--border`) |
| D7 | Busca textual "existente" | Não há mecanismo de busca textual no banco; sql.js sem FTS5 | ADR-L06 |
| D8 | Extensão Safari falando com o servidor | O guard recusa origens de extensão | Mudança de segurança em `server/seguranca.ts` em L6, com aprovação (ADR-L10) |
| D9 | "Inbox" do Links × Inbox geral | O app já tem Inbox (`todos.status='inbox'`) | Na UI do Links o nome continua "Inbox", sempre dentro do módulo; tarefas só por ação explícita (L8) |
| D10 | Abertura segura de URLs | Web não valida esquema | LK-105 em L1 |
