# Persistência: motor nativo (node:sqlite), sql.js, camada de acesso

Esta é uma análise preliminar da Fase 1. A decisão em si é da Fase 2 (roadmap #18). Os números de cada máquina
saem do benchmark (`npm run bench:persistencia -- --tamanhos 2,20,100 --repeticoes 15 --json <arquivo fora do repo>`),
que usa só bancos sintéticos. Eles não são versionados.

## Motor nativo (node:sqlite, WAL) — padrão desde a Fase 2 complementar

Driver: `node:sqlite` do Node 24 (runtime fixado: `docs/operacao/stable.md`, "Runtime Node"). Código em
`server/database/nativo.ts` (driver) e `server/database/db.ts` (abertura, fail-stop, cópias); os domínios continuam
usando `server/database/sql.ts` e `queries.ts`, sem ver o driver.

### Configuração aplicada em toda abertura

| PRAGMA | Valor | Por quê |
|---|---|---|
| `journal_mode` | `WAL` (conferido; outro valor = erro) | commit grava só o WAL; leitores não bloqueiam o escritor |
| `synchronous` | `FULL` | o WAL recebe fsync a cada commit |
| `fullfsync` | `ON` | no macOS, `F_FULLFSYNC` (descarrega o cache do próprio disco); sem efeito em Linux/Windows |
| `checkpoint_fullfsync` | `ON` | idem para o checkpoint (o padrão do SQLite é OFF mesmo com `fullfsync=ON`) |
| `busy_timeout` | 5000 ms | espera por trava de outro processo antes de `SQLITE_BUSY` |
| `wal_autocheckpoint` | 1000 páginas (≈ 4 MB) | checkpoint automático passivo |
| `journal_size_limit` | 64 MiB | o WAL é truncado para no máximo isso depois de um checkpoint |
| `foreign_keys` | pela política do rickOS (marca no banco / `RICKOS_INTEGRIDADE_REFERENCIAL`) | nunca o padrão do driver (ON) |

Perfil de durabilidade (`RICKOS_SQLITE_DURABILIDADE`, padrão `full-fullfsync`; os PRAGMAs efetivos saem em
`pragmasDoBanco()` e no meta do benchmark):

| Perfil | PRAGMAs | Queda de energia / kernel panic |
|---|---|---|
| `full-fullfsync` (padrão) | FULL + fullfsync ON + checkpoint_fullfsync ON | nada confirmado se perde (o commit só retorna depois do flush do cache do disco) |
| `full` | FULL + fullfsync OFF + checkpoint_fullfsync ON | no macOS, commits dos últimos instantes podem se perder (estavam no cache do disco); o banco continua íntegro. Linux/Windows: igual ao padrão |
| `normal` | NORMAL + checkpoint_fullfsync ON | commits desde o último checkpoint podem se perder (o WAL não recebe fsync a cada commit); o banco continua íntegro |

Um travamento só do processo (kill -9, crash do Node) não perde nada confirmado em nenhum perfil. A escolha do
perfil é do usuário; o padrão não enfraquece a garantia que o sql.js já dava (`fs.fsync` do Node = `F_FULLFSYNC`).

### Abertura, checkpoints e crescimento do WAL

* Abertura: sistema de arquivos local (recusa NFS, SMB/CIFS, AFP, WebDAV, sshfs/FUSE, 9p: o WAL exige memória
  compartilhada no mesmo host); cabeçalho e `user_version` (schema futuro recusado antes de qualquer mudança);
  `quick_check`; ensaio das migrações numa transação desfeita; cópia `pre-migracao-*` se o schema muda; cópia
  `pre-conversao-nativo-*` se o banco ainda não está em WAL; WAL + durabilidade; schema, migrações, seeds e marcas numa
  única transação; `foreign_keys` pela política; 600 em banco, `-wal` e `-shm`.
* Checkpoint: automático (passivo) a cada ~1000 páginas; completo (`TRUNCATE`) no encerramento limpo. Leitor
  externo com transação longa impede o checkpoint: o WAL cresce até ele terminar (nada se perde; teste
  `concorrencia-nativa`). Checkpoint incompleto no encerramento só gera aviso: os dados confirmados ficam no WAL e
  entram no arquivo principal na próxima abertura.
* Encerramento abrupto: transações confirmadas estão no WAL; a próxima abertura as recupera sozinha. Transação
  não confirmada some inteira. **Nunca apague `-wal` ou `-shm` à mão** (é perder commits ou corromper).
* Event loop: o `node:sqlite` é síncrono. Cada commit bloqueia o event loop pelo tempo do fsync (≈ 3–4 ms por commit
  com `fullfsync` no macOS, medido; muito menos sem ele), contra dezenas a ~100 ms por gravação do sql.js em bancos
  grandes. Cópias (`VACUUM INTO`) também bloqueiam, proporcionalmente ao tamanho.
* Conexões: o processo do rickOS tem UMA conexão de escrita. A trava de escritor único (`<banco>.lock`, Fase 1) continua
  valendo: a concorrência do SQLite não autoriza duas instâncias do rickOS no mesmo banco. Leitores externos
  (`sqlite3 -readonly`, verificação de backup) são seguros; um escritor externo é coordenado pelo SQLite (o rickOS
  recebe `SQLITE_BUSY` como erro normal) mas não é suportado.

### Falhas e fail-stop

| Classe | Códigos (primários) | Efeito |
|---|---|---|
| grave | READONLY 8, IOERR 10, CORRUPT 11, FULL 13, CANTOPEN 14, PROTOCOL 15, NOTADB 26 | **fail-stop**: escritas recusadas até reiniciar; encerra sem checkpoint |
| ocupado | BUSY 5, LOCKED 6 | erro da operação; o app segue |
| comum | constraint, sintaxe, validação | erro da operação; o app segue |

A mensagem do fail-stop diz o momento: antes/durante a transação = "desfeita; nada gravado"; no `COMMIT` ou num
comando avulso = "resultado INDETERMINADO" (a próxima abertura mostra um estado consistente, com ou sem a escrita,
nunca pela metade). Sucesso só é respondido depois do `COMMIT` retornar. Troca/remoção do arquivo por fora (inode)
também é fail-stop. Testes: `sql-camada` (SQLITE_FULL e READONLY reais; IOERR no COMMIT injetado na fronteira do
driver, documentado como simulação), `persistencia-atomica`, `encerramento` (SIGKILL logo após escrita confirmada).

### Cópias

Snapshot diário, cópias antes de operações destrutivas, exportação, backup e restauração usam cópia consistente
(`VACUUM INTO` numa conexão do próprio processo → temporário 600 → `integrity_check` → fsync → link para o nome final,
nunca sobrescreve → fsync da pasta). A cópia sai em journal clássico, autocontida, legível por qualquer `sqlite3`.
Nunca se copia só o arquivo principal de um banco WAL ativo. Scripts offline (`reparar-orfaos`, `rollback.mjs
--restaurar-banco`) recusam enquanto houver escritas confirmadas só no `-wal`.

### APIs legadas da camada (`conexao`, `gravar`, `gravarAgora`, `persistirAgora`) no motor nativo

Fora de `server/database`: `sql.gravar` 0 chamadas, `gravarAgora` 0, `conexao()` 50 (15 arquivos), `persistirAgora()`
34 (8 arquivos: memória, aiconv, links/importação, capas). No nativo, cada `c.run` fora de `tx()` é um commit próprio
e durável quando retorna; `gravar`/`gravarAgora`/`persistirAgora` não gravam arquivo: só conferem o fail-stop (o
dado já foi confirmado). Diferença: uma sequência de `c.run` síncronos sem `tx()` deixa de ser tudo-ou-nada no disco.
Auditoria do fechamento da Fase 2b: todo grupo que precisa ser tudo-ou-nada (invariante de negócio: um projeto e
seus repositórios, uma transação e suas parcelas, um tópico e seus nós, o "pegar" de um job) passou para um único
`tx()` síncrono, colocado **depois** dos `await` de rede/IA. Sequências que dependem de E/S entre as escritas
ficaram separadas de propósito e a consistência vem de outra coisa (claim do job + reconciliação de
interrompidos na memória; podas idempotentes). Código novo: use `tx()`.

### `tx()` recusa callback assíncrono

`tx()` executa o callback de forma síncrona entre `BEGIN` e `COMMIT`. Proteções em tempo de execução: função
`async` é recusada antes do `BEGIN`; retorno thenable (Promise) desfaz a transação e lança; a conexão recebida no
callback deixa de funcionar quando o `tx()` termina; `BEGIN`/`COMMIT`/`ROLLBACK`/`SAVEPOINT` via `run` são recusados
(o controle é da camada). Nunca há transação aberta atravessando um `await`.

### Detector de autocommit (`server/database/autocommit.ts`)

Mais de uma escrita em autocommit na mesma unidade de trabalho (um pedido RPC, uma tarefa do agendador, um job da
memória; via `AsyncLocalStorage`, não contador global) é sinal de grupo que deveria ser `tx()`. O detector age
**antes** de executar a segunda escrita:

* testes: erro (`ErroDeAutocommit`), então a suíte inteira roda com ele ligado;
* Development: aviso no log (uma vez por par de comandos);
* Stable: desligado. `RICKOS_DETECTOR_AUTOCOMMIT=erro|aviso|desligado` força um modo (fora do Stable).

Exceções explícitas: `escritasIndependentes(motivo, fn)`, com motivo obrigatório, cada uma contada no guardrail
`server/__tests__/arquitetura-banco.test.ts` (que também proíbe `tx(async` e controle de transação fora da camada).
Hoje: as podas idempotentes de notificações e do histórico de buscas de hospedagem, e os desfechos dos jobs/lotes
da memória (gravados depois de E/S de IA; a retomada vem da reconciliação de interrompidos).
Os agentes agendados e as regras também têm a sua (reivindicação antes da IA e desfecho depois; avisos
independentes): política por job em [`confiabilidade.md`](confiabilidade.md).

### Linux e Windows

* `fullfsync`/`checkpoint_fullfsync` não têm efeito fora do macOS; `synchronous=FULL` usa `fsync` (Linux) ou
  `FlushFileBuffers` (Windows). fsync da pasta não existe no Windows (tratado como não suportado).
* Permissões 600 são POSIX; no Windows a proteção é a ACL do perfil do usuário.
* Detecção de sistema de arquivos remoto: macOS (`mount`), Linux (`/proc/mounts`), Windows só caminhos UNC
  (`\\servidor\...`); unidade de rede mapeada com letra não é detectada — não use.
* O lançador do Stable (`rickos-stable.sh`) é POSIX; no Windows rode `node dist-server/main.js` com o Node fixado.

### Pasta de dados sincronizada (iCloud, Dropbox, Google Drive, OneDrive…)

Em WAL o banco são três arquivos que só valem juntos (`timetracker.db`, `-wal`, `-shm`), e o `-shm` é memória
compartilhada local. Um sincronizador copia cada arquivo no seu ritmo: pode subir o `.db` sem o `-wal`, trazer uma
versão antiga por cima, gerar "cópia em conflito" ou tirar o arquivo do disco (otimizar armazenamento). Essas
pastas ficam em disco local (APFS/NTFS/ext4), então a recusa por tipo de sistema de arquivos não as pega. A abertura
nativa recusa (`server/database/pastaSincronizada.ts`), sobre o caminho canônico (`realpath` do primeiro ancestral
que existe: links simbólicos e `..` resolvidos; sem diferenciar maiúsculas no macOS e no Windows):

1. caminhos conhecidos: `~/Library/Mobile Documents` (iCloud Drive), `~/Library/CloudStorage` (File Provider:
   Dropbox, Google Drive, OneDrive, Box), e as pastas clássicas na pasta pessoal (`Dropbox`, `Google Drive`,
   `OneDrive`, `Box`, `pCloud Drive`, `MEGA`, `Nextcloud`, `ownCloud`, inclusive com sufixo como
   `OneDrive - Empresa`); no Windows, `%OneDrive%`, `%OneDriveConsumer%` e `%OneDriveCommercial%`;
2. macOS: Mesa e Documentos no iCloud ligado (preferência `FXICloudDriveDesktop` do Finder) e a pasta dentro de
   `~/Desktop` ou `~/Documents`;
3. macOS: algum ancestral com atributo estendido de File Provider (`com.apple.fileprovider…`,
   `com.apple.file-provider-domain-id`).

Limitação: não existe forma confiável de reconhecer todo sincronizador de terceiros (Syncthing, Resilio, rsync
agendado, cliente configurado numa pasta qualquer, unidade virtual do Google Drive no Windows). A recusa cobre os
conhecidos; a pasta padrão (`~/Library/Application Support/time-tracker`) e a do Stable não são sincronizadas. Não
aponte `RICKOS_DATA_DIR` para pasta sincronizada; para ter cópia fora da máquina use o backup (restic), que copia
um instantâneo consistente.

### Motor sql.js: situação

Mantido **temporariamente**, só em Development/testes (`RICKOS_MOTOR_BANCO=sqljs`, recusado no Stable; `sql.js` é
dependência de desenvolvimento e não vai para o release). Finalidade: testes diferenciais entre motores, produção de
bancos "do sql.js" para os testes de conversão e verificação independente na reversão. Nunca há fallback automático
para ele. **Critérios de remoção:** release nativo no Stable há 30 dias sem rollback de motor e sem defeito de
persistência aberto → remover o ramo sql.js de `db.ts`/`sql.ts`, os testes marcados "só no sql.js", `test:sqljs` e,
se os testes de conversão passarem a usar fixtures sintéticas geradas uma vez, a dependência.

**Quando avaliar:** o Stable roda o motor nativo desde o primeiro release instalado (2026-12-15), então a avaliação
pode ser feita **a partir de 2027-01-14**. Evidências exigidas, todas de uso real e sem abrir os dados:

1. `<inst>/historico.log` sem `rollback` de motor nem `motor-banco reverter` no período;
2. `/api/health` do Stable com `persistencia: ok` (e nenhum fail-stop registrado em `logs/erros`, conferido por
   `/analisar-logs`, que o usuário roda);
3. nenhuma issue aberta de persistência no repositório;
4. backups com sucesso no período e uma prova de restauração recente (`verificar-restauracao` ou `remoto-provar`)
   com `integrity_check` ok.

Faltando qualquer uma, a contagem dos 30 dias recomeça depois da correção.

### Conversão e rollback de motor

`scripts/motor-banco.ts` (`converter`, `reverter --schema-maximo N`, `verificar`); lógica e passos em
`server/database/conversao.ts`; testes com falha em cada passo em `conversao-motor`. A abertura normal do release
nativo já converte (com cópia `pre-conversao-nativo-*`); a CLI acrescenta a verificação passo a passo. Ativação:
`docs/operacao/ativacao-motor-nativo.md`.

## Como o sql.js persiste

O banco inteiro vive na memória do WASM. "Gravar" significa exportar a imagem completa e reescrever o arquivo.
Desde a Fase 1, toda gravação passa por `salvarProtegido` (`server/database/db.ts`):

1. Recusa se há transação aberta. Gravar no meio de uma `BEGIN` persistiria um estado parcial.
2. Exige a trava de escritor e confere que o arquivo não mudou por fora (ino, tamanho, mtime).
3. Chama `export()` e reaplica a configuração da conexão. O `export()` fecha e reabre a conexão, então
   `PRAGMA foreign_keys` volta a 0 e as funções SQL próprias somem; `configurarConexao` refaz as duas coisas.
4. Grava atômico: temporário exclusivo 600, `fsync`, `rename`, `fsync` da pasta. Um leitor ou um crash vê o
   arquivo antigo ou o novo, nunca um arquivo pela metade.
5. Se falhar: **fail-stop**. A memória deixa de ser confiável como fonte de verdade, o servidor recusa novas
   escritas e não grava nada ao fechar.

## Semântica resultante

| Aspecto | Comportamento |
|---|---|
| Atomicidade | Por gravação: `rename` atômico. Transações explícitas só são gravadas depois do `COMMIT`. |
| Durabilidade | O que foi gravado está no disco quando `run()` retorna. No macOS o `fs.fsync` do Node (libuv) usa `F_FULLFSYNC`, que descarrega também o cache do próprio disco: a gravação sobrevive a queda de energia. |
| Janela de perda | Um `db.run` direto sem `saveDb` (fora dos helpers) fica só na memória até a próxima gravação. Os helpers `run`/transação sempre gravam. |
| Recuperação de crash | Sem journal: o arquivo é sempre uma imagem completa e íntegra (antiga ou nova). Temporários `*.tmp-<pid>-*` órfãos são inofensivos e ficam fora do backup. |
| Concorrência | Um processo escritor por arquivo (trava). Dentro dele, uma thread: cada gravação **bloqueia o event loop** pelo tempo de exportar, escrever e fazer `fsync`. Requisições concorrentes esperam. |
| Custo de escrita | Proporcional ao **tamanho do banco**, não ao da mudança. Uma linha de 100 bytes reescreve o arquivo inteiro (amplificação ≈ tamanho / 100 B). |
| Memória | O heap do WASM guarda o banco inteiro e não encolhe. O pico no `export()` é de cerca de 2× o tamanho do banco além da base. |
| Abertura | Lê e desserializa o arquivo inteiro e roda o `quick_check`. Tudo cresce linearmente com o tamanho. |
| Backup consistente | Fácil: uma imagem em memória exportada dentro de uma seção síncrona já é consistente (é o que `server/backup/` faz). Não existe backup online incremental. |

## Testes exclusivos de cada motor

`npm test` (nativo) e `npm run test:sqljs` rodam a mesma suíte; um teste só pula quando o mecanismo que ele prova
não existe no outro motor. As contagens não são iguais e não precisam ser:

| Pula no | Testes | Por quê | O que cobre a garantia no outro motor |
|---|---|---|---|
| nativo | `persistencia-atomica` "gravação atômica" (10 × 2 políticas de FK) | o nativo não regrava o arquivo inteiro (temporário + fsync + rename) | `persistencia-atomica` "motor nativo" (600 em db/-wal/-shm, arquivo trocado por fora, 644 → 600, pasta sem escrita) e `sql-camada` (falhas de E/S no COMMIT, disco cheio real, somente leitura real) |
| nativo | `encerramento` gravação final falha; `sql-camada` falha ao gravar depois do COMMIT; `estudos/db-integridade` (4: saveDb com transação aberta, falha depois do export, divergência memória × arquivo) | etapas do export/gravação do sql.js | no nativo o COMMIT é a gravação: `sql-camada` (fail-stop com resultado indeterminado) e `encerramento` "pasta sem escrita (nativo)" |
| sql.js | `concorrencia-nativa` (3, processos reais: leitor durante escritas, leitor segurando checkpoint, escritor externo com a trava) | o sql.js não tem WAL nem escrita concorrente entre processos | a trava exclusiva da pasta (`trava.test.ts`) impede o segundo processo |
| sql.js | `persistencia-atomica` "motor nativo" (4 × 2), `sql-camada` (4 de E/S real no COMMIT), `encerramento` nativo, `pasta-sincronizada` abertura real | WAL, `-shm`, `max_page_count`, `query_only` e a recusa de pasta sincronizada existem só no nativo | as versões sql.js de gravação atômica acima |
| os dois | `backup-restic-real`, `disco-cheio-real` | sob demanda (binário do restic; imagem `hdiutil`) | `backup.test` (executor falso) e as injeções de ENOSPC/disco cheio por `max_page_count` |

O reporter `spec` não conta um `describe` inteiro pulado como teste (o JUnit conta como 1): por isso o nativo mostra
3 testes a mais que o sql.js (`concorrencia-nativa`).

## Limites práticos

Com o banco pequeno (poucos MB), cada gravação custa alguns milissegundos e passa despercebida. O custo cresce
de forma linear:

* num banco de algumas dezenas de MB, cada gravação bloqueia o servidor por dezenas de ms;
* acima de ~100 MB, por perto de 100 ms, e o processo passa a ocupar gigabytes de RSS.

Para operações em lote, isso é sensível: N escritas fora de transação custam N gravações completas.
Mitigações sem trocar de driver, se o banco crescer antes da Fase 2:

* agrupar escritas em transação;
* mover anexos e blobs para arquivos (já é o padrão).

## Camada de acesso (Fase 2)

Todo acesso ao banco passa por `server/database/sql.ts`:

* `ler(fn)` lê, `tx(fn)` escreve em transação e `conexao()` + `gravar`/`gravarAgora` cobrem o código legado que escreve
  comando a comando. A `Conexao` só expõe o que é comum ao sql.js e a um driver nativo: `all`, `one`, `run`
  (`changes`, `lastInsertRowid`) e `ultimoId`.
* A gravação do arquivo é interna à camada. Quando `tx()` resolve, a escrita **já está no arquivo**; se a gravação
  falhar, o erro sobe e vale o fail-stop da Fase 1.
* Domínios nunca importam o driver nem chamam `getDb`/`saveDb`/`export`. O guardrail
  `server/__tests__/arquitetura-banco.test.ts` quebra se isso acontecer. As exceções de infraestrutura ficam listadas
  nele, cada uma com o motivo.
* `server/__tests__/persistencia-diferencial.test.ts` roda uma sequência roteirizada com relógio e IDs fixos e
  compara o dump do arquivo com a referência gerada antes da consolidação.

## Drivers: avaliação (Fase 2)

| | sql.js (atual) | `node:sqlite` | `better-sqlite3` |
|---|---|---|---|
| Escrita | imagem inteira do banco a cada gravação | incremental (páginas) | incremental (páginas) |
| Memória | banco inteiro no heap WASM; pico ≈ 2× no export | só o cache de páginas | só o cache de páginas |
| WAL / leitores concorrentes | não | sim | sim |
| Backup online | `export()` | `backup()` / `VACUUM INTO` | `.backup()` / `VACUUM INTO` |
| Dependência | pacote npm puro (WASM) | nenhuma: embutido no Node | addon nativo (prebuild por ABI do Node; o instalador de prebuilds está descontinuado) |
| Node exigido | qualquer Node suportado | ≥ 22.13 sem flag; **≥ 24.15 com a API em "release candidate"** | o mesmo ABI (`process.versions.modules`) usado no `npm ci` |
| Electron | não abre o banco (só cliente desde a Fase 2) | — | — |

**Prova de conceito.** `server/database/motorNodeSqlite.ts` é um segundo motor da mesma camada, selecionável **só
no test runner** com `npm run test:node-sqlite`. A abertura (schema, migrações) continua no `db.ts`; depois o
node:sqlite vira o único escritor. A suíte passa, menos a infraestrutura ainda acoplada ao sql.js:

* a captura do backup pelo `export()`;
* a injeção de falha na gravação atômica;
* a gravação final no encerramento;
* dois testes que sabotam o driver de propósito.

O diferencial dá o mesmo dump nos dois motores.

As diferenças de semântica tratadas no motor são:

* `undefined` vira NULL e booleano vira 0/1 (o sql.js aceita os dois; o node:sqlite recusa);
* as linhas, que vêm com protótipo nulo, são copiadas;
* a função `ulower()` é registrada na conexão;
* o `PRAGMA foreign_keys` segue a política da integridade referencial.

Uma escrita sem permissão também chega ao chamador como erro (nada é dado como salvo); só muda a mensagem.

**Benchmark** (`npx tsx scripts/bench/drivers.ts`, só sintético; better-sqlite3 apenas se
`RICKOS_BENCH_BETTER_SQLITE3` apontar para uma pasta isolada fora do repositório). Os números de máquina não são
versionados. Ordens de grandeza observadas:

* **sql.js:** escrita, transação, bloqueio do servidor e abertura crescem com o tamanho do banco (dezenas a ~100 ms
  perto de 140 MB). A memória cresce com o banco.
* **Nativos:** abaixo de 1 ms e **independentes do tamanho** (WAL < DELETE), com memória praticamente constante.
* **node:sqlite × better-sqlite3:** equivalentes dentro do ruído.
* **`VACUUM INTO` (cópia consistente com o banco aberto):** linear no tamanho. É o substituto do `export()` para
  snapshots e backup.

**Correção (Fase 2 complementar):** esta comparação **não** usou a mesma garantia nos dois lados. O sql.js grava pelo
`fs.fsyncSync` do Node, que no macOS chama `F_FULLFSYNC` (flush real do cache do disco); os nativos usaram
`synchronous=FULL` com `fullfsync=OFF` (o padrão do SQLite), que chama `fsync` simples. Medido nesta máquina:
`fs.fsyncSync` ≈ 3,1 ms; commit SQLite com `fullfsync=ON` ≈ 3,7 ms; com `fullfsync=OFF` ≈ 0,05 ms. Os números
abaixo de 1 ms dos nativos eram, portanto, de uma garantia mais fraca. O motor nativo do rickOS usa por padrão
`synchronous=FULL` + `fullfsync=ON` + `checkpoint_fullfsync=ON` (ver "Motor nativo") e o benchmark final mede os três
perfis lado a lado.

**Recomendação:**

* Migrar para `node:sqlite` (journal WAL), sem dependência nativa nova, quando aprovado. O better-sqlite3 só
  acrescentaria o risco do addon nativo, sem ganho medido.
* Antes da troca:
  1. fixar o Node do Stable (abaixo);
  2. mover a captura de backup, os snapshots e a substituição para `backup()`/`VACUUM INTO`, porque com WAL a cópia
     do arquivo precisa do `-wal`;
  3. adaptar os testes de falha de gravação ao modelo do SQLite (o erro aparece no COMMIT, sem gravação final).

**Node no Stable.** `rickos-stable` executa o `node` do `PATH`. Um LaunchAgent não herda o PATH do nvm, e nada
confere a versão contra o `build-info.json`. Proposta:

* `preparar.mjs` registra `process.execPath` e `process.versions.modules`;
* o lançador usa esse binário;
* o servidor recusa subir (mensagem clara) se a versão maior ou o ABI divergirem do release;
* `engines.node` e `.nvmrc` ficam no repositório para o desenvolvimento.
