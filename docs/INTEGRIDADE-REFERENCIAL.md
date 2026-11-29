# Integridade referencial do banco (sql.js): diagnóstico, correção e plano de tratamento

Data: 2026-11-29. Situação: correção implementada e testada em banco descartável e na instância isolada. No banco real, nada foi alterado ou reparado; a correção só vale com `RICKOS_INTEGRIDADE_REFERENCIAL=1`.

## 1. Diagnóstico

**Causa** (sql.js 1.14.1, `Database.prototype.export`):

```js
Object.values(this.statements).forEach(stmt => stmt.free())
Object.values(this.functions).forEach(removeFunction)
this.handleError(sqlite3_close_v2(this.db))   // fecha a conexão
var binaryDb = FS.readFile(this.filename)
this.handleError(sqlite3_open(this.filename, apiTemp))   // abre outra
```

- O `saveDb()` chama `db.export()` a cada gravação. A conexão nova volta com `PRAGMA foreign_keys = 0`, e o app só ligava o pragma na abertura.
- Na prática, **depois do primeiro save nenhuma FK, `ON DELETE CASCADE` ou `SET NULL` era aplicada**.
- O banco real abre e salva já no boot (`openDb` → `saveDb`), então estava sempre sem FKs.

**O que mais é perdido no export:**
- tudo o que é por conexão:
  - `foreign_keys`;
  - funções registradas (`ulower`, que já era reaplicada);
  - `last_insert_rowid` (já contornado em `queries.ts`);
  - uma transação aberta, se houvesse (o close a descarta);
- o que é do arquivo sobrevive (`user_version`, schema).
- O app não usa outros PRAGMAs de conexão.

**Pontos de abertura, exportação, importação e recriação:**
- `openDb` (abertura, inclusive depois de `closeDb` e de reinício);
- `saveDb` (o **único** `export()` em produção);
- `closeDb`;
- `replaceDbFile` (importação de banco);
- restauração de snapshot (`closeDb` + reabertura);
- `backupDbFile` (cópia do arquivo);
- `tx`/`BEGIN` em `estudos/sql.ts`, `flights/repo.ts`, `memory/repo.ts`, `chats/repo.ts`, `aiconv/repo.ts` e `queries.absorbProject`.

  Todos salvam **depois** do COMMIT, de forma síncrona.

**Módulos já tinham contornado o problema:**
- `queries.deleteProject` e `queries.deleteStudyTopic` (v2) apagam os filhos explicitamente;
- `memory/repo.ts` documenta que o CASCADE "não é confiável".

## 2. Inventário de violações (cópia atual do banco real, `PRAGMA foreign_key_check`)

O banco tem 111 tabelas: 64 com FK, 90 FKs declaradas (66 CASCADE, 14 SET NULL, 10 NO ACTION, todas no Estudo guiado v2).

**90 violações:**

| Filho → pai (ação) | Linhas | Pais distintos ausentes | Módulo |
|---|---|---|---|
| study_nodes.topicId → study_topics (CASCADE) | 47 | 2 | Estudo livre |
| study_materials.topicId → study_topics (CASCADE) | 10 | 2 | Estudo livre |
| study_lessons.topicId → study_topics (CASCADE) | 9 | 2 | Estudo livre |
| study_ai_runs.topicId → study_topics (CASCADE) | 8 | 2 | Estudo livre |
| study_suggestions.topicId → study_topics (CASCADE) | 4 | 1 | Estudo livre |
| study_flashcards.topicId → study_topics (CASCADE) | 3 | 1 | Estudo livre |
| study_flashcards.nodeId → study_nodes (SET NULL) | 3 | 1 | Estudo livre |
| study_plans.topicId → study_topics (CASCADE) | 1 | 1 | Estudo livre |
| study_lessons.nodeId → study_nodes (SET NULL) | 1 | 1 | Estudo livre |
| study_notes.topicId → study_topics (CASCADE) | 1 | 1 | Estudo livre |
| study_notes.nodeId → study_nodes (CASCADE) | 1 | 1 | Estudo livre |
| project_events.projectId → projects (CASCADE) | 2 | 1 | Projetos |

**Leitura:**
- São sobras de **3 tópicos de estudo excluídos** (no máximo 2 por grupo; a união dá 3; corrigido em 2026-11-29, ver `docs/REPARO-ORFAOS-2026-11-29.md`) e de **1 projeto excluído**. A cascata nunca disparou.
- Nenhuma violação no Estudo guiado (v2), na Memória, em Mensagens, em Finanças ou em Passagens.
- Nenhum conteúdo foi lido além dos IDs das chaves. Nada foi apagado ou reassociado.

## 3. Correção (`server/database/db.ts`)

