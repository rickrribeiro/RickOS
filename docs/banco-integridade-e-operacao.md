# Banco: integridade, migrações, reparo, transferência e recuperação

Como o rickOS protege o arquivo SQLite (sql.js) e como operar mudanças de schema, reparos e transferências com segurança. O Estudo guiado está em [`docs/studies/LEARNING-ENGINE.md`](studies/LEARNING-ENGINE.md).

## 1. Por que existe

O sql.js mantém o banco em memória e o regrava inteiro a cada `saveDb()`. O `db.export()` fecha a conexão e abre outra, e tudo o que é por conexão se perde:
- `PRAGMA foreign_keys` volta a 0, então, sem tratamento, nenhuma FK, `ON DELETE CASCADE` ou `SET NULL` vale depois da primeira gravação;
- funções registradas (`ulower`), `last_insert_rowid` e qualquer transação aberta.

O que é do arquivo (`user_version`, schema) sobrevive. `lsof` não detecta escritores: o arquivo não fica aberto.

## 2. Integridade referencial

Com a integridade ativa:
- a configuração da conexão (`foreign_keys`, funções) é reaplicada depois de cada export, inclusive quando a gravação falha;
- `saveDb` recusa ser chamado com transação aberta;
- **gravação atômica:** `<banco>.tmp-<pid>` + fsync + rename + fsync do diretório; uma falha deixa o arquivo anterior intacto;
- **escritor único:** `<banco>.lock` com o pid; outro processo vivo é recusado na abertura, antes de ler ou gravar; trava de processo morto é retomada;
- **divergência detectada:** antes de cada gravação, inode, tamanho e mtime são comparados com os da última gravação; se o arquivo mudou fora do processo, o app não sobrescreve e pede para reiniciar.

**Ativação e marcas** (`server/database/db.ts`):
- A primeira ativação é pela variável `RICKOS_INTEGRIDADE_REFERENCIAL=1`, e só é registrada no banco se `PRAGMA foreign_key_check` estiver vazio.
- Uma vez registrada, a marca `rickos_integridade_referencial = '1'` em `settings` mantém a integridade ativa em qualquer forma de iniciar (dev:web, Electron, servidor embutido), sem depender da variável.
- `RICKOS_INTEGRIDADE_REFERENCIAL=0` desliga numa execução; apagar a linha em `settings` desliga de vez.
- Exclusões que dependiam de cascata continuam apagando os filhos explicitamente em `queries.deleteProject` e `deleteStudyTopic`.

**Limite:** a trava usa pid. Se um pid de processo morto for reaproveitado, a abertura é recusada por engano: confira que o app está parado e apague `<banco>.lock`.

## 3. Migrações (cópia automática)

- Abrir um banco **existente** cujo schema muda (migração nova em `MIGRATIONS` ou objeto novo do schema) migra direto, mas antes grava `pre-migracao-v<de>-v<para>-<data>.db` ao lado do arquivo. Para voltar atrás, pare o servidor e restaure essa cópia como `timetracker.db`.
- Até 2026-11-30 isso também exigia `RICKOS_AUTORIZAR_MIGRACAO` (guarda fail-closed criada depois do incidente da migração 48). A exigência foi removida: a variável não tem mais efeito.
- `previsaoDeMigracao(arquivo)` mostra o conjunto exato de mudanças sem gravar.
- Um `tsx watch` (`npm run dev:web`) sobre o banco real aplica migrações novas no hot reload. Nunca desenvolva sobre o banco real: `RICKOS_DATA_DIR=<pasta descartável> RICKOS_PORT=4399 npm run dev:web`.

**Planejamento por fases:** os objetos de `server/database/schemaPlanejamento.ts` (`study_v2_plans`, `study_v2_plan_parts`, `study_v2_plan_decisions`, índices e gatilhos; nenhum `ALTER`) são criados só com `RICKOS_PLANEJAMENTO_HIERARQUICO=1`, que exige a integridade, e ganham a mesma cópia pré-migração. Depois de criados, a marca `rickos_planejamento_hierarquico` em `settings` mantém o planejamento ativo. Sem a flag e sem a marca, nenhum banco muda.

## 4. Reparo de órfãos

Registros cujo pai não existe (sobras do período em que as FKs não valiam). Script determinístico e transacional:

```
npx tsx scripts/reparar-orfaos.ts --banco "<arquivo>" --saida "<pasta>"                      # simulação (padrão, não grava)
npx tsx scripts/reparar-orfaos.ts --banco "<arquivo>" --saida "<pasta>" --aplicar --plano <sha> [--autorizo-banco-real "<caminho>"]
```

- **Plano derivado do banco no momento** (`PRAGMA foreign_key_check` + conferência de que o pai realmente não existe), nunca de IDs fixos:
  - CASCADE → excluir;
  - SET NULL → anular só quando o registro ainda pertence a um dono existente;
  - **fecho da cascata:** filhos de registros a excluir entram explicitamente no plano;
  - bloqueio para decisão humana: NO ACTION, SET NULL sem dono válido, FK composta, pai que existe, ou cascata que atingiria um tópico ou projeto vivo.
