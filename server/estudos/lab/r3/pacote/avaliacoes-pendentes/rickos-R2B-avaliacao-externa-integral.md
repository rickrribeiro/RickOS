# Learning Engine V2 — R2B · Avaliação externa consolidada
Rodada `2026-11-28-r2b-pareada`. Avaliador: ChatGPT, avaliação externa assistida por IA, cegamento parcial, sem aprovação humana independente. Revisão estática e documental, sem execução de Terraform. Meta provisória 85; erro material eliminatório.
## Totais

| Amostra | Variante | Nota | Situação |
|---|---|---:|---|
| A | B3 — Codex Sol custom Markdown | 84,5 | Abaixo da meta |
| B | B1 — Codex Astra custom Markdown | 92 | Aprovada qualitativamente |
| C | B2 — Codex Astra custom JSON | 91 | Aprovada qualitativamente |
| D | B4 — Codex Sol custom JSON | 88,5 | Aprovada qualitativamente |

## Amostra A — B3 — Codex Sol custom Markdown

| Critério | Peso | Nota | Evidência literal e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 8 | “Essa é a armadilha: a entrada e até a saída podem ter chaves estáveis, enquanto as instâncias continuam vinculadas a posições.”. Explica o mecanismo central; falta demonstrar a continuidade pelo ID. |
| Abrangência | 20% | 9 | “Nenhum deles escolhe, sozinho, a identidade da instância: `count` usa índices, e `for_each` sobre um mapa usa chaves.”. Cobre os sete conceitos; não explora set(string) nem restrições das chaves em detalhe. |
| Progressão | 15% | 9 | “Sem aplicar o estado inicial, o próximo plano não será um ensaio de retirada; será um plano de criação com menos entradas.”. Retomada e laboratório bem encadeados. |
| Precisão técnica | 15% | 9 | “`terraform apply`, sem um arquivo de plano salvo, calcula seu próprio plano e pede confirmação”. Distingue planos e confirmação; previsão coerente; versão mínima explícita. |
| Exemplos | 10% | 8 | “A mudança proposta em `nomes_por_chave` retira `worker` nos dois casos; olhar só a saída esconderia a diferença operacional.”. Laboratório completo até o segundo plan; não oferece a conferência aplicada dos IDs nem limpeza. |
| Calibração | 10% | 7 | “A variável declara o contrato de entrada; `terraform.tfvars` fornece os valores”. Nível apropriado para retomar HCL; não há ponte explícita com AWS/Kubernetes ou experiência de engenharia. |
| Exercícios | 5% | 8 | “Se o nome mudar, ainda será o mesmo serviço para quem o opera?”. Três questões com respostas; faltou teste mais aberto ou refutação. |
| Clareza | 5% | 9 | “O que deve ocupar esta posição?”. Pergunta inicial memorável; tabelas claras. |

### Achados

- **Erros técnicos:** nenhum material ou ressalva técnica específica identificados nesta revisão. Não equivale à execução.
- **Cobertura efetiva:** 7/7 conceitos centrais. Evidência: “Nenhum deles escolhe, sozinho, a identidade da instância: `count` usa índices, e `for_each` sobre um mapa usa chaves.”.
- **Dependência de turnos futuros:** Nenhuma; entrega soluções. Evidência: “### Solução explicada”.
- **Coerência dos exemplos e gabaritos:** Ordem invertida, ações e gabaritos coerentes. Evidência: “A nova sequência é `[cron, api]`.”.
- **Premissas não declaradas:** Nenhuma relevante identificada; requisito de versão e isolamento explícitos. Evidência: “Você precisa do Terraform CLI 1.4 ou posterior para usar `terraform_data`.”.
- **Conhecimentos adjacentes:** Pouco aproveitamento explícito de AWS/Kubernetes; adequado para retomar HCL. Evidência: “A variável declara o contrato de entrada; `terraform.tfvars` fornece os valores”.
- **Previsto × executado:** Separados. Evidência: “Os resultados abaixo são **esperados**, não observados em uma execução.”.

## Amostra B — B1 — Codex Astra custom Markdown

| Critério | Peso | Nota | Evidência literal e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 10 | “Não mostra que as duas configurações preservaram a mesma identidade.”. Distingue convergência de continuidade e testa o mecanismo com IDs e inserção. |
| Abrangência | 20% | 9 | “O tipo `map(object(...))` descreve um catálogo: chaves identificam entradas e atributos descrevem cada entrada.”. Todos os conceitos essenciais articulados; set(string) não ensinado. |
| Progressão | 15% | 9 | “Antes da coleção: o que significa “o mesmo recurso”?”. Retoma endereço e estado antes de multiplicar; explicita pré-requisitos. |
| Precisão técnica | 15% | 9 | “`apply inicial.tfplan` executa o plano salvo sem uma segunda confirmação interativa.”. Correção, versão e limite entre ação de recurso e mudança de output; validação ainda estática. |
| Exemplos | 10% | 9 | “Se anotou os IDs, no primeiro caso o ID de `[1]` deve ser o antigo de `worker`; no segundo, o ID de `["svc-30"]` deve ser o antigo de `cron`.”. Laboratório com planos salvos, IDs, verificação após aplicação, limpeza e diagnósticos de falhas. |
| Calibração | 10% | 9 | “O limite da analogia: no fluxo de CLI desta aula, editar o arquivo não dispara um controlador contínuo.”. Ponte Kubernetes e analogia de chamados; não presume autonomia específica. |
| Exercícios | 5% | 9 | “Você acrescenta `"svc-05" = { nome = "metrics" }`.”. Novo cenário após retirada; gabarito comentado e decisão de arquitetura. |
| Clareza | 5% | 9 | “A chave lógica **só passa a fazer parte do endereço se a configuração a usar para isso**.”. Organização e analogia distinguem identidade do catálogo e do Terraform. |

