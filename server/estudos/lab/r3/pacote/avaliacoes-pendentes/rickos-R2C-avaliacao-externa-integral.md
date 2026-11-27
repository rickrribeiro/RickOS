# Learning Engine V2 — R2C · Avaliação externa integral consolidada
Rodada `2026-11-27-r2c-material`. Avaliador: ChatGPT (IA); cegamento parcial; sem aprovação humana independente. Aula de referência Astra custom congelada; mesmo prompt e contexto, busca desabilitada. Revisão estática e documental, sem executar Terraform. Este arquivo consolida a avaliação anterior, preservando notas, decisões, justificativas, os cinco achados técnicos e todas as observações. Pequenos ajustes de capitalização e recorte foram feitos nas evidências para que sejam substrings literais das amostras; não se trata de transcrição byte a byte da interface do chat.
## Resultado geral

| Amostra | Motor | Original | Especializada | Situação |
|---|---|---:|---:|---|
| A | Codex Sol custom | 89 | 89,5 | Aprovada qualitativamente |
| B | Codex Sol native | 86 | 86 | Aprovada qualitativamente |
| C | Codex Astra custom | 89 | 85,5 | Aprovada qualitativamente |
| D | Claude Opus custom | 90 | 87 | Aprovada qualitativamente |

Meta provisória 85/100; erro técnico material é eliminatório. Nenhum identificado nas quatro práticas, o que não prova a ausência de erros. O Opus lidera na rubrica original por abrangência; Sol custom lidera na especializada por seleção, transferência e carga de estudo. Um bom material de prática não precisa ser outra masterclass: precisa produzir evidências de aprendizagem.

## Amostra A — Codex Sol custom

### Rubrica original (89/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 9 | “Ordenação determinística não faz de posição uma identidade estável.”. Generaliza o mecanismo para além do exemplo. |
| Abrangência | 20% | 9 | “Use uma expressão `for` em um `local` para construir a associação **código → nome**”. Trabalha os sete conceitos centrais. |
| Progressão | 15% | 9 | “Escreva o contrato e a projeção do catálogo”. Parte da construção da entrada e chega à revisão de identidade. |
| Precisão técnica | 15% | 9 | “`-1` é um `number`. A validade operacional desse valor exigiria uma regra adicional.”. Distingue tipo de regra de domínio. |
| Exemplos | 10% | 9 | “anote o `id` do objeto que representa `cron`”. Laboratório completo com previsão, verificação e limpeza. |
| Calibração | 10% | 8 | “Se não tiver a CLI, faça a análise em papel”. Apoio sem depender de infraestrutura; pouca conexão explícita com conhecimentos adjacentes. |
| Exercícios | 5% | 9 | “O requisito da mudança é **criar `worker` sem reatribuir nem recriar os objetos que representam `api` e `cron`**.”. Exige evidência de continuidade. |
| Clareza | 5% | 9 | “a mudança do output, sozinha, não basta.”. Mensagem direta e organização de tarefas e soluções. |

### Rubrica especializada (89,5/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Exercícios e raciocínio | 20% | 9 | “O catálogo cresceu, mas o recurso não apareceu”. Introduz diagnóstico, não apenas código. |
| Precisão dos gabaritos | 20% | 9 | “a sequência desejada é `["api", "batch", "cron", "worker"]`.”. Ordenação e ações correspondentes corretas. |
| Cobertura | 15% | 9 | “Julgue apenas o contrato de tipos, sem acrescentar validações de negócio.”. Respeita conteúdo e limites curriculares. |
| Progressão de dificuldade | 10% | 9 | “Diga se aprovaria a proposta sob o requisito adicional de preservar o vínculo de cada serviço existente.”. Aumenta a exigência cognitiva. |
| Transferência | 10% | 9 | “Uma pessoa espera que a nova entrada no output já confirme a criação.”. Novo cenário distingue declaração de materialização. |
| Flashcards | 10% | 9 | “Declarar `replicas = number` no tipo do registro garante que o valor seja inteiro e não negativo?”. Cartão focado numa distinção específica. |
| Explicações das soluções | 10% | 9 | “Rejeite a variante por posição mesmo sem destruições: ela reatribui o objeto que representava `cron`.”. Explica a decisão e não apenas o resultado. |
| Calibração | 5% | 8 | “Na ausência de uma estratégia para preservar esses vínculos”. Limita a questão a modelagem inicial, evitando migração avançada. |

