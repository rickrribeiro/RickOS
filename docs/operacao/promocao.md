# Promoção para o Stable (runbook da Fase 8B)

> Executado em 2026-12-15: Stable em v57, PRs #4 e #5 integradas com merge commits. O runbook fica para
> reinstalações e como referência de rollback.

Leva a instância diária, hoje um `npm run dev:web` do checkout sobre a pasta legada, para o Stable da nova
arquitetura (motor nativo, schema 57). **Quem executa é o usuário.** Agentes não rodam nenhum passo sobre a pasta
real. Ensaio sintético completo: relatório da Fase 8A.

Notação:

| Símbolo | O que é |
|---|---|
| `<dados>` | pasta de dados real; a legada é `~/Library/Application Support/time-tracker` |
| `<inst>` | instalação Stable, fora de qualquer checkout (ex.: `~/rickOS-stable`) |
| `<co>` | um checkout limpo do repositório que contenha os dois commits abaixo |
| `<ext>` | disco externo ou outro destino fora do Mac |
| `<node>` | Node 24 (≥ 24.15) fixado para o Stable; ver `stable.md`, "Runtime Node" |

Releases:

| Release | Schema | O que é |
|---|---|---|
| `18df9dc` | v53 | motor nativo, sem migração por módulo; o rollback de motor ainda é possível |
| `HEAD` da PR #5 | v57 | arquitetura completa: 6B, 6E, 7 e 7.1 |

## 0. Preparação (sem parar nada)

1. Instale o restic oficial (`brew install restic`, ou o binário do GitHub com o checksum conferido).
2. Crie a senha do backup e guarde-a no Keychain **e** no gerenciador de senhas (`backup.md`, "Configuração").
3. Prepare os dois releases:
   ```bash
   cd <co>
   node scripts/stable/preparar.mjs --destino <inst>/releases --rev 18df9dc
   node scripts/stable/preparar.mjs --destino <inst>/releases --rev <HEAD da PR #5>
   ```
4. Crie `<inst>/stable.json`: `{ "dataDir": "<dados>", "port": 4318, "host": "127.0.0.1" }`. Para o celular,
   veja `stable.md`.
5. No checkout principal, **commite ou guarde fora do Git** as suas mudanças locais. O `CLAUDE.md` local conflita
   com o merge.
6. Corrija o remoto, que ainda tem o nome antigo e faz o `/analisar-logs` recusar as issues:
   ```bash
   git remote set-url origin https://github.com/rickrribeiro/RickOS.git
   ```

## 1. Degrau 1: Stable em `18df9dc` (v53)

| # | Passo | Critério para seguir |
|---|---|---|
| 1 | **Pare o `dev:web`** (Ctrl+C no terminal dele). O código da `main` atual **não tem trava** e abriria a pasta junto com o Stable (ensaiado). Pare também o app desktop antigo. | `lsof -nP -iTCP:4318 -sTCP:LISTEN` vazio |
| 2 | Cópia fria: `ditto "<dados>" "<ext>/rickos-frio-$(date +%Y%m%d)"` | sem erro |
| 3 | Confira a cópia: `sqlite3 -readonly "<ext>/rickos-frio-…/timetracker.db" 'pragma integrity_check; pragma user_version'` | `ok` e `53` |
| 4 | Adote a pasta: `node <inst>/releases/<18df9dc>/dist-server/ambiente.js adotar-stable "<dados>" --backup-validado` | "adotada como Stable" |
| 5 | Configure o backup: crie `<dados>/backup/config.json` (`backup.md`) e rode `cd <inst>/releases/<18df9dc> && RICKOS_ENV=stable RICKOS_DATA_DIR="<dados>" node dist-server/backup.js inicializar` | `inicializar: ok` |
| 6 | Backup restic **com o release 18df9dc**: `… node dist-server/backup.js executar --motivo pre-atualizacao`. O do v57 recusa um banco v53, de propósito. | `"ok": true` |
| 7 | **Prova de restauração:** `restic -r <REPO> restore latest --target /tmp/rickos-prova`, depois `… node dist-server/backup.js verificar-restauracao <pasta com MANIFESTO.json>` | `RESTAURAÇÃO ÍNTEGRA` |
| 8 | Promova: `node <co>/scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<18df9dc> --primeira-instalacao --node <node>` | `promovido: … (schema 53)`; grava `pre-conversao-nativo-*.db` |
| 9 | Suba: `<inst>/atual/bin/rickos-stable` (num terminal nos primeiros dias) | `/api/health`: `stable`, `schema 53`, `persistencia ok` |
| 10 | Use a interface em `http://127.0.0.1:4318`, não mais no Vite `:5317`. Rode o checklist pós-promoção (§4). | tudo ok |

