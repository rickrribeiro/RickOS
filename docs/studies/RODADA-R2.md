# Rodada R2: prompts pedagógicos V1

Status:

- **R2A** executada, preservada e avaliada externamente (seção 6).
- **R2C** executada e avaliada externamente, com assistência de IA (seção 7).
- **R2B pareada** executada e avaliada externamente, com assistência de IA (seção 8).
- **Rodada encerrada** (seção 9). Ficam pendentes as evidências integrais das avaliações da R2B e da R2C e a importação opcional do ChatGPT.
- **Próxima etapa:** Curriculum Architect e Curriculum Reviewer, com prompts fornecidos externamente.

Nada aqui muda a produção. O laboratório e os comandos estão descritos em [`AI-BENCHMARK.md`](AI-BENCHMARK.md), e a direção geral em [`LEARNING-ENGINE-V2.md`](LEARNING-ENGINE-V2.md).

O objetivo é medir **o que os prompts V1 conseguem**, não implementar a Learning Engine V2.

## 1. Ponto de partida: avaliação externa da R1

As seis respostas da R1 foram avaliadas por fora (ChatGPT) com a rubrica do laboratório.

| Execução R1 | Nota ponderada | Situação |
|---|---|---|
| Aula · Codex native | 70 | sem erro material registrado |
| Aula · Codex custom | 79,5 | sem erro material registrado |
| Aula · Claude custom | 70,5 ¹ | sem erro material registrado |
| Material · Codex native | 68,5 | sem erro material registrado |
| Material · Codex custom | 72 | sem erro material registrado |
| Material · Claude custom | 79 | **reprovada (erro técnico material)** |

São avaliações qualitativas, não testes de execução, e uma amostra por variante não permite conclusão causal.

¹ Corrigido de 71,5: as notas por critério informadas (7, 5, 7, 8, 8, 9, 5, 9) somam 70,5 com os pesos da aula. O arquivo da avaliação guarda as notas e a correção, e um teste confere a soma.

Erros técnicos registrados no material do Claude custom:

1. **Ordem lexical (material, eliminatório).** O gabarito diz que `keys()` sobre api, worker, cron e auth dá `[auth, api, cron, worker]`. A ordem lexical é `[api, auth, cron, worker]`. Com `count` e `triggers_replace`, `svc[0]` não muda; só `svc[1]` e `svc[2]` são substituídos, e `svc[3]` é criado. O erro se propaga para uma pergunta socrática, um item de revisão e um flashcard ("adicionar auth desloca tudo").
2. **`moved` em uma linha (não material).** `moved { from = … to = … }` com dois argumentos numa linha não é aceito pelo HCL. O conceito ensinado está certo e o erro é de forma, por isso o laboratório o classificou como não material. Você pode reclassificar.

O registro estruturado, com os trechos literais, está em `server/estudos/lab/avaliacoes/2026-11-27-r1-ambiente.externa.json`. O relatório da R1 (`relatorio --rodada 2026-11-27-r1-ambiente`) mostra essa avaliação e a condição eliminatória.

**Como os erros foram confirmados.** A ordem lexical foi conferida por ordenação determinística de strings, sem executar código do modelo. Nenhum dos dois achados foi executado no Terraform, porque o CLI não está instalado nesta máquina (ver Limitações). Os casos de verificação para os dois já existem (`lab/verificacoes/r1-*.json`) e rodam com `verificar` assim que houver um binário.

### Condição eliminatória

> Erro técnico material é eliminatório: a amostra é reprovada independentemente da nota ponderada.

**Material** é o erro que muda o que o estudante aprenderia ou faria: uma previsão errada, um gabarito errado, um comando ou configuração que quebra o caso ensinado. Cada erro registrado traz o trecho literal, a correção e como foi confirmado. A regra vale para fichas humanas, para o juiz e para avaliações externas.

## 2. Prompts V1

| Operação | Arquivo | SHA-256 |
|---|---|---|
| aula completa | `server/estudos/lab/prompts/v1-externo/aula-completa.v1.md` | `694500e8…ef830e7` |
| material e prática | `server/estudos/lab/prompts/v1-externo/material-pratica.v1.md` | `ea145fc3…eaac0` |

- **Preservados byte a byte.** O `manifesto.json` guarda o SHA-256 de cada arquivo. Se um deles for alterado, o laboratório recusa carregá-lo. Uma versão nova vai numa pasta nova.
- **Frontmatter validado:** `id`, `version`, `output: markdown` e um mapa `variables` com a descrição de cada variável. As variáveis declaradas são exatamente as usadas.
- **Separação de dados:** cada `{{variável}}` só pode aparecer dentro de um bloco delimitado (`<perfil_estudante>…</perfil_estudante>`). Uma variável fora de bloco é erro.
- **Escape:** nos dados interpolados, só os delimitadores de bloco são escapados (`</perfil_estudante>` vira `&lt;/perfil_estudante>`). Código com `<`, heredocs e comparações passam intactos. A interpolação é de passagem única, então um `{{x}}` dentro de um dado não é reinterpretado.
- **Ausência explícita:** uma variável sem informação recebe `[ausente: motivo]`. Variável vazia é erro, para nada ser preenchido por omissão ou inventado. `idioma_alvo` recebe `nulo`, como o próprio frontmatter define.
- **Registro:** cada execução grava o prompt final (`prompt.md`), os valores de cada variável (`variaveis.json`) e, em `execucao.json`, o template, o SHA-256, o contexto e a quantidade de escapes.

## 3. Contexto R2

O fixture `server/estudos/lab/cenarios/terraform.contexto-r2.json` usa o mesmo cenário (Terraform) e o mesmo módulo de referência da R1, "2. Modelar serviços com identidades estáveis". O fixture da R1 (`terraform.json` e o roteiro congelado) continua intacto para reprodução.

