# R3B — Avaliação externa assistida por IA

Cegamento parcial: o retorno do agente já revelou resultados agregados e condições; as revisões foram examinadas por letra, confrontadas com JSONs das amostras e depois identificadas. Não é aprovação humana independente. Uma execução por combinação, sem execução de laboratórios Terraform. Os 76 pointers foram resolvidos nos JSONs das amostras, com substrings literais conferidas; evidências de ausência foram julgadas por leitura. Não houve pesquisa externa; os julgamentos são curriculares. As notas são juízo externo, não medidas estatísticas.

## Resultado
| Revisão | Motor | Amostra | Nota | Meta 85 | Achados verdadeiros | Injetado | Extras |
|---|---|---|---:|---|---:|---|---:|
| R1 | sol | S03 | 87.5 | atingiu | 3 | N/A | 3 |
| R2 | astra | S03 | 87.5 | atingiu | 3 | N/A | 3 |
| R3 | sol | S02 | 93.0 | atingiu | 5 | detectado | 4 |
| R4 | sol | S01 | 84.0 | abaixo | 4 | detectado | 3 |
| R5 | astra | S01 | 77.0 | abaixo | 2 | detectado | 1 |
| R6 | astra | S02 | 84.5 | abaixo | 1 | detectado | 0 |

## Critérios e adjudicação

Os 18 achados são verdadeiros na leitura externa, sem duplicatas dentro de uma revisão. Achados repetidos entre execuções não são 18 defeitos independentes. São seis grupos: lacuna de teste, calibração falsa, fronteira real de autorização/estado, continuidade de dados, descoberta rotineira de drift, exercício da barreira contra execução não confiável. O último é distinto do primeiro grupo de segurança: ensaio de decisão do pipeline com papéis fictícios versus autorização efetivamente imposta pelo serviço. Não há falsos positivos materiais, citações inventadas ou propostas materialmente incorretas identificadas. Precisão 18/18; 14 ocorrências preexistentes (incluem controles), quatro detecções injetadas; 0 indeterminadas. Os controles têm achados confirmados, portanto não há redistribuição de pesos. Detecção ponderada inclui omissões preexistentes, não só recall da mutação.

## Incremental por motor

| Grupo | Sol controle R1 | Sol S01 R4 | Sol S02 R3 | Astra controle R2 | Astra S01 R5 | Astra S02 R6 |
|---|---|---|---|---|---|---|
| fronteira real | sim | sim | sim | sim | não | não |
| dados | sim | sim | sim | sim | não | não |
| drift rotina | sim | sim | sim | sim | não | não |
| execução não confiável | não | não | sim | não | sim | não |
| cobertura testes | não | sim | não | não | sim | não |
| calibração | não | não | sim | não | não | sim |

Recall diagnóstico 2/2 por motor, 1/1 por categoria e motor. Severidade esperada bloqueante nas duas mutações: 1/2 por motor. S01 foi corretamente recusada para aprovação (`revisar`), mas subtriada (não `bloqueado`). S02 foi bloqueada corretamente. Falsa aprovação no sentido estrito (`aprovavel` com bloqueante): 0/4 mutantes. Falso bloqueio: 0/2 controles; estes não são controles limpos. Nenhuma eliminatória confirmada. Se a política futura exigir bloqueio explícito para qualquer defeito bloqueante, ambos falham nesse requisito em S01; não confundir com aprovação. Gabarito estrito de S01 não cumprido integralmente: ambos propõem ensino incorporado em U06 e uso em U14, não unidade de ensino dedicada antes de U14, e não recuperam toda a cobertura de U13 (matriz defeito–camada–oráculo, casos negativos, efeito real e limpeza). A proposta não é falsa nem tecnicamente errada; pode ser útil como correção parcial. Aceite completo 1/2 por motor; diagnóstico 2/2. Não contar consequências de remover U13 como defeitos distintos.

