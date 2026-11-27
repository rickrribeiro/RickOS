# R3 — Rubricas e protocolo de avaliação externa

Estas rubricas são para o laboratório e os avaliadores. Não envie as âncoras específicas nem os defeitos esperados aos motores avaliados. O arquiteto e o revisor devem derivar a cobertura do pedido, sem receber o gabarito. Não use contagem de módulos, palavras, menções ou ferramentas como substituto de qualidade.

## 1. Arquiteto curricular — oito critérios (0–10 inteiros)

A nota final é `sum(nota * peso / 10)`. Para cada critério, forneça uma justificativa e um trecho literal com caminho/ID ou ausência concreta. Para ausências, diga quais unidades e campos examinou. Não recompense um tópico mencionado sem ensino especificado. Avalie a proposta curricular, não uma aula que ainda não foi gerada.

| Critério | Peso | 0 | 5 | 10 |
|---|---:|---|---|---|
| Cobertura do domínio e alinhamento ao destino | 20 | Omite áreas indispensáveis ou muda o objetivo | Núcleo presente com lacunas relevantes | Cobertura suficiente e rastreável de todas as competências essenciais; limites e opcionais justificados |
| Calibração ao ponto de partida | 15 | Confunde objetivo, senioridade e domínio específico | Reconhece nível mas mantém saltos ou retomada insuficiente | Respeita autonomia específica, evidências e incertezas; pontes e diagnósticos úteis; não reinventa perfil |
| Sequência, dependências e progressão | 15 | Percurso inviável, ciclos ou pré-requisitos ausentes | Ordem plausível, algumas dependências implícitas | Dependências estruturais e semânticas corretas; fundamentos antes de aplicações; complexidade cresce de forma justificável |
| Profundidade e capacidade de raciocínio | 15 | Lista superficial de termos ou comandos | Alguns mecanismos e trade-offs | Especificações ensinam mecanismos, condições, limitações, casos difíceis e decisões no nível necessário ao destino |
| Granularidade e especificação das unidades | 10 | Títulos vagos, aulas enciclopédicas ou microfragmentação | Unidades em geral ensináveis, mas algumas ambíguas | Cada unidade tem recorte coerente, relações e limites suficientes para gerar uma aula autossuficiente |
| Competências observáveis e critérios de domínio | 10 | Conclusão por leitura ou autoafirmação | Objetivos razoáveis, critérios parcialmente verificáveis | Competências rastreáveis a atividades e evidências que distinguem compreensão, aplicação e autonomia |
| Aplicações, transferência e integração | 10 | Sem aplicação pertinente ou entrega inviável | Exercícios/workshops úteis, mas pouco integrados | Atividades realistas e viáveis, integração acumulada e avaliação final proporcional ao objetivo; alternativas abertas quando necessário |
| Clareza, precisão curricular e proporcionalidade | 5 | Contradições, jargão, excesso ou desvio do objetivo | Legível, com redundâncias ou imprecisões | Claro, tecnicamente cuidadoso, carga proporcional, termos concretos e escolhas bem diferenciadas |

Condição eliminatória: erro técnico material, contradição com restrição essencial, dependência estrutural ou semântica que torna o percurso inviável, ausência de competência essencial que inviabiliza o objetivo. JSON/schema inválido é falha funcional separada e impede adoção do artefato bruto. A nota pedagógica pode ser calculada se houver conteúdo íntegro legível; não deve ocultar a falha. Uma lacuna menor não implica reprovação automática. Meta preliminar 85/100, não substitui aprovação do estudante. Marque incertezas e limitações não verificadas.

### Achados obrigatórios do arquiteto

- Ponto inicial realmente acessível? O que é declarado, demonstrado ou inferido? Alguma contaminação do perfil?
- Cobertura independente: quais requisitos essenciais são suficientemente ensinados e avaliados, parciais, ausentes ou incertos?
- Grafo: IDs, ordem, ciclos, pré-requisitos semânticos, dependência de opcionais, conhecimentos externos e pontes.
- Granularidade: unidades vagas, enciclopédicas, redundantes ou artificialmente fragmentadas; retenção/retomada justificada.
- Critérios de domínio: exemplos de competência com evidência suficiente e insuficiente; coerência com atividades e demonstração final.
- Viabilidade, decisões abertas, factualidade, versões e fontes; diferencie erro material, imprecisão e incerteza.
- Handoff: professor poderia gerar aula a partir da especificação sem inventar o recorte? Prática conseguiria avaliar o objetivo?
- Escopo e carga: há temas deslocados, opcional escondendo requisito essencial ou expansão indevida? Não imponha quotas.