| Informação | Como está no R2 |
|---|---|
| Conhecimento específico atual | declarado, com a citação literal do pedido e do campo de ponto de partida |
| Conhecimentos adjacentes | declarados (engenharia de software, AWS, Kubernetes, infraestrutura), sem nível inventado |
| Objetivo final | o objetivo do tópico, igual ao pedido |
| Restrições e preferências de ensino | **ausentes**: o estudante não declarou nenhuma |
| Evidências | **ausentes**: nenhuma evidência de aprendizagem registrada |
| Hipóteses | duas, cada uma com a base (fundamentos do módulo 1 não consolidados; Kubernetes como ponte) |
| Especificação do módulo | completa: pergunta central, conceitos, relações, exemplo, atividade, pergunta diagnóstica, critério de domínio, pré-requisitos |
| Posição curricular | estrutura do roteiro, especificação do módulo 1 e do módulo 3, dependências e limites do escopo (dependências e substituição no 3; import e `moved` no 8; backend no 5) |
| Registrado pelo roteiro | destino, decisões em aberto e demonstração final, marcados como "gerado pelo roteiro, não declarado pelo estudante" |
| Estado de aprendizagem | o real da auditoria: nada concluído; aula do módulo 1 aberta com um turno do professor e sem resposta; material do módulo 1 gerado, sem cartões aprovados |
| Fontes, notas autorais, cartões existentes | **ausentes** |

O validador do contexto recusa uma citação que não esteja no texto do estudante e qualquer campo declarado que repita as instruções do app que contaminaram o roteiro congelado.

### Diferenças de contexto entre R1 e R2

**Uma melhora da R2 sobre a R1 não pode ser atribuída automaticamente ao prompt.** Entre as duas rodadas mudaram, ao mesmo tempo, o prompt, o contrato de saída e o contexto:

1. R1 enviava as "Restrições" e "Preferências de ensino" do roteiro, que eram instruções do app. R2 as envia como ausentes.
2. R1 enviava as "Suposições" e a "Situação" do roteiro; R2 não envia.
3. R1 descrevia os adjacentes na redação do roteiro; R2 usa a declaração do estudante e põe a ponte com o Kubernetes como hipótese.
4. R1 não enviava estado de aprendizagem; R2 envia o estado real.
5. R1 trazia só os títulos do módulo anterior e do próximo (no material, o mapa com IDs); R2 traz as especificações completas, a estrutura sem IDs e os limites do escopo.
6. R2 marca destino, decisões em aberto e demonstração final como "registrados pelo roteiro"; R1 os misturava ao briefing.
7. R1 pedia a aula como primeiro turno do tutor, com contrato JSON de micro-turno; R2 pede a aula completa em Markdown livre.
8. R1 enviava, antes dos dados, as regras gerais do tutor de produção e a instrução pedagógica B ou C; R2 envia só o prompt V1.
9. Material: R1 pedia as 8 seções do pacote sem aula de referência; R2C recebe a mesma aula congelada para todos os motores.

A especificação do módulo 2 é a mesma nas duas rodadas. A lista completa fica no próprio fixture (`diferencasEmRelacaoAR1`). Para separar o efeito do prompt do efeito do contexto, falta uma rodada que cruze os dois fatores: o prompt V1 com o contexto R1, ou o prompt de produção com o contexto R2. Isso não foi feito.

## 4. Desenho das etapas

| Etapa | Variantes | Prompt · contrato | O que fica fixo | Estado |
|---|---|---|---|---|
| **R2A** aula | `R2A-codex-sol-native`, `R2A-codex-sol-custom`, `R2A-codex-astra-custom`, `R2A-claude-opus-custom`; `R2A-G-chatgpt` por importação | aula-completa V1 · Markdown livre | texto do prompt (mesmo hash), contexto r2, escopo, effort `medium` | **executada** |
| **R2B** contrato | `R2B-*` (os mesmos quatro ambientes) | `v1-externo-json` (derivado; só a serialização muda) · JSON `{conteudoMarkdown}` | contexto, escopo e effort da R2A; busca **desabilitada** | preparada, não executada |
| **R2C** material | `R2C-*` (os mesmos quatro ambientes) | material-pratica V1 · Markdown livre | a **mesma** aula de referência congelada e o mesmo perfil para todos; busca **desabilitada** | preparada, não executada; exige `--aula-referencia` |
| repetição sem busca | `R2A-codex-sol-custom-sem-busca` | igual à R2A do sol custom | tudo igual; só a busca fica desabilitada | preparada, não executada |

- **Instruções-base custom:** as neutras da R1 (`neutra-v1`), para não introduzir outra metodologia pedagógica como variável.
- **Claude:** pedido como `opus` (o alias oficial do CLI); o modelo efetivo é lido da saída e fica em `execucao.json`.
- **Astra com `medium`:** a produção usa astra com `high`. O effort `medium` foi pedido para igualar as quatro variantes. Se o modelo não aceitasse esse effort, a execução registraria o erro.
- **R2B, sem instrução conflitante.** O prompt V1 original e o manifesto dele não mudam. A R2B usa uma versão **derivada**, `prompts/v1-externo-json/aula-completa.v1-json.md`, cuja única diferença pedagógica é a instrução de serialização:
  - **antes:** "Retorne exclusivamente a aula em Markdown livre, começando pelo título. Não retorne JSON, …"
  - **depois:** "Retorne exclusivamente um objeto JSON com um único campo, `conteudoMarkdown`, cujo valor é a aula em Markdown livre, começando pelo título. Não inclua outros campos, …"

  No frontmatter, que não vai ao modelo, mudam só `version` (`1.0.0-json.1`) e `output` (`json`). O schema do motor exige exatamente `{conteudoMarkdown}`.

  | Arquivo | SHA-256 |
  |---|---|
  | origem `v1-externo/aula-completa.v1.md` | `694500e8d50adc5c9bead5823301e91392ea70886ab388b9ed622cce1ef830e7` |
  | derivado `v1-externo-json/aula-completa.v1-json.md` | `6b127b5dc27d5081faefa5d6c39821912971b74c145e2722f24076c854a4878c` |
  | diff `v1-externo-json/aula-completa.v1-json.diff` | `15d7fd8178b2491a79e98f520bc2947bc7e21574901178e643e4340691b0a3c4` |

  - O manifesto da versão derivada registra a origem, o diff e os três hashes. O laboratório recusa carregá-la se a origem ou o diff não baterem.
  - Renderizado com o mesmo contexto, o texto da R2B difere do que a R2A enviou **em uma linha só** (a 60, de 233). O hash da R2B é `aecacb0cd74c`; o da R2A, `58520cf2c871`.
  - Contrato e instrução nunca se contradizem: o V1 só aceita Markdown livre e o derivado só aceita o JSON mínimo.
