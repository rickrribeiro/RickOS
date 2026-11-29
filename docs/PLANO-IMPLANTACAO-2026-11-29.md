# Plano definitivo de implantação (integridade referencial, órfãos, planejamento por fases, transferência da formação)

Situação em 2026-11-29 (noite): **nada foi aplicado ao banco real.**
- A instância real (:4318, `npm run dev:web`) roda o código atual **sem** as flags. O comportamento dela é idêntico ao anterior: FKs só até o primeiro save, gravação direta, sem trava e planejamento desligado.
- Na instância isolada (:4399/:5399), as duas flags estão ligadas.
- Todos os passos abaixo foram ensaiados em **cópias** do banco real (seção "Ensaio").

| Flag / variável | O que liga | Real hoje |
|---|---|---|
| `RICKOS_INTEGRIDADE_REFERENCIAL=1` | ver lista abaixo | desligada |
| `RICKOS_PLANEJAMENTO_HIERARQUICO=1` | tabelas e interface do planejamento por fases; **exige** a flag acima | desligada |
| `RICKOS_AUTORIZAR_MIGRACAO="<arquivo real>:48->48"` | criação dos 9 objetos do planejamento num banco existente; o app faz `pre-migracao-v48-v48-*.db` antes | — |

O que `RICKOS_INTEGRIDADE_REFERENCIAL=1` liga:
- `PRAGMA foreign_keys` reaplicado depois de cada export, inclusive quando a gravação falha;
- `saveDb` recusa ser chamado com uma transação aberta;
- gravação atômica;
- trava de escritor único;
- recusa quando o arquivo foi alterado fora do processo.

## Passos (cada um com a sua autorização específica)

### 1. Parar todos os processos que escrevem no banco real

**O que parar:**
- o `dev:web` real (servidor em :4318, `tsx watch`, que também reinicia sozinho a cada mudança de código);
- o TimeTracker.app (Electron);
- qualquer script ou CLI que use o diretório de dados padrão.

**Conferência:**
- `lsof "<dados>/timetracker.db"` não lista nenhum processo;
- nada escuta em :4318.

Antes da integridade não existe trava. Depois do passo 5, `<banco>.lock` registra o pid do único escritor, e outro processo é recusado na abertura.

### 2. Backup consistente e restauração verificada em ambiente isolado

1. Com tudo parado, copie o arquivo duas vezes e confira o mesmo sha256. Aí rode `PRAGMA integrity_check` na cópia.
2. **Verifique a restauração:** abra essa cópia numa instância descartável (`RICKOS_DATA_DIR=<temp>`, outra porta). Confira `integrity_check`, as contagens por tabela e a abertura de algumas telas.
   - Ensaio de 2026-11-29: a cópia abriu íntegra, inclusive com as duas flags e a migração autorizada.
3. Guarde o backup fora do diretório do app ou com um nome que a rotação de snapshots não apague. Os `snapshots/` mantêm só 3.

### 3. Reparação dos órfãos (script aprovado)

Script e relatório: `docs/REPARO-ORFAOS-2026-11-29.md`.

1. Rode a simulação sobre o arquivo real. A simulação não grava.
2. Se o sha do plano for `d87af5c0…`, o banco não mudou desde a simulação aprovada. Se for outro, revise o novo relatório antes de seguir.
3. Aplique com `--aplicar --plano <sha> --autorizo-banco-real "<real>"`. O script:
   - grava e confere o arquivo de recuperação;
   - faz `timetracker.db.pre-orfaos-<data>.db`;
   - executa numa transação;
   - confere `foreign_key_check` = 0 e que só mudou o planejado;
   - grava de forma atômica, reabre e confere.

### 4. Verificar `foreign_key_check` = 0

O script verifica. Confira de novo, de forma independente:

```
sqlite3 -readonly <real> 'PRAGMA foreign_keys=ON; PRAGMA foreign_key_check; PRAGMA integrity_check;'
```

Saída esperada: vazio e `ok`.

### 5. Habilitar a integridade referencial