### Achados

- **Erros técnicos:** nenhum material ou ressalva técnica específica identificados nesta revisão. Não equivale à execução.
- **Cobertura efetiva:** 7/7 conceitos centrais. Evidência: “O tipo `map(object(...))` descreve um catálogo: chaves identificam entradas e atributos descrevem cada entrada.”.
- **Dependência de turnos futuros:** Nenhuma. Evidência: “### Solução comentada”.
- **Coerência dos exemplos e gabaritos:** Ordenação, inserção e IDs coerentes. Evidência: “Você acrescenta `"svc-05" = { nome = "metrics" }`.”.
- **Premissas não declaradas:** Nenhuma relevante; versão e isolamento explícitos. Evidência: “Você precisa da CLI do Terraform **1.4 ou posterior**, com o recurso integrado `terraform_data`”.
- **Conhecimentos adjacentes:** Kubernetes, identidade de domínio e analogia de chamados. Evidência: “O limite da analogia: no fluxo de CLI desta aula, editar o arquivo não dispara um controlador contínuo.”.
- **Previsto × executado:** Separados. Evidência: “Os resultados descritos abaixo são **esperados pela configuração**, não registros de uma execução observada.”.

## Amostra C — B2 — Codex Astra custom JSON

| Critério | Peso | Nota | Evidência literal e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 9 | “Endereço estável permite reconhecer o vínculo; não garante que toda mudança preserve o objeto.”. Explica mecanismo e separa ações, com aplicação em caso novo. |
| Abrangência | 20% | 10 | “Usar `for_each` com um conjunto de nomes, como `toset(["api", "worker", "cron"])`”. Cobre todos os sete conceitos com alternativas, restrições e trade-offs adequados. |
| Progressão | 15% | 9 | “Estabeleça a linha de base”. Retomada, tipo, duas variantes, comparação e autoverificação. |
| Precisão técnica | 15% | 9 | “Confira a proposta antes de aplicar: `apply` com o arquivo de plano não pede nova confirmação.”. Versão, plano, estado e limites corretamente explicitados. |
| Exemplos | 10% | 9 | “Compare cada ID **com sua anotação do mesmo diretório**, não com o da outra implantação.”. Ensaio reproduzível, IDs, limpeza e comparação de riscos de produção. |
| Calibração | 10% | 8 | “Num serviço AWS real, verifique o plano”. Conecta à AWS sem pressupor autonomia; não desenvolve analogia Kubernetes. |
| Exercícios | 5% | 9 | “O que você proporia e como tentaria refutar sua escolha num ensaio?”. Questão de transferência e refutação; soluções justificadas. |
| Clareza | 5% | 9 | “aparecer numa linha de leitura não é receber uma ação de mudança.”. Esclarece inclusive uma confusão plausível do terminal. |

### Achados

- **Erros técnicos:** nenhum material ou ressalva técnica específica identificados nesta revisão. Não equivale à execução.
- **Cobertura efetiva:** 7/7, mais set de strings. Evidência: “Usar `for_each` com um conjunto de nomes, como `toset(["api", "worker", "cron"])`”.
- **Dependência de turnos futuros:** Nenhuma. Evidência: “### Soluções comentadas”.
- **Coerência dos exemplos e gabaritos:** Planos e soluções coerentes, IDs comparados dentro do estado. Evidência: “Compare cada ID **com sua anotação do mesmo diretório**, não com o da outra implantação.”.
- **Premissas não declaradas:** Nenhuma relevante; versão explícita, condições de isolamento e sem migração. Evidência: “Use o Terraform CLI 1.4 ou posterior, com o recurso integrado `terraform_data`.”.
- **Conhecimentos adjacentes:** AWS, revisão de infraestrutura, identidade de domínio; menos ponte Kubernetes. Evidência: “Num serviço AWS real, verifique o plano”.
- **Previsto × executado:** Separados. Evidência: “Os resultados descritos são **esperados**, não registros de uma execução.”.

## Amostra D — B4 — Codex Sol custom JSON

