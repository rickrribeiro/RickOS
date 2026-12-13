# Stable e Development

O rickOS roda em dois ambientes que nunca compartilham dados:

| | **Stable** (uso pessoal) | **Development** (desenvolvimento, agentes) |
|---|---|---|
| `RICKOS_ENV` | `stable` (obrigatório) | `development` (padrão quando a variável falta) |
| Pasta de dados | `RICKOS_DATA_DIR` absoluto, já marcada como Stable | `<checkout>/.rickos-dev/dados` (padrão) ou outra pasta sintética |
| Porta | 4318 | 4320 (padrão); 4318 é recusada |
| Código | só um **release** (`build-info.json`), nunca o checkout, `tsx` ou watch | checkout, `tsx watch`, Vite |
| Migração de schema | só com `RICKOS_AUTORIZAR_MIGRACAO=v<de>-v<para>`, pelo fluxo de promoção | automática (dados sintéticos) |
| Perfil do Electron | `~/Library/Application Support/rickOS Desktop` | `<checkout>/.rickos-dev/electron-perfil` |

O Development e os testes **recusam**:

* a pasta real antiga (`~/Library/Application Support/time-tracker`), inclusive por link simbólico, subpasta ou
  pasta que a contém;
* qualquer pasta marcada como Stable;
* qualquer pasta não vazia sem marcador.

Os testes aceitam apenas pastas no diretório temporário. O marcador `.rickos-ambiente.json` evita acidentes,
mas não é uma barreira contra quem tem acesso ao disco com o seu usuário. Para isso, veja `agentes.md`.

Outras garantias, valem nos dois ambientes:

* Um único processo escreve em cada banco. A trava fica em `timetracker.db.lock`, e um segundo servidor sobre a
  mesma pasta recusa subir.
* A gravação é atômica: temporário exclusivo, `fsync`, `rename` e `fsync` da pasta. Se ela falhar, a
  persistência é **interrompida**: o servidor para de aceitar escritas, `/api/health` mostra
  `persistencia: interrompida` e nada é gravado por cima até reiniciar.
* Antes de abrir o banco, o rickOS confere o cabeçalho e o `quick_check`. Um banco mais novo que o código é
  recusado, nunca rebaixado.
* Importar e restaurar passam pela substituição segura: validação, cópia anterior e volta automática se a
  reabertura falhar. Essas operações só são aceitas a partir do próprio computador.
* O desktop empacotado conecta **só** a um servidor Stable saudável, e nunca embute um servidor.

## Instalação

```
<inst>/                         ex.: ~/rickOS-stable (fora de qualquer checkout)
  stable.json                   { "dataDir": "<dados>", "port": 4318, "host": "127.0.0.1" }
                                (celular: "host": "0.0.0.0" + "tokenArquivo": "<arquivo 600 com o token>")
  releases/<versão>-<commit>-<data>/   somente leitura; node_modules próprio
  atual    -> releases/…        o que roda
  anterior -> releases/…        para o rollback
  historico.log                 promoções, verificações e rollbacks
```

1. **Preparar um release** a partir de um commit, num checkout limpo:
   ```bash
   node scripts/stable/preparar.mjs --destino <inst>/releases [--rev <commit>]
   ```
   O código vem do `git archive` da revisão, então mudanças locais não entram. O `npm ci` e o build rodam numa
   pasta temporária. O release recebe `node_modules` só de produção, `build-info.json` e `SHA256SUMS`.
2. **Promover:**
   ```bash
   node scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<id> [--autorizar-migracao v52-v53]
   ```
   O script:
   1. recusa se o Stable estiver rodando;
   2. faz o backup pré-atualização com o release **atual** (tag `preservar`);
   3. troca os links;
   4. sobe o release novo, confere o `/api/health` (`stable`, persistência ok, schema esperado) e o encerra.

   Se a verificação falhar, os links voltam sozinhos.
3. **Subir o Stable:** `<inst>/atual/bin/rickos-stable`. No dia a dia, use um LaunchAgent que rode esse comando
   com `KeepAlive`.
4. **Rollback:** `node scripts/stable/rollback.mjs --instalacao <inst>`. Se o banco já foi migrado, informe a
   cópia: `--restaurar-banco <dados>/pre-migracao-v<de>-v<para>-*.db`. O banco migrado é guardado como
   `timetracker.db.pos-rollback-*`, nunca apagado. O que foi gravado depois da migração fica só nessa cópia.

## Transição da instância diária atual (passo humano)

Até esta fase, o uso diário rodava `npm run dev`/`dev:web` direto do checkout, sobre a pasta antiga. Depois que
esta mudança entrar na `main`, esse comando passa a ser Development e **não abre mais a pasta real**: ele cria
uma pasta sintética vazia. Os dados continuam intactos, mas o app vai parecer vazio até a transição.

A transição completa, com ordem, critérios de parada e volta, está no checklist do relatório da Fase 1. Resumo:

1. Pare a instância atual.
2. Faça o backup completo e verifique-o, conforme `backup.md`.
3. Prepare um release e crie `<inst>/stable.json` apontando para a pasta real.
4. Adote a pasta como Stable, com o servidor parado:
   `node <inst>/releases/<id>/dist-server/ambiente.js adotar-stable <dados> --backup-validado`
5. Promova com `--primeira-instalacao` e suba o Stable.
6. Reconstrua o app desktop (`npm run build` e o commit `build: update dist-electron`). O app empacotado
   novo só conecta a um servidor Stable.

Para voltar, basta não usar o Stable e rodar o checkout antigo (o commit anterior a esta fase) sobre a pasta.
O marcador Stable não altera nada no banco.
