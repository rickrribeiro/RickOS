# Propriedade dos dados

Banco principal único (SQLite, escritor único). Cada tabela tem **um** domínio dono, que é o único escritor
autorizado; os outros leem ou escrevem pela API pública do dono. Fonte única: `scripts/arquitetura/propriedade.ts`
(tabelas e chaves de `settings`). Verificação: `server/__tests__/arquitetura-dados.test.ts`; análise completa
(quem lê e escreve o quê, por função): `npx tsx scripts/arquitetura/dados.ts`.

## Donos (resumo; a lista exata está em `propriedade.ts`)

| Dono | Tabelas |
|---|---|
| agentes | `agents`, `skills`, `rules`, `scheduled_jobs`, `prompt_executions` |
| calendario | `calendar_events` |
| entretenimento | `ent_*` |
| estudos | `study_*` (caderno, SRS e `study_v2_*`) |
| financas | `accounts`, `account_*_history`, `budgets`, `categories`, `finance_rule*`, `investment*`, `recurring_overrides`, `transactions` |
| habitos | `habits`, `habit_entries`, `goals` |
| links | `links`, `link_*` |
| memoria | `memories`, `memory_*` |
| mensagens | `chats`, `chat_*`, `contacts`, `labels`, `label_links` |
| passagens | `flight_*` |
| projetos | `projects`, `project_*`, `github_issues` |
| promptRunner | `ai_conversations`, `ai_conv_turns` |
| tarefas | `todos` |
| timetracker | `tasks`, `tags`, `day_configs` |
| viagens | `trips`, `trip_documents`, `travel_stay_*` |
| plataforma (IA) | `ai_chamadas` (prompts sobrescritos), `ai_usage` |
| plataforma (servidor) | `notifications`, `settings` (chave-valor com donos por chave, abaixo) |

**Tabelas de ligação** (pertencem a quem cria a ligação): `link_projects`, `link_study`, `link_todos` (links),
`chat_todos` (mensagens → tarefas).

## Referências entre domínios (FK mantidas)

Fronteira de código não é motivo para remover FK: estas protegem integridade e ficam.

| Tabela (dono) | Referencia (dono) | Ao apagar |
|---|---|---|
| `todos` (tarefas) | `projects` (projetos) | SET NULL |
| `flight_watches` (passagens) | `trips` (viagens) | CASCADE |
| `flight_monitors` (passagens) | `trips` (viagens) | SET NULL |
| `link_projects` (links) | `projects` (projetos) | CASCADE |
| `link_study` (links) | `study_topics` (estudos) | CASCADE |
| `link_todos` (links) | `todos` (tarefas) | CASCADE |
| `chat_todos` (mensagens) | `todos` (tarefas) | CASCADE |

Referências sem FK (colunas soltas, legado): `tasks.projectId` e `tasks.studyNodeId` (timetracker → projetos,
estudos) e as colunas `projectId` listadas em `PROJECT_REF_TABLES` (`server/projetos/repo.ts`), usadas para incorporar
um projeto em outro: Projetos move as suas tabelas e chama, no mesmo `tx()`, `reatribuirProjetoNaTransacao` de
tarefas, timetracker e promptRunner e `reatribuirProjetoDoUsoNaTransacao` de plataforma:ia (Fase 5b).

## Operações que escrevem em mais de um domínio

No motor nativo a atomicidade só existe dentro de `tx()`. Estado em `d358b77`:

| Operação | Domínios | Num único `tx()`? |
|---|---|---|
| `queries.deleteProject` (apaga repositórios, desvincula agentes e apaga o projeto; o resto por FK) | projetos + agentes | sim (Fase 2b) |
| `queries.completeNextAction` | projetos + tarefas | sim (Fase 2b) |
| `chats/repo.createChatTodo` (cria a tarefa e a ligação) | mensagens + tarefas | sim |
| schema, migrações e seeds na abertura (`db.ts`) | todos | sim: transação de abertura `BEGIN IMMEDIATE … COMMIT` |

O analisador só enxerga SQL literal, mais o nome de tabela num `${x}` quando `x` é uma lista constante de textos do
mesmo arquivo (com `...OUTRA`) ou a variável de um `for (const x of LISTA)` sobre ela (Fase 5b). Escritas por helper
de outro módulo ou com tabela vinda de parâmetro não aparecem como multidomínio. Operação nova desse tipo: o domínio que coordena chama, **dentro do mesmo
`tx()`**, as funções síncronas dos donos (ex.: `createTodoSync(c, …)` exposta pela API pública de tarefas).

## Exceções legadas (baseline `scripts/arquitetura/baseline-dados.json`, só diminui)

- `chats/repo.createChatTodo` insere em `todos` (dono: tarefas) por SQL direto; deve chamar o contrato de
  tarefas quando ele existir.
- `estudos/git.ts` e `estudos/repo.setSetting` gravam em `settings` por SQL direto (as chaves são de
  estudos, mas a tabela é da plataforma): devem usar `setSetting`/`setSettings`.
- Hubs (`queries.ts`, `rpc.ts`) escrevem em tabelas de vários domínios: medidos pelo ratchet de fronteiras e
  desmontados por módulo na Fase 4.
- Leituras diretas de tabela alheia (fora dos hubs): links lê `projects`, `study_topics`, `todos`; mensagens
  lê `todos`; promptRunner lê `projects`. Não bloqueadas (leitura não quebra o dono), mas listadas pelo
  `dados.ts` como próximas candidatas a contrato público.

## Settings

Chave-valor na tabela `settings` (dona: plataforma), com dono **por chave** (prefixo) e natureza:

| Natureza | Exemplos | Regra |
|---|---|---|
| credencial | `SENSITIVE_KEYS` de `server/services/secrets.ts` | cifrada (AES-GCM) ao salvar; nunca em log, nunca no cliente quando `SERVER_ONLY_KEYS` |
| infraestrutura | `language`, `claude_*`, `codex_command` | plataforma |
| configuração de domínio | `finance_*`, `flights_*`, `memory_*`, `news_*`, `projects_*`, `study_*` | só o domínio dono grava |
| estado interno | `*_last_sync`, `*_last`, `*_error_at`, `*_pending` | gravado pelo próprio módulo; não é configuração do usuário |
| flag | `*_enabled`, `*_autosync` | liga/desliga do domínio |

Chave nova: comece pelo prefixo do módulo dono. Nada desta fase muda valores nem migra chaves.