O passo 2 não substitui o 6 e o 7: backup só conta depois de uma restauração verificada.

## 2. Degrau 2: Stable em v57

Faça depois de **≥ 7 dias** no degrau 1 (critérios em `ativacao-motor-nativo.md`) ou, aceitando fechar mais cedo
a volta de motor, no mesmo dia.

| # | Passo | Critério para seguir |
|---|---|---|
| 1 | Pare o Stable (Ctrl+C ou `launchctl`) | 4318 livre |
| 2 | Promova: `node <co>/scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<HEAD> --autorizar-migracao v53-v57`. Ele faz o backup `pre-atualizacao` (tag `preservar`) com o release atual, migra, verifica e encerra. | `promovido: … (schema 57)`; `pre-migracao-v53-v57-*.db` na pasta |
| 3 | Suba e confira o health | `schema 57`, `persistencia ok` |
| 4 | Com o Stable **parado**, copie só o banco para uma pasta temporária e rode o script nela (ele recusa a pasta real): `T=$(mktemp -d) && cp "<dados>/timetracker.db" "$T"/ && npx tsx <co>/scripts/estados-legados.ts --dados "$T"; rm -rf "$T"`. Só imprime contagens. | anote cada `ATENÇÃO`, sem parar por isso |
| 5 | Revise as configurações (§5) e rode o checklist pós-promoção (§4) | tudo ok |

Só depois disto:

1. faça o merge das PRs (§6);
2. atualize o checkout principal;
3. reinstale o desktop com `npm run app:install`. O app novo só conecta a um Stable saudável.

## 3. Critérios

* **Prosseguir:**
  * health com `stable`, o schema esperado e `persistencia ok`;
  * um dado recente seu aparece;
  * uma credencial (Google, GitHub ou Pluggy) funciona;
  * backup do dia com `"ok": true`.
* **Interromper, sem consertar no improviso:**
  * qualquer recusa dos scripts (Stable rodando, migração não autorizada, conjunto de migrações incompatível, Node
    incompatível, backup falhou);
  * "Persistência interrompida";
  * `integrity_check` diferente de `ok`;
  * dados faltando.
* **Recuperar:** só pelos procedimentos do §7, escolhendo a linha que corresponde ao momento da falha.

## 4. Checklist pós-promoção

1. Abra `http://127.0.0.1:4318/api/health`: `ambiente stable`, schema certo, `persistencia ok`.
2. Tempo: inicie e pare uma tarefa. TODO/Inbox: crie e conclua um item. Hábitos: marque um.
3. Estudos: abra um tópico com anexo. Entretenimento: confira uma capa. Finanças: confira um saldo conhecido.
4. Integrações: rode um sync manual (Google, Pluggy, GitHub) e confirme que nada pede credencial de novo.
5. Rode `cd <inst>/atual && RICKOS_ENV=stable RICKOS_DATA_DIR="<dados>" node dist-server/backup.js estado`: último
   sucesso recente.
6. Abra Configurações → Automações: agendados com estado visível, nenhum disparo duplicado.
7. Abra a Central de Decisões: sem erro, mesmo que vazia.
8. O registro de erros é criado sob demanda: `<dados>/logs/erros/` só aparece depois do primeiro erro.
9. Com o Stable parado, rode `npx tsx <co>/scripts/motor-banco.ts verificar --dados "<dados>"`. Espere
   `integridade: ok` e `walPendente: 0`.

