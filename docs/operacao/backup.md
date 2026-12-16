# Backup e recuperação

Backup completo, criptografado e verificável da pasta de dados do rickOS, feito com o [restic](https://restic.net).
A criptografia, a deduplicação, a retenção e a verificação ficam a cargo do restic; o rickOS não tem primitivas
criptográficas próprias. O código está em `server/backup/`.

> Todos os exemplos usam caminhos fictícios. Senha, repositório e configuração reais nunca entram no Git.

## O que o backup contém

`npm run backup -- inventario` mostra, sem gravar nada, o que entra, o que fica de fora e por quê:

| Entra | Fica de fora (motivo) |
|---|---|
| `timetracker.db`, capturado do estado em memória | `access.key`, `hooks/`: credenciais que se geram de novo (refaça o pareamento) |
| `secret.key`: sem ela, as credenciais cifradas no banco ficam ilegíveis | `sessions.json`, cookies e rede do perfil antigo do Electron: sessões |
| `estudos/anexos`, `estudos/repo` (com o `.git`), `estudos/v2`, `estudos/divergencias` | `chatgpt/`: login do ChatGPT, cuja chave fica no Keychain; refaça o login |
| `entretenimento/capas` | `logs/`, caches do perfil antigo, prévias do Codex |
| `snapshots/`, `pre-migracao-*.db`, `pre-substituicao-*.db` | trava (`*.lock`), temporários da gravação atômica, `substituicao/` em andamento |
| `.rickos-ambiente.json`, `backup/` (configuração, sem senha) | |
| armazenamento do perfil antigo do Electron (`Local Storage`, `IndexedDB`…), que pode ter rascunhos | |

O inventário segue três regras:

* Um arquivo que nenhuma regra reconhece **entra** e aparece como "não classificado". Arquivo novo nunca some
  do backup em silêncio.
* Nada é excluído pela extensão. Um `.tmp` do usuário entra.
* Links simbólicos **não são seguidos**. Um link para fora da pasta faz o backup recusar até você decidir: ou
  resolve o link, ou aceita com `aceitarLinksExternos: true`, e nesse caso o conteúdo do destino não entra.

Ficam fora deste backup:

* repositórios de outros projetos;
* worktrees de agentes;
* transcrições do Claude/Codex;
* o perfil novo do Electron (`rickOS Desktop`): só cache e sessão.

## Consistência

O banco ativo vive em memória (sql.js), e a captura pega esse estado, não o arquivo. O servidor tem uma única
thread, então o banco e a cópia de todos os arquivos acontecem numa **mesma seção síncrona**: nenhuma requisição
nem job entra no meio. Os anexos são copiados por clone APFS (`COPYFILE_FICLONE`), praticamente instantâneo.

O tempo de bloqueio fica registrado em cada tentativa (`bloqueioMs`). Hashes, manifesto, validação e envio
acontecem depois, com o servidor já liberado.

A captura recusa quando:

* há uma operação Git em andamento no repositório de Estudos (`index.lock`);
* o banco capturado falha no `integrity_check`;
* a persistência está interrompida (fail-stop).

Cada snapshot contém:

```
LEIA-ME.txt       como recuperar SEM o rickOS
MANIFESTO.json    formato, versão/commit/ambiente do rickOS, schema, componentes (caminho, tamanho, sha256),
                  exclusões com motivo, links, não classificados, avisos e limitações
SHA256SUMS        para `shasum -a 256 -c`
dados/            a pasta de dados limpa (é ela que vira RICKOS_DATA_DIR na recuperação)
```

O backup só conta como bem-sucedido depois de três confirmações:

1. o restic informou o snapshot;
2. o snapshot aparece na listagem do repositório;
3. o número de arquivos processados é o esperado.

O `restic check` depois de cada backup é opcional (`verificarAposBackup`).

## Configuração (uma vez)

Pré-requisito: instalar o restic e conferir a assinatura ou o checksum do release oficial.

1. Escolha o repositório. Para começar, um disco externo: `/Volumes/<disco>/rickos-restic`. Destinos remotos
   (SFTP, S3, B2, rclone) funcionam do mesmo jeito; veja a documentação do restic.
2. Gere a senha e guarde-a no Keychain **e** no seu gerenciador de senhas. Sem ela o backup não abre, e não
   existe recuperação de senha.
   ```bash
   security add-generic-password -s rickos-backup -a principal -w "$(openssl rand -base64 32)"
   ```
   Para guardar no gerenciador, leia-a uma vez com `security find-generic-password -s rickos-backup -a principal -w`.
3. Crie `<dados>/backup/config.json` com permissão 600. A senha **não** vai nesse arquivo:
   ```json
   {
     "formato": 1,
     "ativo": true,
     "restic": {
       "binario": "/opt/homebrew/bin/restic",
       "repositorio": "/Volumes/<disco>/rickos-restic",
       "senha": { "tipo": "keychain", "servico": "rickos-backup", "conta": "principal" },
       "limiteMs": 7200000
     },
     "intervaloHoras": 24,
     "retencao": { "diarios": 7, "semanais": 4, "mensais": 12, "automatica": true },
     "verificarAposBackup": false
   }
   ```
   Alternativa ao Keychain: `"senha": { "tipo": "arquivo", "caminho": "<arquivo 600 fora da pasta de dados>" }`.
4. Inicialize o repositório: `npm run backup -- inicializar` (no Stable, `node dist-server/backup.js inicializar`).

O processo do restic recebe um ambiente mínimo. A senha chega por `RESTIC_PASSWORD_COMMAND`
(`security find-generic-password … -w`) ou por `RESTIC_PASSWORD_FILE`, nunca por argumento nem por
`RESTIC_PASSWORD`. Erros mostrados na interface, no estado e no log saem sem o caminho do repositório e sem
nada que pareça segredo.

## Uso

* **Agendado:** com `ativo: true` e `intervaloHoras > 0`, o servidor confere a cada 15 min se o último sucesso
  está velho. Uma falha não é repetida antes de 1 h, para não insistir em laço contra um destino fora do ar, e
  vira notificação. O app continua funcionando.
* **Manual:** em Configurações → Dados, "Fazer backup agora". Esse botão só funciona no próprio computador,
  porque `backup:executar` é um canal só local. Pela linha de comando, com o servidor **parado**:
  `npm run backup -- executar`. Se o servidor estiver rodando, o CLI recusa por causa da trava do banco.
* **Antes de atualizar ou de uma operação destrutiva:** `executar --motivo pre-atualizacao` ou
  `--motivo pre-operacao`. Esses snapshots levam a tag `preservar`.
* **Estado:** `npm run backup -- estado`, ou o painel em Configurações. Mostra última tentativa, último sucesso
  e erro sanitizado.
* Só um backup roda por vez: há uma trava em `backup/execucao.lock`, e um segundo pedido é recusado.

## Retenção

Fica a cargo do restic (`forget --prune`), com a política `--keep-daily 7 --keep-weekly 4 --keep-monthly 12`.
Ela também preserva:

* `--keep-last 1`: o mais recente fica sempre;
* `--keep-tag preservar`: snapshots pré-migração e pré-operação **nunca** são apagados pela retenção, só à mão.

Para aplicar a retenção à mão: `npm run backup -- retencao`.

## Verificação periódica

1. **Semanal:** `restic -r <REPO> check`, que confere a estrutura.
2. **Mensal:** `restic -r <REPO> check --read-data-subset 10%`, que lê os dados de verdade.
3. **Trimestral:** um exercício de recuperação completo, seguindo o runbook abaixo.

## Backup remoto (fora do Mac)

O repositório local continua sendo o principal. Com `remoto` no `config.json`, depois de cada backup agendado ou
manual bem-sucedido o rickOS roda `restic copy`: os snapshots que ainda não estão no remoto vão para lá, já
criptografados pelo restic (o destino só vê blocos cifrados). Os snapshots `pre-atualizacao`/`pre-operacao` não
esperam a rede e seguem no próximo backup agendado. Uma falha na cópia vira aviso e notificação, e o backup local
continua valendo. **Não há retenção no remoto:** nada é apagado lá (a deduplicação mantém o crescimento pequeno).
Ligar a retenção remota é uma decisão sua.

Destino usado: Google Drive pelo [rclone](https://rclone.org/drive/), sem o app do Google Drive e sem
espelhamento local. A senha é a mesma do repositório local (o mesmo item do Keychain).

Configuração (uma vez). No Stable, `B` abaixo é
`RICKOS_ENV=stable RICKOS_DATA_DIR="<dados>" ~/rickOS-stable/node ~/rickOS-stable/atual/dist-server/backup.js`:

1. `brew install rclone`.
2. **No seu terminal** (o token do Google fica em `~/.config/rclone/rclone.conf` e não deve passar por agente):
   `rclone config create rickos-gdrive drive scope=drive.file`. O navegador abre o login do Google. Com
   `drive.file`, o rclone só enxerga os arquivos que ele mesmo criou.
   Se o Google responder `Error 403: rate_limit_exceeded`, o cliente OAuth compartilhado do rclone esgotou a cota.
   Crie o seu ([rclone.org/drive/#making-your-own-client-id](https://rclone.org/drive/#making-your-own-client-id)):
   projeto no Google Cloud, Google Drive API ativada, tela de consentimento "Externo" **publicada em produção**
   (em teste, o token expira em 7 dias; `drive.file` não exige verificação) e um cliente "App para computador".
   Depois rode `rclone config` (interativo, para o segredo não ficar no histórico do shell) e informe
   `client_id`, `client_secret` e o escopo `drive.file`.
3. `B remoto-configurar rclone:rickos-gdrive:rickos-restic`.
4. `B remoto-inicializar`. Cria o repositório remoto com os parâmetros de fragmentação do local, para deduplicar.
5. `B remoto-copiar`. A primeira cópia leva todos os snapshots; as seguintes, só os novos.
6. `B remoto-provar`. Restaura o snapshot mais recente **do remoto** numa pasta temporária 700, confere
   manifesto, SHA-256, `integrity_check` e schema, apaga a pasta e imprime só o resultado. Repita a cada trimestre.

`B estado` mostra `ultimaCopiaRemota` e `ultimaProvaRemota`.

### Perda total do Mac

Guarde fora do Mac, sob seu controle:

1. a **senha do backup** (gerenciador de senhas e uma cópia offline, por exemplo impressa);
2. o acesso à **conta Google** (com os códigos de recuperação da verificação em duas etapas);
3. o nome do repositório: `rickos-restic`, na raiz do Drive.

Num Mac novo: `brew install restic rclone`; `rclone config create rickos-ler drive scope=drive.readonly` (leitura
de todo o Drive, o que funciona mesmo que o cliente OAuth seja outro); depois siga o runbook abaixo com
`<REPO> = rclone:rickos-ler:rickos-restic`. Sem o rclone, baixe a pasta `rickos-restic` pelo drive.google.com e use
`<REPO> = <pasta baixada>`.

## Recuperação numa máquina nova (runbook)

Você precisa do repositório (disco, ou o remoto da seção anterior) e da senha do gerenciador de senhas. O rickOS não é
necessário para os passos 1–5.

1. Instale o restic (e o `sqlite3`, que já vem no macOS).
2. Liste os backups: `restic -r <REPO> snapshots --tag rickos`. A senha é pedida no terminal.
3. Restaure para uma pasta **nova e vazia**, nunca por cima de dados existentes:
   `restic -r <REPO> restore <SNAPSHOT> --target ~/rickos-recuperado`
4. Vá até a pasta que contém `MANIFESTO.json`: `cd "$(dirname "$(find ~/rickos-recuperado -name MANIFESTO.json)")"`.
5. Confira o conteúdo restaurado:
   * `shasum -a 256 -c SHA256SUMS`: todas as linhas devem dar `OK`;
   * `sqlite3 dados/timetracker.db 'PRAGMA integrity_check'`: deve responder `ok`;
   * `sqlite3 dados/timetracker.db 'PRAGMA user_version'`: deve bater com `schema` no `MANIFESTO.json`.

   Com o rickOS disponível, `npm run backup -- verificar-restauracao <pasta>` faz as três checagens de uma vez.
6. Instale o rickOS com schema **maior ou igual** ao do backup (ver `docs/operacao/stable.md`).
7. Mova a pasta `dados/` para o lugar definitivo e marque-a como Stable:
   `RICKOS_ENV=stable RICKOS_DATA_DIR=<pasta> node dist-server/ambiente.js adotar-stable --backup-validado`
8. Suba o Stable apontando para ela e confira `/api/health`: `ambiente` deve ser `stable` e `persistencia`
   deve ser `ok`.
9. Refaça o que não vem no backup:
   * pareamento do celular, que usa uma `access.key` nova;
   * hook do Claude Code;
   * login do ChatGPT;
   * sessões no navegador.

   Restaurar a pasta em outro caminho também exige refazer o login do ChatGPT, porque a conta no Keychain é
   derivada do caminho.

Se algo falhar no passo 5, não use essa restauração. Tente um snapshot anterior (`restic snapshots`) e
registre qual falhou.

## O que este backup não garante

* No macOS, o `fsync` não força o cache do disco. Uma queda de energia logo depois da captura pode perder a
  última gravação.
* Um backup só é confiável depois que um exercício de recuperação dele passou.
* O exercício automatizado (`server/__tests__/backup.test.ts`) usa um restic **simulado**. A integração com o
  executável real está em `backup-restic-real.test.ts` e só roda com `RICKOS_TESTE_RESTIC=<executável>`.
