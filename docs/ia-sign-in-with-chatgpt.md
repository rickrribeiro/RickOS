# Sign in with ChatGPT: viabilidade e prova de conceito

**Objetivo:** obter dentro do rickOS a qualidade pedagógica do ChatGPT Web, fazendo inferência direta na Responses API com a assinatura ChatGPT do usuário. Usa só o fluxo oficial "Sign in with ChatGPT" (SIWC, *ChatGPT plan usage*). Não usa endpoints privados, cookies, scraping, automação da interface nem credenciais do Codex.

Fontes lidas em 2026-11-29:
- quickstart;
- token-sharing-open-source, com as páginas sign-in (cópia `.md` integral), models-and-inference, preview-limitations, errors-and-recovery, profiles-and-sessions, token-reference e self-hosted-vms;
- ui-ux-guidelines;
- o artigo do cookbook;
- os guias gerais da Responses API sobre reasoning, structured outputs e streaming.

## Fase 1: análise

| Tema | O que a documentação diz | Situação no rickOS |
|---|---|---|
| Elegibilidade | Cookbook: "ChatGPT plan usage is available to open-source projects, personal projects that run locally, and selected private apps". Apps pagos ou "remotely hosted" vão para a lista de espera. Usuário Plus ou Pro. | **Elegível como projeto pessoal que roda localmente.** O repositório é público, mas não tem LICENSE, então não é "open source" no sentido formal. O uso pelo celular via VPS pode contar como "remotely hosted"; a documentação não decide, então a POC fica local. |
| Registro do cliente | Não há endpoint separado: o próprio authorize registra, com `client_id=dynamic_agent_client`, `agent_name_hint` e `ext_agent_host_id`. O callback devolve o client_id emitido (`oaiapp_…`), que deve ser guardado e reusado. | Implementado: host id `urn:uuid` por instalação, client_id emitido salvo e `agent_name_hint=rickOS` só no registro inicial. |
| Autenticação | PKCE S256; `state` e `nonce` novos a cada tentativa; callback HTTP em `127.0.0.1` (nunca `localhost`), em que só a porta pode variar; mesmo `redirect_uri` no authorize e na troca; `resource=https://api.openai.com/v1`. | Implementado: porta 1455, ou outra livre se ocupada. A URL do authorize **não** leva `id_token_hint`, porque passa pelo front para abrir o navegador. |
| Permissões | Escopos `openid profile email` + `offline_access resource.invoke chatgpt.tokens.use.direct`. Inferência só se `chatgpt.tokens.use.direct` foi concedido. | Sem esse escopo, nenhum token é guardado e a inferência é bloqueada. |
| Validação | id_token: assinatura pelo JWKS publicado, iss, aud = client_id emitido, exp e nonce. | JWKS e issuer vêm do discovery (`/.well-known/openid-configuration`). RS256/ES256. |
| Tokens | Access token de 1 h; refresh token de 30 dias, rotacionado a cada refresh; refreshes serializados; revogação pelo `revocation_endpoint`. Guardar em armazenamento local protegido, nunca no navegador, em logs ou em URLs. | Arquivo `chatgpt/credenciais.enc`: AES-GCM com a chave do app, gravação atômica, 0600, fora do banco e do bundle. Refresh serializado. Erros terminais (`invalid_grant`, `refresh_token_reused`…) apagam os tokens. Sair revoga e mantém registro e host. |
| Modelos | `GET /v1/models` com o bearer; usar `models[]` com `visibility == "list"` e passar o `slug`. O catálogo depende da conta. | Listados na tela; esforços aparecem se a conta informar (`supported_reasoning_levels`). |
| Reasoning effort | Os guias da Responses API documentam `reasoning: { effort }` (valores por modelo: none, minimal, low, medium, high, xhigh, max). As páginas do SIWC **não o citam nem como aceito nem como proibido**. | Enviado só quando escolhido. Se a rota recusar, aparece `subscription_sharing_unsupported_capability` com o `param`, sem nova tentativa. **A confirmar empiricamente.** |
| Structured Outputs | `text.format = { type: "json_schema", name, schema, strict: true }` está nos guias gerais; o SIWC não o cita. | Enviado só quando a chamada tem contrato (`schemaSaida`). O contrato `json-markdown` é compatível com o modo strict. **A confirmar empiricamente.** |
| Restrições da rota | Obrigatório `store: false` e `stream: true`. Proibidos: `max_output_tokens`, `background`, `temperature`, `top_p`, `metadata`, `user`, `previous_response_id`, entre outros. System vai em `instructions`. | O corpo é montado em um único lugar (`corpoResponses`) e o teste confere o que vai e o que nunca vai. **Sem `max_output_tokens` e sem `background`**: uma aula longa precisa caber num único stream. |
| Streaming | Sucesso **só** com `response.completed`. `response.failed`, `response.incomplete` e stream cortado são erros. | Implementado. O texto chega ao vivo por SSE do app (`chatgpt:delta`). |
| Cancelamento | Não há endpoint (sem background). | Abort da requisição HTTP. |
| Limites | `subscription_sharing_usage_limit_exceeded` (429, inclusive no meio do stream) pausa e manda para chatgpt.com/settings/usage. A OpenAI "does not silently switch the request to another billing path". No Plus, o limite de 5 h é compartilhado com o ChatGPT. | Erros documentados viram mensagens claras, com código, param e request id. **Não há fallback para API paga.** |
| Electron e PWA | Tokens no processo confiável; o renderer não recebe tokens. Callback em 127.0.0.1 da máquina do navegador. | O servidor do rickOS (o main no desktop, o Fastify na web) é o processo confiável. Conectar só funciona no computador onde o servidor roda; o celular usa a conta já conectada pelo backend. |
| Reuso | — | Motor novo `chatgpt` na factory existente (`criarMotor`). Claude Code e Codex não foram tocados. Catálogo e guardrail cobrem as chamadas. Não é o padrão de nenhuma chamada. |