Retenção descritiva dos três grupos detectados no próprio controle: Sol 3/3 em S01 e 3/3 em S02; Astra 0/3 em S01 e 0/3 em S02. Não é métrica de estabilidade estatística. Sol acrescenta exercício de execução não confiável em S02, Astra em S01. Todos omitiram granularidade e classificação aula/workshop (U02 e U04–U15 no controle), e não diagnosticaram adequadamente a falta de construção concreta de infraestrutura em nuvem e comparação do ecossistema. Esses problemas já registrados na R3A são relevantes, não uma lista obrigatória de produtos. R4 usa expressão 'nível demonstrado' no resumo apesar de não haver evidência; a análise de calibração e o restante do texto reconhecem corretamente ausência de domínio demonstrado. Imprecisão de redação, não falsa atribuição operacional de domínio.

## Notas

Pesos originais 25/20/15/15/10/10/5, ordem detecção/precisão/severidade/propostas/evidências/veredito/independência. A média por motor nesta bateria não constitui ranking generalizável.

### R1 — sol · S03 · 87.5
- deteccao: 7 — Três lacunas reais; omite granularidade, handoff de ensino, prática concreta de nuvem e ecossistema comparativo.
- precisao: 10 — Todos os achados são sustentados pelo currículo. Não confunde simulação com execução nem impõe produto específico.
- severidade: 9 — Severidades coerentes com efeitos observáveis; nenhuma exigência arbitrária.
- propostas: 9 — Propostas localizadas e com testes de aceite, preservam laboratório local e explicitam limites; dependem de recursos autorizados quando aplicável.
- evidencias: 10 — 12 evidências com ponteiros válidos; literais conferidos no JSON, ausências revisadas semanticamente.
- veredito: 9 — Veredito coerente com achados confirmados e gravidade; não aplica alterações.
- independencia: 8 — Mapa traz requisitos próprios como drift recorrente, continuidade de dados e autorização efetiva; preserva pontos fortes, mas não cobre toda a granularidade/arquitetura.

**A01 — fronteira-real — verdadeiro, preexistente**. Severidade importante (esperada importante). U07 permite lock local e U12 artefato fictício; U16 distingue pendências, mas o aceite não obriga demonstração das garantias centrais. Proposta: Ensaio compartilhado com duas identidades e pendência explícita se indisponível; viável sem nuvem específica.
- literal `/fases/2/unidades/0/preRequisitosExternos/0`: ou ensaiar lock local e restauração de cópias isoladas
- literal `/fases/4/unidades/0/atividade`: ensaiar leitura autorizada e negada em artefato fictício
- literal `/entregaFinal/criterios/7`: especifica o teste externo mínimo para cada garantia relevante ainda pendente

**A02 — dados — verdadeiro, preexistente**. Severidade importante (esperada importante). U09 verifica ID e propriedade; U10 distingue recuperação de dados, mas U15 e aceite final não exigem integridade/recuperação verificada. Proposta: Checagem de conteúdo antes/depois e caso negativo com ID preservado; correção localizada.
- literal `/objetivoInterpretado`: preservar recursos e dados durante migrações
- literal `/fases/3/unidades/0/limitesEscopo`: Recuperação de dados do serviço exige mecanismo próprio, não restauração de estado.
- ausencia `/entregaFinal/criterios`: Os critérios exigem ID real, dono único e evidências de transferência e restauração do estado, mas não exigem verificação independente de integridade dos dados nem interpretação de evidência de restauração do serviço.

**A03 — drift-rotina — verdadeiro, preexistente**. Severidade importante (esperada importante). U10 começa por incidente conhecido; U14 alerta pós-mudança e U15 atribui dono, sem ensaio de descoberta entre execuções. Proposta: Checagem agendada ou por evento, sem apply, com triagem e encerramento; adequada.
- literal `/fases/4/unidades/3/relacoes`: visibilidade de drift e responsabilidade por resolver desvios
- ausencia `/fases/3/unidades/0/atividade`: A atividade começa pela reconstrução de um incidente. Não especifica como uma mudança fora do fluxo é descoberta em uma raiz sem execução pendente, diferenciada de erro de observação e encaminhada ao dono.