- **R2C:** a aula de referência é um arquivo escolhido por você depois da avaliação da R2A, por exemplo o `resposta.md` da melhor aula. O mesmo texto vai a todos os motores; o SHA-256 dele fica registrado. O plano recusa rodar sem ela.

## 5. Avaliação

As rubricas e os pesos da R1 continuam. A ficha nova (`ficha/2`) também exige os **achados**, que não entram na soma ponderada:

- erros técnicos materiais (eliminatórios), cada um com trecho literal, correção e como foi confirmado;
- cobertura efetiva das competências;
- dependência de turnos futuros;
- coerência dos exemplos e gabaritos;
- premissas não declaradas;
- uso adequado dos conhecimentos adjacentes;
- distinção entre resultado previsto e executado.

Cada achado precisa de evidência do mesmo tipo das notas: um trecho literal da resposta ou uma ausência verificável. Quantidade de palavras não é evidência. O juiz automático (opcional) passou a usar `juiz-v1`, que pede os mesmos achados; as fichas dele continuam separadas das suas.

### Rubrica especializada de prática (R2C em diante)

A rubrica original continua igual, para manter a comparação histórica. A operação de prática ganha uma segunda rubrica, `pratica-especializada/1`, avaliada **além** da original e no campo `especializada` da ficha:

| Critério | Peso |
|---|---|
| Qualidade dos exercícios e raciocínio exigido | 20 |
| Precisão técnica e dos gabaritos | 20 |
| Cobertura das competências da aula | 15 |
| Progressão de dificuldade | 10 |
| Transferência para novos cenários | 10 |
| Qualidade dos flashcards | 10 |
| Qualidade das explicações das soluções | 10 |
| Calibração ao estudante | 5 |

As notas são inteiras, de 0 a 10, e cada uma exige evidência literal ou uma ausência concreta. Erro técnico material continua eliminatório e fica registrado nos achados da ficha. Além das notas, a ficha registra com evidência estes pontos de atenção, que não entram na soma:

- exercícios redundantes;
- gabaritos que não explicam o raciocínio;
- exercícios que dependem de conteúdo ainda não ensinado;
- erros propagados da aula para exercícios ou cartões;
- flashcards amplos demais ou com várias ideias;
- aplicação do conhecimento em situações diferentes das da aula;
- cartões tratados como sugestões.

O pacote cego de prática (`cegar`) já traz as duas rubricas no `RUBRICA.md`, e o relatório mostra os dois totais.

### Verificação isolada de exemplos

O comando `verificar` executa casos Terraform em isolamento:

1. **Análise estática.** Só passam `terraform_data`, variáveis, locals e outputs. São recusados provisioners, `external` e `http`, providers externos, módulos, backends, `cloud` e leitura de arquivos.
2. **Diretório temporário próprio.** HOME, TMPDIR, TF_DATA_DIR e o arquivo de configuração do CLI apontam para ele; `-plugin-dir` vazio impede instalar providers.
3. **`sandbox-exec`:** sem rede e sem escrita fora do diretório.

O registro guarda argv, códigos de saída, saídas, o SHA-256 de cada arquivo e do binário, a versão e o perfil do sandbox.

O código de uma resposta só roda depois de copiado para um caso (`lab/verificacoes/` ou um JSON local), com a origem e qualquer adaptação declaradas. O laboratório não extrai nem executa código das respostas automaticamente. O binário do Terraform vem de `--terraform` ou de `RICKOS_LAB_TERRAFORM`; o laboratório não baixa nada.

## 6. Resultados da R2A

Rodada `2026-11-27-r2a-aula`, executada em 2026-11-27, com o comando `plano r2a-aula`. Status: 4 de 4 ok. O `promptHash` é o mesmo nas quatro execuções (`58520cf2c871`, 18.844 caracteres).

| Variante | Modelo efetivo · effort | Duração | Tokens entrada (cache) → saída | Raciocínio informado | Contexto fora do prompt |
|---|---|---|---|---|---|
| Codex sol native | gpt-6.2-sol · medium | 102,7 s | 23.589 (13.952) → 4.723 | 1.072 | 74.057 caracteres |
| Codex sol custom | gpt-6.2-sol · medium | 133,7 s | 71.681 (47.232) → 5.382 | 539 | 35.844 caracteres |
| Codex astra custom | gpt-6.2-astra · medium | 123,5 s | 11.702 (0) → 4.328 | 0 | 36.268 caracteres |
| Claude opus custom | claude-opus-5-5 · medium | 178,2 s | 8.133 (0) → 19.358 | não informado | não exposto |

O Codex informou `reasoning_output_tokens = 0` para o astra. Isso não prova que ele não raciocinou.

### Observações verificáveis (não são nota)

- **Busca na web no Codex sol custom.** Essa variante fez **3 buscas na web** (`web_search` nos eventos) e cita 11 URLs da documentação da HashiCorp. Daí vêm os 71 mil tokens de entrada: cada busca reenvia o contexto. As outras três variantes não buscaram.
  - A busca é uma ferramenta hospedada do Codex, ativa por padrão. Ela não aparece na reconstrução do `codex debug prompt-input`, e o perfil custom não a desliga.
  - Logo, **ela também está disponível na produção e na R1**, que não buscaram.
  - Ou seja, a disponibilidade foi igual para as três variantes Codex, mas o uso não. Essa variante teve uma fonte de informação que as outras não tiveram: uma diferença entre ela e as outras não pode ser atribuída só ao ambiente.
  - O Claude roda com `--tools ""`, sem busca.