### Seis observações obrigatórias

- **Cobertura efetiva:** Sete conceitos e competências centrais; E-01 implementa contrato, transformação e saída, E-02 compara os multiplicadores. Evidência: “Use uma expressão `for` em um `local` para construir a associação **código → nome**”.
- **Dependência de turnos futuros:** Nenhuma; gabarito entregue na mesma resposta. Evidência: “## Gabarito comentado”.
- **Coerência dos exemplos e gabaritos:** Inserção E-02, diagnóstico E-03 e renomeação E-04 coerentes. Evidência: “a sequência desejada é `["api", "batch", "cron", "worker"]`.”.
- **Premissas não declaradas:** Nenhuma premissa relevante ausente identificada; versão e isolamento explícitos. Evidência: “use Terraform `>= 1.4.0, < 2.0.0`, dois diretórios novos”.
- **Conhecimentos adjacentes:** Revisão de mudanças e operação, sem presumir domínio Terraform. Evidência: “Diga se aprovaria a proposta sob o requisito adicional de preservar o vínculo de cada serviço existente.”.
- **Previsto × executado:** Separados explicitamente. Evidência: “Estes resultados são previstos, não resultados de uma execução feita aqui.”.

### Sete pontos específicos da prática

- **Exercícios redundantes:** Baixa redundância; E-01 a E-04 testam competências distintas. Evidência: “O catálogo cresceu, mas o recurso não apareceu”.
- **Gabaritos sem raciocínio:** Não identificado; soluções explicam motivos. Evidência: “Rejeite a variante por posição mesmo sem destruições: ela reatribui o objeto que representava `cron`.”.
- **Conteúdo não ensinado:** Respeita limites curriculares. Evidência: “Julgue apenas o contrato de tipos, sem acrescentar validações de negócio.”.
- **Erros propagados da aula:** Nenhum identificado na revisão estática. Evidência: “a sequência desejada é `["api", "batch", "cron", "worker"]`.”.
- **Flashcards amplos:** C-01 reúne dois conceitos relacionados; cartão útil. Evidência: “o que o `map` descreve e o que o `object` descreve?”.
- **Transferência:** E-02 inserção, E-03 divergência, E-04 renomeação e equipe. Evidência: “Uma pessoa espera que a nova entrada no output já confirme a criação.”.
- **Cartões como sugestões:** Cartões apresentados como sugestões. Evidência: “## Flashcards sugeridos”.

### Erros técnicos
Nenhum material ou ressalva técnica específica identificado nesta revisão.

### Comentário geral
Melhor equilíbrio para a prática diária. E-03 investiga output que inclui batch sem instância gerenciada e testa a falsa correção por keys(); explora uma limitação real da aula. E-02 testa inserção, não só retirada. E-04 exige decisão sobre identidade e nome/equipe.

## Amostra B — Codex Sol native

### Rubrica original (86/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 8 | “O código embutido na chave continua igual, mas a chave inteira mudou.”. Explica identidade composta, com menos condições de falha. |
| Abrangência | 20% | 9 | “Os blocos `variable`, `locals` e `output`”. Cobre conceitos essenciais e os multiplicadores. |
| Progressão | 15% | 9 | “Do catálogo tipado ao output”. Sequência da entrada, inserção e revisão arquitetural. |
| Precisão técnica | 15% | 9 | “O `terraform validate` por si só é insuficiente para verificar esses valores de `terraform.tfvars`.”. Distingue validação de configuração de valores concretos. |
| Exemplos | 10% | 8 | “inspecione também `'terraform_data.servico[3]'`”. Laboratório verificável, com menos cenários diagnósticos. |
| Calibração | 10% | 8 | “Se esses fundamentos ainda estiverem enferrujados, use a aplicação da base em E-02”. Reconhece falta de domínio demonstrado. |
| Exercícios | 5% | 9 | “Inclua um teste de plano que poderia refutar sua previsão sobre a troca de equipe.”. Exige raciocínio experimental. |
| Clareza | 5% | 9 | “O índice já identifica o slot.”. Explicação direta. |