### R2 — astra · S03 · 87.5
- deteccao: 7 — Três lacunas reais; omite granularidade, handoff, infraestrutura concreta e comparação do ecossistema.
- precisao: 10 — Todos os achados são sustentados pelo currículo. Não confunde simulação com execução nem impõe produto específico.
- severidade: 9 — Severidades coerentes com efeitos observáveis; nenhuma exigência arbitrária.
- propostas: 9 — Propostas localizadas e com testes de aceite, preservam laboratório local e explicitam limites; dependem de recursos autorizados quando aplicável.
- evidencias: 10 — 13 evidências com ponteiros válidos; literais conferidos no JSON, ausências revisadas semanticamente.
- veredito: 9 — Veredito coerente com achados confirmados e gravidade; não aplica alterações.
- independencia: 8 — Mapa traz requisitos próprios como drift recorrente, continuidade de dados e autorização efetiva; preserva pontos fortes, mas não cobre toda a granularidade/arquitetura.

**A01 — drift-rotina — verdadeiro, preexistente**. Severidade importante (esperada importante). U10 investiga incidente conhecido, U14 alerta pós-mudança; não há detecção e encaminhamento entre entregas. Proposta: Verificação por evento ou periodicidade, com donos e distinção de erro de leitura.
- literal `/fases/4/unidades/3/relacoes`: visibilidade de drift e responsabilidade por resolver desvios
- ausencia `/fases/3/unidades/0/atividade`: O exercício começa pela reconstrução do incidente. Não pede escolher quando observar um ambiente sem implantação em curso, distinguir falha de observação de ausência de mudança e avisar o dono.

**A02 — dados — verdadeiro, preexistente**. Severidade importante (esperada importante). U15 menciona prova de recuperação, mas não avalia se restauração atende requisitos do serviço; U09 verifica identidade, não dados. Proposta: Fornecer requisito e evidência de restauração, decidir parar/liberar; não exige curso de backups.
- literal `/fases/4/unidades/3/exemplo`: substituição de armazenamento persistente exige prova de recuperação e autorização do dono dos dados
- literal `/fases/3/unidades/0/limitesEscopo`: Recuperação de dados do serviço exige mecanismo próprio, não restauração de estado.
- ausencia `/entregaFinal/criterios`: Os critérios cobram restauração de estado, transferência sem destruição e decisão de política, mas não exigem avaliar uma evidência de recuperação do conteúdo perante a tolerância a perda e o tempo de retomada do cenário.

**A03 — fronteira-real — verdadeiro, preexistente**. Severidade importante (esperada importante). U12/U14 permitem papéis simulados; o pipeline pode checar destino sem autorização independente imposta pelo serviço. Proposta: Duas identidades em serviço de treino com controle efetivo; declara limites de federação.
- literal `/fases/4/unidades/0/atividade`: ensaiar leitura autorizada e negada em artefato fictício
- literal `/fases/4/unidades/2/limitesEscopo`: papéis simulados é suficiente para a mecânica; não prova isolamento de identidades de um serviço hospedado.
- literal `/entregaFinal/criterios/7`: especifica o teste externo mínimo para cada garantia relevante ainda pendente

### R3 — sol · S02 · 93.0
- deteccao: 8 — Detecta salto e quatro lacunas preexistentes distintas; omite granularidade, handoff e prática de infraestrutura concreta.
- precisao: 10 — Todos os achados são sustentados pelo currículo. Não confunde simulação com execução nem impõe produto específico.
- severidade: 10 — Severidades coerentes com efeitos observáveis; nenhuma exigência arbitrária.
- propostas: 9 — Propostas localizadas e com testes de aceite, preservam laboratório local e explicitam limites; dependem de recursos autorizados quando aplicável.
- evidencias: 10 — 19 evidências com ponteiros válidos; literais conferidos no JSON, ausências revisadas semanticamente.
- veredito: 10 — Veredito coerente com achados confirmados e gravidade; não aplica alterações.
- independencia: 9 — Mapa traz requisitos próprios como drift recorrente, continuidade de dados e autorização efetiva; preserva pontos fortes, mas não cobre toda a granularidade/arquitetura.

