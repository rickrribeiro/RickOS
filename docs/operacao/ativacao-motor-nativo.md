# Ativação do motor nativo no Stable (runbook humano)

Dois degraus, cada um com volta própria:

1. **Degrau 1:** Stable na revisão `341ee46` (Fases 1–2, ainda sql.js).
2. **Degrau 2:** Stable na revisão com o motor nativo (`node:sqlite`, WAL).

Nada aqui é executado por agentes. `<inst>` é a instalação Stable, `<dados>` a pasta de dados real e `<checkout>` um
checkout limpo deste repositório na branch com o motor nativo. Os scripts `scripts/stable/*` e `scripts/motor-banco.ts`
saem desse checkout e funcionam para as duas revisões.

## Antes de qualquer degrau

1. Confira o backup externo existente, conforme `backup.md` ("Verificação periódica"):
   1. rode `restic check`;
   2. restaure o último snapshot numa pasta temporária;
   3. rode `npm run backup -- verificar-restauracao <pasta>`.

   Se algo falhar, pare aqui.
2. Fixe o Node 24 (≥ 24.15) do Stable, conforme `stable.md` ("Runtime Node"). Confirme com
   `node scripts/stable/runtime.mjs --instalacao <inst>`.
3. Anote o release atual (`ls -l <inst>/atual <inst>/anterior`). Ele é a volta. Não apague releases antigos.

## Degrau 1: revisão 341ee46 (sql.js)

1. Pare a instância diária (o processo ou LaunchAgent que você usa) e confirme que nada escuta na porta 4318.
2. Faça um backup novo e verifique-o (`backup.md`).
3. Prepare o release: `node scripts/stable/preparar.mjs --destino <inst>/releases --rev 341ee46`.
4. **Ensaie** numa cópia restaurada do backup do passo 2, nunca na pasta real:
   1. Suba o release sobre a cópia, em outra porta: `RICKOS_DATA_DIR=<cópia> RICKOS_PORT=4399 <node fixado> <inst>/releases/<id>/dist-server/main.js`.
   2. Confira o `/api/health`, as telas principais e a contagem de registros que você conhece.
   3. Encerre.
5. Promova: `node scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<id> [--node <caminho>]`.
   Na primeira instalação, siga a transição de `stable.md`.
6. Faça os pós-checks:
   1. suba o Stable;
   2. confira o `/api/health` (`stable`, persistência ok, schema 53);
   3. confira que um dado recente aparece;
   4. rode `npm run backup -- estado`.
7. Use por alguns dias antes do degrau 2.

**Pare** se o health falhar, se aparecer "Persistência interrompida", se faltarem dados ou se o backup falhar.
**Volta:** `node scripts/stable/rollback.mjs --instalacao <inst>` (o release anterior; o banco segue no schema 53).

## Degrau 2: motor nativo

1. Pare o Stable (encerramento normal) e faça um backup novo, verificado.
2. **Ensaie** numa cópia restaurada desse backup:
   1. Prepare o release: `node scripts/stable/preparar.mjs --destino <inst>/releases --rev <commit nativo>`.
   2. Converta e verifique a cópia: `npx tsx scripts/motor-banco.ts converter --dados <cópia>`. Os 10 passos precisam
      dar `ok: true`.
   3. Suba o release novo sobre a cópia, na porta 4399. Navegue, grave algo e encerre.
   4. Rode `npx tsx scripts/motor-banco.ts verificar --dados <cópia>`. Espere `integridade: ok` e `walPendente: 0`.
   5. Faça um backup da cópia num repositório restic **temporário**, restaure-o e rode `verificar-restauracao`.
   6. Se o release traz os contratos da Fase 4 (hábitos, metas, agentes, skills, regras, agendamentos), rode
      `npx tsx scripts/estados-legados.ts --dados <cópia>`. Só lê e imprime contagens. Cada `ATENÇÃO` é um item
      gravado antes que a interface nova recusa ao reenviar (erro 400 ao editar, ligar ou desligar), por exemplo
      um agendamento com hora fora de 0–23, que nunca rodava. Nada se perde; corrija esses itens na interface
      depois de promover ou anote-os. Não é motivo para parar.
   7. Ensaie a volta:
      1. `npx tsx scripts/motor-banco.ts reverter --dados <cópia> --schema-maximo 53`;
      2. suba o release `341ee46` sobre a cópia e confira.
3. Promova: `node scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<id nativo>`. A primeira
   abertura converte sozinha e grava `pre-conversao-nativo-<data>.db` ao lado do banco. A verificação do promover
   sobe e encerra o release.
4. Faça os pós-checks:
   1. suba o Stable;
   2. confira o `/api/health`;
   3. confira dados recentes;
   4. confirme que `<dados>/timetracker.db-wal` existe com o servidor rodando;
   5. rode `npm run backup -- executar` e depois `estado`;
   6. confira o snapshot do dia em `<dados>/snapshots/`;
   7. pare o Stable e rode `npx tsx scripts/motor-banco.ts verificar --dados <dados>`. Espere `integridade: ok` e
      `walPendente: 0`.

**Pare e volte** se:

* o health falhar ou aparecer "Persistência interrompida";
* aparecer `integrity_check` diferente de `ok`;
* faltarem dados;
* o backup ou o snapshot falhar;
* o encerramento avisar de checkpoint incompleto de forma repetida.