- **Configuração por conexão:** `configurarConexao()` liga `PRAGMA foreign_keys`, registra as funções e confere que o pragma ficou em 1. Roda na abertura e **depois de cada export**, sempre fora de transação (dentro de uma, o pragma é ignorado em silêncio).
- **Guarda de transação:** `saveDb()` recusa ser chamado com uma transação aberta, porque o export a descartaria.
- **Implantação controlada:** com `RICKOS_INTEGRIDADE_REFERENCIAL=1` vale tudo isso. Sem a flag (banco real, hoje), o comportamento é idêntico ao anterior: FKs só até o primeiro save.
- **Sem replicar FKs com gatilhos.** No planejamento por fases:
  - os gatilhos que emulavam FK (só INSERT; não cobriam UPDATE nem `runId`, como a revisão externa reproduziu) foram **removidos** (`DROP TRIGGER IF EXISTS`);
  - ficaram só os gatilhos de imutabilidade e de transição de status;
  - `profileId` ganhou FK (`study_v2_profiles`, SET NULL);
  - `RICKOS_PLANEJAMENTO_HIERARQUICO=1` sem a integridade é recusado na abertura.

  Na instância isolada, `study_v2_plans` foi reconstruída preservando o plano e o mapa (backup antes; `foreign_key_check` = 0).

**Auditoria das exclusões com FKs ativas:**
- `deleteStudyTopic` apaga os filhos v2 antes dos pais, compatível com as 10 FKs NO ACTION (testado).
- `deleteProject` apaga `project_repos` explicitamente, e o resto cai em cascata.
- Com a integridade ligada, os CASCADE/SET NULL de todos os módulos passam a valer **como declarados**: `study_*` por tópico, `project_*` por projeto, memória e Mensagens.
- **Mudança de comportamento:** inserções ou atualizações com pai inexistente passam a falhar. A suíte inteira roda verde com a integridade ligada (580/580), mas os fluxos reais ainda devem ser exercitados na instância isolada antes do banco real.
- **Migrações futuras** que reconstroem tabelas precisam desligar o pragma durante a reconstrução (procedimento do SQLite), como os testes de banco legado agora fazem.

## 4. Testes

- `db-integridade.test.ts` (8):
  - FKs e funções ativas depois de vários saves;
  - inserção e atualização com pai inexistente recusadas;
  - rollback de transação com violação, mantendo o pragma;
  - CASCADE e SET NULL depois de saves;
  - `saveDb` com transação aberta recusado;
  - reinício e restauração;
  - órfão preexistente: listado pelo check, coluna comum editável, chave para outro inexistente recusada;
  - exclusão de tópico v2 com as NO ACTION.
- `v2-planejamento-persistencia.test.ts` (9):
  - os 3 casos da revisão externa (UPDATE topicId, UPDATE curriculumId, INSERT runId), mais profileId;
  - ações ON DELETE nativas;
  - a flag do planejamento exige a integridade;
  - restauração com integridade.
- **Suíte completa:** 580/580 sem a flag e 580/580 com `RICKOS_INTEGRIDADE_REFERENCIAL=1`. Os dois typechecks passam.

## 5. Plano de tratamento dos órfãos (só com aprovação humana)

> **Atualização (2026-11-29):** você escolheu a estratégia: recuperação antes, CASCADE excluído, SET NULL só com dono válido, sem tópico "Recuperado". O script e a simulação em cópia estão em `docs/REPARO-ORFAOS-2026-11-29.md`. As opções abaixo ficam como histórico.

Nada é automático. Proposta para depois da sua aprovação:

1. Backup completo do banco real (`backupDbFile('pre-orfaos')`) e conferência do `foreign_key_check` nessa cópia.
2. Por grupo:
   - **CASCADE de tópicos de estudo excluídos** (83 linhas, 3 tópicos):
     - **(a)** Opção recomendada: apagar, porque é o que a exclusão do tópico deveria ter feito.
     - **(b)** Alternativa: antes de apagar, exportar notas, materiais e lições desses 2 tópicos para um arquivo de recuperação.
     - **(c)** Alternativa: reassociar a um tópico "Recuperado" se você quiser rever o conteúdo.
   - **SET NULL** (`study_flashcards.nodeId` 3, `study_lessons.nodeId` 1): anular a referência, que é o que a FK declara. As linhas continuam.
   - **CASCADE `study_notes.nodeId`** (1): apagar, ou recuperar pelo arquivo de (b).
   - **`project_events`** de 1 projeto excluído (2): apagar.
3. Executar numa cópia, conferir o check = 0, e só então aplicar no banco real com a sua autorização.
4. Ligar `RICKOS_INTEGRIDADE_REFERENCIAL=1` no banco real **depois** do tratamento, para que operações futuras nunca criem órfãos.