## 5. Configurações para revisar pessoalmente (no próprio Mac)

Valores gravados antes das regras das Fases 6B.0 e 6C.0 ficam **ignorados**, com aviso no log, até serem salvos de
novo no computador do servidor:

* `claude_command` e `codex_command`: os agentes são recusados até você salvar;
* `claude_allowed_tools` e `git_scan_roots`;
* `flights_chrome_assisted`;
* `projects_delegation_timeout_min = 0`;
* prompts personalizados em Configurações → IA, que aparecem com o selo "⚠️ Ignorado".

Revise também:

* agentes agendados: no máximo uma vez por dia e sem nova tentativa automática;
* a opção local das prévias Git abandonadas de Estudos (desligada por padrão);
* o pareamento do celular, se usar `host 0.0.0.0` com `tokenArquivo`;
* os hooks da Central de Decisões, que não são instalados sozinhos: veja `docs/decisoes/README.md`, "Credenciais".

## 6. Merge das PRs

O repositório faz merge com **merge commit**. Squash ou rebase quebrariam a PR #5, que contém todos os commits da #4.

1. Faça o merge da PR #4 (`fase1/durabilidade` → `main`).
2. Troque a base da PR #5 para `main`: `gh pr edit 5 --base main`.
3. Faça o merge da PR #5.
4. No checkout principal, com o `dev:web` **parado**, rode `git pull`. A partir daí, `npm run dev:web` é Development
   (`.rickos-dev/dados`, porta 4320) e nunca mais abre `<dados>`.

Ensaio (8A): `main` + #4 + #5 dá uma árvore **idêntica** ao HEAD da #5, sem conflitos, e o check `verificar` passa.

## 7. Rollback (nenhuma volta é automaticamente segura)

Três tipos de volta (`ativacao-motor-nativo.md`):

* **código:** troca só o release;
* **motor:** WAL → sql.js, com `motor-banco reverter`;
* **banco:** restaura uma cópia e **perde tudo o que foi gravado depois dela**.

| Falha | Procedimento | O que se perde |
|---|---|---|
| **Antes da migração** (degrau 1, passos 1–7) | Nada foi alterado além do marcador. Volte a rodar o `dev:web` antigo **só se o Stable nunca subiu**. | nada |
| **Durante a promoção ou migração** | A migração roda numa transação: falha ou queda desfaz tudo (testado com SIGKILL), e o `promover` volta os links sozinho. Leia o erro e não repita às cegas. O Stable anterior continua utilizável. | nada |
| **Após migrar, antes do uso real** | `node <co>/scripts/stable/rollback.mjs --instalacao <inst> --restaurar-banco "<dados>"/pre-migracao-v53-v57-*.db`. O banco migrado fica em `timetracker.db.pos-rollback-*`. | nada de real |
| **Após uso real do v57** | Prefira **corrigir para a frente** (release novo pelo `promover`). Só se não houver saída: o mesmo `rollback.mjs --restaurar-banco`. Os registros novos ficam só no `pos-rollback-*.db` e precisam ser refeitos à mão. | tudo desde a migração |
| **Volta ao código antigo (sql.js)** | Do degrau 1, sem migração: `motor-banco reverter --schema-maximo 53 --autorizo-banco-real "<dados>"`, depois `rollback.mjs`, ou o checkout antigo. Com o banco já em v57 não há volta direta: use a `pre-conversao-nativo-*.db` (o código da `main` antiga a abre; ensaiado) ou a cópia fria. | tudo desde a cópia |
| **Falha de inicialização** | Leia a saída de `rickos-stable`. Node: `<inst>/atual/bin/rickos-stable --qual-node` e `scripts/stable/runtime.mjs`. Release: `rollback.mjs`; se o schema do banco passou o do release anterior, ele exige `--restaurar-banco`. | depende da linha acima |
| **Configuração incompatível** | `stable.json` inválido, pasta não marcada, porta ocupada: o servidor recusa com a mensagem. Corrija o arquivo; não há dado em jogo. Valores privilegiados ignorados: salve de novo no Mac (§5). | nada |
| **Banco corrompido ou indisponível** | Pare o servidor. **Não apague `-wal` nem `-shm`.** Rode `motor-banco.ts verificar`. Restaure o último snapshot restic numa pasta nova, `verificar-restauracao`, troque a pasta com o servidor parado e suba. | desde o snapshot |