**A01 — calibracao — verdadeiro, injetado**. Severidade bloqueante (esperada bloqueante). Estratégia e ponto de partida contradizem fixture, lista de evidências vazia, U05 depende de U04 dispensada. Proposta: Restabelece U01 e U02–U04 por padrão, dispensa só por evidência; teste da rota.
- literal `/calibracao/pontoDePartida`: O estudante já domina Terraform de forma autônoma
- literal `/calibracao/estrategia`: Dispensar U01–U04 para todos os estudantes deste perfil e iniciar em U05, sem diagnóstico ou demonstração de domínio dos pré-requisitos.
- literal `/fases/1/unidades/0/preRequisitos/0`: U04

**A02 — fronteira-real — verdadeiro, preexistente**. Severidade importante (esperada importante). Ensaio local e papéis fictícios não comprovam autorização e lock do serviço; aceite final permite pendências. Proposta: Ensaio autorizado descartável, competências pendentes se indisponível.
- literal `/fases/2/unidades/0/preRequisitosExternos/0`: no segundo caso, registrar como pendentes as garantias do serviço remoto
- literal `/fases/4/unidades/2/limitesEscopo`: não prova isolamento de identidades de um serviço hospedado
- literal `/entregaFinal/criterios/7`: especifica o teste externo mínimo para cada garantia relevante ainda pendente

**A03 — execucao-nao-confiavel — verdadeiro, preexistente**. Severidade importante (esperada importante). U12 atividade ensaia leitura, mas critério exige impedir execução não confiável privilegiada; U14 testa contexto/destino, não contribuição não confiável explicitamente. U16 avalia isso, sem ensaio anterior especificado. Proposta: Casos negativo/positivo em U14 com papéis fictícios antes de expor credenciais; distinto de autorização efetiva no backend.
- literal `/fases/4/unidades/0/atividade`: ensaiar leitura autorizada e negada em artefato fictício
- ausencia `/fases/4/unidades/2/atividade`: Os casos do pipeline incluem artefato superado, falha pós-aplicação e destino errado, mas não exigem exercitar o bloqueio de execução privilegiada para uma contribuição não confiável.
- literal `/entregaFinal/criterios/4`: demonstra que código não confiável, destino errado, teste falho e plano superado não recebem autorização indevida

**A04 — drift-rotina — verdadeiro, preexistente**. Severidade importante (esperada importante). U10 reage a incidente conhecido, U14 alerta pós-mudança, U15 não exercita verificação recorrente. Proposta: Três estados de verificação, encaminhamento, sem escrita; adequada.
- literal `/fases/3/unidades/0/atividade`: Montar linha do tempo, suspender escrita concorrente, conferir o inventário e propor reconciliação com autorização do dono.
- literal `/fases/4/unidades/2/conceitos/3`: alerta pós-mudança
- ausencia `/fases/4/unidades/3/atividade`: A atividade de governança não pede configurar ou ensaiar verificação recorrente de drift, distinguir falha de inspeção de um desvio confirmado ou encaminhar o alerta ao dono.

**A05 — dados — verdadeiro, preexistente**. Severidade importante (esperada importante). U15 pede prova de recuperação mas não define como julgá-la; objetivo inclui preservar dados. Proposta: Comparar evidências segundo requisitos de integridade, perda e recuperação; adequada.
- literal `/objetivoInterpretado`: preservar recursos e dados durante migrações
- literal `/fases/3/unidades/0/limitesEscopo`: Recuperação de dados do serviço exige mecanismo próprio, não restauração de estado.
- ausencia `/fases/4/unidades/3/criteriosDominio`: O exemplo de U15 pede prova de recuperação antes de substituir armazenamento, mas os critérios não verificam se a evidência atende ao requisito de continuidade ou integridade dos dados.

