# Persistência: sql.js, camada de acesso e a decisão sobre SQLite nativo

Esta é uma análise preliminar da Fase 1. A decisão em si é da Fase 2 (roadmap #18). Os números de cada máquina
saem do benchmark (`npm run bench:persistencia -- --tamanhos 2,20,100 --repeticoes 15 --json <arquivo fora do repo>`),
que usa só bancos sintéticos. Eles não são versionados.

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