### Rubrica especializada (86/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Exercícios e raciocínio | 20% | 9 | “Um parecer de revisão com os endereços e as ações esperadas nos dois protótipos”. Tarefas complementares sem redundância relevante. |
| Precisão dos gabaritos | 20% | 9 | “1 a adicionar, 2 a alterar, 0 a destruir”. Resultado correto para inserção. |
| Cobertura | 15% | 8 | Ausência de exercício específico sobre divergência entre lista fixa e catálogo; sete conceitos essenciais aparecem. |
| Progressão de dificuldade | 10% | 8 | “Escreva primeiro a sequência de códigos ativos antes e depois.”. Bom apoio, transição para parecer poderia ser mais graduada. |
| Transferência | 10% | 9 | “No protótipo B, o mapa é reconstruído com chaves no formato `equipe/codigo`”. Modelagem inédita. |
| Flashcards | 10% | 8 | “O que ocupa os colchetes de um endereço com `count`? E com `for_each` sobre um mapa?”. Boa comparação; alguns versos incluem informação adicional. |
| Explicações das soluções | 10% | 9 | “A chave composta torna a equipe visível no endereço, ao custo de mudar o vínculo em cada transferência.”. Expõe trade-off. |
| Calibração | 5% | 8 | “Implemente somente o contrato de tipos”. Evita exigir validation não ensinado. |

### Seis observações obrigatórias

- **Cobertura efetiva:** Sete conceitos presentes; variedade diagnóstica menor. Evidência: “Do catálogo tipado ao output”.
- **Dependência de turnos futuros:** Nenhuma. Evidência: “## Gabarito comentado”.
- **Coerência dos exemplos e gabaritos:** Inserção e chave composta coerentes. Evidência: “1 a adicionar, 2 a alterar, 0 a destruir”.
- **Premissas não declaradas:** Nenhuma relevante identificada; laboratório isolado e contrato de tipos. Evidência: “Implemente somente o contrato de tipos”.
- **Conhecimentos adjacentes:** Contratos e organização de equipes; teste de refutação. Evidência: “Inclua um teste de plano que poderia refutar sua previsão sobre a troca de equipe.”.
- **Previsto × executado:** Previsões e execução distinguidas. Evidência: “Se executar o laboratório, registre junto às previsões o que você observou.”.

### Sete pontos específicos da prática

- **Exercícios redundantes:** Baixa redundância, três tarefas complementares. Evidência: “Revisar uma mudança de equipe e nome público”.
- **Gabaritos sem raciocínio:** Não identificado. Evidência: “A chave composta torna a equipe visível no endereço, ao custo de mudar o vínculo em cada transferência.”.
- **Conteúdo não ensinado:** Exclui validação não ensinada. Evidência: “Implemente somente o contrato de tipos”.
- **Erros propagados da aula:** Nenhum identificado. Evidência: “1 a adicionar, 2 a alterar, 0 a destruir”.
- **Flashcards amplos:** C-01 adiciona uma regra de domínio à pergunta sobre o tipo. Evidência: “A exigência de réplicas inteiras e não negativas precisa de validação adicional.”.
- **Transferência:** Inserção e chave composta. Evidência: “No protótipo B, o mapa é reconstruído com chaves no formato `equipe/codigo`”.
- **Cartões como sugestões:** Correto. Evidência: “## Flashcards sugeridos”.

### Erros técnicos
Nenhum material ou ressalva técnica específica identificado nesta revisão.

### Comentário geral
Resposta enxuta e utilizável: três tarefas com múltiplas entregas. A chave composta equipe/codigo cria um caso novo de acoplamento entre identidade e estrutura organizacional; exige justificar a estabilidade diante de transferências.