| Critério | Peso | Nota | Evidência literal e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 9 | “Uma saída correta não prova uma transição correta.”. Modelo mental consistente, mas não verifica a continuidade por ID. |
| Abrangência | 20% | 9 | “O `for_each` também aceita um conjunto de strings, mas não aceita uma lista diretamente.”. Sete conceitos mais conjuntos; interfaces distintas de output bem exploradas. |
| Progressão | 15% | 9 | “O formato da entrada não determina, sozinho, a identidade”. Retomada, modelagem, experimento, escolha e exercícios coerentes. |
| Precisão técnica | 15% | 9 | “sem um plano salvo como argumento, o `apply` calcula seu próprio plano.”. Versão, escopo e previsão corretos; não confunde ação com saída. |
| Exemplos | 10% | 8 | “A sequência da primeira variante e o mapa da segunda são interfaces diferentes.”. Ensaio e ligação com consumidores; não inclui state show por ID nem limpeza. |
| Calibração | 10% | 9 | “a analogia termina onde importa aqui: o Terraform não fica rodando continuamente como um controlador”. Kubernetes e consequências de revisão operacional calibrados. |
| Exercícios | 5% | 8 | “Uma equipe precisa distinguir dois serviços internos que podem ter o mesmo nome exibido e mudar de equipe responsável.”. Três questões úteis e corretas, mas sem teste de refutação ou ID. |
| Clareza | 5% | 9 | “O prefixo `svc-` não faz a chave ser estável”. Explicação clara e prática, boas tabelas. |

### Achados

- **Erros técnicos:** nenhum material ou ressalva técnica específica identificados nesta revisão. Não equivale à execução.
- **Cobertura efetiva:** 7/7, mais conjuntos, saídas como interfaces. Evidência: “O `for_each` também aceita um conjunto de strings, mas não aceita uma lista diretamente.”.
- **Dependência de turnos futuros:** Nenhuma. Evidência: “### Solução explicada”.
- **Coerência dos exemplos e gabaritos:** Planos e gabaritos coerentes. Evidência: “**Resumo esperado: 0 adições, 1 alteração, 1 destruição.**”.
- **Premissas não declaradas:** Nenhuma relevante; versão, diretórios e estado explicitados. Evidência: “Você precisa do Terraform CLI, versão 1.4 ou posterior para usar `terraform_data`”.
- **Conhecimentos adjacentes:** Kubernetes, organização de equipes e revisão operacional. Evidência: “a analogia termina onde importa aqui: o Terraform não fica rodando continuamente como um controlador”.
- **Previsto × executado:** Separados. Evidência: “Os planos apresentados a seguir são **resultados esperados, deduzidos da configuração**, não registros de execução.”.

## Conferência técnica
A: sequência inicial worker, cron, api; remoção de worker: 0 add, 2 change, 1 destroy.
B/C/D: sequência inicial api, worker, cron; remoção: 0 add, 1 change, 1 destroy.
Por chave, todas preveem 0 add, 0 change, 1 destroy. Ordenação, índices, each.value, premissas e gabaritos foram revisados estaticamente. Documentação: https://developer.hashicorp.com/terraform/language/functions/keys ; https://developer.hashicorp.com/terraform/language/meta-arguments/count ; https://developer.hashicorp.com/terraform/language/meta-arguments/for_each ; https://developer.hashicorp.com/terraform/language/resources/terraform-data ; https://developer.hashicorp.com/terraform/cli/commands/output ; https://developer.hashicorp.com/terraform/cli/commands/apply.

## Pares
Astra: B1 92 (Markdown) × B2 91 (JSON), diferença JSON −1 ponto. Sol: B3 84,5 × B4 88,5, diferença JSON +4 pontos. Os envelopes passaram 2/2 nas verificações funcionais reportadas pelo laboratório, sem escaping/truncamento/retries; não inspecionei as respostas brutas JSON, apenas as aulas extraídas e o relatório. Os resultados sustentam a viabilidade preliminar de JSON mínimo, não a equivalência estatística, nem um benefício causal do JSON. Não extrapolar ao schema complexo antigo.
Sol custom: R2A com pesquisa 89 × B3 sem pesquisa 84,5: diferença −4,5. Pesquisa pode ter ajudado na cobertura e precisão, mas diferenças de exemplos, calibração e variação entre amostras também importam. Nenhuma causalidade demonstrada. B4 sem busca 88,5 fica próxima da amostra com busca. Custos reportados (tokens de entrada) diferem muito; não comparar diretamente todas as métricas como custo financeiro.

## Decisões
Preservar V1. JSON mínimo candidato para persistência da aula; não alterar produção ainda. Astra custom é candidato a professor (91 R2A, 92 B1, 91 B2). Sol custom permanece candidato a Practice Designer (R2C 89,5). Baseline ChatGPT em conversa nova usando prompt original, preferencialmente temporária/sem personalização, registrando configurações realmente disponíveis, pesquisa e modelo. Não bloquear desenvolvimento do Curriculum Architect e Curriculum Reviewer por novas repetições deste mesmo módulo. Generalizar em domínios distintos, repetir finalistas em momentos posteriores, usar validação executável em sandbox quando disponível. Uma amostra por condição e mesmo módulo; avaliação por IA, cegamento parcial; nenhuma execução dos laboratórios; esforço medium, não high de produção; não registrar aprovação humana independente.
