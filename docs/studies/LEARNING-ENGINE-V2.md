# Learning Engine V2: direção e roadmap

Status: **direção do produto.** O fluxo completo (currículo, diagnóstico, aula, prática com avaliação por critério, cartões, workshop, revisão técnica e tutor) é o **Estudo guiado**. Ele convive com o **Estudo livre** (o fluxo anterior), que serve para acompanhar estudos feitos por fontes externas. São dois modos complementares, escolhidos em "＋ Novo estudo" (decisão em [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md) §6.10). Implementação, smoke real e uso: [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md) §6.7–§6.9. O laboratório está em [`AI-BENCHMARK.md`](AI-BENCHMARK.md).

O diagnóstico de partida está em [`AI-QUALITY-AUDIT.md`](AI-QUALITY-AUDIT.md). O objetivo é que estudar no rickOS seja **melhor** do que estudar direto no ChatGPT.

## 1. Experiência desejada

Uma formação profunda e progressiva, como uma masterclass de um excelente professor especialista. Em cada módulo o estudante pode:

- **ler uma aula completa e autossuficiente**, que explica até o mecanismo, com exemplos reais, alternativas, trade-offs e erros comuns, sem precisar responder nada para a explicação terminar;
- **tirar dúvidas pontuais** e **explorar assuntos relacionados** a partir de qualquer trecho;
- **aprofundar** um conceito sob demanda;
- **praticar** e ser avaliado;
- **avançar quando estiver satisfeito**. O app sugere, o estudante decide.

O tutor socrático é uma ferramenta **complementar**, para verificar entendimento, provocar previsão e corrigir. Ele deixa de ser o formato obrigatório de toda aula.

O que já é melhor que o ChatGPT e precisa continuar:

- o currículo aprovado vira uma árvore editável;
- as notas são autorais, com revisão aprovável;
- os cartões usam SRS;
- o progresso é persistente;
- o estudante é dono do material.

O que falta alcançar: a profundidade e a continuidade de uma conversa longa com um modelo de chat.

## 2. Arquitetura futura

São sete componentes com contratos próprios. Cada componente corresponde a uma chamada (ou mais) no catálogo de IA. Todos passam pelo gateway e recebem só o contexto de que precisam.

| Componente | Entrada | Saída | Problema da auditoria que resolve |
|---|---|---|---|
| **1. Diagnóstico do estudante** | pedido, campo de ponto de partida, respostas a perguntas de calibração | **Perfil**: fatos *declarados* (com a citação de origem), *hipóteses* a confirmar, *evidências* observadas. Nunca instruções do app | contaminação do perfil (5.2, 6.2) |
| **2. Arquitetura curricular** | perfil + objetivo | currículo (partes, módulos, dependências, critérios de domínio, "a verificar"). **Sem aula** | vários artefatos numa chamada; âncoras de tamanho |
| **3. Revisão de cobertura** | currículo + objetivo (+ fontes, quando houver) | lacunas e excessos para **o estudante aprovar** | cobertura insuficiente para "especialista" |
| **4. Aulas completas** | módulo + perfil + **estado de aprendizagem** (o que já foi visto e demonstrado) | aula em **Markdown livre** completo, sem schema JSON | profundidade; micro-turnos; falta de contexto entre módulos |
| **5. Tutor conversacional** | aula + trecho selecionado + histórico da conversa do módulo + estado | resposta completa; pergunta ao estudante opcional | interrupções socráticas; continuidade |
| **6. Prática e avaliação** | módulo + aula + estado | exercícios com gabarito comentado, revisão ativa, cartões **sugeridos** | material raso que repete a abertura |
| **7. Estado de aprendizagem** | eventos: aulas lidas, dúvidas, tentativas, cartões, notas | resumo por módulo (visto, demonstrado, em dúvida, decisões); **sem IA quando possível** | cada aula começa do zero |

### Princípios