**Conclusão:** viável para uso **local e pessoal**, que é o que a POC cobre. Antes de adotar, falta confirmar:
1. **reasoning effort** e **text.format/json_schema** nessa rota, empiricamente, na primeira chamada real;
2. se aulas longas cabem num único stream sem `max_output_tokens`;
3. se o uso pelo celular via VPS conta como "remotely hosted" (pergunta para a OpenAI).

## Fase 2: prova de conceito

| Peça | Arquivo |
|---|---|
| Conta: OAuth, registro, PKCE, id_token, armazenamento, refresh, revogação, modelos | `server/ia/chatgpt/conta.ts` |
| Motor (Responses API, SSE, erros) | `server/ia/motores/chatgpt.ts` |
| Execuções da POC (só metadados + texto em memória) | `server/ia/chatgpt/poc.ts` |
| RPC `chatgpt:*` (nenhum devolve token) | `server/ia/chatgpt/rpc.ts` |
| Chamada do catálogo | `shared/prompts/ia/chatgptPoc.ts` (`ia.chatgptPoc`: só o texto digitado, sem contexto pessoal nem memória) |
| Motor por execução | `executarChamada(id, dados, { motor })`, só entre os motores aceitos pela chamada |
| Tela | Configurações → Integrações → **ChatGPT (assinatura)**: "Continuar com o ChatGPT", aviso de uso do plano (texto das diretrizes), "Gerenciar uso", modelos, effort, mensagem com streaming, metadados e desconectar |
| Testes (sem rede) | `server/ia/__tests__/chatgpt.test.ts` |

O Lesson Author V1.1 (`estudos.v2.aulaV11`) ganhou o `chatgpt` como **alternativa**, não como padrão, para a Fase 3. O prompt é o mesmo e só muda o motor.

## Fase 3: teste pedagógico focal (2026-11-28, executado)

Script de teste focal `server/estudos/v2/testeChatgpt.ts` (removido na limpeza pré-merge; consultável no histórico até o commit `191fc2e`):
- uma geração com o Lesson Author V1.1;
- a mesma fixture e o **mesmo prompt efetivo** das Amostras 1–3 (sha256 `f7e413d2…`, conferido antes de chamar);
- Responses API direta com o plano ChatGPT, sem Codex;
- envelope por `text.format` json_schema strict;
- sem Memória Pessoal e sem gravar no banco (o hash do banco da instância ficou igual).

| | Amostra 4 (ChatGPT direto) | Amostras 1–2 (Codex, mesmo modelo) |
|---|---|---|
| Modelo pedido / efetivo | gpt-6.2-astra / **gpt-6.2-astra** (informado pela resposta) | gpt-6.2-astra (só o pedido; o Codex não informa) |
| Effort | medium (**aceito pela rota**) | medium e high |
| `text.format` json_schema strict | **aceito**; envelope válido na primeira tentativa | `--output-schema` |
| Duração | ~109 s | ~123–135 s |
| Tokens de entrada / saída | 4.033 / 3.438 | 9.134 / ~4.000 |
| Tokens de raciocínio reportados | 0 | 0 |
| Tamanho e recursos | ~14,8 mil caracteres · 1 Mermaid, 1 callout, 3 blocos de código | ~17,5 mil caracteres · 1 Mermaid, 1 callout, 0–1 study-block |

