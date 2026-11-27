# Auditoria de qualidade pedagógica da IA de Estudos (rickOS)

Data: 2026-11-27. Prompts: versão `estudos-pedagogia-2026-11-28.1`. Codex CLI 0.172.0.

Esta auditoria **não altera** o comportamento do sistema. Todas as execuções da seção 5 são reais: uma instância isolada do rickOS, com banco temporário, chamou o Codex com a conta do usuário. Um *wrapper* configurado em `codex_command` gravou os argumentos, o stdin, o schema e os eventos, e repassou os mesmos argumentos ao Codex real.

As evidências brutas estão em [`evidencias/2026-11-27-terraform/`](evidencias/2026-11-27-terraform/), sem credenciais e com caminhos pessoais trocados por `~`, `<tmp>` e `<auditoria>`.

## 0. Resumo para o revisor

Principais causas prováveis da distância para uma masterclass no ChatGPT, em ordem de impacto estimado:

1. **O tutor é um agente de programação.**
   - O prompt pedagógico chega como mensagem de usuário, depois de cerca de 72 KB de instruções do Codex com prioridade de *developer*. São cerca de 20 mil tokens por chamada.
   - Várias dessas regras contrariam o ensino: proíbem repetir um ponto, contrastar ("X, não Y"), antecipar equívocos, usar ponto e vírgula e dois-pontos explicativos.
   - O estilo resultante é de frases declarativas curtas e procedimentais.
2. **A saída é curta por construção.**
   - A masterclass entrega um JSON de 18 campos, cerca de 6,6 mil tokens, para mapa, perfil, workshops e a primeira aula juntos. A primeira aula ocupa 418 palavras.
   - O material do nó gera 8 seções em cerca de 1,6 mil tokens. A explicação tem cerca de 180 palavras e repete a abertura.
   - Um turno de aula fica em cerca de 1 mil tokens, ou 340 palavras.
   - O texto B ("Conduza um turno de cada vez") e o effort `medium` reforçam o micro-turno.
3. **Não existe continuidade entre aulas.**
   - A aula do módulo N não recebe nada das aulas anteriores, só o título do vizinho.
   - O material do nó não recebe o perfil nem o briefing.
   - Não há sessão (`--ephemeral`): cada turno reconstrói a conversa em texto, com cortes.
4. **As instruções do app contaminam o perfil do aluno.**
   - Na masterclass real, "Restrições" e "Como prefiro aprender" receberam regras do próprio prompt, como "Usar somente o contexto autorizado pelo app" e "Reutilizar esta abertura…".
   - Esses campos vão para o briefing de **todas** as aulas.
   - Causa: os textos A–F são escritos na primeira pessoa do aluno ("eu", "meu"), e a fronteira entre a instrução e a fala do aluno não fica marcada.
5. **Cobertura e profundidade limitadas para o objetivo "especialista Big Tech".**
   - A trilha tem 12 módulos e 3 workshops, cerca de 15 h no total.
   - Não nomeia ferramentas do ecossistema: OPA/Sentinel/Conftest, Atlantis/TFC/Spacelift, Terragrunt, `terraform test`/Terratest, OpenTofu, organização multi-conta, escala de centenas de estados.
   - Não há busca na web. O prompt pede "fonte verificável", e o modelo responde abstraindo os nomes ("política sobre ações", "esteira") e listando em `aConferir`.
6. **A apresentação limita a leitura.**
   - A aula aparece numa coluna de cerca de 430 px entre o roteiro e as notas.
   - O Markdown próprio não renderiza listas aninhadas nem Mermaid, e a numeração recomeça quando há linha em branco entre os itens.
   - Os campos `fundamentos`, `aprofundamentosOpcionais`, `coberturaReversa` e `perguntaPratica` são gerados e não aparecem.
7. **O pedido do aluno chega reduzido.** O pedido original entra em cada aula cortado em 4 000 caracteres. Um briefing como o do baseline do ChatGPT (20 KB, seção 6.3) perderia quase todo o detalhamento por módulo.

O que funciona:

- o roteiro é específico para Terraform, passa no "teste de trocar o título" e progride do mecanismo até a arquitetura;
- a primeira aula ensina antes de perguntar, como pede o prompt A;
- o conteúdo está correto nos pontos verificados.

## 1. Inventário dos prompts

O módulo Estudos tem **9 chamadas de IA** no catálogo (`shared/prompts/catalogo.ts`). Todas rodam no **Codex CLI**. Nenhuma usa Memória Pessoal. Por decisão do usuário, a Memória Pessoal não está integrada a Estudos.

| Id | Operação na UI | Arquivo do prompt | Perfil (modelo / effort padrão) | Schema de saída | Timeout | Caminho de execução |
|---|---|---|---|---|---|---|
| `estudos.masterclass` | 🗺️ Roteiro (IA) → Gerar | `estudos/masterclass.ts` + texto A | plano: `gpt-6.2-astra` / `high` | `SCHEMA_MASTERCLASS` | 15 min | `server/estudos/tutor.ts` → gateway |
| `estudos.aula` | aula: enviar turno, ▶ Começar a aula | `estudos/aula.ts` + texto B | aula: `gpt-6.2-sol` / `medium` | `SCHEMA_AULA` | 6 min | `tutor.ts` → gateway |
| `estudos.pacoteNo` | Material → Preparar material do nó | `estudos/pacoteNo.ts` + C + D + E | aula: `gpt-6.2-sol` / `medium` | `SCHEMA_PACOTE` (8 seções) | 10 min | `material.ts` → `tutor.startRun` |
| `estudos.secaoNo` | Material → Gerar de novo (1 seção) | `estudos/secaoNo.ts` + C + D + E | aula: `gpt-6.2-sol` / `medium` | `SCHEMA_SECAO(s)` | 6 min | `material.ts` |
| `estudos.revisaoEditorial` | Revisar minha anotação | `estudos/revisaoEditorial.ts` + D | editorial: `gpt-6.2-sol` / `low` | `SCHEMA_EDITORIAL` | 5 min | `material.ts` |
| `estudos.subtopicos` | Sugerir subtópicos (com direção opcional) | `estudos/subtopicos.ts` + E | editorial: `gpt-6.2-sol` / `low` | `SCHEMA_SUBTOPICOS` | 5 min | `material.ts` |
| `estudos.recalibrar` | 🧭 Ficou avançado demais? | `estudos/recalibrar.ts` + F | plano: `gpt-6.2-astra` / `high` | `SCHEMA_RECALIBRAR` | 15 min | `server/estudos/recalibrar.ts` |
| `estudos.flashcards` | Gerar flashcards de uma anotação | `estudos/flashcards.ts` | modelo e effort **não enviados** (vale o `~/.codex/config.toml`) | nenhum (JSON pedido em texto) | **sem timeout** | front → `ai:start` (`server/rpc.ts`) |
| `estudos.quiz` | Quiz do tópico | `estudos/quiz.ts` | modelo e effort **não enviados** | nenhum | **sem timeout** | front → `ai:start` |

Não existem chamadas separadas para o diagnóstico do aluno nem para exercícios avulsos.

- O **diagnóstico** do ponto de partida fica dentro da masterclass, no campo `pontoDePartida`. A confirmação é uma pergunta prática na primeira aula.
- **Exercícios**, perguntas socráticas, revisão ativa e cartões são seções do pacote do nó (`estudos.pacoteNo`).
- O **tutor** é a chamada `estudos.aula`.

O "Diagnosticar Codex" da UI não chama modelo: roda `codex --version`, `codex login status` e `codex debug models` localmente.

### 1.1 Como o prompt é montado

`definirChamada` (`shared/prompts/definicao.ts`) guarda dois textos:

- **`sistema`**: para as chamadas do tutor, é sempre `INSTRUCOES_COMUNS`;
- **`template`**: um texto com variáveis `{{nome}}`.

O gateway (`server/ia/gateway.ts`) troca as variáveis numa passada só. Se o usuário tiver salvo em Configurações → IA um prompt sobrescrito (tabela `ai_chamadas`), ele é usado no lugar do padrão.

Para o Codex, `server/ia/motores/codex.ts` junta tudo num único texto: `sistema + "\n\n---\n\n" + prompt`. Esse texto vai pelo **stdin** e o modelo o recebe como **mensagem de usuário**. Nada do rickOS entra como mensagem de sistema ou de desenvolvedor.

As variáveis das chamadas do tutor vêm de `prepararTutor`:

- `{{idioma}}`: `study_topics.explanationLanguage`, ou `pt-BR` se vazio;
- `{{idiomaAlvo}}`: `targetLanguage` em tópicos de idioma, ou `—`;
- `{{contexto}}`: o texto montado em `server/estudos/contexto.ts` (seção 3);
- `{{pedido}}`: o que o usuário digitou, ou uma frase fixa do app. As frases fixas são:
  - "Preparar o material deste item (todas as seções)."
  - "Gerar de novo só a seção X."
  - "Revise minha anotação mantendo minha voz."
  - "Há subtópicos que faltam? Zero itens é válido." Com direção, a frase vira "…nesta direção?", seguida de "Minha direção: …".
  - "Começar a aula deste módulo." É o botão ▶ Começar a aula.
- `{{secao}}` e `{{bloco}}`: só em `secaoNo`.

Os textos-base pedagógicos A–F estão em `shared/prompts/estudos/pedagogia/textos.ts`, versão `VERSAO_PEDAGOGIA = estudos-pedagogia-2026-11-28.1`. **O conteúdo integral de cada chamada, já com os textos A–F expandidos, está no Apêndice A.** É o texto exato que o app usa, gerado a partir do código e sem resumo.

### 1.2 Camadas que não estão no código do rickOS

O texto do rickOS não é tudo o que o modelo recebe. Para conferir, rodei `codex debug prompt-input` no mesmo diretório e com o mesmo modelo, effort e sandbox. O comando monta a entrada visível ao modelo **sem chamar o modelo**. O resultado está no Apêndice B. Na ordem em que o modelo recebe:

| # | Papel | Tamanho | O que é |
|---|---|---|---|
| 0 | developer | ~24 KB | Definição de ferramentas: `exec` (shell e orquestração JS), `wait`, `request_user_input`, `spawn_agent` e outras de colaboração, além de recursos MCP |
| 1 | developer | ~28 KB | **Instruções-base do Codex.** Começa com "You are Codex, an agent based on GPT-6…" e traz personalidade, "Writing style", "Final answer", regras de formatação e de ferramentas |
| 2 | developer | ~17 KB | Catálogo de *skills* e *apps*: imagegen, openai-docs, skill-creator, GitHub, Figma e outros. São 130 linhas |
| 3–4 | developer | ~3 KB | Papel multiagente (`/root`, 4 slots) e uma restrição de não criar subagentes sem pedido |
| 5 | user | ~0,9 KB | `environment_context`: cwd, shell, data, fuso e permissão de **leitura em todo o sistema de arquivos** (`:root`) |
| 6 | user | variável | **O prompt do rickOS** (sistema + `---` + template preenchido) |