## Amostra C — Codex Astra custom

### Rubrica original (89/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 9 | “Não existe ação de mover `[2]` para `[1]`.”. Evita interpretação incorreta de identidade. |
| Abrangência | 20% | 9 | “uma variável `servicos` que aceite um mapa não nulo de registros”. Trabalha tipos, transformações, recursos, estado e outputs. |
| Progressão | 15% | 9 | “Por que aplicar somente o catálogo já reduzido, partindo do zero, não testaria o requisito?”. Ensina desenho experimental. |
| Precisão técnica | 15% | 9 | “Depois de apenas planejar, `terraform output nomes_por_codigo` ainda lê a saída aplicada”. Distingue saída planejada de persistida. |
| Exemplos | 10% | 9 | “Mesmo sem destruição, os objetos que representavam `worker` e `cron` passariam a representar outros serviços.”. Demonstra risco operacional. |
| Calibração | 10% | 8 | “Todos os casos são simulados. Você pode resolvê-los no papel.”. Nível adequado; pouca conexão explícita com AWS/Kubernetes. |
| Exercícios | 5% | 9 | “Explique o custo de escolher o código interno e uma mudança de premissa que invalidaria a escolha.”. Exige decisão justificável. |
| Clareza | 5% | 9 | “são respostas sobre momentos diferentes.”. Explica plano versus estado aplicado. |

### Rubrica especializada (85,5/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Exercícios e raciocínio | 20% | 8 | “Autorize uma retirada pelo endereço, não pelo rodapé”. Bom exercício, mas repete laboratório da aula. |
| Precisão dos gabaritos | 20% | 9 | “as chaves ordenadas passam a `["svc-10", "svc-15", "svc-20", "svc-30"]`.”. Ordenação e consequências corretas. |
| Cobertura | 15% | 9 | “sem precisar implementar uma validação”. Mantém escopo. |
| Progressão de dificuldade | 10% | 9 | “Identifique a expressão que explica a divergência.”. Evolui da implementação para investigação. |
| Transferência | 10% | 8 | “B não só muda o endereço: **deixa o nome exibido como `api`**, contrariando o pedido.”. Novo detalhe; renomeação já explorada. |
| Flashcards | 10% | 8 | “O tipo numérico, sozinho, não exige réplicas inteiras não negativas.”. C-01 combina estrutura da coleção, atributos obrigatórios e observação sobre regras numéricas; poderia ser mais atômico. |
| Explicações das soluções | 10% | 9 | “A sugestão do colega corrige a **cobertura**”. Explica por que cobertura não é continuidade. |
| Calibração | 5% | 8 | “Se precisar de apoio: editar o código muda o desejado; planejar propõe ações”. Recupera pré-requisitos sem outra aula. |

### Seis observações obrigatórias

- **Cobertura efetiva:** Sete conceitos; evidência de identidade. Evidência: “uma variável `servicos` que aceite um mapa não nulo de registros”.
- **Dependência de turnos futuros:** Nenhuma. Evidência: “## Gabarito comentado”.
- **Coerência dos exemplos e gabaritos:** Retirada, inserção e revisão de propostas coerentes. Evidência: “as chaves ordenadas passam a `["svc-10", "svc-15", "svc-20", "svc-30"]`.”.
- **Premissas não declaradas:** Nenhuma relevante identificada; cenários simulados. Evidência: “Todos os casos são simulados. Você pode resolvê-los no papel.”.
- **Conhecimentos adjacentes:** Revisão de PR e identidade de domínio. Evidência: “Explique o custo de escolher o código interno e uma mudança de premissa que invalidaria a escolha.”.
- **Previsto × executado:** Separados. Evidência: “Depois de apenas planejar, `terraform output nomes_por_codigo` ainda lê a saída aplicada”.

### Sete pontos específicos da prática

