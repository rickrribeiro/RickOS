# Registro da implantação real

Procedimento: `docs/PLANO-IMPLANTACAO-2026-11-29.md`. Cada checkpoint só avança com autorização explícita. Aqui só entram hashes, contagens e resultados, sem conteúdo dos dados.

## Checkpoint 1: preparação (2026-11-29, ~20h30)

**Escritores encerrados com SIGTERM/SIGINT:**
- o `dev:web` real (npm → concurrently → `tsx watch server/main.ts` em :4318 + Vite :5317);
- o Electron aberto a partir do repositório.

Conferência:
- nada escuta em :4318;
- nenhum servidor, app ou Electron do rickOS aponta para o diretório de dados padrão;
- a instância isolada (:4399/:5399, outro `RICKOS_DATA_DIR`) continua de pé, para a aprovação do mapa.

**Backup consistente:**
- `<dados>/implantacao-20261129/backup-pre-implantacao.db` (0600 em pasta 0700, com `.sha256`);
- sha256 `104741cba26ed43cde4e7661c87f4ced7120114a17d3a2b6c52bc3b3b1dbe0c0`, idêntico ao real antes e depois da cópia;
- `integrity_check` ok.

**Restauração verificada em ambiente isolado:**
- a cópia do backup foi aberta pelo código do app num diretório de dados temporário;
- versão 48, 111 tabelas, `integrity_check` ok;
- as contagens das 111 tabelas são iguais às do backup.

**Simulação sobre o banco real, sem gravação:**

| | Aprovado | Real agora |
|---|---|---|
| sha estrutural | `d87af5c0…0f0a7dac6` | `d87af5c0…0f0a7dac6` |
| sha com conteúdo | `f3b86c96…205312dd` (mesma cópia) | `f3b86c96…205312dd` |
| violações / registros | 90 / 91 | 90 / 91 |
| excluir / anular / bloqueios | 91 / 0 / 0 | 91 / 0 / 0 |
| violadores / cascata | 85 / 6 | 85 / 6 |
| check depois / fora do plano | 0 / 0 | 0 / 0 |

- Conjunto, ações, grupos e pais ausentes são idênticos.
- O arquivo real continua com o sha `104741cb…`.
- Recuperação: `<dados>/implantacao-20261129/simulacao-real/recuperacao-f3b86c96535a.json` (0600) e `.sha256`.

**Estado:** os escritores do banco real seguem **parados**, aguardando a autorização do Checkpoint 2. Se o app for reaberto antes disso, a aplicação refaz a simulação e só segue se o sha com conteúdo continuar `f3b86c96…`.

## Checkpoint 2: reparação e integridade (2026-11-29, ~20h40)

Autorização: plano com conteúdo `f3b86c96535a46c4c6a703550e676a657da365e34cb4348be1f877bc205312dd` (estrutural `d87af5c0…`).

**1–2. Antes de aplicar:**
- os escritores seguiam parados: nada em :4318 e nenhum processo do rickOS no diretório padrão;
- o sha do backup confere (`104741cb…`, igual ao real);
- a recuperação da simulação confere (`shasum -c`);
- permissões: pasta 0700, arquivos 0600.

**3. Simulação imediatamente antes:** sha com conteúdo `f3b86c96…`, estrutural `d87af5c0…`. Resultado: 90 / 91, 85 violadores + 6 em cascata, 0 anulações, 0 bloqueios.

**4. Aplicação** com `--plano f3b86c96…`:
- cópia `timetracker.db.pre-orfaos-20261129-114152.db` (sha `104741cb…`);
- temporário verificado;
- origem reconferida;
- rename;
- verificação final ok, sem violações;
- sha depois: `0fbf50dfe6c9637346e618a34c77aa84e30dc3d4fe29c9eda5b35de1eae969e0`.

Recuperação: `<dados>/implantacao-20261129/aplicacao-real/recuperacao-f3b86c96535a.json` (0600) com o `.sha256`.

**5. Verificação independente** (`sqlite3` e comparação linha a linha em Python contra o backup):
- `integrity_check` ok e `foreign_key_check` = 0;
- excluídas exatamente as 91 linhas do plano;
- nenhuma linha alterada ou inserida;
- as outras **100 tabelas idênticas linha a linha**.

