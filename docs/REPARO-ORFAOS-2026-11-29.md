# Reparação dos órfãos: relatório da simulação e script

Data: 2026-11-29. **Executado só em cópias do banco real.** O banco real não foi alterado. Aplicar nele depende da sua aprovação deste relatório e do script (passo 3 de `docs/PLANO-IMPLANTACAO-2026-11-29.md`).

## Estratégia aprovada, como o script a implementa

- **Recuperação primeiro.** Toda linha que vai ser excluída ou alterada é gravada inteira, com todas as colunas, no arquivo de recuperação antes de qualquer mudança. Isso inclui o conteúdo dos tópicos excluídos, a nota órfã e os eventos do projeto excluído. O arquivo é relido do disco e conferido antes de seguir.
- **CASCADE → excluir:** é o que a exclusão do pai deveria ter feito.
- **SET NULL → anular a coluna:** só quando o registro ainda pertence a um tópico ou projeto existente. Se o dono também foi excluído, o registro cai no CASCADE do dono e é excluído.
- **Nenhum tópico "Recuperado"** e nenhuma reassociação automática.
- **Bloqueio para decisão humana:** o script para, sem alterar nada, nestes casos:
  - NO ACTION;
  - SET NULL sem dono válido;
  - FK composta;
  - pai que na verdade existe;
  - registro que a cascata excluiria, mas que pertence a um tópico ou projeto existente.

## Como o plano é obtido

Nada sai de IDs fixos da auditoria anterior. O plano é derivado do `PRAGMA foreign_key_check` do banco no momento da execução:

1. `PRAGMA integrity_check` = ok.
2. `foreign_key_check` lista as violações. Para cada uma, o script lê a FK em `foreign_key_list` e confere por consulta própria que o pai realmente não existe.
3. Cada registro distinto recebe uma ação. Violações e registros são contados separadamente, porque um registro pode violar mais de uma FK.
4. **Fecho da cascata:** os filhos de um registro a excluir (cujo pai existe, então não aparecem no check) entram explicitamente no plano, com a ação declarada e a mesma conferência de dono. Na primeira simulação o script ainda não fazia isso: a conferência detectou 6 exclusões fora do plano e fez ROLLBACK. Foi o que levou a este passo.
5. O plano tem um sha que vincula, para cada registro afetado, a tabela, a linha, a ação **e o hash do conteúdo da linha**. Aplicar exige `--plano <sha>` igual ao aprovado.
   - O sha muda se mudarem o conjunto, as ações ou o conteúdo dos registros afetados.
   - Mudanças em registros **não afetados** não mudam o sha. A reparação também não toca nesses registros.
   - O relatório traz ainda o `planoShaEstrutural` (só tabela, linha e ação), que é o formato do sha aprovado `d87af5c0…`.

Execução (simulação e aplicação):
- uma transação só;
- primeiro os UPDATEs, depois os DELETEs, dos filhos para os pais.

Conferência, ainda dentro da transação:
- `foreign_key_check` = 0;
- uma fotografia linha a linha (hash de cada linha de todas as 111 tabelas), antes e depois, mostra **exatamente** as exclusões e anulações planejadas. Qualquer outra diferença leva a ROLLBACK.

Na simulação, a transação sempre termina em ROLLBACK e o arquivo não é tocado.

## Resultado na cópia atual do banco real

**Cópia:**
- duas leituras consecutivas do arquivo real, com o mesmo sha256 (`7b5fe0c0…`);
- `integrity_check` ok.

**Resultado:**

| | |
|---|---|
| Violações (`foreign_key_check`) | **90** |
| Registros distintos afetados | **91** = 85 violadores + 6 filhos em cascata |
| Ação | 91 a excluir · 0 a anular · 0 bloqueios |
| Pais ausentes distintos | 3 tópicos de estudo · 1 nó · 1 projeto |
| `foreign_key_check` depois | **0** |
| Efeitos fora do plano | **0** |
| Sha do plano | `d87af5c00a52bdf7dae557eddc251edf675b0c4549cd98641f542f22f0a7dac6` |

**Por FK violada:**