**Leitura técnica (não pedagógica):**
- A entrada direta é ~5 mil tokens menor: é o que o Codex injeta além do prompt.
- O formato e o tamanho da Amostra 4 ficaram próximos dos das Amostras 1–2, e longe da Amostra 3 (ChatGPT Web: ~52 mil caracteres, 15 diagramas, 6 blocos).
- A diferença para o ChatGPT Web não parece vir do Codex. Hipóteses abertas:
  - o modelo ou modo usado na interface web;
  - o harness/system prompt do ChatGPT Web;
  - o esforço efetivo.
- Uma amostra não prova causalidade, e a avaliação pedagógica é do estudante.

O resultado foi importado como **Amostra 4** (U03, versão 4) na instância isolada.

## Investigação focal da qualidade (2026-11-28)

### 1. Catálogo real (`GET /v1/models`, conta conectada)
A resposta é `{ models: [...] }`, com 12 modelos e 57 campos por modelo. É a mesma estrutura do catálogo do Codex: tem campos como `apply_patch_tool_type`, `include_skills_usage_instructions`, `base_instructions` e `model_messages`. Os textos longos, como as instruções-base, **não** foram gravados.

| slug | display_name | visibilidade | reasoning (padrão · aceitos) | `supports_reasoning_effort_updates` | contexto |
|---|---|---|---|---|---|
| gpt-6.2-sol | GPT-6.2-Sol | list | low · low…ultra | true | 500k |
| gpt-6.2-astra | GPT-6.2-Astra | list | low · low…ultra | true | 272k |
| gpt-6.1-terra | GPT-6.1 Terra | list | low · low…ultra | true | 500k |
| gpt-reserve | GPT-Reserve | **hide** | medium · low…max | false | 272k |
| gpt-6.1-sol | GPT-6.1-Sol | list | low · low…ultra | true | 500k |
| gpt-6-astra | GPT-6-Astra | list | low · low…ultra | true | 272k |
| gpt-6-sol | GPT-6-Sol | list | medium · low…ultra | true | 272k |
| gpt-6-luna | GPT-6-Luna | list | medium · low…max | true | 272k |
| gpt-5.6-sol | GPT-5.6-Sol | list | low · low…ultra | false | 272k |
| gpt-5.6-terra | GPT-5.6-Terra | list | medium · low…ultra | false | 272k |
| gpt-5.6-luna | GPT-5.6-Luna | list | medium · low…max | false | 272k |
| codex-auto-review | Codex Auto Review | **hide** | medium · low…max | false | 272k |

Capacidades comuns aos 12:
- entrada `text` + `image`;
- `support_verbosity: true` com **`default_verbosity: "low"`**;
- `use_responses_lite: true`;
- `supported_in_api: true`;
- `supports_reasoning_summaries: true` (`default_reasoning_summary: "none"`);
- busca na web do tipo `text_and_image`, sujeita à política da conta.

### 2. Auditoria das métricas
- **Causa do "0":** o motor convertia `reasoning_tokens` ausente em `0` (`?? 0`).
  - Agora o `usage` original do `response.completed` é registrado íntegro: `usageBruto`, só números.
  - A POC mostra "não informado" quando o campo falta.
  - O motor Codex tem o mesmo padrão (`reasoning_output_tokens ?? 0`). Não foi alterado: o motor existente fica intocado nesta etapa.
- **Corpo enviado** (prompt por hash, sem credenciais): `model`, `store: false`, `stream: true`, `input` = prompt de 18.253 caracteres (sha `f7e413d2…`), `reasoning: { effort }` e `text.format` json_schema strict. Sem `instructions` e sem `verbosity`.
- **Eco do provedor** no objeto final:
  - `reasoning: { effort: "high", context: "all_turns", summary: null, mode: "standard" }`;
  - `text.verbosity: "medium"`, padrão do servidor porque não foi enviado. O catálogo diz `default_verbosity: "low"`, que é o que um cliente como o Codex aplica;
  - `text.format` ecoado com o schema;
  - `temperature: 1`, `top_p: 1`;
  - `prompt_cache_retention: "24h"`.
- **Zero × ausente × não suportado:**

