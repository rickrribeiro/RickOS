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

Script `server/estudos/v2/testeChatgpt.ts`:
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