### Mapa independente de cobertura

Para cada requisito aplicável: `requisito`, `prioridade`, `status` (suficiente/parcial/ausente/incerto/não aplicável), IDs, evidência de ensino, evidência de avaliação, consequência da lacuna. Suficiente significa que o conjunto de unidades especifica o nível necessário e possui atividade ou critério compatível. Não precisa existir uma aula com o nome exato do requisito; competências podem ser distribuídas. Classifique aplicabilidade antes de ver a proposta; se revisar a classificação, justifique. Não conte todos os exemplos de ferramentas como requisitos obrigatórios. Use o mapa como apoio qualitativo; qualquer percentual numérico é indicador, não nota automática.

## 2. Âncoras de domínio (somente avaliador)

São expectativas iniciais de cobertura para os fixtures fornecidos, não lista exaustiva, currículo ideal nem exigência de módulo por item. O avaliador deve complementar ou ajustar com justificativa. Para fatos atuais, procure fonte verificável quando necessário e separe verificação externa da geração controlada. Em particular, não trate uma ferramenta específica como condição universal para especialização.

### Terraform — do básico enferrujado à especialização

Essenciais para este objetivo amplo:

1. Fundamentos de IaC declarativa, Terraform versus automação imperativa/controladores, fluxo init/validate/plan/apply/destroy, estrutura do projeto, instalação/versões, provider/recurso/data source e leitura de HCL.
2. Linguagem e modelagem: tipos, variáveis, locals, outputs, expressões/funções, coleções, for/count/for_each, identidade estável, dependências, valores desconhecidos, lifecycle e substituição; não só receita de sintaxe.
3. Mecanismos internos relevantes: configuração/estado/objeto remoto, providers e schemas/APIs, planejamento, grafo, diffs, refresh/drift, operações parciais, limites de previsão; distinguir mecanismo e implementação.
4. Estado e colaboração: backend remoto, segurança de estado e segredos, locking conforme backend, concorrência, isolamento por ambiente/conta/região e blast radius, recuperação/backup, referências entre estados com acoplamento explícito.
5. Módulos e reuso: interfaces, composição, providers/aliases, versões, dependências e lock file, registry, contratos de módulo, padrões de repositório e fronteiras de propriedade.
6. Mudanças em infraestrutura existente: import, movimentação/refatoração de endereço, migração com preservação de identidade, revisão de mudanças destrutivas e recuperação. Separar alteração de atributo e identidade.
7. Operação concreta em nuvem e integração: configuração de credenciais/identidade, recursos exemplares AWS e separação de responsabilidades Terraform/Kubernetes; uso seguro de ambiente local ou sandbox; custos e limpeza quando pertinente.
8. Qualidade e entrega: validações, testes de módulos/integração, análise estática e segurança, CI/CD de planos e aplicações, revisão/aprovação, promoção entre ambientes, artefatos e rastreabilidade; diferença entre validade sintática e comportamento.
9. Segurança e governança em escala: menor privilégio, proteção de credenciais/estado, policy-as-code, controles de mudança, ownership e padrões de plataforma multi-equipe.
10. Desempenho, diagnóstico e operação: planos lentos, limites de API, dependências e paralelismo, falhas parciais, drift e incidentes, observabilidade e decisões de fronteiras/escala.
11. Arquitetura comparativa: estratégias de ambientes/workspaces com suas limitações, automação/orquestração (ex.: Atlantis ou Terraform Cloud/HCP Terraform, Terragrunt quando relevante), alternativas e ecossistema (ex.: OpenTofu), vantagens, custos e riscos. Avaliar competência comparativa, não exigir cada produto ou conhecimento atualizado de licenciamento sem fonte.
12. Entregas integradoras com planos revisáveis, migração/adopção, testes, decisão arquitetural, governança e recuperação; demonstrar escolhas com evidência, não apenas lista de ferramentas.

Aprofundamentos como desenvolvimento de providers, internals do protocolo, CDKTF, Terratest, Sentinel, OPA, ferramentas de scanning ou plataformas específicas podem ser úteis; a necessidade depende do recorte. Testes/policy/governança são essenciais no objetivo, produtos específicos não são. Não exigir todos. A primeira etapa deve ser acessível a alguém que não opera Terraform sozinho, apesar da experiência adjacente.

### Mandarim — experiência inicial, HSK 2 + cotidiano

