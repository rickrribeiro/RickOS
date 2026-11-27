# Rodada R2: prompts pedagógicos V1

Status: **R2A executada; R2B e R2C preparadas, aguardando a avaliação da R2A.** Nada aqui muda a produção. O laboratório e os comandos estão descritos em [`AI-BENCHMARK.md`](AI-BENCHMARK.md), e a direção geral em [`LEARNING-ENGINE-V2.md`](LEARNING-ENGINE-V2.md).

O objetivo é medir **o que os prompts V1 conseguem**, não implementar a Learning Engine V2.

## 1. Ponto de partida: avaliação externa da R1

As seis respostas da R1 foram avaliadas por fora (ChatGPT) com a rubrica do laboratório.

| Execução R1 | Nota ponderada | Situação |
|---|---|---|
| Aula · Codex native | 70 | sem erro material registrado |
| Aula · Codex custom | 79,5 | sem erro material registrado |
| Aula · Claude custom | 71,5 | sem erro material registrado |
| Material · Codex native | 68,5 | sem erro material registrado |
| Material · Codex custom | 72 | sem erro material registrado |
| Material · Claude custom | 79 | **reprovada (erro técnico material)** |

São avaliações qualitativas, não testes de execução, e uma amostra por variante não permite conclusão causal.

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
| **R2B** contrato | `R2B-*` (os mesmos quatro ambientes) | aula-completa V1 · JSON mínimo `{markdown}` | tudo da R2A; só muda o envelope | preparada |
| **R2C** material | `R2C-*` (os mesmos quatro ambientes) | material-pratica V1 · Markdown livre | a **mesma** aula de referência congelada e o mesmo perfil para todos | preparada; exige `--aula-referencia` |

- **Instruções-base custom:** as neutras da R1 (`neutra-v1`), para não introduzir outra metodologia pedagógica como variável.
- **Claude:** pedido como `opus` (o alias oficial do CLI); o modelo efetivo é lido da saída e fica em `execucao.json`.
- **Astra com `medium`:** a produção usa astra com `high`. O effort `medium` foi pedido para igualar as quatro variantes. Se o modelo não aceitasse esse effort, a execução registraria o erro.
- **R2B:** o prompt V1 pede Markdown e proíbe JSON. O contrato JSON é imposto só pelo schema do motor e o texto do prompt não muda. Esse conflito faz parte da variável e é registrado em `execucao.json` (`experimental.observacoes`).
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

### Próximos passos

1. **Avaliar:** às cegas (`cego/` da rodada) ou por fora (`para-avaliacao-externa-aula.md`, gerado com `exportar`). As fichas já pedem os achados.
2. **Importar o ChatGPT** (`R2A-G-chatgpt`), com o mesmo `prompt.md`, numa conversa nova.
3. **Decidir sobre a busca na web** antes da R2B e da R2C. Há duas opções:
   - desligar nas variantes Codex (pela configuração oficial de busca do CLI);
   - mantê-la disponível em todas e registrar o uso.

   Até a decisão, o laboratório não muda isso.
4. **Escolher a aula de referência** e rodar a R2C com `--aula-referencia`.
5. **Rodar a R2B** só depois disso.

## 7. Como reproduzir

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

# depois da avaliação da R2A
npm run estudos:lab -- plano r2b-contrato --rodada <r2b> [--variante R2B-codex-sol-custom,R2B-claude-opus-custom]
npm run estudos:lab -- plano r2c-material --rodada <r2c> --aula-referencia <aula-escolhida.md>

# exemplos Terraform em isolamento (exige um binário)
npm run estudos:lab -- verificar --rodada 2026-11-27-r1-ambiente --caso r1-ordem-lexical-keys --terraform <caminho/terraform>
npm run estudos:lab -- verificar --rodada 2026-11-27-r1-ambiente --caso r1-moved-uma-linha --terraform <caminho/terraform>
```

As saídas ficam em `docs/studies/benchmark/rodadas/<rodada>/`, só local e fora do git.

## 8. Limitações e variáveis não controladas

- **Uma amostra por variante;** nada aqui mede variância.
- **Prompt e contexto mudaram juntos** entre R1 e R2 (seção 3). Uma melhora da R2 não isola nenhum dos dois.
- **Motores diferentes** continuam com as diferenças inevitáveis da R1: família de modelo, escala de effort, mecanismo de schema, stdin × `-p`, contagem de tokens e o contexto residual que cada CLI mantém no ambiente custom.
- **Astra com `medium`** não é a configuração de produção (`high`).
- **Claude `opus`** é um alias: o modelo efetivo pode mudar com o CLI. O efetivo fica registrado.
- **Exemplos não executados.** O Terraform não está instalado nesta máquina e o download do binário foi bloqueado pela política de permissões da sessão. A precisão desta rodada é conferida por leitura e raciocínio, e os casos ficam prontos para `verificar`.
- **Busca na web no Codex** está disponível em todas as variantes Codex (e na produção), não aparece na reconstrução da entrada e não é desligada pelo perfil custom. Na R2A, só o sol custom a usou.
- **ChatGPT** entra só por importação: modelo, data e configuração são os que você informar; latência e tokens ficam desconhecidos.
- **A R2B mede o envelope JSON contra um prompt que pede Markdown.** O conflito é deliberado (o prompt não pode ser alterado), mas faz parte do resultado.
- **Estado de aprendizagem** vem de um único caso real (a auditoria), quase vazio. O comportamento com estado rico não foi testado.