| Tabela | Antes | Depois |
|---|---|---|
| study_nodes | 71 | 24 |
| study_materials | 11 | 1 |
| study_lessons | 11 | 2 |
| study_ai_runs | 12 | 4 |
| study_suggestions | 5 | 1 |
| study_flashcards | 13 | 10 |
| study_card_states | 13 | 10 |
| study_lesson_turns | 4 | 1 |
| project_events | 31 | 29 |
| study_notes | 7 | 6 |
| study_plans | 1 | 0 |

Cópia pós-reparo: `<dados>/implantacao-20261129/pos-reparo.db` (`0fbf50df…`).

**6. Integridade ativada com marca persistente:**
- o banco foi aberto pelo código do app com `RICKOS_INTEGRIDADE_REFERENCIAL=1`;
- com check = 0, a marca `settings.rickos_integridade_referencial = 1` foi gravada;
- o processo deteve e depois liberou a trava;
- a ativação só acrescentou essa linha (schema e demais dados iguais à cópia pós-reparo).

**7. Verificações de comportamento, em cópias do real marcado, sem nenhuma variável:**
- **Servidor web** (`tsx server/main.ts`): detém a trava (pid do servidor), `/api/health` ok. Um segundo servidor no mesmo diretório é recusado ("Outro processo (pid …) já escreve neste banco") e não sobe porta.
- **Electron com servidor embutido** (`dist-electron`, porta própria): a trava fica com o pid do processo principal do Electron, e `/api/health` ok.
- **Conexão:** integridade ativa pela marca; `foreign_keys` = 1 depois de 3 saves; `ulower` registrada; pai inexistente recusado; nenhum temporário; persistência ok.

**Achado e correção (`90f8b37`, build `61408c7`):**
- o Electron que **reaproveitava** o `dev:web` também abria o banco no próprio processo, porque as recuperações de boot (`tutor.recoverStaleRuns`, `recuperarRunsV2`) rodavam no import do servidor;
- antes da integridade, isso fazia dele um segundo escritor do arquivo real;
- a trava recusou a abertura sem ler nem gravar, e as recuperações passaram a rodar só em `startServer`;
- teste: importar o servidor com a trava de outro processo não abre o banco;
- suíte 607/607 nos dois modos.

**8. Smoke tests** (cópia do real marcado, dados descartáveis):

| Teste | Resultado |
|---|---|
| Exclusão em cascata de tópico do Estudo livre | ok, check 0 |
| Exclusão explícita de tópico do Estudo guiado (FKs NO ACTION) | ok, check 0 |
| Exclusão em cascata de projeto com eventos | ok, check 0 |
| Inserção com pai inexistente | recusada |
| Cópia e restauração de tópico do Estudos | ok |
| Restauração integral do arquivo (importação de banco) | igual ao backup, pragma 1, check 0, integridade ok |
| Snapshot diário e restauração | ok, pragma 1, check 0 |
| Contagens do Time Tracker | iguais antes e depois |
| Trava | liberada ao fechar |

**9. App religado (sem variáveis):**
- `dev:web` real em :4318 (o `tsx watch` recarregou com a correção e retomou a trava do processo anterior, já encerrado);
- Electron reaproveitando o servidor, sem erros no log.

Estado final:
- trava com o pid do servidor;
- `integrity_check` ok, check 0;
- marca de integridade presente;
- planejamento **não** migrado (0 objetos);
- nenhum temporário.

## Limpeza dos dados de Estudos (pedido direto, 2026-11-29, ~20h50)

**Motivo:** o módulo Estudos ainda não tinha sido usado para estudar de verdade. Condição: não tocar no Time Tracker.

**Antes:**
- backup `<dados>/implantacao-20261129/pre-limpeza-estudos.db` (sha `d8ef4654…`, integridade ok);
- nenhuma tabela fora do Estudos tem FK para `study_*`;
- `tasks.studyNodeId` não tem FK e nenhuma tarefa ou meta aponta para estudos.

**Execução:** pelo próprio servidor real, o único escritor, com `study:deleteTopic` nos 7 tópicos (6 do Estudo livre, 1 do Estudo guiado).