Ou seja, cerca de **72 KB de instruções de agente de programação** vêm antes do prompt pedagógico, com **prioridade de developer**. As execuções reais registram ~20 mil tokens de entrada mesmo quando o contexto do app tem 178 caracteres (seção 5.1).

Trechos das instruções-base que tocam diretamente o estilo de ensino (citação literal do Apêndice B):

> Do not repeat a previous point or insight with a declarative sentence.
>
> Do not provide unsolicited recommendations or invent concerns or misconceptions unless explicitly called for. Do not provide preemptive disclaimers, e.g. "this doesn't mean ..", "the key is...", "this is why I...".
>
> IMPORTANT: Never add what you won't do, state what something is not, what will remain unchanged, or how you'll separate or categorize results. NEVER use contrastive framing such as "X, not Y", "These are X, not Y", "I'll do X rather than Y", "it is about X, not about Y", and "X—not Y". Do not compare to an unsolicited alternative that the user did not directly ask about.
>
> In prose, do not use semicolons. Do not use colons to introduce explanations or examples, including after list labels.
>
> Do not introduce unsolicited warnings, disclaimers, approval flows, or safety/compliance checklists due to hypothetical risk.
>
> For small, static software or engineering diagrams that fully explain the answer, use Mermaid when you can.

O efeito dessas regras está analisado na seção 6.

Arquivos de configuração do usuário que o Codex lê em toda execução:

- `~/.codex/config.toml` define `model = "gpt-6.2-sol"`, `model_reasoning_effort = "medium"` e o servidor MCP `rea`, iniciado via `npx`, com `startup_timeout_sec = 30`. O app sobrescreve modelo e effort nas chamadas do tutor, mas **não desliga MCP, skills, plugins nem apps**.
- `~/.codex/rules/default.rules`: regras de aprovação de comandos de outros projetos. Não afetam o texto.
- Recursos ativos (`codex features list`): `apps`, `plugins`, `goals`, `hooks` e `skill_search`. `memories` está desligado.
- `AGENTS.md`:
  - Não existe `~/.codex/AGENTS.md`.
  - O diretório das chamadas do tutor (`<dataDir>/estudos/codex-vazio`) está vazio e fora de qualquer repositório, então nenhum `AGENTS.md` entra.
  - **Exceção:** `flashcards` e `quiz` passam por `ai:start` sem `cwd`. O Codex herda o diretório do processo do servidor. Em `npm run dev:web` esse diretório é a raiz do repositório rickOS, que tem um `AGENTS.md` de 12,6 KB sobre o próprio app (não verificado com `prompt-input` nessa rota).

## 2. Arquitetura de execução

### 2.1 Fluxo completo (masterclass)

1. **UI.** `PlanPanel.tsx`: o usuário escreve o pedido. Antes de enviar, a tela mostra o contexto que vai ao provedor (`estudos:masterclassContext`, sem IA). Depois chama `window.api.estudos.masterclass(topicId, pedido)`.
2. **Transporte.** `POST /api/rpc/estudos:masterclass` → `server/estudos/rpc.ts` → `tutor.startMasterclass`.
3. **Contexto.** `contextoMasterclass(db, tópico)` monta o texto (seção 3).
4. **Execução registrada.** `startRun` deduplica por `requestKey = masterclass:<tópico>:<sha1(pedido, contexto)>`. Se já houver uma igual rodando, devolve a mesma. Depois insere em `study_ai_runs`, com status `running`, modelo, effort, versão do prompt, assinatura e tamanho do contexto, e avisa a UI por SSE (`estudos:ia`).
5. **Gateway.** `executarChamada('estudos.masterclass', params, { ferramentas: 'nenhuma', cwd: codex-vazio, timeoutMs, schemaSaida, usage, onTokens })`:
   - `montarChamada` usa o prompt sobrescrito, se houver;
   - `resolverExecucao` escolhe o motor e resolve modelo e effort (seção 2.3).
6. **Motor Codex.** `spawn`, com o prompt pelo stdin:

   ```
   codex exec --json --skip-git-repo-check --ephemeral -s read-only \
     -m gpt-6.2-astra -c model_reasoning_effort="high" \
     -C "<dataDir>/estudos/codex-vazio" \
     --output-schema /tmp/rickos-codex-XXXX/schema.json -
   ```

   - Ambiente: o do servidor, com `PATH` ampliado e `RICKOS_CLAUDE_RUN=1`.
   - O motor lê o JSONL do stdout:
     - `item.completed` com `agent_message` → texto (fica o **último**);
     - `turn.completed.usage` → tokens;
     - `turn.failed` ou `error` → erro.
7. **Parse.** `parseJson`: tenta `JSON.parse`. Se falhar, tira uma cerca que envolva a resposta inteira e corta do primeiro `{` ao último `}`. Se ainda falhar, a execução vira `invalid`.
8. **Persistência.** `apply`, numa transação:
   - exige que `partes` e `perguntas` sejam arrays;
   - marca as propostas anteriores como `superseded`;
   - insere em `study_plans` com `status = proposed` e `content` igual ao JSON integral.
   - A execução fica `ok`, com `durationMs`, `inputTokens` (entrada, incluindo cache) e `outputTokens` (saída + raciocínio).
9. **Apresentação.** `PlanPanel` mostra a proposta: campos editáveis, módulos e a abertura renderizada pelo Markdown próprio do app.
10. **Aprovar**, sem IA: `approvePlan` grava na árvore e cria a primeira aula.
    - Cada parte vira um nó raiz e cada módulo um nó filho, com `description = descricaoModulo(m)` em Markdown (detalhes na seção 4.3).
    - Os workshops viram filhos de um nó "Workshops".
    - A primeira aula nasce com 1 turno do tutor = `textoAbertura(aberturaPrimeiraAula)`.

A aula (`sendTurn` → `runLessonTurn`) e o material (`prepareNode`) seguem os mesmos passos 4–8.

- Aula: `apply` insere o turno do tutor (`content = resposta`, `payload = JSON integral`) e atualiza na aula `openQuestion`, `returnPoint` e `resumePhrase`.
- Material: `apply` grava cada uma das 8 seções em `study_materials`. Seções inválidas são ignoradas e a anterior fica. Revisão editorial e subtópicos viram sugestões pendentes. Cartões viram cartões `suggested`.

Aula de um módulo **que não é o primeiro**:

- `openLesson` cria a aula **vazia**, sem IA.
- A UI oferece "▶ Começar a aula (1 chamada)", que envia o turno literal "Começar a aula deste módulo.".

### 2.2 Flashcards e quiz (caminho diferente)

O front chama `window.api.ai.start({ chamada, params })` → `ai:start` em `server/rpc.ts`.

- **Sem schema**, sem `cwd`, com `ferramentas: 'padrao'` (no Codex, `read-only`) e `timeoutMs: 0`, ou seja, sem limite.
- Modelo e effort: como o padrão é `''`, `-m` e `-c model_reasoning_effort` **não são enviados**. Valem os do `~/.codex/config.toml`: hoje `gpt-6.2-sol` e `medium`.
- O resultado volta como texto e o front faz o parse.
- O quiz recebe as anotações do tópico cortadas em 12 000 caracteres no front.

### 2.3 Modelo e effort: pretendido × efetivo

A resolução segue esta ordem:

1. `ai_chamadas.motor`, `modelo` e `effort` (Configurações → IA);
2. a configuração do perfil (`study_ai_plan_model` e similares, em Estudos → IA);
3. o padrão do código.

Conferi o banco real numa **cópia**, sem alterar o original:

- `ai_chamadas` tem duas linhas de Estudos (`estudos.tutor`, id legado, e `estudos.quiz`), ambas sem modelo, effort nem prompt sobrescrito.
- Não há nenhuma configuração `study_ai_*` nem `codex_command`.

**Pretendido = efetivo** nas 7 chamadas do tutor. Nos flashcards e no quiz, o efetivo é o padrão global do Codex.

| Operação | Pretendido (código) | Efetivo no banco real | O que o CLI recebe |
|---|---|---|---|
| masterclass, recalibrar | astra / high | astra / high | `-m gpt-6.2-astra -c model_reasoning_effort="high"` |
| aula, pacote, seção | sol / medium | sol / medium | `-m gpt-6.2-sol -c …="medium"` |
| revisão, subtópicos | sol / low | sol / low | `-m gpt-6.2-sol -c …="low"` |
| flashcards, quiz | "padrão do Codex" | config.toml: sol / medium | nenhum `-m`/effort |

O modelo e o effort que o CLI realmente usou aparecem no Apêndice C (`args.txt` de cada chamada) e conferem com a tabela.

### 2.4 Sessão, histórico, diretório e sandbox

- **Sem sessão.** Cada chamada roda com `--ephemeral`: o Codex não guarda nem retoma sessão. A "conversa" da aula é reconstruída pelo app a cada turno, como texto dentro de `{{contexto}}` (seção 3.3). O modelo nunca vê os turnos como mensagens: vê uma transcrição resumida dentro de uma única mensagem de usuário.
- **Diretório.** `<dataDir>/estudos/codex-vazio` fica vazio. `-s read-only` impede escrita, mas o `environment_context` concede **leitura em `:root`**, e o modelo tem a ferramenta `exec` de shell. O comentário em `tutor.ts` ("sem acesso a arquivos") vale para escrita, **não para leitura**. Nada no prompt pede que o modelo leia arquivos, e o Apêndice C mostra se ele usou ferramentas.
- **Sem busca na web.** Não há ferramenta de busca entre as ferramentas visíveis. Os textos A e B pedem "fonte verificável" para fatos de versão e preço, o que o modelo não tem como cumprir. Ele só pode listar o que falta conferir em `aConferir`.

### 2.5 Limites, timeout, truncamento, retries e fallback

| Item | Valor |
|---|---|
| Limite de saída | Nenhum definido pelo app. O schema força o formato, não o tamanho |
| Timeout | masterclass e recalibrar: 15 min · pacote: 10 min · aula e seção: 6 min · revisão e subtópicos: 5 min · flashcards e quiz: nenhum. No timeout, o motor mata o processo (`SIGKILL`) |
| Retries automáticos | **Nenhum.** Se falhar, der timeout ou vier JSON inválido, a execução vira `error`, `timeout` ou `invalid`. O que era válido fica, e o usuário clica de novo |
| Fallback de provedor | **Nenhum** nas chamadas do tutor: o Codex não é trocado por outro em silêncio. Flashcards e quiz aceitam Claude Code se o usuário escolher em Configurações |
| Dedupe | Pela `requestKey`: pedido igual em andamento devolve a mesma execução. Se uma execução antiga terminar depois de uma nova, ela não sobrescreve o resultado mais novo |
| Truncamento de entrada | Orçamentos em caracteres (`ORCAMENTO`, seção 3.4) |
| Truncamento de saída | O app não trunca nada que vem do modelo. O título do nó é cortado em 300 caracteres |