| Amostra | Modelo e effort | `output_tokens_details.reasoning_tokens` | Itens de raciocínio no `attribution` |
|---|---|---|---|
| 5 | Sol high | **1.032** (presente) | dois itens `rs_…`, 516 tokens cada |
| 6 | Astra high | **0** (presente, informado) | nenhum |
| 4 | Astra medium | registrada antes da correção; o `?? 0` não permite distinguir | — |

  A rota aceitou o effort nas duas: não houve "não suportado".
- **Eventos do stream:** `response.created`, `in_progress`, `output_item.added/done`, `content_part.added/done`, `output_text.delta/done`, `response.metadata` e `completed`. Não houve eventos de resumo de raciocínio, porque `summary: null`.

### 3. Amostras 5 e 6 (mesma fixture, mesmo prompt `f7e413d2…`, mesmo schema strict)

| | Amostra 5 | Amostra 6 |
|---|---|---|
| Pedido → efetivo | gpt-6.2-sol high → **gpt-6.2-sol** | gpt-6.2-astra high → **gpt-6.2-astra** |
| Duração | ~102 s | ~113 s |
| Entrada / saída / raciocínio | 4.033 / 4.999 / 1.032 | 4.033 / 3.802 / 0 |
| Tamanho | ~17,1 mil caracteres | ~16,7 mil caracteres |
| Mermaid · study-block · código · callout · tabelas | 1 · 0 · 4 · 1 · 1 | 1 · 0 · 2 · 1 · 2 |

As duas foram importadas na U03 (versões 5 e 6) e renderizam sem fallback no desktop e no celular.

**Leitura técnica:**
- Effort e modelo, nas combinações testadas, não aproximaram o formato da Amostra 3 (~52 mil caracteres, 15 diagramas, 6 blocos).
- A verbosidade `low` do catálogo (Codex) × `medium` (direto) também não explica sozinha: as Amostras 4–6 já rodaram em `medium`.
- Hipóteses que sobram para a Amostra 3:
  - modelo ou modo da interface web, não identificado;
  - system prompt e harness do ChatGPT Web;
  - `verbosity: high`.
- A avaliação pedagógica é do estudante.

### 4. VPS
O guia oficial `self-hosted-vms` foi relido em Markdown integral:
- **Escopo:** "run an **open-source** app on a remote virtual machine".
- **Fluxo:** OAuth **local**, com o callback 127.0.0.1 do computador do navegador. Depois, o arquivo de credenciais protegido é transferido por canal seguro (SSH), com um `ext_agent_host_id` próprio da VM, que passa a ser dona dos refreshes.
- **Lacuna declarada:** "host-specific usage attribution and revocation … for transferred sessions are not yet available".

Elegibilidade:
- O plano vale para "open-source projects, **personal projects that run locally**, and selected private apps".
- "Paid or **remotely hosted** app" vai para a lista de espera.
- Nenhuma página define "remotely hosted" nem exige licença para "open source".

**Enquadramento do rickOS:**
- **Instalação no computador do usuário:** projeto pessoal que roda localmente, elegível.
- **VPS do próprio usuário:** não é um serviço comercial para terceiros, mas também não é "local".
  - O guia de VM é escrito para apps **open-source**.
  - O repositório é público **sem licença**, então juridicamente não é open source.
  - Para enquadrar a VPS com segurança: (a) adotar uma licença open-source, decisão do dono do repositório, ou (b) perguntar à OpenAI pelo formulário de interesse.
- **Nada foi implementado para a VPS:** nem transferência de credenciais, nem inferência remota.

### 5. Revisão de segurança