**Depois:**
- `integrity_check` ok e check 0;
- todas as tabelas `study_*` vazias, exceto `study_card_categories` (6 categorias, configuração mantida);
- **nenhuma linha fora do Estudos alterada** (comparação linha a linha de todas as outras tabelas). Time Tracker: 783 tarefas e 11 tags, como antes.

Os anexos do Estudos em disco e as preferências `study_*` em settings ficaram como estavam.

## Checkpoint 3: migração do planejamento hierárquico (2026-11-29, ~20h55)

Autorização: só os 9 objetos do conjunto `#2701ea365851`.

**1. Escritores encerrados** (SIGTERM/SIGINT):
- o `dev:web` real (npm, concurrently, tsx, Vite e servidor);
- o Electron.

Conferência: nada em :4318 e a trava foi liberada no encerramento. A instância isolada (:4399) foi preservada.

**2–3. Backup e verificação prévia:**
- `<dados>/implantacao-20261129/pre-migracao-planejamento.db` (0600, com `.sha256`);
- sha `8dc7b5fc731e143f105af988fa80b07eb252cab9a2be34c0b9cf4a3971935077`, idêntico ao real antes e depois da cópia;
- `integrity_check` ok, check 0, `user_version` 48;
- marca de integridade presente, nenhum objeto do planejamento;
- 783 tarefas e 11 tags.

**4. Previsão sem gravar, sobre o arquivo real:** `48->48`, os 9 objetos, `#2701ea365851`. Idêntica ao autorizado.

**Interrupção e correção, antes de qualquer gravação:**
- a primeira execução parou com "exige a integridade": a previsão não considerava a marca de integridade gravada no próprio arquivo, só a variável;
- o banco não foi aberto para escrita (sha conferido: `8dc7b5fc…`);
- correção mínima com teste de regressão (`f7a2545`); suíte 608/608 nos dois modos.

**5–7. Migração aplicada num processo único:**
- caminho canônico com `RICKOS_AUTORIZAR_MIGRACAO="<real>:48->48#2701ea365851"`, conferido de novo contra a previsão dentro do próprio processo;
- a autorização foi apagada do ambiente logo depois da abertura e não existe em nenhum outro processo;
- o app criou `pre-migracao-v48-v48-20261129-205422.db` (sha `8dc7b5fc…`, igual ao backup);
- a marca `settings.rickos_planejamento_hierarquico = 1` foi gravada; a de integridade continua;
- o processo deteve e depois liberou a trava.

**8–9. Verificação independente** (`sqlite3` e Python, contra o backup):
- **schema:** exatamente os 9 objetos novos, nenhum removido ou alterado;
- **FKs:**
  - `study_v2_plans`: topicId CASCADE, profileId SET NULL, curriculumId SET NULL;
  - `study_v2_plan_parts`: planId CASCADE, runId SET NULL;
  - `study_v2_plan_decisions`: planId CASCADE, partId CASCADE;
- as tabelas novas estão vazias;
- `integrity_check` ok, check 0, `user_version` 48;
- **dados:** a única diferença em todas as tabelas, linha a linha, é a marca em `settings`. Time Tracker: 783 tarefas e 11 tags;
- sha do real depois: `20519c1d11564588…`.

**10. Smoke tests** (cópia do real migrado, sem variáveis, motor de IA **falso**):

| Teste | Resultado |
|---|---|
| Marcas | integridade e planejamento ativos; pragma 1; trava deste processo |
| Estudo livre: criar tópico, nó e cartão e excluir | cascata ok, check 0 |
| Estudo guiado: criar tópico, importar currículo e aprovar | ok (5 unidades), check 0 |
| Importação externa de aula, com briefing | ok, check 0 |
| Planejamento: criar plano, mapa (motor falso devolvendo o mapa V3), aprovar, arquivar | mapa vigente, 0 problemas, 15 fases, aprovado, check 0 |
| Excluir os tópicos de smoke com o planejamento presente | planos e partes em cascata, check 0, integridade ok |
| Chamadas ao motor | 1 (Planner falso); nenhuma IA real |

**11. App religado sem variáveis:**
- `dev:web` real em :4318: o processo não tem nenhuma `RICKOS_*` além da `RICKOS_DEV_WEB` que o próprio script define, e detém a trava;
- o planejamento aparece habilitado pela marca;
- Electron reaproveitando o servidor, sem erros no log;
- estado final: `integrity_check` ok, check 0, 783 tarefas e 11 tags;
- instância isolada preservada (mapa V3, versão 3, aguardando aprovação).