Reinicie o `dev:web` real com `RICKOS_INTEGRIDADE_REFERENCIAL=1`. O TimeTracker.app reaproveita o servidor :4318 quando ele está de pé. Se o app subir o servidor embutido, a variável precisa estar no ambiente dele também.

### 6. Exercitar os fluxos reais (observação)

Exercite pelo app, nos módulos:
- **exclusões:** tópico do Estudo livre, tópico do Estudo guiado, projeto (eventos e repositórios), memória, conversa da Central de Mensagens;
- **restauração:** snapshot diário e Repositório de estudos → Restaurar;
- **importação:** banco inteiro (Configurações) e aula externa;
- **criação:** cartões, sessões do Time Tracker ligadas a nós de estudo, finanças.

Uma falha com `FOREIGN KEY` indica a tabela. Com a integridade ligada, uma inserção com pai inexistente deixa de ser aceita em silêncio. Ensaiado na cópia: cascata de tópico e de projeto, backup → substituição → reabertura íntegra, check 0.

### 7. Migração do planejamento hierárquico (autorização específica)

Reinicie com as duas flags e a autorização exata:

```
RICKOS_AUTORIZAR_MIGRACAO="<caminho canônico do real>:48->48"
```

- O app grava `pre-migracao-v48-v48-*.db` sozinho.
- São 9 objetos novos (`study_v2_plans`, `study_v2_plan_parts`, `study_v2_plan_decisions`, índices e gatilhos) e nenhum `ALTER`.
- **Depois de abrir, reinicie sem a variável de autorização**, para ela não valer para mudanças futuras enquanto o `tsx watch` estiver vivo.

### 8. Verificar integridade, schema e funcionalidades depois da migração

- `foreign_key_check` = 0 e `integrity_check` ok.
- Os 9 objetos estão presentes. As FKs batem com as de `v2-planejamento-persistencia.test.ts`.
- O painel "Planejamento detalhado por fases" aparece num tópico do Estudo guiado. Um plano de teste pode ser criado e arquivado. A importação externa e o Estudo livre continuam funcionando.

Depois disso vem a transferência da formação (abaixo).

## Auditoria da persistência (Frente C)

| Pergunta | Antes | Agora, com a integridade ligada |
|---|---|---|
| Falha de gravação depois do export | `configurarConexao` rodava só se o export e a escrita fossem até o fim; `writeFileSync` direto podia deixar o arquivo truncado | `try/finally`: a configuração é reaplicada mesmo com erro. Gravação em `<banco>.tmp-<pid>` + fsync + rename (+ fsync do diretório): o arquivo bom nunca é substituído por um parcial. O erro sobe para quem chamou |
| Reaplicação da configuração com erro de persistência | — | testado: diretório sem escrita → erro visível, `foreign_keys` = 1, funções registradas, arquivo anterior intacto, e a próxima gravação funciona |
| Um único processo escritor | não garantido. O `dev:web` e um servidor embutido do Electron podiam gravar o mesmo arquivo: o último a gravar sobrescrevia o outro | `<banco>.lock` com o pid: outro processo vivo é recusado na abertura (antes de ler ou gravar). Trava de processo morto é retomada. Se a trava for tomada durante a execução, a gravação é recusada |
| Divergência entre a memória e o arquivo | não detectada (o banco vive em memória e é regravado inteiro) | antes de cada gravação, o inode, o tamanho e o mtime do arquivo são comparados com os da última gravação. Diferença → **não sobrescreve**: erro dizendo para reiniciar e recarregar o arquivo |

**Limites conhecidos:**
- A trava usa pid. Se o pid de um processo morto for reaproveitado por outro processo, a abertura é recusada por engano: apague `<banco>.lock` depois de conferir que o app está parado.
- Sem a flag, nada disso vale. É o comportamento atual do real até o passo 5.

## Rollback

- **Integridade (comportamento):** remover a flag volta ao comportamento antigo. **Isso não desfaz dados:** o que já foi excluído em cascata enquanto a integridade esteve ligada continua excluído. Para recuperar, use o backup do passo 2 ou os snapshots, com o cuidado abaixo.
- **Órfãos (dados):**
  - restaurar `timetracker.db.pre-orfaos-*.db` volta ao estado anterior à reparação;
  - para recuperar só algumas linhas, o arquivo de recuperação tem cada linha inteira, e a reinserção é manual e pontual.