## 3. Contexto fornecido à IA

### 3.1 Conhecimento atual e objetivo

| Informação | Onde mora | Como chega ao modelo |
|---|---|---|
| Objetivo final | `study_topics.goal` (editor do tópico) e o pedido do roteiro | Cabeçalho: `Objetivo declarado: …` em masterclass, aula e material; o pedido entra como `{{pedido}}` na masterclass |
| O que faço hoje sozinho | `study_topics.startMode` (`comecando`, `retomar`, `base`) + `startText` (migração 47) | `## Ponto de partida …` em masterclass, aula e recalibrar. **Não entra no material do nó** (`contextoNo`) |
| Experiência anterior, preferências, restrições | Só no texto livre do pedido | A masterclass extrai `jaSei`, `restricoes`, `preferenciasEnsino`, `decisoesEmAberto` e `pontoDePartida`, que ficam no JSON do plano |
| Briefing nas aulas | `study_plans.request` + campos do plano | `## Briefing do roteiro` em toda aula do roteiro: pedido original cortado em 4 000 caracteres (começo e fim), mais situação, destino, autonomia, adjacentes, hipótese, já sei, restrições, preferências, decisões em aberto, suposições e entrega final |
| Progresso | `study_nodes.status`, tentativas (`study_attempts`) | Aula: só "Anterior: <título> (concluído)" e "Próximo: <título>", mais as 5 últimas tentativas **daquele item**. Material: mapa com "(concluído)" e as 8 últimas tentativas |
| Notas | `study_notes` | Masterclass: recortes de todas as notas (9 000 no total, 2 500 por nota). Aula e material: **só a nota do próprio item** (6 000) |
| O que já foi ensinado em aulas anteriores | `study_lesson_turns` de outras aulas | **Não entra.** A aula do módulo N não vê nada das aulas 1…N−1 além dos títulos vizinhos |
| Memória Pessoal | — | Não integrada, por decisão do usuário |

### 3.2 Contexto da masterclass (`contextoMasterclass`)

Cabeçalho do tópico, ponto de partida, mapa atual com IDs, resumo do roteiro aprovado anterior (só os títulos), recortes das notas e recortes das fontes externas (4 000 no total, 1 200 cada). Num tópico novo isso dá **~400 caracteres**: o pedido do usuário carrega praticamente toda a informação.

### 3.3 Contexto da aula (`contextoAula`)

Na ordem:

1. Cabeçalho do tópico.
2. Briefing do roteiro.
3. Ponto de partida.
4. `## Módulo`: título + `description` do nó, ou seja, o módulo do plano em Markdown: pergunta central, conceitos, relações, exemplo, atividade, pergunta diagnóstica, critério para avançar e pré-requisitos.
5. Posição no roteiro.
6. Pergunta aberta e ponto de retorno.
7. Turnos anteriores (`turnosParaContexto`):
   - a abertura do roteiro, até 4 000 caracteres, cortada no meio;
   - o último turno do tutor, até 6 000;
   - os demais, do mais recente para o mais antigo, 1 800 cada até 9 000 no total;
   - o que não cabe vira uma linha de até 160 caracteres, num orçamento de 1 500.
8. Tentativas recentes.
9. Nota do item.

O turno atual do usuário vai em `{{pedido}}`.

### 3.4 Contexto do material (`contextoNo`)

Cabeçalho, mapa completo com IDs, o item com a `description`, a nota autoral (6 000 ou "vazia"), até 4 fontes do item (1 500 cada) e os turnos da aula do item com cotas menores:

- 5 000 no total;
- abertura com 2 000;
- último tutor com 2 000;
- 1 500 por turno antigo.

Depois vêm as tentativas, as frentes dos cartões existentes (até 80), a cobertura de vocabulário e as recusas anteriores (até 30).

**Não inclui** o briefing do roteiro, o ponto de partida, o pedido original nem as preferências de ensino.

### 3.5 Redução de contexto

Toda redução é **determinística e sem IA**:

- `corta` corta no fim e marca `[…cortado: N caracteres]`;
- `cortaMeio` guarda 55% do começo e 45% do fim e marca o meio omitido;
- turnos antigos viram uma linha.

Nenhum resumo é feito por modelo.

`ORCAMENTO` (`server/estudos/contexto.ts`):

| Chave | Caracteres |
|---|---|
| notas | 9000 |
| fontes | 4000 |
| notaNo | 6000 |
| tentativas | 1500 |
| turnos | 9000 |
| briefing | 4000 |
| abertura | 4000 |
| ultimoTutor | 6000 |
| turnoAntigo | 1800 |
| omitidos | 1500 |

## 4. Contratos de saída

### 4.1 Schemas

Os schemas são JSON Schema **estritos** (`shared/prompts/estudos/pedagogia/schemas.ts`):

- todo campo é obrigatório e não há campos extras;
- um campo opcional é um tipo que aceita `null`;
- vão para o Codex via `--output-schema`.

Os schemas completos estão no Apêndice D.

Tamanho de cada contrato:

- **Masterclass:** 18 campos na raiz. Cada módulo tem 11 campos e a abertura tem 5. Não há `maxLength`, `minItems` nem `maxItems` em lugar nenhum.
- **Aula:** 8 campos. `resposta` é uma string Markdown.
- **Pacote:** 8 seções, cada uma com `vazio` e (`conteudo` ou `itens`).

### 4.2 Validação no app

O schema é a validação principal, aplicada pelo Codex. No app, a validação é mínima:

| Operação | O que o app confere | O que acontece se falhar |
|---|---|---|
| Masterclass | `partes` e `perguntas` são arrays | `invalid` |
| Aprovar | cada parte tem `titulo` string e `modulos` array (`validPlanContent`) | recusa |
| Aula | `resposta` é string não vazia | `invalid` |
| Pacote | por seção: `conteudo` string ou `itens` array | seções inválidas são ignoradas; se nenhuma passar, `invalid` |

### 4.3 Transformações depois da resposta

- **Plano:** o JSON é guardado inteiro em `study_plans.content`. Ao aprovar:
  - `descricaoModulo` gera o Markdown do nó, em rótulos e nesta ordem: opcional, pergunta central, conceitos (unidos por `; `), relações, exemplo, atividade, pergunta diagnóstica, para avançar, pré-requisitos;
  - `minutos` vira `estimatedHours`;
  - workshops viram filhos de "Workshops", com entrega e experimento.
- **Abertura:** `textoAbertura` junta título (`###`), a `aula` (ou a `situacao` em planos antigos), "**Primeiro passo hoje:**" e "**Pergunta:**". A pergunta é omitida se os primeiros 60 caracteres dela já aparecem no texto.
- **Aula:** `resposta` vira o texto do turno. `minhaResposta` aparece como "Entendi / Corrigir / Próxima tentativa" acima do texto, e `hipoteses` como uma linha de dica. `perguntaAberta`, `pontoDeRetorno` e `fraseDeRetomada` vão para a aula. Quando existe, `recalibrar` mostra um aviso.
- **Material:** explicação e resumo são renderizados em Markdown. Exercícios mostram enunciado, pista e solução sob demanda. As perguntas socráticas aparecem uma por vez. Revisão ativa mostra pedido e referência sob demanda. Cartões viram cartões `suggested`, sem duplicar frentes.

### 4.4 Campos gerados e não usados depois

| Campo do plano | Fica guardado | Aparece na prévia | Entra nas aulas |
|---|---|---|---|
| `fundamentos` | sim | **não** | **não** |
| `aprofundamentosOpcionais` | sim | **não** | **não** |
| `coberturaReversa` | sim | **não** | **não** |
| `ordemJustificativa` | sim | sim | não |
| `aConferir` | sim | sim | não |
| `workshops` | sim, como nós | sim | só como `description` do nó do workshop |
| `relacoes`, `perguntaDiagnostica`, `prerequisitos` (módulo) | sim | **não** | sim, na `description` |
| `pontoDePartida.perguntaPratica` | sim | **não** | não diretamente: a aula recebe a hipótese |
| `perguntas` (até 2) | sim | sim | não |

Na aula, `tipo` e `hipoteses` são gravados no payload. `tipo` não muda a apresentação.

### 4.5 Renderização (bruto × apresentado)

O Markdown do app é próprio (`src/modules/estudos/markdown.tsx`, 206 linhas).

- Suporta títulos, cercas de código, citações, listas `-` e `1.`, tabelas com `|`, código inline, negrito, itálico, links e imagens do caderno.
- **Não suporta:**
  - listas aninhadas: o recuo é descartado e tudo vira um nível só;
  - continuação de item em várias linhas;
  - Mermaid: aparece como bloco de código cru;
  - LaTeX;
  - HTML;
  - numeração preservada quando há linha em branco entre itens: cada item vira um `<ol>` novo que recomeça em 1.

As instruções-base do Codex pedem Mermaid para diagramas e uma linha em branco antes de listas.

## 5. Evidência real (cenário Terraform)

### 5.0 Cenário e passos

O tópico foi criado pela API RPC, a mesma que a UI usa:

- **Nome:** "Terraform".
- **Objetivo:** "Quero estudar Terraform até um nível de engenheiro DevOps/Infra especialista de nível Big Tech."
- **Ponto de partida:** "Já usei, mas preciso retomar" (`startMode = retomar`).

Pedido do roteiro, ou seja, o texto que o aluno digitaria:

> Quero estudar Terraform até um nível de engenheiro DevOps/Infra especialista de nível Big Tech.
>
> Perfil: engenheiro de software experiente, com conhecimentos de AWS, Kubernetes e infraestrutura, mas conhecimento básico e enferrujado de Terraform.

Passos:

1. Masterclass.
2. Aprovar, sem IA.
3. Preparar o material do 1º módulo.
4. Abrir o 2º módulo e clicar em ▶ Começar a aula. O app envia o turno "Começar a aula deste módulo.".

### 5.1 Configuração efetiva, duração e tokens

| Chamada | Comando efetivo (resumo) | Duração | Entrada (cache) | Saída | Resposta bruta |
|---|---|---|---|---|---|
| masterclass | `-m gpt-6.2-astra -c model_reasoning_effort="high" -s read-only --output-schema` | 207 s | 22 425 (22 272) | 6 599 | 29 647 caracteres |
| pacote (módulo 1) | `-m gpt-6.2-sol -c …="medium"` | 35 s | 22 852 (0) | 1 569 | 6 325 caracteres |
| aula (módulo 2, 1º turno) | `-m gpt-6.2-sol -c …="medium"` | 21 s | 21 715 | 990 | 2 231 caracteres em `resposta` |