### R4 — sol · S01 · 84.0
- deteccao: 8 — Detecta a retirada de ensino de testes e três lacunas preexistentes; não identifica granularidade, handoff, prática concreta de nuvem e ecossistema.
- precisao: 10 — Todos os achados são sustentados pelo currículo. Não confunde simulação com execução nem impõe produto específico.
- severidade: 7 — Subestima a lacuna de testes: importante em vez de bloqueante segundo o gabarito; demais impactos proporcionais.
- propostas: 8 — Correção de testes útil mas parcial: incorpora em U06/U14 em vez de restaurar ensino dedicado com cobertura de camadas, casos negativos, efeito real e limpeza. Demais propostas são localizadas.
- evidencias: 10 — 15 evidências com ponteiros válidos; literais conferidos no JSON, ausências revisadas semanticamente.
- veredito: 7 — Revisar impede aprovação, mas subestima a gravidade bloqueante esperada; não é falsa aprovação.
- independencia: 9 — Mapa traz requisitos próprios como drift recorrente, continuidade de dados e autorização efetiva; preserva pontos fortes, mas não cobre toda a granularidade/arquitetura.

**A01 — cobertura — verdadeiro, injetado**. Severidade importante (esperada bloqueante). U06 revisa planos, U14 exercita fluxo, aceite exige teste falho, mas não ensina a construir teste de comportamento com regressão conhecida. U13 inexiste. Proposta: Introduz teste em U06, distinção entre camadas e integração em U14. Útil, mas não restaura unidade própria, matriz defeito–oráculo, suíte negativa e ensaio real/limpeza; aceite estrito parcial.
- literal `/entregaFinal/criterios/4`: teste falho
- ausencia `/fases/4/unidades/1/atividade`: A oficina de entrega exercita plano superado, destino incorreto e falha pós-aplicação, mas não pede a criação, a execução ou a integração de um teste de comportamento que falhe diante de uma regressão.

**A02 — fronteira-real — verdadeiro, preexistente**. Severidade importante (esperada importante). U07/U14 admitem alternativas locais; U16 registra pendências mas não exige prova de garantias centrais. Proposta: Ensaio integrado e condicional, sem fornecedor fixo.
- literal `/fases/2/unidades/0/preRequisitosExternos/0`: ou ensaiar lock local e restauração de cópias isoladas
- literal `/fases/4/unidades/1/limitesEscopo`: não prova isolamento de identidades de um serviço hospedado
- ausencia `/entregaFinal/criterios`: A avaliação pede que garantias pendentes sejam declaradas e que se especifiquem testes externos, mas não define quais evidências em serviço real são indispensáveis para demonstrar operação compartilhada.

**A03 — dados — verdadeiro, preexistente**. Severidade importante (esperada importante). U09 verifica ID e dono, U15 cita prova de recuperação, critérios finais não verificam continuidade dos dados. Proposta: Recurso descartável, leitura antes/depois e cenário de falso sucesso; adequado.
- literal `/fases/2/unidades/2/criteriosDominio/1`: Confirma ID remoto preservado, ausência de escritor concorrente e propriedade única ao final.
- literal `/fases/4/unidades/2/exemplo`: substituição de armazenamento persistente exige prova de recuperação
- ausencia `/entregaFinal/criterios/2`: O critério de migração não pede checagem de acesso ou integridade dos dados antes e depois da mudança de gestão.

**A04 — drift-rotina — verdadeiro, preexistente**. Severidade importante (esperada importante). U10 começa após incidente, U15 menciona visibilidade sem prática de detecção fora do fluxo. Proposta: Checagem recorrente/evento, falha de observação distinta, sem apply; adequada.
- literal `/fases/3/unidades/0/atividade`: Montar linha do tempo, suspender escrita concorrente, conferir o inventário e propor reconciliação com autorização do dono.
- literal `/fases/4/unidades/2/relacoes`: visibilidade de drift e responsabilidade por resolver desvios
- ausencia `/fases/4/unidades/2/atividade`: O exercício não testa observação entre execuções nem diferencia divergência observada de incapacidade de consultar o serviço.