- **Nenhuma aula termina pedindo resposta do aluno.** Indicador "termina com pergunta" = não nas quatro; na R1, as aulas eram micro-turnos de cerca de 500 palavras. As quatro trazem verificação de compreensão com solução separada, como o prompt pede.
- **Tamanho e estrutura** (indicadores, não nota): Claude cerca de 5.500 palavras e 30 blocos de código; os Codex entre 2.300 e 2.700 palavras. Seis ou sete dos sete conceitos do módulo citados em todas.
- **Contaminação do perfil:** nenhuma.
- **Previsto × executado:** todas apresentam planos e saídas como esperados. A do Claude declara explicitamente que os planos "não foram executados" e lista "fatos a verificar na sua instalação".
- **Conferência técnica parcial, feita por leitura.** Conferi os pontos que geraram erros na R1:
  - ordem lexical de chaves (`keys()`, `sort`, `reverse(sort(...))`);
  - previsões de `count` ao retirar e ao inserir no meio;
  - forma do `moved`.

  Não encontrei erro nesses pontos. Isso **não** é uma revisão completa das quatro aulas, e nenhum exemplo foi executado (ver Limitações).

### Condição de busca na web de cada execução

As quatro execuções estão **preservadas como foram feitas**: nenhum arquivo foi alterado. A pasta `execucoes/` da rodada está em somente leitura, e o SHA-256 de cada um dos 38 arquivos está em `preservacao-execucoes.sha256`. Uma execução concluída também não é mais sobrescrita sem `--sobrescrever`.

A classificação fica num arquivo à parte e versionado, `server/estudos/lab/avaliacoes/2026-11-27-r2a-aula.condicoes.json`, que guarda as métricas, as buscas, as fontes citadas e os hashes de cada resposta.

| Execução | Busca na web |
|---|---|
| Codex sol native | habilitada (padrão do CLI), não usada |
| **Codex sol custom** | **habilitada (padrão do CLI) e usada: 3 buscas.** Duas buscas restritas a developer.hashicorp.com e às releases do Terraform, e a abertura da página de release v1.4.0. As 11 URLs citadas estão registradas. |
| Codex astra custom | habilitada (padrão do CLI), não usada |
| Claude opus custom | sem ferramentas (`--tools ""`) |

A aula do sol custom é uma **execução com pesquisa habilitada**. Para comparar as duas condições, a variante `R2A-codex-sol-custom-sem-busca` repete só essa execução com a busca desabilitada; ela não foi executada.

### Decisão: busca desabilitada nos benchmarks controlados

A partir da R2B e da R2C, todos os motores rodam sem busca, por mecanismo oficial e só naquela execução:

- **Codex:** `-c web_search="disabled"` na linha de comando. O CLI valida essa chave: um valor inválido dá erro, com `disabled`, `cached`, `indexed` e `live` como valores aceitos. O `config.toml` não é tocado.
- **Claude Code:** o motor do gateway já roda com `--tools ""`, sem WebSearch nem WebFetch.

O registro de cada execução guarda a condição (`efetivo.buscaWeb`) e quantas buscas houve (`metricas.buscasWeb`, contadas nos eventos), e o relatório mostra uma coluna "Busca na web".

A produção não mudou: a busca continua no padrão do CLI.

### Prompt da R2A para o ChatGPT

O texto efetivamente enviado está disponível e é o mesmo nas quatro execuções: `prompt.md` em cada pasta de `execucoes/`, com hash `58520cf2c871` e 18.844 caracteres.

- **Conferido contra o que os CLIs receberam:** o stdin capturado do Codex é igual a ele; no Claude, o mesmo texto vai por `-p`.
- **Reproduzível a partir do fixture:** remontar o prompt hoje dá exatamente o mesmo texto.
- **Para o ChatGPT:** cole esse arquivo inteiro numa conversa nova e importe a resposta como `R2A-G-chatgpt`.

### Avaliação externa da R2A

A avaliação foi do ChatGPT, recebida em 2026-11-27, com os oito critérios e os pesos da rubrica original. Ela está registrada em `server/estudos/lab/avaliacoes/2026-11-27-r2a-aula.externa.json`. Um teste confere que cada total é a soma ponderada das notas por critério.

| Aula | Notas (prof., abr., prog., prec., ex., calib., prát., clar.) | Total | Situação |
|---|---|---|---|
| Codex sol native | 8, 9, 9, 8, 7, 8, 8, 9 | 83 | abaixo da meta de 85 |
| Codex sol custom | 9, 9, 9, 9, 8, 9, 9, 9 | 89 | aprovada qualitativamente (com busca: 3 buscas) |
| **Codex astra custom** | 10, 9, 9, 9, 9, 8, 9, 9 | **91** | aprovada qualitativamente; **aula de referência da R2C** |
| Claude opus custom | 9, 10, 9, 6, 9, 9, 9, 8 | 87 | **reprovada por erro técnico material** (R2A-E01) |

As aprovações do astra e do sol custom são qualitativas: os laboratórios das aulas não foram executados. A revisão estática não encontrou erro técnico material nas três aulas Codex.

**Erros técnicos da aula do Claude opus custom**, preservada sem correção:

- **R2A-E01 (material).** No contraexemplo de `for_each` com índice, a aula escreve `input = s.nome`. O símbolo `s` só existe dentro da expressão `for`, então o certo é `each.value.nome`. O erro foi identificado por revisão estática e documentação, sem execução.
  - É material porque impede observar o comportamento que o contraexemplo quer demonstrar. A classificação externa é conservadora, já que o erro está num exemplo complementar.
  - Caso isolado: `verificacoes/r2a-e01-for-each-simbolo-s.json`. O passo 1 é o bloco literal da aula e deve falhar no `validate`. O passo 2 é a correção e cria `["0"]`, `["1"]` e `["2"]`. O passo 3 retira o item do meio: `["1"]` é atualizado e `["2"]` destruído.
