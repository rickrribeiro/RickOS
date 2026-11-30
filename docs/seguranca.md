# Segurança do servidor rickOS (P0, 2026-11-29)

## O problema (antes)

Com o servidor em modo local (`127.0.0.1`, sem `RICKOS_TOKEN`), que é o padrão no desktop e na web local:
- `requireAuth` não fazia nada;
- o CORS (e o SSE) ecoava **qualquer** `Origin`;
- o token, quando existia, ia em query string (`/api/events?token=`, downloads, anexos);
- o preload entregava o token ao renderer;
- o desktop carregava a UI por `file://` (Origin `null`);
- não havia validação de Host.

Consequência: **qualquer site aberto no navegador da máquina** conseguia chamar `http://127.0.0.1:4318/api/rpc/*`, ler as respostas e alterar dados. Valia para todos os módulos (finanças, mensagens, memória, credenciais salvas) e também para o fluxo de eventos ao vivo (SSE).

**Logs:** o Fastify roda sem log de acesso, então não há como saber se isso foi explorado. Os logs disponíveis (`~/Library/Logs/rickOS/server.log`, `build.log` e `app-install.log`) foram revistos, sem nenhuma ocorrência suspeita. Isso não prova ausência. Daqui em diante, as recusas ficam registradas (ver abaixo).

## Superfície mapeada

| Superfície | Rota / mecanismo | Antes | Agora |
|---|---|---|---|
| RPC (leitura e escrita de tudo) | `POST /api/rpc/:canal` | aberto em modo local | sessão (cookie) ou Bearer |
| Eventos ao vivo | `GET /api/events` (SSE) | aberto; CORS refletido; token em query | sessão (cookie) ou Bearer; CORS só para origem permitida |
| Download do banco | `GET /api/export/db` | aberto; token em query | sessão ou Bearer |
| Anexos de Estudos e de Mensagens | `GET /api/estudos/anexo/:f`, `/api/chats/asset` | aberto; token em query | sessão ou Bearer |
| Uploads | via RPC (base64) | aberto | sessão ou Bearer |
| Agente do Beeper | `POST /api/chats/agent/*` | token opcional + chave do agente | chave do agente (obrigatória) + Host |
| OAuth do Google | `GET /api/google/callback` | público (com `state`) | público (com `state`) + Host |
| Saúde | `GET /api/health` | público | público (sem dados) + Host |
| Front estático | `/` | público | público + Host |
| WebSockets | — (não existem no servidor; o WS do Beeper é de saída, no agente) | — | — |
| Electron IPC | `desktop:serverUrl`, `desktop:notify`, `desktop:openExternal` (valida esquema); **`desktop:token`** | o token ia ao renderer | `desktop:token` **removido**; janela só navega na própria origem |
| Integrações de IA | Prompt Runner, motores (CLI local) | atrás do RPC | atrás do RPC autenticado |
| Hook do Claude (SessionEnd) | script gerado → RPC | token embutido no script (vazio em modo local) | lê a credencial de `hooks/hook.key` (0600); regravado no boot |

## Modelo novo (`server/seguranca.ts`, guarda central `onRequest`)

### Chave de acesso
- É o `RICKOS_TOKEN`, ou, sem ele, `access.key` (0600) no diretório de dados, criada uma vez.
- **Fail-closed:** se a chave não puder ser lida ou criada, o servidor não sobe.

### Navegador (web, PWA, renderer do Electron)
- **Sessão por cookie** `rickos_sid_<porta>`: `HttpOnly`, `SameSite=Strict`, `Secure` em https, 30 dias.
- **Abertura:** `POST /api/session { chave }`. O id é guardado só como sha256 em `sessions.json` (0600).
- **Limites:** 10 falhas em 10 min por IP → 429. Logout em `DELETE /api/session`.
- A chave nunca fica no navegador.

### Fora do navegador
O main do Electron, a CLI, o setup do Beeper e o hook usam `Authorization: Bearer <chave>`, **só no header**.

**Credencial em query string não é mais aceita.**

### Host
Allowlist:
- `127.0.0.1`, `localhost` e `[::1]` na porta do servidor;
- o host da URL pública;
- os IPs desta máquina na porta, quando ligado em `0.0.0.0`;
- `RICKOS_ALLOWED_HOSTS`.

Qualquer outro Host recebe 403, inclusive no front estático. É isso que barra DNS rebinding.

### Origin e CORS
- **Allowlist:** as mesmas origens, mais `RICKOS_ALLOWED_ORIGINS`.
- **Electron em dev:** a origem do renderer, passada pelo processo que embute o servidor.
- **`npm run dev:web`** (`RICKOS_DEV_WEB=1`): só as duas origens do Vite.
- **`null` é recusado** e o CORS nunca reflete origem desconhecida.
- **Validação no boot:** valor inválido impede o servidor de subir.

### CSRF
Com cookie:
- método que altera exige `Origin` **presente e permitido**;
- GET exige `Sec-Fetch-Site` `same-origin`/`none` (ou Origin permitido).

Requisições "simples" (`text/plain`, form) de outra origem são recusadas antes do handler.

### Ausência de Origin não autentica
Sem cookie válido ou Bearer, a resposta é 401.

### Bootstrap da sessão
- **Desktop:** o main troca a chave por um cookie e o injeta no armazenamento da janela. A interface é carregada **do próprio servidor** (mesma origem); em dev, do Vite com proxy de `/api`. O renderer nunca vê a chave.
- **Navegador local:** cola uma vez a chave de `npm run chave`.
- **Celular ou VPS:** cola uma vez o `RICKOS_TOKEN`.

### Registro de recusas
Uma linha por minuto por padrão: código, motivo, método, rota **sem query string**, IP, Origin e Host. Nunca credenciais.