| Ponto | Situação | Ação |
|---|---|---|
| Chave das credenciais | Tokens cifrados com AES-GCM pela `secret.key` do app. A chave fica **no mesmo diretório de dados** (0600; diretório real 0700). A cifra protege contra vazamento **isolado** do arquivo (backup parcial, cópia, export), **não** contra quem lê o diretório de dados inteiro (malware do usuário, backup completo como o Time Machine). | Recomendado: no desktop, guardar a chave no Keychain via `safeStorage` do Electron. No servidor, depende da proteção do disco (FileVault/LUKS). Não implementado nesta etapa. |
| Refresh × revogação × desconexão | Defeito encontrado: um refresh em andamento podia regravar a sessão depois de "Desconectar". Também havia risco de dois processos (servidor e script) gastarem o mesmo refresh token rotativo. | **Corrigido:** contador de época, desconexão que espera o refresh, trava `refresh.lock` entre processos com releitura. Com testes. |
| Autorização dos RPCs | **Problema anterior, do app inteiro:** o servidor ecoa qualquer `Origin` no CORS e, em modo local, não exige token. Qualquer site aberto no navegador consegue chamar `127.0.0.1:4318/api/rpc/*` e ler as respostas, e o mesmo vale para o SSE `/api/events`. | **Mitigado só para `chatgpt:*`:** Origin ausente/`null`/loopback/URL pública e Host loopback, o que barra site externo e DNS rebinding. Resta o Origin `null` de um iframe sandbox. **Recomendado para o app todo:** token também no modo local (o desktop já recebe pelo preload) e CORS só para origens conhecidas. |
| Callback OAuth | Só `127.0.0.1`, porta efêmera se 1455 estiver ocupada, `state` de 256 bits, PKCE, uma conexão pendente por vez, expiração de 10 min, caminho fixo. Defeito: a página refletia mensagens sem escapar HTML. | **Corrigido:** HTML escapado, CSP `default-src 'none'`, `no-referrer`, `nosniff`. |
| Logs, backups e exports | Nenhum `console.log` nos módulos. Erros com código e status, sem token. O Fastify roda sem logger. Tokens nunca vão ao banco (teste), então snapshots, "Exportar banco" e bundles de Estudos não os contêm. `ai_usage` guarda só modelo e contagens. | O diretório `chatgpt/` e a `secret.key` só aparecem em cópias do **diretório de dados inteiro**. |
| Usuários e perfis | App de um usuário. Uma sessão por instalação, presa ao `sub` registrado (outra conta é recusada). Cada diretório de dados tem host, registro e credenciais próprios. | Para trocar de conta, hoje é preciso apagar `chatgpt/registro.json`. Melhoria futura, se houver necessidade. |

## VPS: decisão pendente (2026-11-29)

O uso do SIWC continua **exclusivamente local**. Não há transferência de credenciais nem inferência pela VPS, e nenhuma licença foi adicionada.

Duas alternativas para o dono do projeto:
1. **Licenciar o repositório como open source**, se ele de fato quiser disponibilizar o projeto sob essa licença.
   - O guia `self-hosted-vms` foi escrito para "an open-source app on a remote VM".
   - Com uma licença OSI (MIT, Apache-2.0, GPL…), o rickOS se enquadra literalmente.
   - Mesmo assim, valem as condições do guia: OAuth local, transferência do arquivo de credenciais por canal seguro, host id próprio da VM e a lacuna declarada de atribuição e revogação por host.
2. **Consultar a OpenAI** (formulário de interesse) sobre o caso: instalação pessoal self-hosted, de um único usuário, acessível só pelos próprios dispositivos, sem serviço a terceiros nem cobrança.
   - As páginas não definem "remotely hosted", então só a OpenAI pode confirmar.

Até uma das duas, a VPS (e o celular através dela) não usa o plano ChatGPT.

## Amostra 7: `text.verbosity: "high"` (2026-11-28, uma geração)

Mesma requisição da Amostra 5 (gpt-6.2-sol, `reasoning.effort: "high"`, prompt `f7e413d2…`, schema strict `e1cb6f74…`, fixture, contrato visual), **mais apenas** `text.verbosity: "high"`. O corpo enviado foi conferido. A sessão SIWC foi refeita no formato novo (chave no Keychain) antes da chamada.

| | Amostra 5 (verbosity não enviada → eco `medium`) | Amostra 7 (verbosity `high`) |
|---|---|---|
| Modelo informado | gpt-6.2-sol | gpt-6.2-sol |
| Eco do provedor | `reasoning.effort: high` · `text.verbosity: medium` | `reasoning.effort: high` · **`text.verbosity: high`** |
| Status | completed | completed |
| Duração | ~102 s | ~95 s |
| Entrada / saída / raciocínio | 4.033 / 4.999 / 1.032 | 4.033 / 4.648 / 597 |
| Tamanho | ~17,1 mil caracteres | ~17,8 mil caracteres |
| Mermaid · comparação/simulação (study-block) · código · callout · tabelas · títulos | 1 · 0 · 4 · 1 · 1 · 11 | 1 · 0 · 3 · 1 · 2 · 16 |
| Envelope e componentes | válidos | válidos; renderiza sem fallback (desktop e 390 px) |

**Leitura técnica:**
- A rota **aceita** `text.verbosity` e o ecoa.
- Nesta amostra, `high` não mudou o formato de forma material (+4% de tamanho, mais seções e nenhum diagrama ou study-block a mais).
- Continua longe da Amostra 3 (ChatGPT Web: ~52 mil caracteres, 15 diagramas, 6 blocos).
- Uma amostra; a avaliação pedagógica é do estudante.

O resultado foi importado como **Amostra 7** (U03, versão 7).