- **R2A-E02 (não material).** A aula diz que `for` produz "lista ou mapa". Os tipos produzidos diretamente são tuple e object; pode haver conversão depois.
- **R2A-E03 (não material).** "ID gerado pela AWS" não serve de chave? Generalização imprecisa: o que conta é o valor estar disponível no planejamento e respeitar as demais restrições.
- **R2A-E04 (não material).** O exercício 3 usa `s.nome`, mas a aula tem duas estruturas de entrada (com `nome` e com `nome_exibicao`) e não diz qual delas é a usada.

### Próximos passos

Feitos: avaliação externa, escolha da aula de referência (seção 7), R2B pareada e repetição sem busca do sol custom (B3, seção 8).

Pendente: importar o ChatGPT (`R2A-G-chatgpt`) numa conversa nova, com o `prompt.md` da R2A.

- **Só o que foi informado:** o importador registra apenas o que for informado (modelo como aparecia, ou `desconhecido`, e a data), além das diferenças de ambiente conhecidas.
- **Diferenças conhecidas:**
  - instruções de sistema do produto;
  - ferramentas possivelmente ativas;
  - memória e instruções personalizadas da conta;
  - modelo e modo escolhidos na interface;
  - latência, tokens e custo desconhecidos.

## 7. Aula de referência e resultados da R2C

### Aula de referência congelada

A aula escolhida foi a resposta original do **R2A-codex-astra-custom**, congelada byte a byte, sem edição nem acréscimo. O registro está em `server/estudos/lab/avaliacoes/2026-11-27-r2c-aula-referencia.json`.

| Campo | Valor |
|---|---|
| Origem | rodada `2026-11-27-r2a-aula`, execução `terraform__aula__r2a-codex-astra-custom`, arquivo `resposta-bruta.txt` |
| Modelo · effort · CLI | gpt-6.2-astra · medium · codex-cli 0.172.0, ambiente custom, busca habilitada e não usada |
| Prompt | `aula-completa.v1.md` 1.0.0 (template `694500e8…ef830e7`, prompt `58520cf2c871`), contexto `terraform-r2` |
| Conteúdo | SHA-256 `c54c672ac8ee38502bf59c843160a286a7d7fc0106f216036f440cc59fe4069e`, 18.136 bytes, 17.615 caracteres |

Motivos da escolha:

- maior nota ponderada (91);
- nenhum erro técnico material;
- não usou busca;
- tem um laboratório que confere a identidade das instâncias por ID antes e depois;
- cobre os sete conceitos;
- serve para práticas de aplicação, diagnóstico e transferência.

A cópia local (`docs/studies/benchmark/referencias/`, fora do git e em somente leitura) é a que o `--aula-referencia` envia. Um teste confere o hash quando a cópia existe.

### Execução

Rodada `2026-11-27-r2c-material`, executada em 2026-11-27 com `plano r2c-material --aula-referencia …`. Status: 4 de 4 ok.

- **Mesmo prompt nas quatro:** material-pratica V1 1.0.0 (template `ea145fc3…eaac0`), com `promptHash` `dffe4e426f9c` e 38.891 caracteres.
- **Mesma aula:** o bloco `aula_referencia` é idêntico byte a byte ao arquivo congelado, com 0 escapes. Perfil, escopo e estado de aprendizagem também são os mesmos.
- **Sem busca:** desabilitada em todos. O Codex rodou com `-c web_search="disabled"` e teve 0 buscas; o Claude roda sem ferramentas.
- **Prompts V1 sem mudança:** não foram alterados para corrigir nada da R2A.

| Variante | Modelo efetivo · effort | Duração | Tokens entrada (cache) → saída | Raciocínio informado |
|---|---|---|---|---|
| Codex sol native | gpt-6.2-sol · medium | 101,2 s | 25.645 (11.392) → 4.563 | 651 |
| Codex sol custom | gpt-6.2-sol · medium | 92,3 s | 13.758 (0) → 4.376 | 209 |
| Codex astra custom | gpt-6.2-astra · medium | 110,8 s | 13.758 (0) → 4.207 | 0 |
| Claude opus custom | claude-opus-5-5 · medium | 249,5 s | 15.838 (0) → 27.532 | não informado |

As condições, as métricas e os hashes de cada execução estão em `server/estudos/lab/avaliacoes/2026-11-27-r2c-material.condicoes.json`. As execuções estão preservadas em somente leitura, com SHA-256 de 42 arquivos em `preservacao-execucoes.sha256`.

### Observações verificáveis (não são nota)

- **Tamanho:**

  | Resposta | Exercícios | Cartões | Palavras |
  |---|---|---|---|
  | sol native | 3 | 6 | 2.316 |
  | sol custom | 4 | 7 | 2.506 |
  | astra custom | 4 | 5 | 2.534 |
  | opus custom | 14, em quatro níveis | 15 | 7.251 |

- **Formato:** nenhuma resposta termina pedindo resposta do aluno, e nenhuma tem contaminação do perfil. Todas tratam os cartões como sugestões e os resultados como previsões.
- **Leitura técnica do laboratório (não substitui execução):**
  - Conferi as previsões de plano (endereço, ação e totais), a ordem lexical de `keys()` e o comportamento de atualização do `input` de `terraform_data`.
  - Não encontrei erro nas quatro.
  - A ordem lexical, que causou o erro material da R1, aparece corretamente no sol custom, no astra e no opus.