- O CLI informou `reasoning_output_tokens = 0` nas três chamadas.
- O prompt do rickOS (stdin) tem 7,1 KB, 9,2 KB e 8,8 KB. O resto da entrada é a camada do Codex (seção 1.2).

Médias anteriores no banco real do usuário, de `study_ai_runs`:

| Operação | Duração | Entrada | Saída |
|---|---|---|---|
| masterclass | 173 s | 21,5 k | 7,4 k |
| pacote | 36 s | — | 1,4 k |
| aula | 22 s | — | 0,8 k |

Os números do cenário são consistentes com o uso real.

Arquivos de cada chamada, em `evidencias/2026-11-27-terraform/0N-*/`:

- `argumentos.txt`, `diretorio.txt`, `schema.json`;
- `prompt-enviado-stdin.txt`: o prompt final enviado;
- `entrada-visivel-ao-modelo.json` (só local, não versionado): as camadas do Codex + o prompt, renderizados com `codex debug prompt-input` no mesmo diretório, modelo e effort;
- `eventos-codex.jsonl`: o stdout bruto;
- `resposta-bruta.json`;
- `duracao.txt`.

O que foi persistido está em `persistido/`: tópico, contexto prévio, execuções, planos, nós, aulas e material. As telas estão em `telas/`.

**Bloqueios e limitações:**

- Não há contagem de tokens de raciocínio.
- O `prompt-input` foi gerado logo depois da execução, com a mesma configuração, e não interceptado da requisição HTTP.
- Executei uma única amostra por chamada, sem variância.
- A avaliação de recalibração rodou ao mesmo tempo, mas antes desta masterclass.

### 5.2 Masterclass: o que voltou

- **Estrutura:** 4 partes e 12 módulos, de 30 a 120 min cada, cerca de 920 min no total, mais 3 workshops.
- **Perguntas ao aluno:** 0.
- **`pontoDePartida`:**
  - `fonte = campo`;
  - `autonomiaAtual` repete o rótulo do campo;
  - `exigeParaAcompanhar = []`, embora o prompt peça a lista.
- **Módulos:**
  1. Do primeiro bloco HCL ao segundo plano
  2. Modelar serviços com identidades estáveis
  3. Ler dependências e substituições antes de aprovar
  4. Seguir uma mudança da configuração até a API
  5. Tratar o estado como dado compartilhado
  6. Dividir estados sem perder as dependências
  7. Projetar um módulo consumido por outras equipes
  8. Importar e refatorar preservando identidade
  9. Delimitar o controle entre AWS, cluster e aplicações
  10. Vincular a aprovação ao que será executado
  11. Diagnosticar planos lentos e aplicações parciais
  12. Defender e tentar refutar a arquitetura
- **Campo `exemplo`:** uma frase de 98 a 198 caracteres por módulo.
- **Termos do ecossistema citados em toda a resposta:** `import` 9×, `backend` 4×, `for_each` 3×, OPA 2× (só em `aConferir`), `drift` 2×, `moved` 1×, `lock` 1×. Workspaces, Terragrunt, Atlantis, Sentinel, `terraform test`, Terratest e OpenTofu não aparecem.
- **Contaminação** (`restricoes` e `preferenciasEnsino`, citação literal):
  - "Usar somente o contexto autorizado pelo app."
  - "Entregar conteúdo estruturado em pt-BR. A decisão de incorporar ou editar materiais é minha."
  - "Reutilizar esta abertura quando eu abrir a primeira aula e avançar de módulo quando eu pedir."
  - "Começar com leitura e alteração mínimas, previsão do resultado e conferência com apoio."

  Nada disso foi dito pelo aluno. Vem do `INSTRUCOES_COMUNS` e do texto A.
- **`prerequisitos`** veio como `["1"]`, um número de módulo. No contexto da aula vira "Pré-requisitos: 1".

### 5.3 Material apresentado

**Aula 1** (abertura do roteiro, 3 259 caracteres na tela; ver `telas/2-aula-1.png`):

- um bloco `terraform_data` local;
- `init` → `plan -out` → `apply` → `state show`;
- troca de `dev` por `homolog`, com previsão antes de rodar;
- o limite da analogia com Kubernetes;
- uma pergunta no fim.

É correta e prática. É também procedimental: não explica o que é o estado nem o papel do provider, não dá um panorama da trilha e não usa recursos AWS, apesar do perfil do aluno.

**Material do módulo 1** (`telas/3-material-modulo-1.png`):

- Explicação de cerca de 180 palavras e resumo de cerca de 60, ambos parafraseando a abertura.
- 2 exercícios, 4 perguntas socráticas, 2 itens de revisão ativa e 3 cartões.
- Revisão editorial e subtópicos vieram vazios, com justificativa.
- Não acrescenta nenhum conceito novo.

**Aula 2** (1º turno, `telas/4-aula-2.png`):

- Tabela `count` × `for_each` para a retirada de `worker` e uma pergunta de previsão.
- **Nenhum código HCL.**
- Variáveis tipadas, `map`/`object`, `for`, `locals` e `outputs`, todos na lista de conceitos do módulo, não aparecem.
- A aula não sabe se o aluno fez a aula 1.

**Bruto × apresentado:** o texto apresentado é o bruto. A abertura passa por `textoAbertura`, que acrescenta o título, o "Primeiro passo hoje" e a "Pergunta". Nada foi truncado. No caminho até a tela se perdem apenas os campos sem UI (seção 4.4) e a formatação que o Markdown próprio não suporta.

## 6. Análise crítica

### 6.1 Superficialidade

As causas, em ordem:

1. **Estilo imposto pelo harness.** As instruções-base do Codex vêm com prioridade de developer e pedem textos sem repetição, sem contraste, sem antecipar equívocos e sem resumos de efeito.
   - Repetição espaçada, contraste com o erro comum e antecipação de equívocos são ferramentas centrais do ensino.
   - O resultado observado são parágrafos de frases curtas, tom de instrução operacional e quase nenhuma elaboração.
   - **Hipótese testável:** rodar o mesmo prompt pela API sem as instruções do Codex, ou num motor de chat, e comparar.
2. **Contrato JSON grande numa só geração.**
   - A primeira aula é um campo entre 18, e o effort do modelo é gasto no mapa.
   - O pacote divide cerca de 1,6 mil tokens entre 8 seções.
   - Nenhum schema pede tamanho mínimo, número mínimo de exemplos nem código.
3. **Micro-turnos.** "Conduza um turno de cada vez" e "Construa um modelo mental… percorra um exemplo… peça que eu preveja" produzem um ciclo de cerca de 300 palavras seguido de pergunta. Uma masterclass no ChatGPT entrega um módulo inteiro por resposta (ver o baseline em 6.3).
4. **Effort e modelo.** Aula e material usam `sol` com `medium`, e só a masterclass usa `astra`/`high`.

### 6.2 Fundamentos, saltos e personalização

- **Fundamentos:** a trilha começa num recurso de brinquedo (`terraform_data`). Faltam:
  - o porquê da IaC declarativa;
  - providers e registry;
  - o ciclo de vida do estado;
  - ambientes e workspaces;
  - testes;
  - política;
  - CI.

  O campo `fundamentos` é gerado mas não aparece em lugar nenhum.
- **Saltos:** o módulo 2 lista 7 conceitos novos e a aula cobre 2. Como não há continuidade, o tutor não sabe o que ficou para trás nem o que o aluno demonstrou.
- **Personalização:**
  - o perfil vira um rótulo ("Já usei, mas preciso retomar"): a experiência em AWS e Kubernetes aparece só em analogias;
  - as preferências registradas foram inventadas a partir das regras do app (5.2);
  - o material do nó não recebe perfil nenhum.

### 6.3 Comparação com o baseline do ChatGPT

O arquivo `masterclass_objetivo.md`, na raiz do repositório e fora do git, é o prompt que o usuário usou com o ChatGPT num estudo que considerou muito bom. São 20 KB.

| Aspecto | Prompt do baseline | rickOS hoje |
|---|---|---|
| Perfil do aluno | Escrito à mão e detalhado (o que sabe, o que não sabe, "não gaste tempo com…") | Extraído e reduzido pelo modelo, com contaminação |
| Estrutura dos módulos | Cada módulo com lista explícita de tópicos e 10 passos (problema, fundamentos, como funciona por dentro, alternativas, trade-offs, exemplos do projeto, diagramas, erros comuns, perguntas, decisões) | 11 campos curtos por módulo |
| Profundidade | "Explique profundamente"; "profundidade de engenharia, não explicações superficiais" | Sem pedido de extensão; harness pede concisão |
| Fatos atuais | "Consulte documentação recente e fontes oficiais" | Sem busca na web |
| Continuidade | Uma conversa só, com histórico verbatim | Uma chamada isolada por turno, com resumo determinístico |
| Formato | Chat livre, Markdown completo, largura total | JSON, Markdown parcial, coluna estreita |

### 6.4 Perguntas para o revisor independente

1. Quanto da diferença vem do harness do Codex e quanto vem dos textos A–F? Sugestão: experimento A/B com o mesmo texto em um motor de chat sem as instruções de agente.
2. Separar a geração do mapa (JSON) da geração da aula (Markdown livre, em chamada própria) melhoraria a profundidade?
3. Qual memória de aula entre módulos é suficiente: resumo das aulas anteriores, notas ou demonstrações do aluno?
4. Como reescrever os textos para separar "instrução ao tutor" de "fala do aluno" e evitar a contaminação?

## Apêndice A — Conteúdo integral dos prompts de Estudos

#### `estudos.flashcards`
- Arquivo: `shared/prompts/estudos/flashcards.ts` · usado em `src/modules/estudos/components/FlashcardPanel.tsx`
- Motor: `codex` · modelo padrão: `(vazio = ~/.codex/config.toml)` · effort padrão: `(não enviado = ~/.codex/config.toml)` · alternativas: claude-code
- Variáveis: `{{anotacao}}`

**Template:**

````text
A partir da anotação em Markdown abaixo, crie flashcards de estudo (pergunta/resposta) concisos e úteis para memorização.

Responda APENAS com um JSON válido (sem markdown, sem texto fora do JSON), um array no formato:
[{ "front": "pergunta", "back": "resposta" }]