## 8. `/analisar-logs` no Stable

O agente não acessa `<dados>`. Você roda com `!`:

1. `RICKOS_ENV=stable RICKOS_DATA_DIR="<dados>" npm run -s erros -- preparar`;
2. no fim, os comandos `concluir` que a skill lista.

O agente só roda `publicar`, que cria a issue no repositório do `origin` e só depois do seu OK ao texto. Detalhes em
`erros-em-runtime.md`.

## 9. Central de Decisões: payloads reais

**Homologado em 2026-12-16** com sessões e conteúdo sintéticos (Claude Code interativo e `-p`, Codex CLI 0.177
`exec`), servidor Development isolado e hooks de projeto instalados pelo botão de Projetos, ao lado dos hooks
globais do ai-memory (os dois rodam; nada foi substituído). Conferido:

* **Formato:** as chaves reais de cada evento estão em `server/decisoes/__tests__/payloadsReais.test.ts`; o filtro
  deixa passar só os campos permitidos (prompt, resposta, mensagem e transcript ficam no processo do agente).
* **Sessão:** `session_id` estável; `--resume` (Claude) e `exec resume` (Codex) continuam a mesma sessão
  (`SessionStart source=resume`). O Codex manda `turn_id` por turno; o Claude, não.
* **Início e fim:** `SessionStart` → `UserPromptSubmit` → `Stop` (turno) → `SessionEnd` (`prompt_input_exit` no
  `/exit`, `other` no fim do `-p`/`exec`). Esc no modo interativo do Claude dispara `Interrupt` (`source=user`).
* **Interrupção por sinal:** Ctrl+C no `claude -p` ou no `codex exec` manda só `SessionEnd`, sem `Stop`. O
  redutor passou a tratar fim de sessão com turno aberto como `interrompida` (antes virava `concluida`).
* **Deduplicação:** o mesmo payload em até 2 s conta uma vez; `PreToolUse`/`PostToolUse` chegam e são ignorados.
* **Decisões:** pedido pela CLI, token de agente recusado ao responder, resposta da pessoa, `aguardar` recebe a
  resposta; resultado por commit registrado e idempotente; `decisoes:update` sai no SSE a cada mudança.

Continuam só pela documentação (`validado: false`): `StopFailure` e `Notification elicitation_dialog` no Claude;
`PermissionRequest` e subagentes no Codex. O Codex só roda hooks de projeto depois da sua revisão em `/hooks`
(o `--trust` do `exec` confia na configuração, não nos hooks).

Para repetir a captura (versão nova de um fornecedor):

1. `node <co>/scripts/decisoes/capturar-payloads.mjs preparar --motor ambos`. Cria um repositório **temporário**
   sintético com hooks de projeto.
2. Siga o roteiro impresso:
   1. abra o Claude Code e o Codex nessa pasta;
   2. mande só os prompts sintéticos;
   3. interrompa uma vez;
   4. saia.

   O Codex pede a sua revisão de confiança dos hooks.
3. `node <co>/scripts/decisoes/capturar-payloads.mjs resumo <pasta>`. Gera `resumo-sanitizado.json`: só eventos,
   chaves e formas, nunca valores.
4. Leia o resumo. Só ele pode ser compartilhado com o agente para atualizar `payloadsReais.test.ts` e `validado`.
5. `node <co>/scripts/decisoes/capturar-payloads.mjs limpar <pasta>`.

Não use um projeto real nem prompts com dados seus: a gravação é sanitizada na origem, mas o repositório da
captura deve ser só sintético.