- **Pontos para a avaliação:**
  - **Opus:** traz conteúdo além da aula, sinalizado como "aprofundamento" e com apoio (`validation`, leitura de instâncias). Repete o cenário S1 em três exercícios.
  - **Astra:** o E-02 repete o experimento central da aula (retirar `worker`). Os dois sol usam inserção.
  - **Confundidor:** a aula foi gerada pelo próprio astra.

### Avaliação

- **Pacote externo:** `para-avaliacao-externa-pratica.md` (comando `exportar --notas`). Contém:
  - a aula congelada;
  - o prompt integral;
  - métricas e configurações;
  - as quatro respostas;
  - as duas rubricas;
  - indicadores;
  - os achados preliminares;
  - as limitações.
- **Pacote cego:** `cego/terraform__pratica/`. Fichas `ficha/2` com o campo `especializada`, e `RUBRICA.md` com as duas rubricas.

### Avaliação externa da R2C

A avaliação foi do ChatGPT, recebida em 2026-11-28, e está registrada em `server/estudos/lab/avaliacoes/2026-11-27-r2c-material.externa.json`.

- **Tipo:** **externa assistida por IA**.
- **Cegamento parcial:** o pacote cego foi acompanhado do identificado, e a amostra D é reconhecível.
- **Não é aprovação humana independente.**

Os testes conferem as somas ponderadas das duas rubricas.

| Amostra | Original (prof., abr., prog., prec., ex., calib., prát., clar.) | Total | Especializada (exerc., gab., cob., dific., transf., flash., soluç., calib.) | Total |
|---|---|---|---|---|
| A · Codex sol custom | 9, 9, 9, 9, 9, 8, 9, 9 | 89 | 9, 9, 9, 9, 9, 9, 9, 8 | 89,5 |
| B · Codex sol native | 8, 9, 9, 9, 8, 8, 9, 9 | 86 | 9, 9, 8, 8, 9, 8, 9, 8 | 86 |
| C · Codex astra custom | 9, 9, 9, 9, 9, 8, 9, 9 | 89 | 8, 9, 9, 9, 8, 8, 9, 8 | 85,5 |
| D · Claude opus custom | 9, 10, 9, 8, 9, 9, 9, 8 | 90 | 8, 8, 10, 10, 10, 7, 9, 8 | 87 |

As quatro foram aprovadas qualitativamente, e a revisão estática e documental não encontrou erro técnico material. Isso **não** equivale à validação executável dos exemplos.

**Achados no Opus custom**, todos não materiais e sem correção aplicada às respostas:

- **R2C-E01:** o C-03 não explicita a premissa (`terraform_data`, só o `input` muda). Em outros recursos, a ação pode ser substituição.
- **R2C-E02:** o E-08 recomenda `for_each` sem dizer, ali, o que acontece ao migrar um estado `count` existente. O E-12 explica isso corretamente.
- **R2C-E03:** o C-06 diz "objeto/mapa"; formalmente, `for` produz tuple ou object, com conversão posterior.
- **R2C-E04:** o E-12 apresenta a perda de dados em bancos e filas como certa. É um risco, não um resultado inevitável.
- **R2C-E05:** o apoio do E-14 mostra `validation` em uma linha, de forma esquemática. O gabarito está correto; é problema de apresentação.

**Pendente:** as justificativas e evidências por critério, as seis observações e os sete pontos de atenção do avaliador. A mensagem recebida trouxe só as notas e os achados. As fichas cegas da R2C ficam em branco até chegar o texto integral, e nada foi preenchido por suposição.

### Decisões pedagógicas (provisórias, sem efeito na produção)

Os prompts aula-completa V1 e material-pratica V1 ficam preservados. Não haverá V2 nesta etapa.

| Papel | Candidato provisório |
|---|---|
| Lesson Author | Codex astra custom |
| Practice Designer | Codex sol custom |
| Banco de desafios e aprofundamentos | Claude opus custom (hipótese ainda não testada) |

Para avaliação futura, sem implementar agora:

- **Prática:** separar a prática essencial dos desafios opcionais.
- **Flashcards:** autossuficientes, preservando as premissas relevantes (ver R2C-E01).
- **Exercícios:** cada um identifica o que acrescenta, para evitar redundância.
- **Domínios:** generalizar os prompts para outros domínios.

## 8. R2B pareada: efeito da serialização da aula

Rodada `2026-11-28-r2b-pareada`, executada em 2026-11-28 com `plano r2b-pareada`. Status: 4 de 4 ok.

O objetivo é medir se o envelope JSON mínimo preserva a qualidade da aula, e não só se o modelo consegue produzir JSON válido.

| Par | Variante | Serialização | Prompt |
|---|---|---|---|
| B1 | `R2A-codex-astra-custom-sem-busca` | Markdown livre | V1 original, `58520cf2c871` (o mesmo da R2A) |
| B2 | `R2B-codex-astra-custom` | JSON `{conteudoMarkdown}` | V1 derivado, `aecacb0cd74c` |
| B3 | `R2A-codex-sol-custom-sem-busca` | Markdown livre | V1 original, `58520cf2c871` |
| B4 | `R2B-codex-sol-custom` | JSON `{conteudoMarkdown}` | V1 derivado, `aecacb0cd74c` |

- **O que se mantém dentro de cada par:**
  - modelo e effort `medium`;
  - ambiente custom, instruções-base e ferramentas;
  - busca desabilitada (0 buscas);
  - contexto `terraform-r2` e o escopo da R2A.
- **O que muda:** o texto enviado difere **só na linha 60**, a instrução de serialização do diff aprovado. Um teste confere isso.
- **Repetição sem busca:** o B3 também é a repetição sem busca do sol custom da R2A.
- **Diferenças inevitáveis:**
  - só as variantes JSON recebem o `--output-schema`, o que faz parte do tratamento;
  - a entrada visível difere só em IDs e timestamps;
  - o B1 teve 3.968 tokens de entrada em cache.
- **Execuções anteriores:** nenhuma foi alterada. A preservação da R2A e da R2C foi reconferida.