- **Instrução separada dos dados.** Os dados do estudante entram em blocos delimitados. O perfil registra como fato só o que foi declarado ou demonstrado.
- **Aprovação do usuário para toda mudança no que é dele.** Notas, cartões, currículos e árvore só mudam com aprovação explícita. Essa regra já existe e continua.
- **Contrato proporcional ao artefato.** Usar JSON só onde o app precisa de estrutura (currículo, perfil, prática). Texto de ensino vai em Markdown livre.
- **Ambiente mínimo.** O tutor não é um agente de programação. O motor roda com instruções-base próprias e sem ferramentas desnecessárias, usando só mecanismos oficiais (ver o perfil `custom` do laboratório). A escolha final de motor e modelo sai de dados da rodada 2.
- **Contexto entre módulos.** Ele vem do estado de aprendizagem (componente 7), não de reler conversas inteiras.
- **Sem Memória Pessoal global.** O módulo Estudos tem a própria memória (o estado de aprendizagem) e não integra a Memória Pessoal.
- **A tela acompanha o conteúdo.** Aula em largura de leitura, Markdown completo (listas aninhadas, Mermaid) e todos os campos gerados visíveis ou removidos.

## 3. Roadmap

| Fase | Entrega | Saída para a próxima fase |
|---|---|---|
| **1. Laboratório** (concluída) | cenários, captura de produção, ambientes native/custom, matriz A–G, rubrica, avaliação cega, importação, relatório; smoke test real (rodada R1) | infraestrutura validada; primeiros dados sobre o ambiente |
| **2. Prompts de alta qualidade** (em andamento: [rodada R2](RODADA-R2.md) encerrada, com prompts V1 de aula e prática avaliados e JSON mínimo `{conteudoMarkdown}` candidato à persistência das aulas; [rodada R3](RODADA-R3.md): Curriculum Architect e Curriculum Reviewer V1 externos; R3A, R3B e V1 × V1.1 avaliadas; candidatos provisórios adotados; última bateria isolada do Architect V1.1 em três cenários; proposta de integração em revisão) | prompts de currículo, aula, tutor e prática escritos e revisados externamente; rodada 2 nos 4 cenários; baseline do ChatGPT importado; avaliação humana cega | escolha **por dados** de motor, modelo, effort, ambiente e contrato por componente |
| **3. Contratos e estado** | schemas do perfil, do currículo e da prática; modelo de dados do estado de aprendizagem; plano de migração dos tópicos existentes (sem perder notas, cartões e árvore) | especificação aprovada |
| **4. Produção, atrás de opção** | componentes 1–7 como novas chamadas do catálogo; aula completa e tutor sob demanda; o fluxo atual continua disponível até a migração | uso real lado a lado |
| **5. Leitura** | aula em largura total, Markdown completo, Mermaid, ações por trecho ("explique melhor", "explorar", "virar cartão") | — |
| **6. Fontes verificáveis** | busca/documentação oficial quando o fato depende de versão ou preço, com citação | — |

### Critério sugerido para sair da fase 2

A decisão é do usuário; este é um ponto de partida para discussão. Uma configuração, por componente, é adotada quando:

- no **aula** e no **tutor** de pelo menos 3 dos 4 cenários, a nota humana cega empata com o baseline do ChatGPT ou o supera;
- nenhum cenário tem precisão técnica abaixo de 7/10 nem erro técnico material (condição eliminatória);
- não há contaminação de perfil.

Custo e latência desempatam.

## 4. Perguntas abertas

1. **Ambiente.** Quanto da distância para o ChatGPT vem do ambiente e quanto vem dos prompts? A rodada R1 isola o ambiente com os prompts atuais. A rodada 2 mede os prompts novos.
2. **Estado.** Qual granularidade é suficiente para dar continuidade sem reenviar conversas: resumo por módulo, evidências de domínio, dúvidas abertas?
3. **Tutor.** O tutor deve ver a aula inteira ou só o trecho em discussão?
4. **Execução.** Uma aula completa pode passar do limite prático de uma resposta. Ela deve ser gerada por seções, sob demanda ou de uma vez?
5. **Idiomas.** Precisam de componentes próprios, como pronúncia e áudio, ou só de prompts e rubricas próprios?
6. **Papéis por motor (provisório, da R2).**
   - Lesson Author: Codex astra custom.
   - Practice Designer: Codex sol custom.
   - Banco de desafios e aprofundamentos: Claude opus custom, ainda como hipótese.

   Nada disso muda a produção.
7. **Prática.** Ideias para testar mais tarde:
   - separar prática essencial de desafios opcionais;
   - flashcards autossuficientes, com as premissas;
   - dizer o que cada exercício acrescenta;
   - generalizar para outros domínios.