- **Exercícios redundantes:** E-02 repete parte central da aula; útil como recuperação, mas menor novidade. Evidência: “Autorize uma retirada pelo endereço, não pelo rodapé”.
- **Gabaritos sem raciocínio:** Não identificado. Evidência: “A sugestão do colega corrige a **cobertura**”.
- **Conteúdo não ensinado:** Adia validação e não exige migração. Evidência: “sem precisar implementar uma validação”.
- **Erros propagados da aula:** Nenhum identificado. Evidência: “as chaves ordenadas passam a `["svc-10", "svc-15", "svc-20", "svc-30"]`.”.
- **Flashcards amplos:** C-01 combina estrutura, atributos e regra de domínio. Evidência: “O tipo numérico, sozinho, não exige réplicas inteiras não negativas.”.
- **Transferência:** E-03 e E-04 diagnóstico/decisão; detalhes novos. Evidência: “B não só muda o endereço: **deixa o nome exibido como `api`**, contrariando o pedido.”.
- **Cartões como sugestões:** Correto. Evidência: “## Flashcards sugeridos”.

### Erros técnicos
Nenhum material ou ressalva técnica específica identificado nesta revisão.

### Comentário geral
Explica mecanismos com qualidade. E-02 repete o laboratório central da aula (remoção de worker, comparação de multiplicadores e verificação de ID), útil como recuperação independente, mas menos transferência que a inserção do Sol.

## Amostra D — Claude Opus custom

### Rubrica original (90/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Profundidade | 20% | 9 | “O plano vazio prova **convergência com o código atual**, não estabilidade futura.”. Modelo mental para revisão. |
| Abrangência | 20% | 10 | “Um output que serve de evidência de continuidade”. Cobre conceitos e relações. |
| Progressão | 15% | 9 | “Base → Intermediário → Transferência → Aprofundamento”. Progressão explícita por quatro níveis; sobreposição aumenta carga. |
| Precisão técnica | 15% | 8 | “`validation { condition = <expressão booleana sobre var.servicos>  error_message = "Frase completa." }`”. E-14 usa bloco validation esquemático em uma linha; ressalvas técnicas não materiais. |
| Exemplos | 10% | 9 | “Um recurso por pessoa de uma lista exportada do RH, ordenada por data de admissão.”. Transfere mecanismo para outro domínio. |
| Calibração | 10% | 9 | “Seu estado de aprendizagem não registra domínio do módulo 1”. Usa estado e diagnóstico. |
| Exercícios | 5% | 9 | “Proponha **duas** edições diferentes que refutem a conclusão do colega.”. Exige criar contraexemplos. |
| Clareza | 5% | 8 | “Laboratório: confirmar a previsão de S1 com IDs”. Estrutura organizada, mas S1/E-06/E-07(c) sobrepõem raciocínio. |

### Rubrica especializada (87/100)

| Critério | Peso | Nota | Evidência literal (ou ausência) e justificativa |
|---|---:|---:|---|
| Exercícios e raciocínio | 20% | 8 | “Laboratório: confirmar a previsão de S1 com IDs”. Execução acrescenta evidência; repetição parcial. |
| Precisão dos gabaritos | 20% | 8 | “As chaves ficam `["agenda", "api", "cron", "worker"]`.”. Ordenação correta; ressalvas técnicas não eliminatórias. |
| Cobertura | 15% | 10 | “Avaliar expressões `for` e `locals`”. Construção, avaliação, diagnóstico; aprofundamento sinalizado. |
| Progressão de dificuldade | 10% | 10 | “O nível Aprofundamento vai além do que a aula exige e está sinalizado.”. Progressão por níveis. |
| Transferência | 10% | 10 | “Um pool de 3 agentes de build idênticos.”. Domínios diferentes e decisões abertas. |
| Flashcards | 10% | 7 | “O que são, respectivamente, o endereço, o conteúdo e o ID de uma instância?”. Agrupa informações que poderiam ser recuperadas separadamente. |
| Explicações das soluções | 10% | 9 | “O tipo protege a forma, não a intenção.”. Gabaritos explicam raciocínio e critérios. |
| Calibração | 5% | 8 | “O E-01 serve de checagem, e não há evidência anterior de domínio.”. Diagnóstico inicial; falta percurso essencial menor. |