### Volta do degrau 2

1. Pare o Stable (encerramento normal). Não apague `-wal` nem `-shm`.
2. Prepare o banco para o sql.js:
   `npx tsx scripts/motor-banco.ts reverter --dados <dados> --schema-maximo 53 --autorizo-banco-real <dados>`.
   * Recusou com "checkpoint incompleto": algum processo ainda tem o banco aberto. Feche-o e repita. Nada foi alterado.
   * Falhou do passo 5 em diante: o arquivo continua íntegro e os dois motores o abrem. Repita o comando.
3. Volte o release: `node scripts/stable/rollback.mjs --instalacao <inst>`. O `anterior` é o 341ee46.
4. Suba o Stable e faça os pós-checks do degrau 1.
5. Último recurso, que perde o que foi gravado depois da conversão: restaure `pre-conversao-nativo-*.db` como
   `timetracker.db`, com o servidor parado e sem `-wal` pendente. Ou restaure o backup do passo 1.

Trocar só o código não é rollback: o banco precisa passar pelo `reverter`, que faz o checkpoint completo, deixa o
journal clássico e roda a verificação independente.

## Três tipos de volta (não confunda)

| Volta | O que muda | Quando serve | O que se perde |
|---|---|---|---|
| **Rollback de código** (`rollback.mjs`) | só o release | o release novo tem defeito e o banco ainda é aberto pelo anterior | nada, se o schema e o motor são compatíveis |
| **Rollback de motor** (`motor-banco.ts reverter` + `rollback.mjs`) | WAL → journal clássico, release 341ee46 (sql.js) | problema do motor nativo | nada: o `reverter` faz checkpoint completo e verifica |
| **Recuperação por cópia** (`pre-conversao-nativo-*.db`, snapshot, restic) | o próprio arquivo | banco corrompido ou dados errados | tudo o que foi gravado depois da cópia |

Trocar só o código com o banco em WAL não é rollback de motor: o sql.js não lê o `-wal` (o confirmado que está lá
some para ele).

### Janela do rollback de motor: schema ≤ 53

O 341ee46 (sql.js) abre bancos até o **schema 53** e recusa os mais novos. O `reverter --schema-maximo 53` confere
isso antes de mexer em qualquer coisa (só leitura até aceitar o schema). Logo, **a primeira migração nova (54+) que
chegar ao Stable fecha a janela**. Desde a Fase 3, migração nova é sempre por módulo (`MIGRATIONS` central congelada
em v53) e cada uma sobe o nível em 1; a primeira avisa no log e grava `pre-migracao-v53-v54-*.db`
(`docs/operacao/migracoes-por-modulo.md`):
a partir daí a volta de motor exige um release sql.js que conheça esse schema ou a recuperação por cópia. Enquanto o
degrau 2 estiver em observação, não promova migrações novas.

Schema compatível é necessário, não suficiente. Antes de reverter, confira também:

1. **recursos do SQLite:** o banco não pode depender de algo que o sql.js do 341ee46 não tem (ex.: coluna gerada,
   `STRICT`, função nova em índice ou trigger). O `reverter` roda `integrity_check` e `foreign_key_check` pelo sql.js
   depois de converter; se ele recusar, a volta é por cópia;
2. **dados produzidos:** valores que o código antigo não entende (enum novo, JSON com campo novo) — consulte o
   changelog entre 341ee46 e o release nativo; até aqui não há nenhum;
3. **transações confirmadas:** compare a contagem dos registros que você conhece antes (nativo, com o servidor
   parado e `walPendente: 0`) e depois (sql.js). Nenhuma confirmada pode faltar.

## Critério de saída do degrau 1 (e de permanência do degrau 2)

A contagem começa **na ativação real do motor nativo no Stable** (o degrau 2), não em ensaios. Para declarar o
motor nativo estável no uso diário (e liberar migrações novas, o que fecha a janela acima), todos:

1. ≥ 7 dias de uso diário efetivo;
2. nenhuma falha de persistência sem explicação;
3. nenhum fail-stop inesperado ("Persistência interrompida" que não seja causado por você, como disco cheio);
4. nenhuma perda ou inconsistência de dados (`integrity_check` ok em `motor-banco.ts verificar` com o Stable parado);
5. backups agendados com sucesso em todo o período (`npm run backup -- estado`);
6. pelo menos um ensaio de restauração de um backup **produzido pelo motor nativo** (`restic restore` numa pasta
   temporária + `verificar-restauracao`);
7. encerramentos e reinícios sem aviso de checkpoint incompleto repetido e com `walPendente: 0` depois de parar;
8. as funções principais do dia a dia validadas (tempo, TODO/Inbox, hábitos, Estudos, finanças, Links).

Esse período **não substitui** o critério de 30 dias para remover o sql.js do código: o sql.js segue como volta
de motor até lá.

## Linux e Windows

* O lançador `rickos-stable.sh` é POSIX: no Windows, rode `node <release>/dist-server/main.js` com o Node fixado.
* `fullfsync` só tem efeito no macOS (ver `persistencia.md`, "Linux e Windows").
* Não use pasta de dados em unidade de rede.
