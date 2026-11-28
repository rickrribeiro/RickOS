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

## Fase 3 (aguardando autorização e conexão do usuário)

Uma geração com o Lesson Author V1.1, a mesma fixture e o mesmo envelope JSON (se `text.format` for aceito), direto na Responses API, sem Codex. Registrar o modelo pedido e o efetivo, o effort, a duração, o uso e as diferenças, e importar o resultado como Amostra 4.