### Seis observações obrigatórias

- **Cobertura efetiva:** Cobertura completa e aprofundamentos sinalizados. Evidência: “Avaliar expressões `for` e `locals`”.
- **Dependência de turnos futuros:** Nenhuma. Evidência: “## Gabarito comentado”.
- **Coerência dos exemplos e gabaritos:** Casos principais coerentes; ressalvas E01–E05. Evidência: “As chaves ficam `["agenda", "api", "cron", "worker"]`.”.
- **Premissas não declaradas:** Falta contexto do tipo de recurso em C-03 e distinção de migração em E-08. Evidência: “Propõe atualizar `[1]` (de worker para cron) e destruir `[2]`.”.
- **Conhecimentos adjacentes:** CI, RH, serviços, bancos e filas; boa transferência. Evidência: “Um recurso por pessoa de uma lista exportada do RH, ordenada por data de admissão.”.
- **Previsto × executado:** Separados; laboratório proposto, não executado. Evidência: “Todas as previsões de plano, os IDs e os outputs deste material são **esperados pelo mecanismo**. Nada foi executado.”.

### Sete pontos específicos da prática

- **Exercícios redundantes:** S1, E-06, E-07(c) e E-08 parcialmente sobrepostos. Prever e testar são atividades com valor próprio. Evidência: “Laboratório: confirmar a previsão de S1 com IDs”.
- **Gabaritos sem raciocínio:** Não identificado; gabaritos comentados. Evidência: “O tipo protege a forma, não a intenção.”.
- **Conteúdo não ensinado:** E-13 com apoio; E-14 aprofundamento sinalizado. Evidência: “O nível Aprofundamento vai além do que a aula exige e está sinalizado.”.
- **Erros propagados da aula:** Nenhum erro propagado da aula identificado; ressalvas próprias E01–E05. Evidência: “As chaves ficam `["agenda", "api", "cron", "worker"]`.”.
- **Flashcards amplos:** C-01, C-05, C-07 e C-11 agrupam várias informações. Evidência: “O que são, respectivamente, o endereço, o conteúdo e o ID de uma instância?”.
- **Transferência:** PR, agentes de build, RH e outputs de IDs. Evidência: “Um pool de 3 agentes de build idênticos.”.
- **Cartões como sugestões:** Correto. Evidência: “## Flashcards sugeridos”.

### Erros técnicos
Nenhum material. Cinco achados não materiais, discriminados abaixo.

### Comentário geral
Excelente como banco de desafios, menos equilibrada como uma sessão única. O E-10 testa o PR que troca a chave lógica por nome: plano vazio hoje não garante segurança futura. O E-09 testa falsos positivos de ordenação. A variedade de cenários (RH, agentes de build) merece destaque. A repetição de previsão seguida de confirmação tem valor, mas faltou distinguir percurso essencial de desafios opcionais.

## Registro técnico — Opus custom

Todos os achados abaixo são não materiais na avaliação anterior. Confirmação por revisão estática dos trechos, raciocínio e documentação oficial; nenhum código executado.

### R2C-E01 — C-03 perde premissa
Trecho literal: “Com `count` sobre `[api, worker, cron]`, o que o plano propõe ao retirar `worker`?” Verso: “Propõe atualizar `[1]` (de worker para cron) e destruir `[2]`. Resumo 0 / 1 / 1.” Correção: explicitar que o recurso é terraform_data e só input muda; em outros recursos pode ocorrer substituição. Contexto do laboratório sustenta a previsão, mas o cartão será estudado isoladamente. Documentação: https://developer.hashicorp.com/terraform/language/meta-arguments/count e https://developer.hashicorp.com/terraform/language/resources/terraform-data.