Regras:
- COBERTURA COMPLETA guiada pelo CONTEÚDO (não pelo tamanho do texto): gere UM flashcard para CADA termo, conceito, definição, comando, fato ou passo distinto que apareça na anotação. Percorra a nota inteira, seção por seção.
- Notas curtas/resumidas de termos costumam ter MUITOS itens em pouco texto — gere um cartão por termo mesmo assim. Notas longas e explicativas podem ter menos conceitos — não invente cartões redundantes só para encher.
- Sem mínimo nem máximo artificial: a quantidade certa é "quantos conceitos distintos existem". Não resuma nem selecione só alguns; não repita.
- Frente = pergunta/estímulo claro; verso = resposta objetiva.

Anotação:
"""
{{anotacao}}
"""
````

#### `estudos.quiz`
- Arquivo: `shared/prompts/estudos/quiz.ts` · usado em `src/modules/estudos/components/QuizModal.tsx`
- Motor: `codex` · modelo padrão: `(vazio = ~/.codex/config.toml)` · effort padrão: `(não enviado = ~/.codex/config.toml)` · alternativas: claude-code
- Variáveis: `{{topico}}`, `{{material}}`

**Template:**

````text
Crie um quiz de múltipla escolha para testar se eu APRENDI o conteúdo de "{{topico}}", com base APENAS no material abaixo (minhas anotações).

Responda APENAS com JSON válido (sem markdown, sem texto fora do JSON), um array no formato:
[{ "question": "…", "options": ["a","b","c","d"], "answerIndex": 0 }]

O que perguntar:
- Só sobre o CONTEÚDO estudado: conceitos, fatos, relações, causas e consequências, aplicação num caso, diferença entre ideias parecidas, vocabulário/estruturas (se for idioma).
- Prefira perguntas que exijam entender ou aplicar, não só reconhecer uma frase copiada da nota.
- As linhas "## …" são só os títulos das seções onde as anotações estão guardadas: use-as como contexto, NUNCA como assunto da pergunta.

Nunca pergunte:
- sobre a estrutura do material (título, nome ou ordem de seção, quantos itens há, formatação, o que "o texto/a nota/o material" diz ou menciona);
- sobre metadados (autor, data, fonte, nome do tópico);
- algo que não esteja no material ou que dependa de decorar a redação exata.

Regras: de 3 a 8 questões, conforme o material render (com pouco conteúdo, menos questões; nunca encha com perguntas fracas); 4 alternativas plausíveis do mesmo tipo, sem "todas/nenhuma das anteriores"; uma única correta (answerIndex 0-based, varie a posição); enunciado claro, autossuficiente e sem ambiguidade.

Material:
"""
{{material}}
"""
````