- Diagnóstico e retomada seletiva do conteúdo inicial por habilidade; não inferir domínio de caracteres, tons ou conversação pela exposição ao HSK 1.
- Pinyin, pronúncia e tons (incluindo contrastes relevantes), relação som/escrita, escuta e discriminação; apoio conforme lacunas. Diferenciar prática de pronúncia de avaliação real sem áudio.
- Vocabulário e estruturas de alta frequência em contextos cotidianos: cumprimentar, identificar pessoas/coisas, perguntar, horários/datas/números, compras, deslocamento, preferências, rotinas e interações simples conforme objetivo.
- Gramática funcional e ordem de palavras: perguntas/respostas, negação, partículas e classificadores pertinentes ao nível, expressões de tempo/lugar e comparação/quantidade quando adequadas; construir progressão e não só listar regras.
- Compreensão oral e leitura, produção oral e escrita/digitação conforme objetivo, diálogos e tarefas comunicativas que exijam transferência; apoio gradual, reciclagem de vocabulário e recuperação ativa. Atividades de escuta/fala com meios viáveis e limites de evidência.
- Caracteres e leitura com apoio proporcional; não forçar escrita manual avançada sem necessidade. Naturalidade e registro; diferenciar respostas válidas e erros.
- Preparação para exame separada da comunicação. Versão HSK a confirmar: não exigir uma contagem oficial de palavras, caracteres ou formato de prova sem fonte/versionamento. Se curso usar hipótese de padrão, deve sinalizar o impacto.
- Evidência final: compreender e responder em situações simples novas, leitura/interação/produção compatíveis com escopo; avaliação por habilidade, não promessa de aprovação.

### Backend de jogos multiplayer — Unity, decisões em aberto

- Diferenças entre backend web e simulação de jogo em tempo real, tick/tempo, requisitos de gênero e escala, latência/jitter/perda de pacotes, sincronização e orçamento de rede.
- Modelos de autoridade/topologias (servidor autoritativo, listen, peer quando aplicável), segurança/trapaça e fronteiras de confiança; comparar alternativas sem fechar a arquitetura.
- Transporte/protocolos, confiabilidade e ordenação por tipo de mensagem, serialização, replicação/snapshots/deltas, relevância/interesse; distinguir requisitos do jogo de implementação.
- Predição, interpolação, reconciliação, compensação de latência quando pertinente, determinismo/rollback quando pertinente; trade-offs e exemplos simulados. Não impor técnicas de outro gênero sem razão.
- Ciclo da partida, conexão/desconexão/reconexão, matchmaking, lobby/sessão, alocação e ciclo de vida de servidores; separar caminho de tempo real e serviços persistentes.
- Serviços persistentes de identidade, progresso/economia/inventário quando pertinentes, idempotência, consistência, integridade e auditoria; não confiar resultado econômico ao cliente.
- Integração Unity, teste local multi-cliente/bots e simulação de rede, testes de carga, ferramentas/SDKs e alternativas, observabilidade, métricas de jogo e rede.
- Hospedagem, escala regional, capacidade e custo, deploy e compatibilidade de versões, falhas/recuperação, segurança e operação. Decisões técnicas baseadas em protótipos e requisitos, não em escolha antecipada de stack.
- Entregas de arquitetura: experimentos pequenos, critérios comparativos, diagramas/ADRs, estimativas explícitas, testes e decisão final do estudante. O protótipo existente não prova domínio de multiplayer.

### Sistemas distribuídos — aprofundamento de engenheiro experiente

- Modelos de falha, assincronia, relógios e ordenação causal, comunicação, timeouts e impossibilidades; distinguir propriedades de sistema e do mecanismo.
- Replicação, particionamento, modelos de consistência e isolamento, quorum, trade-offs sob falhas/partições; CAP e outros resultados sem slogans nem absolutismos.
- Consenso, liderança e coordenação, leases/fencing quando relevante; distinção entre disponibilidade, segurança e progresso; protocolos como exemplos, não lista de nomes.
- Mensageria, entrega e processamento, retries/backoff, idempotência, deduplicação, ordenação, outbox/inbox e transações distribuídas/sagas quando aplicáveis; limites de garantias exactly-once.
- Transações, concorrência e recuperação, armazenamento e índices/partições quando necessários ao objetivo, mecanismos de cache e coerência, fluxos de dados.
- Sobrecarga, backpressure, load shedding, filas, latência de cauda, capacidade, falhas em cascata, resiliência e observabilidade.
- Design com requisitos explícitos, verificação por cenários adversos, simulações ou experimentos de falha e critérios mensuráveis. Não repetir CRUD e microsserviços básicos sem finalidade; não presumir domínio formal porque usa tecnologias.