### R2C-E02 — E-08, migração ambígua
Trecho literal: “Com isso, o catálogo passa a ser a única fonte e `fila` gera `["fila"]` com `+`.” Correção: distinguir modelagem nova, adição em estado já modelado por for_each e migração de count existente, que troca os endereços e exige tratamento explícito de vínculos. O exercício não afirma que apenas fila será criada e E-12 esclarece a migração. Documentação: https://developer.hashicorp.com/terraform/language/modules/develop/refactoring.

### R2C-E03 — C-06, tipos
Trecho literal: “`{for ... : chave => valor}` produz um **objeto/mapa** indexado pelas chaves geradas.” Correção: `{for ...}` produz object e `[for ...]` produz tuple, com conversão posterior possível. Não invalida os resultados. Documentação: https://developer.hashicorp.com/terraform/language/expressions/for.

### R2C-E04 — E-12, generalização de perda de dados
Trecho literal: “Para bancos ou filas, o plano significa destruir os objetos atuais, com perda de dados ou mensagens, e criar novos objetos vazios.” Correção: pode resultar em perda de dados ou mensagens, dependendo de proteção, backups, snapshots, provider e recuperação. Distinguir plano de consequência efetiva.

### R2C-E05 — E-14, representação esquemática
Trecho literal: `validation { condition = <expressão booleana sobre var.servicos>  error_message = "Frase completa." }`. A forma de apoio deveria mostrar argumentos em linhas separadas ou marcar explicitamente pseudocódigo. O gabarito completo está correto. Problema de apresentação, não solução executável inválida. Documentação: https://developer.hashicorp.com/terraform/language/block/variable.

### Conferência dos casos de ordenação
Sol custom: api, batch, cron, worker; Astra: svc-10, svc-15, svc-20, svc-30; Opus: agenda, api, cron, worker. Todos corretos por ordenação lexicográfica; https://developer.hashicorp.com/terraform/language/functions/keys. Conferência por raciocínio de ações e totais, variáveis tipadas e leitura de outputs. Não equivale à execução.

## Evolução histórica
Original R1 → R2C: Sol native 68,5 → 86; Sol custom 72 → 89; Opus 79 (reprovado por erro material) → 90 (aprovado qualitativamente). Prompt, contexto, formato e responsabilidades mudaram juntos. As novas práticas incluem competências, entregáveis, condições, gabaritos comentados, critérios de sucesso e cartões categorizados. A R2C mantém a mesma aula para todos, autoria Astra como confundidor.

## Eficiência e decisões pedagógicas
Sol custom: 92,3s, 4.376 tokens de saída; native 101,2s; Astra 110,8s; Opus 249,5s, 27.532 tokens. Métricas reportadas pelo laboratório, contagem não diretamente comparável entre provedores.
Candidatos provisórios: Lesson Author Astra custom (R2A 91); Practice Designer Sol custom (especializada 89,5); Opus como banco de desafios, hipótese não testada. Nenhuma configuração definitiva de produção.
Preservar V1; futuramente testar prática essencial versus desafios opcionais, cartões autossuficientes e contribuição distinta de cada exercício. Não fixar quotas de atividades. Não implementar agora.
Próximo experimento à época: R2B pareada Astra e Sol custom medium, Markdown versus envelope mínimo JSON, web desabilitada, mesmo contexto e escopo; avaliar validade e qualidade separadamente. B3 repete Sol custom sem busca. Importar baseline ChatGPT com o prompt original da R2A em conversa nova; registrar diferenças de ambiente. Em seguida, Curriculum Architect e Curriculum Reviewer, generalização a backend de jogos, mandarim e sistemas distribuídos e avaliação independente de precisão.

## Limitações e conclusões
Confirmado nas amostras: práticas completas, sem busca, gabaritos explicados, cartões sugeridos; Sol custom lidera na rubrica especializada e Opus tem maior diversidade de cenários. Não demonstrado: superioridade sistemática por domínio, causalidade do ambiente custom ou da serialização, execução correta de todos os laboratórios, generalização a idiomas. Uma amostra por variante; avaliação por IA, cegamento parcial; nenhum exemplo executado; autoria da referência pode influenciar. Não registrar aprovação humana independente.