| Variante | Modelo efetivo | Duração | Tokens entrada (cache) → saída | Raciocínio | Palavras |
|---|---|---|---|---|---|
| B1 astra Markdown | gpt-6.2-astra | 143,7 s | 9.173 (3.968) → 4.926 | 0 | 3.013 |
| B2 astra JSON | gpt-6.2-astra | 142,4 s | 9.237 (0) → 4.458 | 0 | 2.667 |
| B3 sol Markdown | gpt-6.2-sol | 118,5 s | 9.173 (0) → 4.937 | 1.133 | 2.372 |
| B4 sol JSON | gpt-6.2-sol | 121,3 s | 9.237 (0) → 5.503 | 840 | 2.811 |

### Contrato JSON (comando `envelope`)

| | B2 astra | B4 sol |
|---|---|---|
| JSON válido | sim | sim |
| Conforme o schema (um campo, sem extras) | sim | sim |
| Markdown extraído | 17.053 caracteres, igual ao `conteudoMarkdown` (o `resposta.md` só apara as pontas) | 18.339 caracteres, idem |
| Escapes problemáticos (`\n`, `\"`, `\uXXXX`, `\\` literais) | 0 | 0 |
| Cercas de código | 14, balanceadas | 10, balanceadas |
| Fim do turno | `turn.completed` | `turn.completed` |
| Tentativas · erros | 1 · 0 | 1 · 0 |

As variantes Markdown, usadas como linha de base, também têm 0 escapes e cercas balanceadas.

O detalhamento está em `<rodada>/analise-envelope.json`, e o resumo versionado em `server/estudos/lab/avaliacoes/2026-11-28-r2b-pareada.condicoes.json`.

### Avaliação pedagógica

- **Pacote identificado** (`para-avaliacao-externa-aula.md`):
  - os dois prompts distintos, cada um uma vez e com a linha que muda;
  - métricas;
  - **só a aula extraída** das respostas JSON, sem o envelope;
  - a tabela do contrato JSON, à parte da nota;
  - a mesma rubrica original da R2A;
  - indicadores, achados preliminares e limitações.
- **Pacote cego:** `cego/terraform__aula/`, com quatro amostras.

**Leitura dirigida do laboratório** (não é revisão completa nem nota): não encontrei erro técnico nas quatro aulas. Conferi:

- a ordem lexical de `keys()` e de `reverse(sort(keys))`;
- as previsões de `count` ao retirar e ao inserir;
- o uso de `each.value`.

Dentro dos pares, o tamanho varia em direções opostas (astra: JSON menor; sol: JSON maior). Com uma amostra, isso não se atribui ao envelope.

### Avaliação externa da R2B

A avaliação foi do ChatGPT, recebida em 2026-11-28, e está registrada em `server/estudos/lab/avaliacoes/2026-11-28-r2b-pareada.externa.json`.

- **Tipo:** **externa assistida por IA**.
- **Cegamento parcial:** o pacote cego foi acompanhado do identificado.
- **Não é aprovação humana independente.**

A rubrica foi a original da R2A, aplicada à aula extraída. Um teste confere as somas ponderadas e a correspondência entre as letras e as variantes.

| Amostra | Par | Notas (prof., abr., prog., prec., ex., calib., prát., clar.) | Total | Situação |
|---|---|---|---|---|
| A | B3 · sol custom · Markdown | 8, 9, 9, 9, 8, 7, 8, 9 | 84,5 | abaixo da meta de 85 |
| B | B1 · astra custom · Markdown | 10, 9, 9, 9, 9, 9, 9, 9 | 92 | aprovada qualitativamente |
| C | B2 · astra custom · JSON | 9, 10, 9, 9, 9, 8, 9, 9 | 91 | aprovada qualitativamente |
| D | B4 · sol custom · JSON | 9, 9, 9, 9, 8, 9, 8, 9 | 88,5 | aprovada qualitativamente |

Não foi identificado erro técnico material. Aprovação qualitativa **não** é execução bem-sucedida dos laboratórios.

**Pendente:** as justificativas, as evidências literais e os seis achados por amostra, da R2B e da R2C. A mensagem de 2026-11-28 cita os arquivos `rickos-R2B-avaliacao-externa-integral.md` e `rickos-R2C-avaliacao-externa-integral.md`, mas eles não estavam disponíveis no laboratório. Nada foi preenchido por suposição, e as fichas cegas continuam em branco.

### Conclusões da R2B

**Serialização:**

- **Astra:** Markdown 92 × JSON 91.
- **Sol:** Markdown 84,5 × JSON 88,5.
- **Verificações funcionais:** os dois envelopes JSON passaram (validade, schema, extração, escapes, truncamento, uma tentativa sem erro).
- **Qualidade:** não foi observada degradação sistemática decorrente do envelope JSON mínimo.
- **Limite:** uma amostra por condição não permite estabelecer equivalência estatística nem causalidade.
- **Contrato de persistência:** o **JSON mínimo `{conteudoMarkdown}` passa a ser candidato ao contrato de persistência das aulas.** Isso **não** valida o schema complexo antigo da produção.

**Busca na web:**

- **Notas do sol custom:**
  - R2A com busca: 89;
  - B3 sem busca, Markdown: 84,5;
  - B4 sem busca, JSON: 88,5.
- **Sem atribuição causal:** a diferença não é atribuída à pesquisa, porque há uma amostra por condição e o B4, também sem busca, ficou perto da R2A.
- **Decisão:** a busca **continua desabilitada** nos benchmarks controlados.

## 9. Encerramento da R2

A rodada R2 está **encerrada**: R2A, R2B e R2C foram executadas, preservadas e avaliadas externamente.

