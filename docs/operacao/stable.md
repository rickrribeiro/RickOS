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
  node     -> <executável Node>  o runtime do Stable (fixado por promover/runtime.mjs)
  runtime/node-<versão>/bin/node  cópia privada do Node (recomendada; ver "Runtime Node")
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
   node scripts/stable/promover.mjs --instalacao <inst> --release <inst>/releases/<id> [--autorizar-migracao v52-v53] [--node <caminho>]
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

## Runtime Node

O servidor usa o SQLite embutido no Node (`node:sqlite`), então a versão do Node é parte do contrato do release.

* **Estabilidade do `node:sqlite`:** índice **1.2 — Release candidate** desde o Node 24.15.0 (antes: 1.1, experimental,
  sem flag desde 22.13/23.4). Release candidate quer dizer API completa, só mudanças incompatíveis por motivo
  grave; ainda não é 2 (Stable). No 24.16.0, `import 'node:sqlite'` (ESM e CommonJS) **não** emite
  `ExperimentalWarning` (conferido: stderr vazio). Por isso a faixa começa em 24.15 e a camada `server/database/sql.ts`
  isola o driver: uma mudança de API afeta só `nativo.ts`.

* **Faixa suportada:** Node 24, a partir de 24.15 (`engines.node` = `>=24.15.0 <25`; `.nvmrc` = a versão de
  desenvolvimento). Fora dela, `npm ci` recusa (`engine-strict`) e o servidor sai com erro explícito no boot
  (`server/runtime.ts`), antes de abrir qualquer arquivo.
* **Build:** `preparar.mjs` só roda com Node 24 e grava no `build-info.json` o Node (`node`), o ABI
  (`modules`) e a versão do SQLite do build. Um release recusa rodar com outro ABI.
* **Escolha no Stable** (`bin/rickos-stable`): `RICKOS_NODE` (se definido) → link `<inst>/node` → só se o link não
  existe ou está quebrado, o primeiro Node compatível do PATH, `/opt/homebrew/bin/node` ou `/usr/local/bin/node`,
  com aviso no log. Escolha explícita incompatível nunca cai para outra. O LaunchAgent não herda o PATH do nvm do
  terminal: o link `<inst>/node` é o que torna o início determinístico. Veja o que seria usado:
  `<inst>/atual/bin/rickos-stable --qual-node`.
* **Fixar ou trocar o Node** (Node novo instalado, versão antiga removida pelo nvm, mudança para um Node do
  sistema): `node scripts/stable/runtime.mjs --instalacao <inst> --node <caminho>`. Ele valida faixa e ABI contra
  o release atual e troca o link de forma atômica. O `promover.mjs --node <caminho>` faz o mesmo junto da
  promoção; promoção e rollback sempre verificam o release com esse Node.

**Recomendado: cópia privada dentro da instalação.** O executável do Node no macOS é autocontido (só bibliotecas do
sistema) e assinado; uma cópia em `<inst>/runtime/` não muda com `nvm install/uninstall` nem com `brew upgrade`.
Trocar de Node passa a ser uma decisão explícita: copie a versão nova ao lado e refixe.

```bash
V=$(<node 24 compatível> -p process.version)
mkdir -p <inst>/runtime/node-$V/bin && cp -p <node 24 compatível> <inst>/runtime/node-$V/bin/node
chmod 555 <inst>/runtime/node-$V/bin/node && codesign --verify --strict <inst>/runtime/node-$V/bin/node
node scripts/stable/runtime.mjs --instalacao <inst> --node <inst>/runtime/node-$V/bin/node
# vale no próximo início: launchctl bootout/bootstrap do com.rickos.stable (roteiro em promocao.md)
```

Não apague `<inst>/runtime/node-*` antigos enquanto um release em `releases/` depender deles para rollback (o
rollback revalida o Node fixado contra o release de destino).

Outras origens (qualquer uma serve):

```bash
# opção 1: Homebrew            brew install node@24  → /opt/homebrew/opt/node@24/bin/node
# opção 2: instalador oficial  nodejs.org (24.x LTS) → /usr/local/bin/node
# opção 3: nvm (o caminho muda a cada versão: refixe depois de atualizar)  nvm install 24 && nvm which 24
node scripts/stable/runtime.mjs --instalacao <inst> --node <caminho escolhido>
```

Linux: o mesmo lançador (sh POSIX) e os mesmos scripts. Windows: não há lançador; rode
`<node 24> dist-server/main.js` na pasta do release com `RICKOS_ENV=stable`, `RICKOS_DATA_DIR` e `RICKOS_PORT`.

## Transição da instância diária atual (passo humano)

Até esta fase, o uso diário rodava `npm run dev`/`dev:web` direto do checkout, sobre a pasta antiga. Depois que
esta mudança entrar na `main`, esse comando passa a ser Development e **não abre mais a pasta real**: ele cria
uma pasta sintética vazia. Os dados continuam intactos, mas o app vai parecer vazio até a transição.

A transição completa, com ordem, critérios de parada e volta, está em `promocao.md` (ensaiada na Fase 8A). Resumo:

1. Pare a instância atual.
2. Faça o backup completo e verifique-o, conforme `backup.md`.
3. Prepare um release e crie `<inst>/stable.json` apontando para a pasta real.
4. Adote a pasta como Stable, com o servidor parado:
   `node <inst>/releases/<id>/dist-server/ambiente.js adotar-stable <dados> --backup-validado`
5. Promova com `--primeira-instalacao` e suba o Stable.
6. Reconstrua e reinstale o app desktop (`npm run app:install`). O app empacotado novo só conecta a um
   servidor Stable.

Para voltar, basta não usar o Stable e rodar o checkout antigo (o commit anterior a esta fase) sobre a pasta.
O marcador Stable não altera nada no banco.

### Depois de promover: configurações que só valem gravadas neste computador

Valores gravados antes das regras das Fases 6B.0 e 6C.0 não são presumidos autorizados: podem ter vindo do celular
ou de um proxy. Até serem salvos de novo **no computador do servidor**, eles são ignorados, com aviso no log:

* comandos dos agentes (`claude_command`, `codex_command`): a execução é recusada;
* `claude_allowed_tools` e `git_scan_roots`: usa o padrão;
* busca no Chrome (`flights_chrome_assisted = 1`): fica desligada;
* delegação sem limite (`projects_delegation_timeout_min = 0`): usa 120 min;
* prompts personalizados em Configurações → IA: usa o padrão, com o selo "⚠️ Ignorado" na chamada.

Para reativar, abra a tela correspondente no próprio computador e salve o valor de novo.