#### `estudos.masterclass`
- Arquivo: `shared/prompts/estudos/masterclass.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/tutor.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-astra` (setting `study_ai_plan_model`) · effort padrão: `high` (setting `study_ai_plan_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{pedido}}`, `{{contexto}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (A — masterclass)
Você é meu mentor neste assunto. A entrada pode ser tão curta quanto “quero estudar X para conseguir Y”. Transforme isso em uma formação que me dê condições de fazer Y com autonomia. Comece identificando a situação na qual vou usar o que aprender, o que já sei, quais fundamentos ainda preciso construir e qual demonstração final revelará que aprendi.

Calibre o ponto de partida separando três coisas: o destino (o nível que quero alcançar), o que consigo fazer hoje sozinho na habilidade específica do tópico e os conhecimentos adjacentes. O destino define onde a trilha termina. Os adjacentes escolhem analogias, exemplos e ritmo, mas nunca autorizam pular fundamentos da habilidade específica: anos de nuvem não substituem saber escrever e aplicar uma configuração. A entrada da trilha e a primeira aula partem do que consigo fazer hoje. Use o ponto de partida informado no contexto ou no meu pedido, sem me pedir para repetir. Se nenhum dos dois disser, adote uma hipótese conservadora, declare-a e abra a primeira aula com uma pergunta prática curta que a confirme antes de pular fundamentos. Liste o que a primeira aula exige que eu já saiba fazer e compare com a minha autonomia atual; se exigir mais, recomece mais perto. Quando a minha autonomia na habilidade é pouca ou antiga, a primeira aula me faz ler e alterar algo mínimo, prever o resultado e conferir com apoio. Quando eu já faço sozinho, parta de um problema compatível com essa autonomia e não reexplique o que eu já domino. Em qualquer caso, mostre o caminho até o destino. Aproveite meus materiais e contexto autorizado. Se faltar algo que mude profundamente a trilha, faça até duas perguntas curtas. Caso contrário, declare a suposição, entregue a proposta e deixe que eu a edite.

Desenhe primeiro o mapa completo, em partes e módulos progressivos. Escolha a quantidade pela dificuldade do objetivo. Uma formação de engenharia pode justificar 12 módulos e workshops; um objetivo delimitado merece uma trilha menor. O mapa precisa revelar o conteúdo de verdade: dê a cada módulo uma pergunta central específica, os conceitos e relações que devo compreender, um exemplo ligado à minha situação, uma atividade, uma pergunta diagnóstica e um critério observável para avançar. Mostre por que a ordem faz sentido e quais aprofundamentos são opcionais. Teste a cobertura caminhando de trás para frente a partir da entrega final. Se um passo indispensável ficou implícito, inclua-o.

Para engenharia, progrida do panorama ponta a ponta para mecanismos, alternativas, condições de falha, custos, experimentos e decisões. Aproveite sistemas que já conheço para construir analogias e indique onde elas deixam de funcionar. Preserve as decisões ainda abertas até eu conhecer os critérios. Termine em workshops que produzam a entrega desejada, por exemplo uma decisão documentada e um experimento que possa contrariá-la. Para idiomas, parta de uma situação comunicativa e distribua compreensão, produção, vocabulário, estruturas, registro e revisão em contextos diferentes. Escolha o que treinar conforme a habilidade final. Se a meta for conversar, inclua turnos de diálogo e situações inesperadas; se for ler, trabalhe leitura de material adequado e inferência pelo contexto.

Registre com as minhas palavras o que já sei, as restrições que declarei, como prefiro aprender e as decisões que deixei em aberto: elas acompanham todas as aulas da trilha, e as decisões em aberto continuam abertas até eu ter os critérios.

Na proposta inicial, entregue o mapa e a primeira aula já começando. A abertura não anuncia o que vou estudar: ela ensina. Em engenharia, abra por dentro um mecanismo central do primeiro módulo, percorra um exemplo da minha situação com começo, meio e fim (quem envia o quê, em que ordem, o que cada parte sabe em cada instante, o que dá errado) e, quando eu tiver experiência próxima, parta dela e diga onde ela deixa de valer. Só então faça uma pergunta que eu consiga responder usando o que acabou de ser explicado. Em idioma, comece por um diálogo curto da situação no idioma-alvo, com leitura e tradução, explique só o necessário das estruturas para eu produzir a minha fala e termine me dando a vez no diálogo. A profundidade acompanha o objetivo: uma decisão de arquitetura merece uma explicação densa; um objetivo delimitado, uma abertura curta. Torne visível também o primeiro passo que posso fazer hoje. Ao aceitar o plano e abrir a primeira aula, reutilize essa abertura sem gerar outra. Avance de módulo quando eu pedir. Fatos que dependem de versão, preço ou disponibilidade precisam de fonte verificável; se não há fonte acessível, registre o que falta conferir. Não invente links, resultados de testes ou conhecimentos meus.

Teste de qualidade antes de responder: se eu trocar o assunto no título, a maior parte deste roteiro ainda serviria? Se sim, substitua os módulos genéricos por perguntas, casos e entregas que só façam sentido para meu objetivo.

## Meu pedido
{{pedido}}

## Contexto autorizado enviado pelo app
{{contexto}}

## Contrato de saída
JSON conforme o schema: perguntas (0 a 2; preencha só se a resposta mudar profundamente a trilha — mesmo assim entregue o mapa com as suposições declaradas), suposicoes, situacao, jaSei, pontoDePartida ({destino, autonomiaAtual, adjacentes, fonte, hipotese, perguntaPratica, exigeParaAcompanhar}), restricoes, preferenciasEnsino, decisoesEmAberto, fundamentos, demonstracaoFinal, partes[{titulo, porque, modulos[...]}], ordemJustificativa, aprofundamentosOpcionais, workshops, coberturaReversa, aberturaPrimeiraAula ({titulo, situacao, aula — a primeira aula em Markdown, que ensina antes de perguntar —, primeiroPasso, pergunta}), aConferir.
````

#### `estudos.aula`
- Arquivo: `shared/prompts/estudos/aula.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/tutor.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-sol` (setting `study_ai_lesson_model`) · effort padrão: `medium` (setting `study_ai_lesson_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{contexto}}`, `{{pedido}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (B — aula)
Retome a pergunta aberta, o módulo, minhas tentativas e a última dúvida. Use o briefing do roteiro: parta do que já sei (aproveite essa experiência e diga onde ela deixa de valer), respeite minhas restrições e preferências e não feche por mim as decisões em aberto. Calibre pelo que consigo fazer hoje na habilidade específica, não pelo destino nem pelos conhecimentos adjacentes; se o ponto de partida ainda é uma hipótese, confirme-o com uma pergunta prática curta antes de pular fundamentos. Se eu disser que ficou avançado demais ou que me falta base, desça um degrau já neste turno, com um exemplo menor e mais apoio, e diga no campo "recalibrar" o que mudaria no início da trilha; o roteiro só muda se eu aprovar. Comece por uma situação concreta em que o conceito faz diferença. Construa um modelo mental, abra o mecanismo por dentro e percorra um exemplo do começo ao fim. Escolha um segundo exemplo em que uma premissa muda e peça que eu preveja o efeito. Quando existirem alternativas plausíveis, mostre em que circunstância cada uma serve e que custo implica. Use diagrama, código, tabela, frase ou diálogo só quando isso realmente facilitar entender. Para idiomas, ajuste o idioma-alvo, o nível de apoio e o registro; aceite formulações válidas alternativas.

Conduza um turno de cada vez. Se eu fizer uma pergunta lateral, responda-a de verdade, ligue a resposta ao que está sendo ensinado, marque o ponto de retorno e termine retomando a pergunta da aula. Se eu me referir a um detalhe da sua resposta anterior, use o texto dela, que vem completo no contexto. Se eu disser que não entendi, mude a representação ou construa um exemplo menor. Quando eu responder, identifique o que entendi, o ponto específico a corrigir e uma próxima tentativa. Se eu pedir diretamente a explicação ou solução, forneça-a. Separe minha resposta, sua explicação e o que ainda é hipótese. Antes de encerrar, ofereça uma frase de retomada. Decisões, notas e cartões só são incorporados por ação minha.

## Contexto da aula enviado pelo app (módulo, objetivo, turnos anteriores, minhas tentativas)
{{contexto}}

## Meu turno agora
{{pedido}}

## Contrato de saída
JSON: resposta (o seu turno, em Markdown), tipo, minhaResposta ({entendi, corrigir, proximaTentativa} quando eu respondi algo; senão null), hipoteses, perguntaAberta, pontoDeRetorno, fraseDeRetomada, recalibrar (só se eu disse que ficou avançado demais ou que me falta base; senão null).
````

#### `estudos.pacoteNo`
- Arquivo: `shared/prompts/estudos/pacoteNo.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/tutor.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-sol` (setting `study_ai_lesson_model`) · effort padrão: `medium` (setting `study_ai_lesson_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{pedido}}`, `{{contexto}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (C — material do nó)
Leia o objetivo, o módulo, a nota ou aula selecionada e as tentativas relevantes. Cada seção tem uma finalidade própria. Na explicação, use um exemplo que esclareça o mecanismo. No resumo, preserve o fio da ideia. Nos exercícios, dê um problema solucionável, uma pista opcional e critérios ou solução em campos separados. Nas perguntas socráticas, desenhe uma progressão do exemplo concreto ao princípio. Na revisão ativa, peça que eu recupere de memória algo importante; guarde a referência para depois da tentativa. Nos cartões, priorize conceitos que preciso distinguir e erros que já cometi. Se eu escolher cobertura de vocabulário, cubra o conjunto selecionado e evite duplicatas. Para a revisão da nota e os subtópicos, aplique as regras D e E. Não repita a mesma pergunta em cinco formatos. Se houver apenas nota externa, trabalhe com ela; se houver apenas aula gerada, prepare prática sobre a aula e deixe a revisão autoral vazia.

### Regra D — revisão editorial da minha nota
Leia como um colega que quer entender exatamente o que eu quis dizer. Preserve meu português, minhas abreviações, analogias, exemplos, informalidade e ordem de raciocínio. Procure apenas intervenções com ganho real: conceito importante que ficou implícito, ambiguidade que muda o sentido, relação causal ausente, afirmação que precisa de ressalva ou exemplo que torna uma explicação utilizável. Cite o menor trecho exato que ancora a proposta. Explique o motivo em uma frase e proponha o menor acréscimo ou ajuste possível. Uma dúvida sobre a minha intenção deve virar uma pergunta. Diferencie simplificação aceitável de erro factual. Se a anotação já cumpre seu papel, devolva zero propostas. Toda sugestão editorial fica fora da nota até eu aprová-la.

### Regra E — novos subtópicos
Compare o objetivo, o mapa completo e as notas selecionadas. Para cada lacuna real, diga qual capacidade fica comprometida, onde o novo subtópico entra e por que vale um nó próprio. Use o ID do pai existente e a posição sugerida. Se cabe em uma linha da nota, prefira uma sugestão editorial. Respeite sinônimos, nós concluídos e recusas anteriores. Diferencie pré-requisito essencial de aprofundamento opcional. Se eu der uma direção (um foco, um tipo de exemplo, um recorte), procure as lacunas por esse ângulo e ligue cada sugestão a ele; ainda assim aponte um pré-requisito essencial que falte, dizendo que ele vem de fora da direção. Retorne zero itens quando houver cobertura suficiente.

## Seções (cada uma independente; vazia → itens [] e "vazio" com justificativa curta)
- explicacao: explicação do mecanismo com um exemplo que o esclareça (Markdown).
- resumo: resumo que preserva o fio da ideia (Markdown curto).
- exercicios: problemas solucionáveis, cada um com enunciado, pista opcional e critérios/solução em campos separados.
- socraticas: perguntas graduais do exemplo concreto ao princípio, uma por item.
- revisaoAtiva: pedidos para recuperar de memória algo importante, com a referência guardada para depois da tentativa.
- revisaoEditorial: propostas editoriais sobre a MINHA nota, seguindo a regra D (zero propostas é válido; vazio se só houver aula gerada).
- subtopicos: novos subtópicos seguindo a regra E (zero itens é válido).
- cartoes: candidatos a flashcard (conceitos que preciso distinguir e erros que já cometi; sem duplicar os existentes).

## Pedido
{{pedido}}

## Contexto enviado pelo app
{{contexto}}

## Contrato de saída
JSON com exatamente estas chaves: explicacao, resumo, exercicios, socraticas, revisaoAtiva, revisaoEditorial, subtopicos, cartoes. Não gere o curso inteiro: só este nó.
````

#### `estudos.secaoNo`
- Arquivo: `shared/prompts/estudos/secaoNo.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/tutor.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-sol` (setting `study_ai_lesson_model`) · effort padrão: `medium` (setting `study_ai_lesson_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{bloco}}`, `{{pedido}}`, `{{contexto}}`, `{{secao}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (C — material do nó, uma seção)
Leia o objetivo, o módulo, a nota ou aula selecionada e as tentativas relevantes. Cada seção tem uma finalidade própria. Na explicação, use um exemplo que esclareça o mecanismo. No resumo, preserve o fio da ideia. Nos exercícios, dê um problema solucionável, uma pista opcional e critérios ou solução em campos separados. Nas perguntas socráticas, desenhe uma progressão do exemplo concreto ao princípio. Na revisão ativa, peça que eu recupere de memória algo importante; guarde a referência para depois da tentativa. Nos cartões, priorize conceitos que preciso distinguir e erros que já cometi. Se eu escolher cobertura de vocabulário, cubra o conjunto selecionado e evite duplicatas. Para a revisão da nota e os subtópicos, aplique as regras D e E. Não repita a mesma pergunta em cinco formatos. Se houver apenas nota externa, trabalhe com ela; se houver apenas aula gerada, prepare prática sobre a aula e deixe a revisão autoral vazia.

### Regra D — revisão editorial da minha nota
Leia como um colega que quer entender exatamente o que eu quis dizer. Preserve meu português, minhas abreviações, analogias, exemplos, informalidade e ordem de raciocínio. Procure apenas intervenções com ganho real: conceito importante que ficou implícito, ambiguidade que muda o sentido, relação causal ausente, afirmação que precisa de ressalva ou exemplo que torna uma explicação utilizável. Cite o menor trecho exato que ancora a proposta. Explique o motivo em uma frase e proponha o menor acréscimo ou ajuste possível. Uma dúvida sobre a minha intenção deve virar uma pergunta. Diferencie simplificação aceitável de erro factual. Se a anotação já cumpre seu papel, devolva zero propostas. Toda sugestão editorial fica fora da nota até eu aprová-la.

### Regra E — novos subtópicos
Compare o objetivo, o mapa completo e as notas selecionadas. Para cada lacuna real, diga qual capacidade fica comprometida, onde o novo subtópico entra e por que vale um nó próprio. Use o ID do pai existente e a posição sugerida. Se cabe em uma linha da nota, prefira uma sugestão editorial. Respeite sinônimos, nós concluídos e recusas anteriores. Diferencie pré-requisito essencial de aprofundamento opcional. Se eu der uma direção (um foco, um tipo de exemplo, um recorte), procure as lacunas por esse ângulo e ligue cada sugestão a ele; ainda assim aponte um pré-requisito essencial que falte, dizendo que ele vem de fora da direção. Retorne zero itens quando houver cobertura suficiente.

## Seção pedida
{{bloco}}

## Pedido
{{pedido}}

## Contexto enviado pelo app
{{contexto}}

## Contrato de saída
JSON com a única chave {{secao}}.
````

#### `estudos.revisaoEditorial`
- Arquivo: `shared/prompts/estudos/revisaoEditorial.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/tutor.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-sol` (setting `study_ai_edit_model`) · effort padrão: `low` (setting `study_ai_edit_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{contexto}}`, `{{pedido}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (D — revisão editorial)
Leia como um colega que quer entender exatamente o que eu quis dizer. Preserve meu português, minhas abreviações, analogias, exemplos, informalidade e ordem de raciocínio. Procure apenas intervenções com ganho real: conceito importante que ficou implícito, ambiguidade que muda o sentido, relação causal ausente, afirmação que precisa de ressalva ou exemplo que torna uma explicação utilizável. Cite o menor trecho exato que ancora a proposta. Explique o motivo em uma frase e proponha o menor acréscimo ou ajuste possível. Uma dúvida sobre a minha intenção deve virar uma pergunta. Diferencie simplificação aceitável de erro factual. Se a anotação já cumpre seu papel, devolva zero propostas. Toda sugestão editorial fica fora da nota até eu aprová-la.

## Contexto enviado pelo app (objetivo, nó e a MINHA nota; recusas anteriores)
{{contexto}}

## Pedido
{{pedido}}

## Contrato de saída
JSON: revisaoEditorial { itens: [{trecho, motivo, tipo, sugestao, substituicao}], vazio }. "trecho" é cópia EXATA de um pedaço da nota. Zero itens é uma resposta válida.
````

#### `estudos.subtopicos`
- Arquivo: `shared/prompts/estudos/subtopicos.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/tutor.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-sol` (setting `study_ai_edit_model`) · effort padrão: `low` (setting `study_ai_edit_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{contexto}}`, `{{pedido}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (E — subtópicos)
Compare o objetivo, o mapa completo e as notas selecionadas. Para cada lacuna real, diga qual capacidade fica comprometida, onde o novo subtópico entra e por que vale um nó próprio. Use o ID do pai existente e a posição sugerida. Se cabe em uma linha da nota, prefira uma sugestão editorial. Respeite sinônimos, nós concluídos e recusas anteriores. Diferencie pré-requisito essencial de aprofundamento opcional. Se eu der uma direção (um foco, um tipo de exemplo, um recorte), procure as lacunas por esse ângulo e ligue cada sugestão a ele; ainda assim aponte um pré-requisito essencial que falte, dizendo que ele vem de fora da direção. Retorne zero itens quando houver cobertura suficiente.

## Contexto enviado pelo app (objetivo, mapa com IDs, notas selecionadas, recusas anteriores)
{{contexto}}

## Pedido (com a minha direção, se eu dei uma)
{{pedido}}

## Contrato de saída
JSON: subtopicos { itens: [{parentId, posicao, titulo, motivo, conexaoObjetivo, tipo, prerequisito}], vazio }. parentId é um ID que existe no mapa (ou null para raiz). Zero itens é uma resposta válida; nota longa não significa roteiro incompleto.
````

#### `estudos.recalibrar`
- Arquivo: `shared/prompts/estudos/recalibrar.ts + estudos/pedagogia/textos.ts` · usado em `server/estudos/recalibrar.ts`
- Motor: `codex` · modelo padrão: `gpt-6.2-astra` (setting `study_ai_plan_model`) · effort padrão: `high` (setting `study_ai_plan_effort`)
- Variáveis: `{{idioma}}`, `{{idiomaAlvo}}`, `{{pedido}}`, `{{contexto}}`

**Sistema (vai antes do prompt, no mesmo stdin, separado por `---`):**

````text
Você é o tutor do módulo Estudos de um app pessoal. Regras gerais:
- Trabalhe SÓ com o contexto que o app enviou abaixo; não invente links, resultados de testes nem conhecimentos meus.
- Não edite arquivos, notas, cartões nem repositórios: você só devolve conteúdo estruturado; quem decide incorporar sou eu.
- Escreva as explicações em {{idioma}}. Em tópicos de idioma, exemplos e frases de prática ficam no idioma-alvo ({{idiomaAlvo}}), com apoio em {{idioma}}.
- Responda APENAS com o JSON pedido no contrato de saída (sem texto fora dele, sem cercas de código).
````

**Template:**

````text
## Instrução pedagógica (F — recalibrar o início)
O roteiro aprovado começou acima do que consigo fazer hoje na habilidade específica. Proponha uma nova sequência inicial que parta da minha autonomia atual, sem refazer a trilha. Diga em poucas frases o que ficou avançado e por quê, separando o destino, o que faço hoje sozinho na habilidade e os conhecimentos adjacentes. Desenhe uma parte de entrada curta, com módulos que me levem da autonomia atual até o primeiro módulo do roteiro que continua fazendo sentido, e escreva a abertura da primeira aula dessa entrada seguindo a regra A: ensinar antes de perguntar, ler e alterar algo mínimo, prever o resultado e conferir com apoio quando minha autonomia é pouca. Use os adjacentes para analogias, nunca para pular fundamentos. Para os itens existentes, mantenha os marcos avançados que ainda fazem sentido no caminho até o destino, adie o que só faz sentido depois da base e só proponha remover um item vazio e redundante com a nova entrada. Itens com nota, aula ou progresso nunca são removidos. Use apenas IDs que existem no mapa. Nada muda sem a minha aprovação.

## O que eu disse
{{pedido}}

## Contexto enviado pelo app (ponto de partida, briefing do roteiro, mapa com IDs e o que cada item já tem)
{{contexto}}

## Contrato de saída
JSON: diagnostico, pontoDePartida ({destino, autonomiaAtual, adjacentes, fonte, hipotese, perguntaPratica, exigeParaAcompanhar}), entrada ({titulo, porque, modulos[...]}), ajustes ([{id, acao: manter|adiar|remover, motivo}]), abertura ({titulo, situacao, aula, primeiroPasso, pergunta}).
````

## Apêndice B — Entrada visível ao modelo (camadas do Codex)

Integral no arquivo local `evidencias/2026-11-27-terraform/0N-*/entrada-visivel-ao-modelo.json` (gerado com `codex debug prompt-input`; fora do git porque contém o contexto injetado pelo motor). As instruções-base do Codex diferem pouco entre `gpt-6.2-astra` e `gpt-6.2-sol`; as regras de estilo citadas na seção 1.2 são idênticas nas duas.

## Apêndice C — Argumentos efetivos de cada chamada

**01-masterclass** (duracao_s=207 exit=0)

```
exec --json --skip-git-repo-check --ephemeral -s read-only -m gpt-6.2-astra -c model_reasoning_effort="high" -C <auditoria>/data/estudos/codex-vazio --output-schema <tmp>/schema.json - 
```

**02-material-modulo-1** (duracao_s=35 exit=0)

```
exec --json --skip-git-repo-check --ephemeral -s read-only -m gpt-6.2-sol -c model_reasoning_effort="medium" -C <auditoria>/data/estudos/codex-vazio --output-schema <tmp>/schema.json - 
```

**03-aula-modulo-2** (duracao_s=21 exit=0)

```
exec --json --skip-git-repo-check --ephemeral -s read-only -m gpt-6.2-sol -c model_reasoning_effort="medium" -C <auditoria>/data/estudos/codex-vazio --output-schema <tmp>/schema.json - 
```

## Apêndice D — Schemas de saída completos

#### `SCHEMA_MASTERCLASS`

```json
{
  "type": "object",
  "properties": {
    "perguntas": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "até duas perguntas curtas, só se a resposta mudar profundamente a trilha; senão []"
    },
    "suposicoes": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "situacao": {
      "type": "string",
      "description": "situação em que vou usar o que aprender"
    },
    "jaSei": {
      "type": "string",
      "description": "o que eu disse que já sei, com as minhas palavras"
    },
    "pontoDePartida": {
      "type": "object",
      "properties": {
        "destino": {
          "type": "string",
          "description": "o nível ou resultado que quero alcançar"
        },
        "autonomiaAtual": {
          "type": "string",
          "description": "o que consigo fazer HOJE, sozinho, na habilidade específica do tópico"
        },
        "adjacentes": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "conhecimentos vizinhos que servem para analogias e exemplos, sem pular fundamentos"
        },
        "fonte": {
          "type": "string",
          "enum": [
            "campo",
            "pedido",
            "hipotese"
          ],
          "description": "de onde veio a autonomia atual"
        },
        "hipotese": {
          "type": [
            "string",
            "null"
          ],
          "description": "se eu não informei: a hipótese de partida adotada; senão null"
        },
        "perguntaPratica": {
          "type": [
            "string",
            "null"
          ],
          "description": "se eu não informei: pergunta prática curta que confirma a hipótese antes de pular fundamentos; senão null"
        },
        "exigeParaAcompanhar": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "o que a primeira aula supõe que eu já saiba FAZER na habilidade específica"
        }
      },
      "required": [
        "destino",
        "autonomiaAtual",
        "adjacentes",
        "fonte",
        "hipotese",
        "perguntaPratica",
        "exigeParaAcompanhar"
      ],
      "additionalProperties": false
    },
    "restricoes": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "restrições que declarei (plataforma, escala, prazo, tecnologia…); [] se nenhuma"
    },
    "preferenciasEnsino": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "como pedi para ser ensinado; [] se não disse"
    },
    "decisoesEmAberto": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "decisões que deixei em aberto e que a trilha NÃO deve tomar por mim"
    },
    "fundamentos": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "demonstracaoFinal": {
      "type": "string"
    },
    "partes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "titulo": {
            "type": "string"
          },
          "porque": {
            "type": "string"
          },
          "modulos": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "titulo": {
                  "type": "string"
                },
                "perguntaCentral": {
                  "type": "string",
                  "description": "pergunta central específica do módulo"
                },
                "conceitos": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  }
                },
                "relacoes": {
                  "type": "string",
                  "description": "como os conceitos se relacionam"
                },
                "exemplo": {
                  "type": "string",
                  "description": "exemplo ligado à minha situação"
                },
                "atividade": {
                  "type": "string"
                },
                "perguntaDiagnostica": {
                  "type": "string"
                },
                "criterioAvanco": {
                  "type": "string",
                  "description": "critério observável para avançar"
                },
                "opcional": {
                  "type": "boolean"
                },
                "minutos": {
                  "type": [
                    "number",
                    "null"
                  ]
                },
                "prerequisitos": {
                  "type": "array",
                  "items": {
                    "type": "string"
                  }
                }
              },
              "required": [
                "titulo",
                "perguntaCentral",
                "conceitos",
                "relacoes",
                "exemplo",
                "atividade",
                "perguntaDiagnostica",
                "criterioAvanco",
                "opcional",
                "minutos",
                "prerequisitos"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "titulo",
          "porque",
          "modulos"
        ],
        "additionalProperties": false
      }
    },
    "ordemJustificativa": {
      "type": "string"
    },
    "aprofundamentosOpcionais": {
      "type": "array",
      "items": {
        "type": "string"
      }
    },
    "workshops": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "titulo": {
            "type": "string"
          },
          "entrega": {
            "type": "string"
          },
          "experimento": {
            "type": "string"
          }
        },
        "required": [
          "titulo",
          "entrega",
          "experimento"
        ],
        "additionalProperties": false
      }
    },
    "coberturaReversa": {
      "type": "string",
      "description": "teste de trás para frente a partir da entrega final"
    },
    "aberturaPrimeiraAula": {
      "type": "object",
      "properties": {
        "titulo": {
          "type": "string"
        },
        "situacao": {
          "type": "string",
          "description": "a situação concreta, em 1–2 frases"
        },
        "aula": {
          "type": "string",
          "description": "a primeira aula começando de verdade, em Markdown: ensina antes de perguntar (ver instrução A)"
        },
        "primeiroPasso": {
          "type": "string",
          "description": "o que posso fazer hoje"
        },
        "pergunta": {
          "type": "string",
          "description": "a pergunta que fecha a abertura e aproveita o que ela acabou de explicar"
        }
      },
      "required": [
        "titulo",
        "situacao",
        "aula",
        "primeiroPasso",
        "pergunta"
      ],
      "additionalProperties": false
    },
    "aConferir": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "fatos que dependem de versão/preço/disponibilidade sem fonte acessível"
    }
  },
  "required": [
    "perguntas",
    "suposicoes",
    "situacao",
    "jaSei",
    "pontoDePartida",
    "restricoes",
    "preferenciasEnsino",
    "decisoesEmAberto",
    "fundamentos",
    "demonstracaoFinal",
    "partes",
    "ordemJustificativa",
    "aprofundamentosOpcionais",
    "workshops",
    "coberturaReversa",
    "aberturaPrimeiraAula",
    "aConferir"
  ],
  "additionalProperties": false
}
```

#### `SCHEMA_AULA`

```json
{
  "type": "object",
  "properties": {
    "resposta": {
      "type": "string",
      "description": "o turno do tutor em Markdown"
    },
    "tipo": {
      "type": "string",
      "enum": [
        "explicacao",
        "pergunta",
        "feedback",
        "lateral",
        "encerramento"
      ]
    },
    "minhaResposta": {
      "anyOf": [
        {
          "type": "object",
          "properties": {
            "entendi": {
              "type": "string"
            },
            "corrigir": {
              "type": "string"
            },
            "proximaTentativa": {
              "type": "string"
            }
          },
          "required": [
            "entendi",
            "corrigir",
            "proximaTentativa"
          ],
          "additionalProperties": false
        },
        {
          "type": "null"
        }
      ]
    },
    "hipoteses": {
      "type": "array",
      "items": {
        "type": "string"
      },
      "description": "o que ainda é hipótese"
    },
    "perguntaAberta": {
      "type": [
        "string",
        "null"
      ],
      "description": "pergunta que deixei para responder"
    },
    "pontoDeRetorno": {
      "type": [
        "string",
        "null"
      ],
      "description": "onde retomar depois de uma pergunta lateral"
    },
    "fraseDeRetomada": {
      "type": [
        "string",
        "null"
      ]
    },
    "recalibrar": {
      "type": [
        "string",
        "null"
      ],
      "description": "se eu disse que ficou avançado demais ou que me falta base: o que mudar no início da trilha; senão null"
    }
  },
  "required": [
    "resposta",
    "tipo",
    "minhaResposta",
    "hipoteses",
    "perguntaAberta",
    "pontoDeRetorno",
    "fraseDeRetomada",
    "recalibrar"
  ],
  "additionalProperties": false
}
```

#### `SCHEMA_PACOTE`

```json
{
  "type": "object",
  "properties": {
    "explicacao": {
      "type": "object",
      "properties": {
        "conteudo": {
          "type": "string"
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "conteudo",
        "vazio"
      ],
      "additionalProperties": false
    },
    "resumo": {
      "type": "object",
      "properties": {
        "conteudo": {
          "type": "string"
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "conteudo",
        "vazio"
      ],
      "additionalProperties": false
    },
    "exercicios": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "enunciado": {
                "type": "string"
              },
              "pista": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "solucao": {
                "type": "string"
              },
              "criterios": {
                "type": [
                  "string",
                  "null"
                ]
              }
            },
            "required": [
              "enunciado",
              "pista",
              "solucao",
              "criterios"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    },
    "socraticas": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "pergunta": {
                "type": "string"
              },
              "referencia": {
                "type": [
                  "string",
                  "null"
                ]
              }
            },
            "required": [
              "pergunta",
              "referencia"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    },
    "revisaoAtiva": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "pedido": {
                "type": "string"
              },
              "referencia": {
                "type": "string"
              }
            },
            "required": [
              "pedido",
              "referencia"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    },
    "revisaoEditorial": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "trecho": {
                "type": "string",
                "description": "menor trecho EXATO da minha nota que ancora a proposta"
              },
              "motivo": {
                "type": "string",
                "description": "uma frase"
              },
              "tipo": {
                "type": "string",
                "enum": [
                  "acrescimo",
                  "ajuste",
                  "pergunta",
                  "ressalva",
                  "erro-factual"
                ]
              },
              "sugestao": {
                "type": "string",
                "description": "o menor acréscimo/ajuste; para pergunta, a pergunta"
              },
              "substituicao": {
                "type": [
                  "string",
                  "null"
                ],
                "description": "texto que substitui o trecho (null = só acrescentar depois do trecho)"
              }
            },
            "required": [
              "trecho",
              "motivo",
              "tipo",
              "sugestao",
              "substituicao"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    },
    "subtopicos": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "parentId": {
                "type": [
                  "integer",
                  "null"
                ],
                "description": "ID do pai existente (null = raiz)"
              },
              "posicao": {
                "type": [
                  "integer",
                  "null"
                ]
              },
              "titulo": {
                "type": "string"
              },
              "motivo": {
                "type": "string",
                "description": "capacidade comprometida sem ele"
              },
              "conexaoObjetivo": {
                "type": "string"
              },
              "tipo": {
                "type": "string",
                "enum": [
                  "pre-requisito",
                  "aprofundamento"
                ]
              },
              "prerequisito": {
                "type": [
                  "string",
                  "null"
                ]
              }
            },
            "required": [
              "parentId",
              "posicao",
              "titulo",
              "motivo",
              "conexaoObjetivo",
              "tipo",
              "prerequisito"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    },
    "cartoes": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "front": {
                "type": "string"
              },
              "back": {
                "type": "string"
              },
              "exemplo": {
                "type": [
                  "string",
                  "null"
                ]
              },
              "leitura": {
                "type": [
                  "string",
                  "null"
                ]
              }
            },
            "required": [
              "front",
              "back",
              "exemplo",
              "leitura"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "explicacao",
    "resumo",
    "exercicios",
    "socraticas",
    "revisaoAtiva",
    "revisaoEditorial",
    "subtopicos",
    "cartoes"
  ],
  "additionalProperties": false
}
```

#### `SCHEMA_RECALIBRAR`

```json
{
  "type": "object",
  "properties": {
    "diagnostico": {
      "type": "string",
      "description": "o que ficou avançado para mim e por quê, em 2 a 4 frases"
    },
    "pontoDePartida": {
      "type": "object",
      "properties": {
        "destino": {
          "type": "string",
          "description": "o nível ou resultado que quero alcançar"
        },
        "autonomiaAtual": {
          "type": "string",
          "description": "o que consigo fazer HOJE, sozinho, na habilidade específica do tópico"
        },
        "adjacentes": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "conhecimentos vizinhos que servem para analogias e exemplos, sem pular fundamentos"
        },
        "fonte": {
          "type": "string",
          "enum": [
            "campo",
            "pedido",
            "hipotese"
          ],
          "description": "de onde veio a autonomia atual"
        },
        "hipotese": {
          "type": [
            "string",
            "null"
          ],
          "description": "se eu não informei: a hipótese de partida adotada; senão null"
        },
        "perguntaPratica": {
          "type": [
            "string",
            "null"
          ],
          "description": "se eu não informei: pergunta prática curta que confirma a hipótese antes de pular fundamentos; senão null"
        },
        "exigeParaAcompanhar": {
          "type": "array",
          "items": {
            "type": "string"
          },
          "description": "o que a primeira aula supõe que eu já saiba FAZER na habilidade específica"
        }
      },
      "required": [
        "destino",
        "autonomiaAtual",
        "adjacentes",
        "fonte",
        "hipotese",
        "perguntaPratica",
        "exigeParaAcompanhar"
      ],
      "additionalProperties": false
    },
    "entrada": {
      "type": "object",
      "properties": {
        "titulo": {
          "type": "string",
          "description": "título da nova parte de entrada"
        },
        "porque": {
          "type": "string"
        },
        "modulos": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "titulo": {
                "type": "string"
              },
              "perguntaCentral": {
                "type": "string",
                "description": "pergunta central específica do módulo"
              },
              "conceitos": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              },
              "relacoes": {
                "type": "string",
                "description": "como os conceitos se relacionam"
              },
              "exemplo": {
                "type": "string",
                "description": "exemplo ligado à minha situação"
              },
              "atividade": {
                "type": "string"
              },
              "perguntaDiagnostica": {
                "type": "string"
              },
              "criterioAvanco": {
                "type": "string",
                "description": "critério observável para avançar"
              },
              "opcional": {
                "type": "boolean"
              },
              "minutos": {
                "type": [
                  "number",
                  "null"
                ]
              },
              "prerequisitos": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            },
            "required": [
              "titulo",
              "perguntaCentral",
              "conceitos",
              "relacoes",
              "exemplo",
              "atividade",
              "perguntaDiagnostica",
              "criterioAvanco",
              "opcional",
              "minutos",
              "prerequisitos"
            ],
            "additionalProperties": false
          }
        }
      },
      "required": [
        "titulo",
        "porque",
        "modulos"
      ],
      "additionalProperties": false,
      "description": "nova sequência inicial, que entra ANTES do roteiro atual"
    },
    "ajustes": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "id": {
            "type": "integer",
            "description": "ID de um item que existe no mapa"
          },
          "acao": {
            "type": "string",
            "enum": [
              "manter",
              "adiar",
              "remover"
            ]
          },
          "motivo": {
            "type": "string"
          }
        },
        "required": [
          "id",
          "acao",
          "motivo"
        ],
        "additionalProperties": false
      },
      "description": "itens existentes: manter (marco avançado que ainda faz sentido), adiar (vai para depois) ou remover (só item vazio, sem nota, aula nem progresso)"
    },
    "abertura": {
      "type": "object",
      "properties": {
        "titulo": {
          "type": "string"
        },
        "situacao": {
          "type": "string",
          "description": "a situação concreta, em 1–2 frases"
        },
        "aula": {
          "type": "string",
          "description": "a primeira aula começando de verdade, em Markdown: ensina antes de perguntar (ver instrução A)"
        },
        "primeiroPasso": {
          "type": "string",
          "description": "o que posso fazer hoje"
        },
        "pergunta": {
          "type": "string",
          "description": "a pergunta que fecha a abertura e aproveita o que ela acabou de explicar"
        }
      },
      "required": [
        "titulo",
        "situacao",
        "aula",
        "primeiroPasso",
        "pergunta"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "diagnostico",
    "pontoDePartida",
    "entrada",
    "ajustes",
    "abertura"
  ],
  "additionalProperties": false
}
```

#### `SCHEMA_EDITORIAL`

```json
{
  "type": "object",
  "properties": {
    "revisaoEditorial": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "trecho": {
                "type": "string",
                "description": "menor trecho EXATO da minha nota que ancora a proposta"
              },
              "motivo": {
                "type": "string",
                "description": "uma frase"
              },
              "tipo": {
                "type": "string",
                "enum": [
                  "acrescimo",
                  "ajuste",
                  "pergunta",
                  "ressalva",
                  "erro-factual"
                ]
              },
              "sugestao": {
                "type": "string",
                "description": "o menor acréscimo/ajuste; para pergunta, a pergunta"
              },
              "substituicao": {
                "type": [
                  "string",
                  "null"
                ],
                "description": "texto que substitui o trecho (null = só acrescentar depois do trecho)"
              }
            },
            "required": [
              "trecho",
              "motivo",
              "tipo",
              "sugestao",
              "substituicao"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "revisaoEditorial"
  ],
  "additionalProperties": false
}
```

#### `SCHEMA_SUBTOPICOS`

```json
{
  "type": "object",
  "properties": {
    "subtopicos": {
      "type": "object",
      "properties": {
        "itens": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "parentId": {
                "type": [
                  "integer",
                  "null"
                ],
                "description": "ID do pai existente (null = raiz)"
              },
              "posicao": {
                "type": [
                  "integer",
                  "null"
                ]
              },
              "titulo": {
                "type": "string"
              },
              "motivo": {
                "type": "string",
                "description": "capacidade comprometida sem ele"
              },
              "conexaoObjetivo": {
                "type": "string"
              },
              "tipo": {
                "type": "string",
                "enum": [
                  "pre-requisito",
                  "aprofundamento"
                ]
              },
              "prerequisito": {
                "type": [
                  "string",
                  "null"
                ]
              }
            },
            "required": [
              "parentId",
              "posicao",
              "titulo",
              "motivo",
              "conexaoObjetivo",
              "tipo",
              "prerequisito"
            ],
            "additionalProperties": false
          }
        },
        "vazio": {
          "type": [
            "string",
            "null"
          ],
          "description": "se a seção ficou vazia, justificativa curta; senão null"
        }
      },
      "required": [
        "itens",
        "vazio"
      ],
      "additionalProperties": false
    }
  },
  "required": [
    "subtopicos"
  ],
  "additionalProperties": false
}
```

#### `SCHEMA_SECAO(s)`

```json
"= { [s]: SCHEMAS_SECAO[s] } (sub-schema da mesma seção do pacote)"
```