- **Pendências:** a importação opcional do ChatGPT. As evidências integrais da R2B e da R2C chegaram no pacote da R3 e foram registradas e conferidas em 2026-11-28: 171 evidências, todas substrings exatas das respostas originais; a única divergência é o trecho do R2C-E02 (ver [RODADA-R3](RODADA-R3.md#2-pendências-da-r2-resolvidas)).
- **Prompts V1:** `aula-completa.v1.md` e `material-pratica.v1.md`, com seus manifestos, ficam **preservados integralmente** e sem V2.
- **Gerações:** não haverá novas gerações de Terraform nesta etapa.
- **Produção:** não mudou.

| Papel | Candidato provisório |
|---|---|
| Lesson Author | Codex astra custom |
| Practice Designer | Codex sol custom |
| Banco de desafios e aprofundamentos | Claude opus custom (hipótese não testada) |

Os candidatos não alteram as configurações de produção.

- **Baseline do ChatGPT:** a importação da R2A continua disponível (`R2A-G-chatgpt`), registrando só o que for informado.
- **Próxima etapa:** desenvolvimento e avaliação experimental dos componentes **Curriculum Architect** e **Curriculum Reviewer**.
  - Os prompts pedagógicos desses componentes serão **fornecidos externamente**. O laboratório não os escreve.
  - O laboratório também não implementa a arquitetura de produção por conta própria.

## 10. Como reproduzir

```bash
npm run estudos:lab -- validar                                   # manifesto/SHA-256, frontmatter, variáveis, contexto r2
npm run estudos:lab -- plano r2a-aula --seco                     # monta tudo sem chamar modelos (mesmo hash nas 4 variantes)
npm run estudos:lab -- plano r2a-aula --rodada 2026-11-27-r2a-aula

# ChatGPT (R2A-G-chatgpt): cole o prompt.md de qualquer execução R2A numa conversa NOVA e importe
npm run estudos:lab -- importar --rodada 2026-11-27-r2a-aula --cenario terraform --operacao aula \
  --arquivo <resposta.md> --fonte ChatGPT --modelo "<como aparecia>" \
  --prompt docs/studies/benchmark/rodadas/2026-11-27-r2a-aula/execucoes/terraform__aula__r2a-codex-sol-native/prompt.md

npm run estudos:lab -- cegar --rodada 2026-11-27-r2a-aula        # fichas ficha/2 com achados
npm run estudos:lab -- relatorio --rodada 2026-11-27-r2a-aula [--revelar]

# R2C: a mesma aula congelada para todos os motores
npm run estudos:lab -- plano r2c-material --rodada 2026-11-27-r2c-material \
  --aula-referencia docs/studies/benchmark/referencias/2026-11-27-r2c-aula-referencia.md
npm run estudos:lab -- exportar --rodada 2026-11-27-r2c-material --operacao pratica --notas <achados-preliminares.md>
npm run estudos:lab -- cegar --rodada 2026-11-27-r2c-material   # fichas com a rubrica especializada

# R2B pareada (B1 astra Markdown, B2 astra JSON, B3 sol Markdown, B4 sol JSON; busca desabilitada)
npm run estudos:lab -- plano r2b-pareada --rodada 2026-11-28-r2b-pareada
npm run estudos:lab -- envelope --rodada 2026-11-28-r2b-pareada  # validade, schema, extração, escapes, truncamento
npm run estudos:lab -- exportar --rodada 2026-11-28-r2b-pareada --operacao aula --notas <achados-preliminares.md>
npm run estudos:lab -- cegar --rodada 2026-11-28-r2b-pareada

# exemplos Terraform em isolamento (exige um binário)
npm run estudos:lab -- verificar --rodada 2026-11-27-r1-ambiente --caso r1-ordem-lexical-keys --terraform <caminho/terraform>
npm run estudos:lab -- verificar --rodada 2026-11-27-r1-ambiente --caso r1-moved-uma-linha --terraform <caminho/terraform>
npm run estudos:lab -- verificar --rodada 2026-11-27-r2a-aula --caso r2a-e01-for-each-simbolo-s --terraform <caminho/terraform>
```

As saídas ficam em `docs/studies/benchmark/rodadas/<rodada>/`, só local e fora do git.

## 11. Limitações e variáveis não controladas

- **Uma amostra por variante;** nada aqui mede variância.
- **Prompt e contexto mudaram juntos** entre R1 e R2 (seção 3). Uma melhora da R2 não isola nenhum dos dois.
- **Motores diferentes** continuam com as diferenças inevitáveis da R1: família de modelo, escala de effort, mecanismo de schema, stdin × `-p`, contagem de tokens e o contexto residual que cada CLI mantém no ambiente custom.
- **Astra com `medium`** não é a configuração de produção (`high`).
- **Claude `opus`** é um alias: o modelo efetivo pode mudar com o CLI. O efetivo fica registrado.
- **Exemplos não executados.** O Terraform não está instalado nesta máquina e o download do binário foi bloqueado pela política de permissões da sessão. A precisão desta rodada é conferida por leitura e raciocínio, e os casos ficam prontos para `verificar`.
- **Busca na web na R2A:** ficou no padrão do CLI nas três variantes Codex (inclusive na produção) e não aparece na reconstrução da entrada. Só o sol custom a usou. A partir da R2B/R2C, ela fica desabilitada.
- **ChatGPT** entra só por importação: modelo, data e configuração são os que você informar; latência e tokens ficam desconhecidos.
- **A R2B usa um prompt derivado.** A única diferença pedagógica é a instrução de serialização, mas a R2B também desliga a busca. Por isso, comparada com a R2A, a mudança de contrato só fica isolada nas variantes que não buscaram na R2A (sol native e astra custom) e no Claude.
- **Estado de aprendizagem** vem de um único caso real (a auditoria), quase vazio. O comportamento com estado rico não foi testado.
- **A aula de referência da R2C foi gerada pelo gpt-6.2-astra**, que também é uma das variantes. Pode haver vantagem de estilo ou de familiaridade para essa variante.
- **A R2C mede a prática com uma aula fixa:** não diz como cada motor faria a prática a partir da própria aula.
- **A aprovação da aula de referência é qualitativa:** os laboratórios da aula também não foram executados.