8. **Curriculum Engine (R3).** Os prompts externos do Curriculum Architect e do Curriculum Reviewer V1, os contratos JSON, cinco fixtures e as rubricas chegaram em 2026-11-28 e estão preservados byte a byte ([RODADA-R3](RODADA-R3.md)).
   - **R3A:** quatro currículos avaliados externamente (assistida por IA): mandarim · sol 86, mandarim · astra 82,5, Terraform · astra 81, Terraform · sol 80. Nenhum erro material; só um atinge a meta, e isso não é aprovação humana.
   - **Achado transversal:** workshops introduzem conhecimento essencial ainda não ensinado, e o handoff só gera aulas. A hipótese V1.1 (contratos de aula, workshop e diagnóstico) está registrada e não foi aplicada; o próximo experimento compara V1 × V1.1.
   - **R3B:** as referências diagnósticas estão congeladas (Terraform D, mandarim A). As baterias de Terraform e de mandarim (controle + cobertura + calibração × astra e sol) rodaram e foram avaliadas externamente. O recall diagnóstico foi 4/4 nas duas e o aceite integral estrito 2/4. O candidato provisório a Curriculum Reviewer é o sol custom, com o astra como comparador.
   - **V1 × V1.1:** o Curriculum Architect V1.1 (derivado, recebido pronto) rodou contra o V1 contemporâneo em Terraform. Avaliação externa: astra 80 → 87, sol 81,5 → 88. A melhora de granularidade e roteamento é real, sem perda material de cobertura. Nuvem concreta e ecossistema continuam insuficientes.
   - **Candidatos provisórios** (escolhas experimentais, não produção):
     - Architect: V1.1 · sol (astra como alternativa em escopo curto);
     - Lesson Author: V1 · astra;
     - Practice Designer: V1 · sol;
     - Reviewer: V1 · sol.
   - **Última bateria isolada do Architect** (`r3-viabilidade`): mandarim · sol, escopo curto · astra e backend de jogos · sol, uma geração por cenário, para viabilidade e não para comparar motores. A R3A2 e sistemas distribuídos foram substituídos por esse plano.
   - **Contratos:** experimentais; não são migração do banco.
   - **Learning Profile:** continua sendo entrada estruturada, não um agente.
   - **Implementação F5/F7/F8 (2026-11-28):** prática (Practice Designer V1, parser `pratica-md/2`), Learning Assessor V1 por critério associado, cartões sugeridos, workshop sequencial, Technical Reviewer V1 (sol) e Interactive Tutor V1 (astra), com smoke real. Sem migração nova; banco real protegido por guarda fail-closed. Ver [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md) §6.7.
   - **Implementação (2026-11-28):** F1–F4 implementadas atrás da opção por tópico ("Formação guiada", piloto). Inclui currículo, revisão, correção por proposta, aprovação, diagnóstico e aula, com smoke real em pasta descartável. O v1 continua o padrão. Detalhes, decisões, testes e o incidente da migração no banco real estão em [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md) §6.
   - **Transição para integração:** a auditoria do módulo e a proposta técnica do fluxo completo estão em [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md). Ela traz contratos, backlog por fases e a lista de prompts externos (Technical Reviewer, Interactive Tutor, correção, workshop/diagnóstico, recalibração). Nada foi implementado antes da revisão.
9. **Contrato de persistência da aula.** Na R2B, o JSON mínimo `{conteudoMarkdown}` não degradou a aula de forma sistemática (astra 92 × 91, sol 84,5 × 88,5, uma amostra por condição). Ele passa a ser o candidato. O schema complexo antigo continua sem validação.
10. **Currículo como JSON de domínio.** Diferente da aula (texto), o roteiro é estruturado: é preciso navegar fases e unidades, rastrear competências e dependências, aprovar propostas e alimentar o professor e a prática. A R3 usa JSON de domínio com validação determinística (IDs, referências, grafo, cobertura estrutural). A decisão é experimental, não um resultado de benchmark.
    - Cada unidade do tipo aula mapeia para a `especificacao_aula` do Lesson Author V1; só um exemplo foi exportado, sem mudar rotas nem persistência.