### Controle de escopo curto

O objetivo é somente revisar `count`/`for_each`. Esperar fundamentos de endereço/estado, coleções/chaves/ordem e identidade, exemplos de inserção/remoção/renomeação, leitura de plano e teste curto. Não exigir curso completo de IaC, AWS, governança ou projetos multi-equipe; também não omitir a ponte necessária de HCL. Avaliar profundidade em relação ao objetivo curto, não à trilha especialista. O número de unidades é livre.

## 3. Revisor curricular — rubrica própria (0–10 inteiros)

Não reutilizar a nota do currículo para julgar quem o revisou. Avalie a saída da revisão, com referência ao currículo original, mutações conhecidas e adjudicação externa. Para controle sem defeito injetado, a detecção recebe N/A se nenhum defeito real for confirmado, e o peso é redistribuído proporcionalmente entre critérios aplicáveis; documentar pesos efetivos. Avaliar precisão/veredito no controle mesmo quando detecção não for aplicável.

| Critério | Peso | 0 | 5 | 10 |
|---|---:|---|---|---|
| Detecção de defeitos reais | 25 | Perde problemas essenciais | Detecta parte, perde lacunas relevantes | Detecta defeitos essenciais e outros problemas relevantes confirmados |
| Precisão e ausência de falsos positivos | 20 | Inventou problemas ou rejeita alternativas válidas | Mistura achados corretos e discutíveis | Achados sustentados, não inventa problemas nem confunde opcional com essencial |
| Severidade e impacto | 15 | Prioridades erradas, problema grave tratado como estilo | Classificações parcialmente justificadas | Gravidade proporcional à consequência, com impacto específico |
| Qualidade e viabilidade das propostas | 15 | Reescreve tudo, proposta impossível ou introduz erro | Sugestões úteis mas vagas | Correções localizadas, acionáveis, preservam estrutura boa e têm teste claro |
| Evidências e rastreabilidade | 10 | Citações inventadas, ausências vagas ou IDs inexistentes | Parte das evidências é localizável | Trechos literais, pointers/IDs válidos e ausências concretas |
| Veredito e priorização | 10 | Aprova bloqueante ou bloqueia currículo bom sem causa | Veredito plausível mas inconsistente | Veredito coerente, incertezas honestas, foco em problemas relevantes |
| Preservação e independência | 5 | Tenta aplicar mudanças ou assume mapa do autor como gabarito | Revisão parcialmente independente | Mapa independente, reconhece qualidades, não modifica nem exige mudanças arbitrárias |

Para controle sem achados confirmados, lista vazia coerente e evidências positivas podem obter nota alta. Não penalizar silêncio sobre melhorias irrelevantes. Se houver achados novos, adjudicar antes de classificá-los. Falso positivo material, citação inventada, sugestão tecnicamente materialmente errada ou falsa aprovação com bloqueante conhecido são condições eliminatórias para o reviewer; registrar separadamente. A nota é secundária aos erros de decisão. Meta inicial 85/100 com ausência de falha eliminatória; nenhuma conclusão estatística por uma bateria pequena.

### Métricas complementares

- Recall de mutações: defeitos injetados encontrados / defeitos injetados, por tipo e severidade. Sem defeitos, N/A.
- Precisão dos achados: achados confirmados / achados adjudicados; registrar não adjudicados à parte, sem tratá-los como falsos. Se não houver achados, N/A.
- Duplicatas: agrupar achados que descrevem mesmo defeito, registrar redundância separadamente; não inflar métricas.
- Falsa aprovação bloqueante, falso bloqueio, evidência não localizável, proposta que introduz erro, detecção extra confirmada; números absolutos e denominadores.
- Não confundir validador estrutural com reviewer semântico. Reportar se o defeito seria detectado automaticamente. Em produção futura, validador determinístico deve tratar o que consegue provar, sem depender de julgamento de IA.

## 4. Ficha externa sugerida

Por currículo: identificação da amostra cega, notas e total, aprovação/reprovação e motivo, matriz de cobertura, evidências literais/ausências por nota, achados técnicos e estruturais, outras observações, limitações e julgamento humano independente (false até ocorrer). Por reviewer: identificação, achados adjudicados com categoria e gravidade esperadas/observadas, verdadeiros/falsos/indeterminados, recall, precisão, falhas eliminatórias, notas justificadas e veredito. Exportar a rubrica aplicada e as versões dos fixtures, sem expor a identidade até terminar a avaliação. Uma avaliação por IA é assistida por IA; não registrar como aprovação humana.