| Filho → pai (ação declarada) | Violações | Registros | Pais ausentes | Ação |
|---|---|---|---|---|
| study_nodes.topicId → study_topics (CASCADE) | 47 | 47 | 2 | excluir |
| study_materials.topicId → study_topics (CASCADE) | 10 | 10 | 2 | excluir |
| study_lessons.topicId → study_topics (CASCADE) | 9 | 9 | 2 | excluir |
| study_ai_runs.topicId → study_topics (CASCADE) | 8 | 8 | 2 | excluir |
| study_suggestions.topicId → study_topics (CASCADE) | 4 | 4 | 1 | excluir |
| study_flashcards.topicId → study_topics (CASCADE) | 3 | 3 | 1 | excluir |
| study_flashcards.nodeId → study_nodes (SET NULL) | 3 | (os mesmos 3) | 1 | excluir (o tópico também foi excluído) |
| project_events.projectId → projects (CASCADE) | 2 | 2 | 1 | excluir |
| study_lessons.nodeId → study_nodes (SET NULL) | 1 | (o mesmo) | 1 | excluir (o tópico também foi excluído) |
| study_notes.nodeId → study_nodes (CASCADE) | 1 | 1 | 1 | excluir |
| study_notes.topicId → study_topics (CASCADE) | 1 | (a mesma) | 1 | excluir |
| study_plans.topicId → study_topics (CASCADE) | 1 | 1 | 1 | excluir |

**Filhos em cascata:** não aparecem no check, porque o pai deles existe, mas são excluídos junto com ele:
- `study_card_states` 11, 12 e 13, dos cartões 11, 12 e 13;
- `study_lesson_turns` 2 e 3, da aula 2;
- `study_lesson_turns` 4, da aula 3.

Nenhum deles pertence a um tópico existente.

**Linhas por tabela (antes → depois, na cópia aplicada):**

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

As outras 100 tabelas ficaram com as mesmas contagens. A fotografia linha a linha confirma que o conteúdo delas também não mudou. Esta conferência foi feita de forma independente, com `sqlite3` sobre as duas cópias.

**Correção do relatório anterior:** `docs/INTEGRIDADE-REFERENCIAL.md` falava em "2 tópicos excluídos". Por grupo são no máximo 2, mas a união dá **3 tópicos de estudo** ausentes.

## Evidências da execução em cópia

Todas ficam em `<diretório de dados>/reparo-orfaos-20261129/`, uma pasta 0700 com arquivos 0600, fora do git. Tanto o arquivo de recuperação quanto as cópias do banco têm conteúdo pessoal.

**Arquivos:**
- `copia-atual.db`: cópia do real usada na simulação. Depois da simulação continua com o mesmo sha.
- `simulacao/relatorio.json`: o plano, os grupos e a execução. Só tabelas, IDs de linha e contagens.
- `simulacao/recuperacao-d87af5c00a52.json` e o `.sha256`.
- `copia-aplicada.db`: segunda cópia, onde a aplicação foi exercitada (`--aplicar --plano d87af5c0…`).
  - Verificação final: `integrity_check` ok e 0 violações.
  - A cópia de segurança automática `copia-aplicada.db.pre-orfaos-*.db` foi criada antes da gravação.

**Formato do arquivo de recuperação:** `rickos-recuperacao-orfaos` v1.
- 91 linhas inteiras (BLOB em base64), com a ação de cada uma;
- o sha da origem e o sha do plano;
- `registrosSha256`, que verifica o conteúdo sem depender do resto do arquivo;
- `shasum -c` confere o arquivo inteiro.

**Recusas e idempotência:**
- `--plano` errado é recusado sem tocar no arquivo;
- uma trava `<banco>.lock` de processo vivo (app aberto) também é recusada;
- rodar de novo na cópia já reparada responde "nada a fazer (idempotente)".

## Script e testes