**Rollback, se necessário:**
- de comportamento: `RICKOS_PLANEJAMENTO_HIERARQUICO=0`;
- de schema: restaurar `pre-migracao-v48-v48-20261129-205422.db` com o app parado.

Até agora não houve uso do planejamento no real, então a restauração não perderia nada além do que for feito depois.

## Checkpoint 4: transferência da formação de Terraform V4 (2026-11-30, ~04h10)

**Formação:** tópico "Terraform — formação focada" (uid `4d9f16f8b5525b57`), currículo V4 aprovado pelo estudante na interface (id 7 na instância isolada, sha `24bfdae3…`).
- 15 fases e 220 unidades;
- parecer do Reviewer V1.1: "revisar", sem bloqueantes;
- 6 achados aceitos como pendências reais, com notas.

**Antes, na instância isolada:**
- uma aprovação acidental da v2 (43 unidades) foi desfeita por correção pontual autorizada, em transação única, com backup e comparação de todas as tabelas;
- a confirmação de aprovação foi implementada (commit `2155218`);
- o estudante gerou a aula U001 como teste, e ela foi levada junto por decisão dele.

**Sequência:**
1. **Congelamento:** a instância isolada foi parada (estado congelado).
2. **Exportação** só do tópico: 239 arquivos. A exportação não traz banco, credenciais, chaves, caminhos locais nem outros tópicos, e nenhuma execução "running".
3. **Round-trip** numa cópia recente do banco real:
   - importação: `criados 1`;
   - segunda importação: `pulados 1`, sem duplicar;
   - reexportação idêntica (`conferir: iguais`);
   - conferência integral OK, com `foreign_key_check` = 0 e `integrity_check` = ok;
   - o tópico abre com "Continuar → Praticar U001", sem nenhuma geração.
4. **Escritores encerrados:** o `dev:web` real (:4318) foi parado, a trava foi liberada e o Electron não estava aberto.
5. **Backup:** `<dados>/checkpoint4-20261130-041059/`, com duas cópias de sha256 idêntico (`3a0bf51c…`) e `integrity_check` ok. A restauração foi verificada em instância descartável: abre pelo app, fk 0, v48, 783 tarefas e 0 tópicos, igual ao original.
6. **Conferências antes de importar:**
   - exportação = versão aprovada;
   - instância isolada inalterada desde a exportação;
   - 0 tópicos no real, sem conflito.
7. **Importação no real:** `criados 1`, fk 0.
8. **Conferência no real,** comparando o arquivo antes e depois da importação (25 verificações OK):
   - integridade ok e fk 0;
   - user_version 48;
   - marcas de integridade e planejamento preservadas;
   - **nenhuma linha existente alterada ou removida**;
   - linhas novas só em tabelas de Estudos, e contadores internos avançaram só nelas;
   - currículo ativo = v4 aprovado e revisado, com o sha aprovado; 15 fases e 220 unidades; v1–v3 preservadas como descartadas; 235 nós na árvore;
   - plano ligado ao currículo ativo; mapa V4 aprovado, com V1–V4 preservados;
   - 15 expansões, com F04, F05, F12 e F13 emendadas;
   - composição = currículo ativo; manifesto com as 4 emendas, o vínculo U187→U052, a lacuna conhecida e 227 referências;
   - parecer e achados com as notas;
   - 33 decisões de propostas;
   - execuções remapeadas;
   - só a aula U001.
9. **Reexportação do real:** idêntica à da isolada.
10. **App real religado** com `npm run dev:web`, sem variáveis. Pelo app: tópico com v4 ativa, 220 unidades e "Continuar → Praticar U001"; plano habilitado e mapa V4 aprovado.

**Nada gerado durante a transferência.** Sem chamada de IA, benchmark ou novo Reviewer.

**Rollback:** com o app parado, restaurar `<dados>/checkpoint4-20261130-041059/timetracker.pre-checkpoint4.a.db`. Perde só o que for feito depois da transferência.

A instância isolada e os backups ficam preservados até a conferência final do estudante.
