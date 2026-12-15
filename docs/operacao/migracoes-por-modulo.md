# Migrações por módulo

Desde a Fase 3 a lista central `MIGRATIONS` (`server/database/db.ts`) está **congelada em v53** (`VERSAO_LEGADA`;
o teste `migracoes-lista` falha se crescer). Migração nova é declarada no manifesto do servidor do módulo dono da
tabela e aplicada pelo executor central (`server/database/migracoesDeModulos.ts`).

## Como declarar

```ts
// server/<modulo>/manifesto.ts
export const manifesto = definirModuloServidor({
  id: 'entretenimento',
  migracoes: [
    { id: '0001-indice-por-status', descricao: 'acelera a Biblioteca', sql: ['CREATE INDEX IF NOT EXISTS idx_ent_works_status ON ent_works(status)'] }
  ]
})
```

- `id` estável (minúsculas, dígitos, hífen) e **nunca editado nem renomeado** depois de aplicado; para mudar algo,
  crie outra migração. A chave global é `<modulo>:<id>`.
- `sql`: um comando por item; sem `BEGIN`/`COMMIT`/`SAVEPOINT`/`PRAGMA`/`ATTACH`/`VACUUM` (recusados).
- Ordem: as anteriores do mesmo módulo vêm antes; entre módulos, `dependeDe: ['<modulo>:<id>']`; o resto segue a
  ordem do registro de módulos (topológica, desempate alfabético). Determinística e independente da lista.
- Tabela nova precisa de dono em `scripts/arquitetura/propriedade.ts` (o teste `arquitetura-dados` acusa).

## O que acontece na abertura

1. O nível de schema do build é `53 + número de migrações de módulo declaradas` (`versaoAlvo()`, também no
   `/api/health` e no `build-info.json` do release). Banco num nível maior é recusado pelo cabeçalho, sem ler mais.
2. Com o banco aberto, antes de gravar: o registro `rickos_migracoes` é conferido. Recusa (nada gravado) se o banco
   tem migração que este build não conhece (veio de um build mais novo ou de outra linha de desenvolvimento no mesmo
   nível), se alguma aplicada mudou (checksum do SQL normalizado: espaços, comentários e maiúsculas não contam), se
   alguma aplicada não tem as dependências aplicadas ou se nível e registro não batem.
3. Pendentes são aplicadas em ordem, num `SAVEPOINT` dentro da transação de abertura (nativo) ou em memória antes
   da primeira gravação (sql.js): falha no meio = nada aplicado. Uma migração não pode aumentar as violações de
   chave estrangeira.
4. O ensaio da abertura (transação desfeita) já roda as migrações; se o schema muda, a cópia
   `pre-migracao-v<de>-v<para>-<data>.db` é gravada antes. Queda do processo no meio: a transação é desfeita e a
   próxima abertura recomeça (testado com SIGKILL).
5. **Proteção contra perda silenciosa de dados** (`server/database/protecaoDeMigracao.ts`), dentro do mesmo
   `SAVEPOINT` (recusa = nada aplicado):
   - `DROP TABLE` ou `ALTER TABLE … RENAME` de tabela referenciada por chave estrangeira de outra tabela é
     **bloqueado**. Reconstruir tabela referenciada exige o procedimento oficial do SQLite com `foreign_keys`
     desligado **fora** da transação (dentro dela o PRAGMA não tem efeito), o que a abertura do banco não faz; não
     há caso real, então não há framework de reconstrução. Precisando, desenhe esse caso à parte.
   - Índice, trigger ou view que some sem `DROP INDEX|TRIGGER|VIEW <nome>` explícito → recusa (reconstrução que
     esqueceu de recriá-los).
   - Tabela que muda de número de linhas sem ser alvo explícito de `DELETE`/`INSERT`/`REPLACE` **da própria
     migração** → recusa (cascata, efeito de trigger, cópia que perdeu linhas). Contagem de todas as tabelas antes e
     depois de **cada** migração da fila. A contagem é proteção a mais, não prova: os testes
     (`migracoes-protecao.test.ts`, dois motores, integridade referencial ligada e desligada) comparam o conteúdo
     das tabelas que deviam ficar iguais.
   - Reconstruir tabela **não** referenciada (criar nova, copiar, `DROP`, `RENAME`, recriar índices e triggers) é
     permitido; um `;` no corpo `BEGIN … END` de `CREATE TRIGGER` não conta como segundo comando.