- `server/database/reparo/orfaos.ts`: plano, fecho da cascata, fotografia, execução transacional, recuperação e verificação.
- `scripts/reparar-orfaos.ts`: o CLI. O padrão é simulação. Para aplicar, exige `--plano` e trava livre. No banco real, exige também `--autorizo-banco-real "<caminho canônico>"`.
- `server/__tests__/reparo-orfaos.test.ts` (7 testes):
  - contagens separadas;
  - CASCADE, SET NULL com dono válido e cascata;
  - simulação sem efeito;
  - aplicação com diferença exata;
  - idempotência;
  - recuperação adulterada ou incompleta;
  - bloqueio por cascata em tópico vivo;
  - bloqueio por NO ACTION;
  - sha que muda com o banco;
  - CLI: trava, plano errado, cópia de segurança e reexecução.

## Cuidados finais (2026-11-29, depois da aprovação)

1. **Sha com conteúdo:** na mesma cópia, o sha estrutural é `d87af5c0…`, o aprovado, e o sha que vincula o conteúdo é `f3b86c96535a46c4c6a703550e676a657da365e34cb4348be1f877bc205312dd`. Na simulação sobre o real, os dois precisam bater.
2. **Arquivo de recuperação:** verificável (`registrosSha256` e `.sha256`), com permissão 0600 numa pasta 0700, fora do git.
3. **Escritores:** `lsof` não basta, porque o sql.js mantém o banco em memória e não deixa o arquivo aberto. O script recusa aplicar se encontrar:
   - um servidor ou app do rickOS vivo (`server/main.ts`, `dist-server`, TimeTracker.app, Electron) cujo diretório de dados (`RICKOS_DATA_DIR` ou o padrão) seja o do banco;
   - algo escutando em :4318, quando o banco é o real;
   - uma trava `<banco>.lock` de processo vivo.
4. **Alteração concorrente:** o sha do arquivo de origem é conferido de novo logo antes da troca, junto com uma nova busca de escritores. Se divergir, nada é gravado.
5. **Recuperação em caso de falha:**
   - o conteúdo novo vai para um temporário com fsync e é verificado (`integrity_check`, check = 0) **antes** de substituir o original;
   - a troca é por rename;
   - depois da troca há nova verificação, e se ela falhar a cópia `pre-orfaos` volta de forma atômica, com o sha conferido.

   Ensaiado com falha injetada nos dois pontos: o banco fica, ou volta, exatamente como estava, sem temporários.

## Como foi aplicado no real (Checkpoint 2, 2026-11-29)

1. **Escritores parados de verdade.** Não basta o `lsof`: o sql.js mantém o banco em memória e não deixa o arquivo aberto. Pare o `dev:web` real e o app Electron e confira:
   - nada escuta em :4318;
   - nenhum servidor, app ou Electron do rickOS tem como diretório de dados (`RICKOS_DATA_DIR` ou o padrão) o do banco.

   O script refaz essas conferências sozinho e recusa aplicar se encontrar algum escritor.
2. **Simulação imediatamente antes**, sobre o arquivo real (não grava). O **sha com conteúdo** precisa ser o autorizado, `f3b86c96535a46c4c6a703550e676a657da365e34cb4348be1f877bc205312dd`; o estrutural `d87af5c0…` é só uma conferência adicional. Se o sha com conteúdo divergir, pare e peça nova autorização.
3. **Aplicação**, usando o sha com conteúdo como autorização efetiva:

   ```
   npx tsx scripts/reparar-orfaos.ts --banco "<real>" --saida "<dados>/implantacao-<data>/aplicacao-real" --aplicar --plano f3b86c96535a46c4c6a703550e676a657da365e34cb4348be1f877bc205312dd --autorizo-banco-real "<real>"
   ```

O script:
- procura escritores vivos;
- grava o arquivo de recuperação e o confere;
- faz `timetracker.db.pre-orfaos-<data>.db` e confere o sha dele;
- escreve o novo conteúdo num temporário com fsync e o verifica (`integrity_check`, check = 0) antes de substituir;
- confere de novo o sha da origem e os escritores logo antes da troca;
- troca por rename e verifica de novo. Se essa verificação falhar, volta a cópia de segurança de forma atômica.

**Resultado real:** ver `docs/IMPLANTACAO-2026-11-29-REGISTRO.md`, Checkpoint 2.