- O plano tem um **sha que vincula** tabela, linha, ação e hash do conteúdo de cada registro afetado; aplicar exige `--plano` igual ao aprovado.
- **Recuperação primeiro:** cada linha afetada é gravada inteira (formato `rickos-recuperacao-orfaos` v1, com `registrosSha256` e `.sha256`) e conferida antes de qualquer mudança.
- Execução numa transação (UPDATEs, depois DELETEs, dos filhos para os pais). Uma fotografia linha a linha de todas as tabelas, antes e depois, tem de mostrar exatamente o planejado e `foreign_key_check` = 0; qualquer outra diferença leva a ROLLBACK.
- Aplicação: recusa se houver escritor vivo (processo do rickOS com o mesmo diretório de dados, algo escutando na porta do servidor, trava viva); grava `<banco>.pre-orfaos-<data>.db`; escreve num temporário, verifica (`integrity_check`, check = 0), confere de novo o sha da origem e os escritores, troca por rename e verifica de novo, voltando a cópia de forma atômica se falhar.
- Idempotente: rodar de novo num banco reparado responde "nada a fazer".
- Arquivos de recuperação e cópias têm conteúdo pessoal: ficam no diretório de dados (pasta 0700, arquivos 0600), nunca no repositório.
- Código e testes: `server/database/reparo/orfaos.ts`, `server/__tests__/reparo-orfaos.test.ts`.

## 5. Transferência de um tópico entre instâncias

Para concluir um estudo numa instância isolada e levar só ele para o banco real, sem gerar nada de novo (`scripts/transferir-topico.ts`, sem IA):

```
npx tsx scripts/transferir-topico.ts exportar --origem <dataDir> (--topico <id> | --uid <uid>) --saida <pasta>
npx tsx scripts/transferir-topico.ts importar --destino <dataDir> --pasta <pasta>
npx tsx scripts/transferir-topico.ts conferir --a <pasta> --b <pasta>
```

- `exportar` lê uma **cópia** do banco de origem, nunca o arquivo em uso, e grava só o tópico (mesmo formato da cópia do Estudos: manifesto, `dados.json` e anexos usados), inclusive o planejamento por fases com todas as partes imutáveis, decisões, versões, revisões, achados, entidades e vínculos. Não leva o banco, credenciais, configurações nem outros tópicos; execuções vão como registro mínimo sanitizado.
- `importar` abre o destino pelo app (a trava recusa se o app estiver aberto), cria ids numéricos novos e remapeia as chaves; uids e conteúdo JSON ficam intactos. Tópico com o mesmo uid é pulado. Destino sem as tabelas do planejamento: recusa, nada é descartado em silêncio.
- `conferir` compara duas cópias com os ids normalizados.
- Procedimento: ensaie o round-trip numa cópia recente do destino (importar, reexportar, `conferir` = iguais, `foreign_key_check` = 0, reimportação pulada); só então pare os escritores, faça o backup (§6) e importe no destino real.

## 6. Backup e recuperação

> Desde a Fase 1, o backup completo (banco, chave, anexos, repositório de Estudos), criptografado e verificável,
> é feito pelo `server/backup/` com restic (`docs/operacao/backup.md`). Importar e restaurar passam pela
> substituição segura (`server/database/substituicao.ts`), que guarda a cópia `pre-substituicao-*.db` e volta
> sozinha se a reabertura falhar. Os passos abaixo continuam valendo para operações manuais no banco.

**Snapshots automáticos:** o app mantém poucos snapshots diários em `snapshots/` (rotação). Não conte com eles para operações planejadas.

**Antes de qualquer operação no banco real:**
1. Pare todos os escritores: o `dev:web` (servidor e `tsx watch`), o TimeTracker.app e qualquer script com o mesmo diretório de dados. Confira que nada escuta na porta do servidor e que não há trava viva.
2. Copie o arquivo duas vezes e confira o mesmo sha256; rode `PRAGMA integrity_check` na cópia.
3. Verifique a restauração: abra a cópia numa instância descartável (`RICKOS_DATA_DIR=<temp>`, outra porta) e confira `integrity_check`, `foreign_key_check` e as contagens por tabela.
4. Guarde o backup fora da rotação de snapshots, com permissões restritas.

**Verificação independente:**

```
sqlite3 -readonly <arquivo> 'PRAGMA foreign_keys=ON; PRAGMA foreign_key_check; PRAGMA integrity_check;'
```

Saída esperada: vazio e `ok`.

**Rollback:**
- Integridade: a variável `=0` ou apagar a marca volta ao comportamento antigo, mas **não desfaz dados** já excluídos em cascata; para isso, use o backup.
- Órfãos: restaurar `<banco>.pre-orfaos-*.db`, ou reinserir linhas pontuais a partir do arquivo de recuperação.
- Planejamento: sem a marca as tabelas ficam sem uso; para voltar ao schema anterior, restaurar `pre-migracao-*.db`.
- Transferência: restaurar o backup feito imediatamente antes.

**Restaurar um backup perde o que foi feito depois dele.** Faça cada passo com o app parado, logo depois do próprio backup, e verifique antes de voltar a usar o app. Depois de retomar o uso, prefira corrigir para a frente. Se precisar restaurar mesmo assim, exporte antes o que mudou (cópia do Estudos por tópico, exportações do app) e reimporte depois.

## 7. Onde está

| Peça | Arquivo |
|---|---|
| Abertura, marcas, guarda de migração, persistência protegida, trava | `server/database/db.ts` |
| Schema e planejamento | `server/database/schema.ts`, `server/database/schemaPlanejamento.ts` |
| Reparo de órfãos | `server/database/reparo/orfaos.ts`, `scripts/reparar-orfaos.ts` |
| Transferência de tópico | `scripts/transferir-topico.ts`, `server/estudos/bundle.ts` |
| Testes | `server/estudos/__tests__/db-integridade.test.ts`, `previsao-marca.test.ts`, `v2-planejamento-persistencia.test.ts`, `transferencia-topico.test.ts`, `server/__tests__/reparo-orfaos.test.ts` |