6. **Ativação preguiçosa:** sem migração de módulo pendente, nada muda (nem a tabela de registro é criada, nem o
   nível, nem o fingerprint do schema).

## A primeira migração por módulo fecha a reversão de motor

O 341ee46 (degrau 1, sql.js) abre até v53. A primeira migração por módulo leva o banco a v54:

- o log mostra `AVISO: primeira migração por módulo neste banco (v53 -> v54)… Para voltar: <cópia>`;
- o 341ee46 recusa o arquivo **sem tocar nele**, e `motor-banco reverter --schema-maximo 53` recusa (só leitura
  até aceitar o schema; também não toca em nada). Coberto por `server/__tests__/reversao-motor-341ee46.test.ts`,
  que roda o 341ee46 real extraído com `git archive`.

Para voltar ao degrau 1 depois disso:

1. Pare o servidor.
2. Use a cópia `pre-migracao-v53-v54-*.db` da pasta de dados (tudo o que foi gravado depois dela se perde):
   `node scripts/stable/rollback.mjs --instalacao <inst> --restaurar-banco <cópia>` restaura e volta o release.
3. Se o destino é o sql.js, rode antes `motor-banco reverter --schema-maximo 53` sobre a cópia restaurada.

Enquanto o degrau 2 estiver em observação, não promova release com migração por módulo.

## Stable

A promoção autoriza a migração como sempre: `RICKOS_AUTORIZAR_MIGRACAO=v<de>-v<para>`, com `<para>` = nível do
release. O `rollback.mjs` pede a cópia `pre-migracao-v<nível do release>-v…` quando o banco está acima do nível do
release de destino.

## Registro das migrações publicadas

Nível num banco que já estava em v53 e recebe todas, na ordem em que entraram na branch (a ordem de aplicação num
banco novo segue o registro dos módulos; o que conta é o conjunto, ver "Limites conhecidos"). Para conciliar com
outra frente de desenvolvimento, compare o conjunto, não só o número.

| Migração | Nível | Entrega | Promoção a partir do nível anterior |
|---|---|---|---|
| `decisoes:0001-observacao` | v54 | 6B.2 | `--autorizar-migracao v53-v54` (fecha a reversão de motor, acima) |
| `decisoes:0002-decisoes` | v55 | 6B.2 | `v54-v55` |
| `decisoes:0003-resultados` | v56 | 6B | `v55-v56` |
| `automacoes:0001-estado-dos-agendados` | v57 | 6E.1 | `v56-v57`; só `ALTER TABLE scheduled_jobs ADD COLUMN` (4 colunas nulas), sem mudança de dados |
| `timetracker:0001-modo-ia-autonoma` | v58 | Time Tracker (IA rodando) | `v57-v58`; só `ALTER TABLE tasks ADD COLUMN isAutonomousAI INTEGER NOT NULL DEFAULT 0`, linhas antigas = trabalho ativo |

Um Stable em v53 promovido para um release com as cinco passa direto com `--autorizar-migracao v53-v58`.

## Limites conhecidos

- Migrações de módulos diferentes evoluem independentes: o aplicado **não** precisa ser prefixo da ordem canônica.
  Dois bancos no mesmo nível por migrações diferentes são atualizados por um build que contém as duas (cada um
  aplica a que falta; o registro guarda a ordem em que aconteceu). O que se exige é o conjunto: toda aplicada
  conhecida, com o mesmo checksum e com as dependências (`dependeDe` e a anterior do mesmo módulo) aplicadas.
  Mesmo nível com outro conjunto é recusado (`migracoes-independentes.test.ts`).
- O `build-info.json` do release traz `versaoLegada` e `migracoes` (chave, checksum, dependências). `promover.mjs`
  e `rollback.mjs` leem o registro do banco em somente leitura e conferem o conjunto **antes** de trocar qualquer
  link; no rollback, conjunto incompatível exige `--restaurar-banco`, e a cópia também é conferida. Release antigo
  sem a lista só é aceito se o banco não tiver migração por módulo.
- Migração por módulo é só SQL. Transformação de dados que precise de código fica para quando houver um caso real.
