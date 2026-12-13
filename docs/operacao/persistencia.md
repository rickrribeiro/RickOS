# Persistência com sql.js: semântica, custo e a decisão sobre SQLite nativo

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
| Durabilidade | O que foi gravado está no disco quando `run()` retorna. Ressalva: no macOS, `fsync` não força o cache do próprio disco (`F_FULLFSYNC`); a perda é possível numa queda de energia. |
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

## SQLite nativo: opções para a Fase 2

| | sql.js (atual) | `node:sqlite` | `better-sqlite3` |
|---|---|---|---|
| Escrita | imagem inteira | incremental (páginas) | incremental (páginas) |
| WAL / leitores concorrentes | não | sim | sim |
| Backup online | export manual | API de backup do SQLite | `.backup()` |
| Dependência nativa | não (WASM) | não (embutido no Node ≥ 22.5; ainda marcado como experimental em parte das versões) | sim (precisa compilar para o Node **e** para o ABI do Electron) |
| Servidor (Node do sistema) | ok | ok com Node recente | ok |
| Electron 29 (Node 18 embutido) | ok | **indisponível** | precisa de rebuild para o Electron |

Pontos para decidir na Fase 2:

* O servidor Stable roda no Node do sistema, e o Electron empacotado não abre mais o banco (é só cliente). A
  restrição do Electron 29 só pesa no modo embutido do desenvolvimento, que a atualização do Electron (#14) também
  resolve.
* Ao trocar de driver, quase tudo da Fase 1 continua valendo:
  * trava de escritor;
  * checagem de schema e `quick_check`;
  * substituição segura;
  * o manifesto, o inventário e a integração restic do backup (a captura do banco passa a usar a API de backup
    online em vez do `export()`);
  * o fluxo Stable/Development.

  O que muda: `escreverAtomico` deixa de ser o caminho do banco (o journal/WAL do SQLite assume a atomicidade), e
  o fail-stop passa a reagir a erros de I/O do driver.
* A mudança semântica mais relevante é que, com WAL, a cópia do arquivo deixa de ser consistente sozinha (ela
  precisa do `-wal`). Snapshots, cópias `pre-*` e a substituição passariam a usar a API de backup.

**Recomendação preliminar:** manter o sql.js protegido na Fase 1, porque o custo atual é aceitável para o
tamanho típico de um banco pessoal. Na Fase 2, avaliar `node:sqlite` primeiro, pois evita dependência nativa e o
consumidor do banco é só o servidor. A troca de driver deve vir **depois** da atualização do Electron, nunca
junto. Decidir com o benchmark rodado sobre bancos sintéticos do tamanho do real (o tamanho, e só ele, pode ser
informado pelo usuário).