## Credenciais do Sign in with ChatGPT
- **Chave das credenciais fora do disco do app:**
  - **macOS:** Keychain do usuário, via `security -i`, com o segredo pelo stdin e nunca em argv.
  - **Linux:** Secret Service (`secret-tool`).
  - **Sem cofre:** conexão recusada (fail-closed), salvo `RICKOS_SIWC_CHAVE_EM_ARQUIVO=1`.
- **Formato antigo:** `credenciais.enc`, com a chave do app no mesmo diretório. É detectado e **não é migrado em silêncio**: só sai por "Desconectar" (que revoga na OpenAI e apaga) ou por uma nova conexão.
- **Fora de backups, exports e bundles:**
  - tokens nunca vão ao banco, então snapshots, "Exportar banco" e bundles de Estudos não os contêm (teste);
  - a chave mora no cofre do sistema;
  - os arquivos `chatgpt/*` só aparecem numa cópia do diretório de dados inteiro, e sem a chave do cofre não abrem (teste).
- **Concorrência:**
  - refresh serializado no processo e por trava de arquivo entre processos, com releitura antes de gastar o refresh token rotativo;
  - desconectar invalida o refresh em andamento (época), espera ele terminar e revoga dentro da trava;
  - um callback que termina depois de cancelar não grava nada.

## Testes (instância isolada, dados fictícios)

`server/__tests__/seguranca-http.test.ts` sobe um servidor real (diretório temporário, porta aleatória) e testa:
- **Chave e sessão:**
  - chave 0600 que não aparece no `/api/health`;
  - login errado → 401;
  - cookie HttpOnly/Strict/por porta, sem a chave na resposta;
  - login de outra origem → 403;
  - fluxo do Electron (main sem Origin → cookie → renderer com Origin da interface).
- **Negativos:**
  - sem credencial: RPC, SSE, export, anexos → 401;
  - token inválido, token em query, sessão expirada → 401, e a chave nunca no log;
  - origens externas, `null` e loopback em outra porta → 403 sem CORS (mesmo com credencial válida);
  - Host externo e DNS rebinding → 403 (inclusive o estático);
  - preflight externo → 403; permitido → 204 só para a origem;
  - `text/plain` de outra origem e form com cookie sem Origin → recusados, e **nada é gravado**;
  - SSE sem credencial, com cross-site ou de outra origem → recusado; mesma origem recebe eventos;
  - agente sem chave → 401;
  - 11 logins errados → 429;
  - logout invalida o cookie.
- **Política:** origem inválida impede subir; dev:web libera só as duas origens do Vite; PWA em `0.0.0.0` usa os IPs da máquina e a URL pública.

**No navegador (Playwright, instância isolada em 4399/5399, desktop e 390 px):**
- tela de login, chave errada recusada;
- cookie HttpOnly/Strict, nada em `localStorage`, `document.cookie` vazio;
- SSE só depois do login, sem erros.

**Ataque real** de páginas em `http://127.0.0.1:5455` (mesmo site) e `http://localhost:5455` (outro site):
- RPC, export e SSE bloqueados;
- requisição `no-cors` não gravou nada.

## O que muda no uso
- **Desktop (`TimeTracker.app`):** precisa de `npm run build` (o `dist-electron/` é versionado e não foi regerado aqui, porque já havia mudanças locais nele).
- **Serviço real em 4318:** ainda roda o código antigo e **continua vulnerável até ser reiniciado** com esta versão.
- **Navegador e celular:** pedem a chave uma vez.
- **Hook do Claude:** é regravado no boot.
- **Setup do Beeper:** lê `access.key` quando não há `RICKOS_TOKEN`.

## Riscos residuais
- **Outro processo local:** cookies não são isolados por porta. Um servidor malicioso em outra porta de `127.0.0.1` receberia o cookie se o navegador fosse até ele. Mas não consegue usá-lo contra o rickOS a partir do navegador (Origin bloqueado), e um processo local já teria acesso ao diretório de dados (mesmo usuário).
- **`secret.key`** (segredos gerais da tabela `settings`) continua no diretório de dados. Movê-la para o cofre afeta o modo servidor e o celular e é uma decisão à parte. As credenciais do SIWC já não dependem dela.
- **HTTP na rede local (celular sem HTTPS):** cookie e chave trafegam sem cifra na LAN. Para fora de casa, use HTTPS (VPS atrás de proxy).
- **Electron:** o fluxo foi testado no protocolo e no navegador, mas a janela do Electron não foi aberta nesta etapa (o build versionado não foi regerado).
- **Time Machine e backups do sistema:** não foram alterados (configuração global). Cópias completas do diretório de dados incluem `access.key`, `secret.key` e `chatgpt/` cifrado (cuja chave está no cofre).

## Privacidade no repositório (público)

O código é público; os dados são do usuário. A política completa está no `CLAUDE.md` ("Privacidade: o repositório
é PÚBLICO") e vale para todos os módulos: nenhum dado pessoal real (links, abas, exportações, conteúdo ou
estatísticas do banco, conversas, memórias, finanças, screenshots, transcripts, caminhos e configurações da máquina,
credenciais) entra em commit; documentação e testes usam dados sintéticos.

Verificação complementar: `npm run check:privacy` (stage) ou `npm run check:privacy -- --range origin/main..HEAD`
(intervalo ainda não publicado), em `scripts/checar-privacidade.mjs`. Ela barra bancos, backups, `.env`, chaves,
JSONL, exportações de navegador, `docs/screenshots/`, segredos com formato conhecido, e-mails não sintéticos e
caminhos de home com nome de usuário; avisa sobre IPs privados, mídia e URLs de domínio real em testes. Os padrões
são genéricos: o script nunca contém dados reais do usuário. Ele não substitui a leitura do diff.