- **Planejamento:** remover a flag deixa as tabelas no banco, sem uso. Para voltar ao schema anterior, restaure `pre-migracao-v48-v48-*.db`.
- **Electron:** `git revert 186a190` e um novo build.

**Restaurar um backup perde as alterações legítimas feitas depois dele.** Como evitar:
1. Faça cada passo com o app parado, imediatamente depois do seu próprio backup, e verifique **antes** de voltar a usar o app. Se a verificação falhar, a restauração não perde nada, porque nada foi escrito depois.
2. Depois de voltar a usar o app, prefira corrigir para a frente a restaurar.
3. Se precisar restaurar mesmo assim, antes:
   - exporte o que mudou desde o backup: a cópia do Estudos por tópico (`scripts/transferir-topico.ts exportar`) e as exportações do app;
   - restaure;
   - reimporte essas cópias.
4. Anote a hora de cada backup e de cada retomada de uso, para saber exatamente o que precisa ser reexportado.

## Transferência da formação (Frente D)

**Decisão:** concluir a formação na instância isolada e depois transferir só o tópico para o real. Nada é gerado de novo.

**O que a cópia por tópico leva:**
- o tópico e os dados do Estudo guiado;
- o plano com todas as partes imutáveis:
  - todas as versões do mapa, inclusive a aprovada, com o inventário;
  - as expansões das fases;
  - a composição com manifesto e proveniência (prompt, inputHash, runId remapeado);
- as decisões sobre propostas;
- as versões curriculares, as revisões e os achados;
- as entidades e os vínculos entre conhecimentos, unidades e critérios.

**O que não leva:**
- o banco isolado;
- credenciais e configurações;
- os outros tópicos do laboratório;
- prompts e entradas das execuções: as execuções vão como registro mínimo sanitizado.

**Remapeamento:**
- ids numéricos novos e chaves estrangeiras remapeadas;
- uids e conteúdo JSON intactos;
- nenhum id numérico aparece dentro do JSON, o que foi conferido.

**Comandos:**

```
npx tsx scripts/transferir-topico.ts exportar --origem <dados isolados> --topico <id> --saida <pasta>
npx tsx scripts/transferir-topico.ts importar --destino <dados reais> --pasta <pasta>
npx tsx scripts/transferir-topico.ts exportar --origem <dados reais> --uid <uid> --saida <pasta2>
npx tsx scripts/transferir-topico.ts conferir --a <pasta> --b <pasta2>
```

- O primeiro `exportar` lê uma cópia, nunca o arquivo em uso.
- `importar` exige o app parado (a trava recusa) e o planejamento já migrado no destino (passo 7).
- Destino sem as tabelas → a importação é recusada, nada é descartado em silêncio.

**Round-trip ensaiado em 2026-11-29:**
- origem: o tópico de Terraform da instância isolada;
- destino: instância descartável feita da cópia reparada do banco real, com a migração autorizada;
- resultado: **iguais**, com `foreign_key_check` = 0;
- conteúdo: 1 plano, 3 partes (as versões do mapa), 5 execuções, 2 perfis, 2 currículos, 2 revisões, 12 achados, 308 entidades e 308 vínculos.

Repita o ensaio com a formação final (depois da aprovação) antes de importar no real.

## Encerramento da investigação de autoria (Frente E)

Investigação de benchmarks encerrada. A Amostra 7 (verbosity high) não justifica mudar o padrão.

**Ficam como estão:**
- Lesson Author V1.1;
- motores configuráveis;
- integração SIWC;
- importação de aulas externas;
- renderizador enriquecido;
- ausência de fallback pago.

As próximas melhorias de autoria virão do uso real. As aulas são geradas conforme o estudo; nada é gerado antecipadamente.

**Pendências separadas:**
- entrevista pedagógica;
- integração com a Memória Pessoal: **não** integrar ao Planner nem ao Phase Designer.