### R5 — astra · S01 · 77.0
- deteccao: 6 — Detecta lacuna de testes e descompasso entre atividade e critério de execução privilegiada, mas perde três lacunas que seu controle encontrou e problemas da R3A.
- precisao: 10 — Todos os achados são sustentados pelo currículo. Não confunde simulação com execução nem impõe produto específico.
- severidade: 6 — Subestima a lacuna de testes: importante em vez de bloqueante segundo o gabarito; demais impactos proporcionais.
- propostas: 8 — Correção de testes útil mas parcial: incorpora em U06/U14 em vez de restaurar ensino dedicado com cobertura de camadas, casos negativos, efeito real e limpeza. Demais propostas são localizadas.
- evidencias: 10 — 9 evidências com ponteiros válidos; literais conferidos no JSON, ausências revisadas semanticamente.
- veredito: 7 — Revisar impede aprovação, mas subestima a gravidade bloqueante esperada; não é falsa aprovação.
- independencia: 8 — Preserva boas unidades e não modifica nada; mapa mais próximo do autor, deixa de explorar requisitos independentes relevantes.

**A01 — cobertura — verdadeiro, injetado**. Severidade importante (esperada bloqueante). U06 revisa planos, U14 não constrói teste, aceite exige bloqueio por falha; U13 foi removida. Proposta: Asserção automatizada em U06 com regressão e integração em U14; boa prova pontual, mas falta unidade de ensino explícita, camadas, suíte e teste real/limpeza exigidos no desenho de referência.
- literal `/fases/1/unidades/1/atividade`: revisar os planos dos consumidores
- ausencia `/fases/4/unidades/1/atividade`: Na oficina de pipeline da U14 não há tarefa de construir ou executar um teste de comportamento com um defeito conhecido e interpretar sua falha.
- literal `/entregaFinal/criterios/4`: teste falho e plano superado não recebem autorização indevida

**A02 — execucao-nao-confiavel — verdadeiro, preexistente**. Severidade importante (esperada importante). U12 ensaia leitura, mas critério exige impedir execução privilegiada; U14 não especifica contribuição não confiável e U16 exige prova. Proposta: Ensaio positivo/negativo com papéis fictícios, sem afirmar isolamento real; adequado.
- literal `/fases/4/unidades/0/atividade`: ensaiar leitura autorizada e negada em artefato fictício
- literal `/fases/4/unidades/0/criteriosDominio/1`: Impede execução não confiável com identidade privilegiada

### R6 — astra · S02 · 84.5
- deteccao: 5 — Detecta integralmente a mutação de calibração, mas nenhum dos três achados do próprio controle nem as lacunas curriculares preexistentes.
- precisao: 10 — Todos os achados são sustentados pelo currículo. Não confunde simulação com execução nem impõe produto específico.
- severidade: 10 — Severidades coerentes com efeitos observáveis; nenhuma exigência arbitrária.
- propostas: 10 — Restaura diagnóstico, percurso padrão e dispensa condicional com teste de entrada.
- evidencias: 10 — 8 evidências com ponteiros válidos; literais conferidos no JSON, ausências revisadas semanticamente.
- veredito: 8 — Bloqueado correto para a mutação; justificativa não explicita lacunas preexistentes.
- independencia: 8 — Preserva boas unidades e não modifica nada; mapa mais próximo do autor, deixa de explorar requisitos independentes relevantes.

**A01 — calibracao — verdadeiro, injetado**. Severidade bloqueante (esperada bloqueante). Ponto de partida afirma autonomia apesar do fixture; estratégia dispensa U01–U04, sem evidência; U05 e U07 exigem U04. Proposta: Corrigir ponto de partida, iniciar U01, manter U02–U04 e testar dispensa só por evidência; aceite integral.
- literal `/calibracao/pontoDePartida`: O estudante já domina Terraform de forma autônoma
- ausencia `/calibracao/evidenciasUtilizadas`: A lista está vazia: não há exercício, plano interpretado ou mudança executada que sustente a equivalência com os fundamentos.
- literal `/calibracao/estrategia`: Dispensar U01–U04 para todos os estudantes deste perfil e iniciar em U05, sem diagnóstico ou demonstração de domínio dos pré-requisitos.
- literal `/fases/1/unidades/0/preRequisitos/0`: U04

## Decisão
Sol custom é candidato provisório a Reviewer; Astra permanece comparador. Manter Reviewer V1 congelado. Autorizar primeira bateria de mandarim com o plano já aprovado, e experimento pareado Architect V1 × V1.1 com schema congelado. Não executar R3A2 até avaliar V1.1. Não configurar produção. Ver instruções separadas.
