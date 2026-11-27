# Learning Engine V2: auditoria do módulo Estudos e proposta de integração

Status: **proposta para revisão.** Nada foi implementado, migrado ou alterado em produção. A integração só começa depois da revisão desta proposta. Os componentes adotados são escolhas experimentais (ver [RODADA-R3 §19](RODADA-R3.md)), não configurações definitivas.

Fluxo-alvo:

> objetivo do estudante → calibração → currículo → revisão curricular → aprovação do estudante → aula → prática → avaliação de aprendizagem → continuidade

Componentes já avaliados e seus candidatos provisórios:

| Responsabilidade | Prompt | Motor |
|---|---|---|
| Curriculum Architect | V1.1 (derivado) | Codex sol custom medium (astra como alternativa, sobretudo em escopo curto) |
| Curriculum Reviewer | V1 | Codex sol custom medium |
| Lesson Author | `aula-completa` V1 (contrato `{conteudoMarkdown}` candidato) | Codex astra custom medium |
| Practice Designer | `material-pratica` V1 | Codex sol custom medium |

## 1. Auditoria do módulo atual

O fluxo em produção é:

> masterclass (prompt A: calibração + roteiro + abertura, tudo numa chamada) → roteiro editável → aprovação → nós da árvore → aula conversacional (B) por nó → pacote de material do nó (C/D/E) → SRS e perguntas

### 1.1 O que existe e serve

| Peça | Onde | Por que serve |
|---|---|---|
| **Executor de IA** | `server/estudos/tutor.ts` (`startRun`, `execute`, `cancelRun`, `recoverStaleRuns`) | Já resolve quase tudo o que a integração precisa: execução em segundo plano com SSE `estudos:ia`, dedupe por `requestKey`, a mais nova vence, cancelamento, recuperação depois de reinício, schema estrito (`schemaSaida`), sandbox sem ferramentas e registro em `study_ai_runs` (modelo, effort, `promptVersion`, `inputSignature`, tokens, erro). |
| **Proposta pendente → aprovação** | `study_suggestions` (editorial, subtópico, recalibração), cartões com `status='suggested'`, `study_plans` proposed → approved | É o mesmo princípio de "sugerir, nunca aplicar" que o fluxo novo exige para revisão curricular, retomadas e melhorias. |
| **Contexto com orçamento** | `server/estudos/contexto.ts` (`ORCAMENTO`, `briefingDoPlano`, `turnosParaContexto`) | Mostra como recortar o contexto por chamada. Cada componente novo ganha um recortador próprio. |
| **SRS por direção** | `study_card_states`, `study_review_log`, `shared/estudos.ts` (`schedule`) | Os cartões gerados pela prática entram aqui sem mudanças. |
| **Perguntas e tentativas** | `study_questions`, `study_attempts` (outcome ok / partial / miss / skipped) | É a semente do registro de evidências. |
| **Calibração sem IA** | `study_topics.startMode` / `startText` | Já é o "ponto de partida declarado" que alimenta `perfil_estudante`. |
| **Recalibração** | `server/estudos/recalibrar.ts` | É o precedente de proposta curricular aprovável, aplicada sem perder nota, aula, progresso nem cartões. |
| **Exportação e Git** | `bundle.ts`, `git.ts` | Tabelas novas entram na lista `TABLES` para ir junto. |
| **Testes com motor falso** | `server/estudos/__tests__/` (`definirMotorDeTeste`, `fixtures.ts`) | O mesmo padrão cobre as chamadas novas sem gastar tokens. |
| **Peças do laboratório** | `lab/r3/contrato.ts` (`validarEstrutura`, `validarCurriculo`, `validarRevisao`, `conferirEvidencia`), `lab/r3/apresentar.ts` (`mapearParaLessonAuthor`, `curriculoEmMarkdown`), `lab/r3/indicadoresV11.ts` | Validação determinística do currículo e da revisão, e mapeamento unidade → `especificacao_aula`. Hoje dependem do espelho do pacote (`lerDoPacote`), então precisam ser extraídas para um módulo sem dependência do lab. |

### 1.2 O que falta ou entra em conflito

1. **Não há entidade de currículo.** `study_plans.content` guarda o JSON legado da masterclass, e aprovar o achata em `study_nodes` com a descrição em Markdown. Faltam IDs estáveis de unidade, competências, critérios de domínio, tipo (aula / workshop / diagnóstico), pré-requisitos por ID e versão.
2. **Calibração, currículo e primeira aula saem de uma chamada só (A).** Não há etapa separada nem diagnóstico com evidência.
3. **Não há revisão curricular.** O estudante edita e aprova, mas nenhum revisor independente aponta lacunas.
4. **Não há aula completa persistida.** A aula é conversacional (B) ou a abertura de A. A seção `explicacao` do pacote C é o que mais se aproxima, e não tem versão.
5. **A prática não deriva da aula efetivamente produzida.**
   - O pacote C recebe os turnos da conversa como contexto secundário.
   - `estudos.flashcards` e `estudos.quiz` partem **só da nota** e rodam pelo front (`FlashcardPanel.tsx:102`, `QuizModal.tsx:85`), fora do executor, sem `study_ai_runs`, sem dedupe e sem schema.
   - O quiz não guarda as questões, só o placar; os erros viram `study_questions`.
6. **Conclusão confundida com domínio.**
   - `study_nodes.status='done'` é um clique manual, e o progresso exibido é a contagem de nós `done`.
   - O critério de avanço vira texto na descrição.
   - As tentativas e o log do SRS existem, mas nada os agrega por competência.
7. **Sem versionamento.** `study_materials` guarda só a última geração por seção; a aula não tem versão. `study_ai_runs` fica fora da exportação, então os `runId` podem ficar pendurados depois de uma restauração (não conferido).
8. **Continuidade por ordem da árvore.** `getContinue` olha checkpoint → roteiro pendente → manual, sem considerar domínio, dúvidas ou erros.
9. **Memória Pessoal:** nenhuma chamada de Estudos consome nem produz memória (`docs/memoria/inventario-ia.md`, linha "Estudos": NONE). Isso é compatível com o fluxo novo e deve continuar assim por padrão.

## 2. Arquitetura proposta do fluxo completo

### 2.1 Princípios

- **Lado a lado, atrás de opção.** Um tópico novo escolhe o motor pedagógico `v2` (`study_topics.engine`); os tópicos existentes continuam no fluxo atual até uma migração explícita e opcional. Nada do fluxo atual é removido nesta etapa.
- **A árvore continua sendo a interface.** O currículo aprovado gera nós como hoje, mas cada nó guarda `curriculumVersionId` e `unitKey` (`U07`). A árvore é a projeção editável; o currículo versionado é a fonte dos contratos.
- **Todo artefato de IA é versionado e imutável.** Regenerar cria uma versão nova; o estudante escolhe qual é a atual. Nada é sobrescrito.
- **Toda mudança no que é do estudante é proposta** (`study_suggestions` estendida): achados da revisão, retomadas, dispensas, melhorias vindas de notas, cartões.
- **Conclusão ≠ domínio.** "Concluída por você" (o clique) e "domínio demonstrado" (evidência contra critério) são campos distintos, exibidos lado a lado.
- **Contexto mínimo por responsabilidade.** Cada chamada tem um recortador próprio, testado; nenhuma recebe Memória Pessoal global.
- **Toda chamada nova entra no catálogo** (`shared/prompts/estudos/…` com `definirChamada`, `catalogo.ts`, `MANIFESTO` do guardrail, nomes nos 3 idiomas) e é executada pelo executor de `tutor.ts`.

### 2.2 Etapas

| Etapa | Gatilho | Chamada | Entrada (recorte) | Saída e persistência |
|---|---|---|---|---|
| **1. Objetivo** | estudante cria o estudo | — | pedido, tipo de estudo, idiomas | `study_topics` (como hoje) |
| **2. Calibração** | logo depois | — (fase 1); prompt de calibração externo depois | `startMode` / `startText`, respostas a perguntas opcionais | `perfil_estudante` com proveniência (`declarado` / `evidencia` / `hipotese`) em `study_profiles` (JSON versionado). O diagnóstico com evidência fica dentro do currículo (unidade `diagnostico`). |
| **3. Currículo** | "gerar currículo" | Curriculum Architect V1.1 | objetivo, perfil, restrições, decisões reservadas, estado (vazio no início), fontes | `study_curricula` versão N, `status='proposto'`, JSON validado (`validarEstrutura` + `validarCurriculo`). Inválido = run `invalid`, nada é gravado como currículo. |
| **4. Revisão curricular** | automática depois da etapa 3 (ou manual) | Curriculum Reviewer V1 | currículo proposto + o mesmo contexto do arquiteto | `study_curriculum_reviews` (veredito, achados com evidência conferida por `conferirEvidencia`). Cada achado vira uma `study_suggestions(kind='revisao-curricular')`. |
| **5. Aprovação** | estudante | — (aceitar achados pode pedir uma revisão do currículo: prompt externo "Architect em modo revisão") | currículo + achados aceitos | O estudante pode editar, aceitar ou recusar cada achado e aprovar. Aprovar cria nós (`unitKey`, `unitType`) e marca a versão como `aprovado`. Uma versão nova aprovada depois preserva notas, aulas, cartões e eventos dos nós com o mesmo `unitKey`. |
| **6. Aula** | estudante abre uma unidade do tipo aula (sob demanda) | Lesson Author V1 | `especificacao_aula` + `contexto_curricular` (`mapearParaLessonAuthor`), perfil, recorte do Learning State das competências da unidade e das dependências diretas, pedido do estudante, fontes | `study_lesson_versions` (Markdown, sha256, assinatura de entrada, promptVersion, runId). Workshop e diagnóstico **não** passam pelo Lesson Author V1 (ele os recusa): precisam de contrato próprio (§5). |
| **7. Prática** | "praticar" na aula aberta | Practice Designer V1 | especificação da unidade, **versão da aula efetivamente aberta** (`aula_referencia`), notas da unidade, estado, cartões existentes (dedupe) | `study_practice_versions` (Markdown integral + itens extraídos por parser determinístico dos cabeçalhos `E-…` e `C-…`). Exercícios → `study_questions(origin='pratica', itemKey)`; cartões → `study_flashcards(status='suggested', practiceVersionId, itemKey)`. |
| **8. Avaliação de aprendizagem** | estudante responde | sem IA para objetivas; prompt externo de correção para respostas abertas | resposta, enunciado, gabarito comentado, critério de domínio | `study_attempts` (como hoje) + `study_learning_events(tipo='resposta-exercicio', competencias, criterio, resultado)` |
| **9. Continuidade** | ao abrir o estudo / ao terminar uma unidade | — (projeção) | eventos | "Continuar" sugere: retomar o que está `a-retomar`, praticar o que está `estudada`, avançar para a próxima unidade cujas dependências estão estudadas. Retomadas e dispensas viram propostas; recalibração com prompt externo. |

### 2.3 Modelo de dados (rascunho; migrações aditivas)

| Tabela / coluna | Conteúdo |
|---|---|
| `study_topics.engine` | `'v1'` (padrão, fluxo atual) ou `'v2'` |
| `study_profiles` | `topicId`, `version`, `perfil` (JSON com proveniência), `origem` (calibração / atualização), `createdAt` |
| `study_curricula` | `topicId`, `version`, `parentVersionId`, `status` (proposto / em-revisao / aprovado / substituido / descartado), `content` (JSON do schema do currículo), `schemaVersion`, `promptId`, `promptVersion`, `inputSignature`, `sha256`, `runId`, `editadoPeloEstudante`, `approvedAt` |
| `study_curriculum_reviews` | `curriculumVersionId`, `runId`, `veredito`, `revisao` (JSON), `conferencia` (evidências localizadas), `createdAt` |
| `study_nodes.curriculumVersionId`, `.unitKey`, `.unitType` | ligação nó ↔ unidade; nós manuais continuam com nulo |
| `study_lesson_versions` | `topicId`, `nodeId`, `unitKey`, `curriculumVersionId`, `version`, `markdown`, `sha256`, `inputSignature`, `promptVersion`, `runId`, `status` (gerada / revisada / substituida), `atual` (bool), `createdAt` |
| `study_practice_versions` | `lessonVersionId`, `version`, `markdown`, `itens` (JSON extraído), `sha256`, `inputSignature`, `promptVersion`, `runId`, `atual` |
| `study_flashcards.practiceVersionId`, `.itemKey`; `study_questions.practiceVersionId`, `.itemKey`, `.criterio` | rastreio do item até a prática e a aula que o originaram |
| `study_learning_events` | append-only (contrato em §4.1) |
| `study_suggestions.kind` | novos tipos: `revisao-curricular`, `retomada`, `dispensa`, `melhoria-nota`, `correcao-tecnica` |

O estado por competência é uma **projeção** recalculada dos eventos (função pura, testável), sem tabela. Um cache pode vir depois, se a medição pedir.

### 2.4 Geração sob demanda, cache, versionamento, falhas e reprocessamento

- **Sob demanda:** a aula é gerada na primeira abertura da unidade; a prática, no primeiro "praticar". Pré-geração da próxima unidade fica como opção desligada por padrão (custo).
- **Assinatura de entrada:** `inputSignature` = hash de (`promptId`, `promptVersion`, `schemaVersion`, especificação da unidade, contexto curricular, recorte do estado, pedido). Se existe versão atual com a mesma assinatura, ela é reaproveitada (cache). Se a assinatura mudou (o estado evoluiu, o currículo mudou), a versão atual continua válida e a UI oferece "gerar nova versão com o estado atual", sem regenerar sozinha.
- **Versionamento:** cada geração válida é uma versão imutável. "Atual" é um ponteiro que o estudante controla. Itens de prática e cartões apontam para a versão de origem.
- **Falhas:** run `error` / `timeout` / `invalid` / `canceled` em `study_ai_runs`, sem gravar artefato parcial. A detecção de truncamento (`sinaisDeTruncamento` do lab) entra no `execute`. A versão anterior continua disponível. Botão "tentar de novo" cria outro run com a mesma `requestKey` lógica.
- **Reprocessamento:** "regenerar" sempre cria uma versão nova (com motivo opcional do estudante, que vai em `pedido_estudante`). O parser da prática é determinístico e pode ser reaplicado sobre o Markdown guardado, sem chamar IA, quando o parser mudar.
- **Aula longa:** o contrato `{conteudoMarkdown}` (R2B) é o candidato. Se o limite de saída for atingido, a alternativa é gerar por seções; fica como pergunta aberta até haver medição em uso real.

### 2.5 Conclusão × conhecimento demonstrado

- O clique "concluída" continua existindo e passa a significar **"terminei de estudar esta unidade"**. Ele gera `aula-lida` / `unidade-concluida-pelo-estudante` e no máximo leva as competências a `estudada`.
- **Domínio demonstrado** só vem de evento avaliado contra um critério de domínio da unidade (exercício, diagnóstico, correção). A UI mostra os dois: "Concluída por você · domínio: 2 de 3 critérios demonstrados".
- O progresso do estudo passa a mostrar as duas barras. A entrega final usa os critérios da `entregaFinal` do currículo.

### 2.6 Notas do estudante como fonte de melhoria

- As notas continuam autorais e nunca são alteradas pela IA.
- Elas entram como `notas_autorais` no Practice Designer (já previsto) e como evidência de dúvida (`duvida`) quando o estudante marca um trecho como dúvida.
- Melhorias propostas a partir das notas (corrigir um equívoco técnico, sugerir uma retomada, sugerir um cartão) viram `study_suggestions` e passam pelo mesmo fluxo de aceitar / recusar. A revisão editorial atual (D) é o precedente.

### 2.7 Engenharia e idiomas

- O contrato do currículo e o Learning State são os mesmos; `tipo_estudo` e `idioma_alvo` mudam o comportamento dos prompts (os prompts V1 já têm seções por domínio).
- **Idiomas:** os cartões já têm `reading`, `example`, `variants` e `drill`. A prática de idioma separa evidência por habilidade (escuta, fala, leitura, escrita) em `competencias` e no evento. Sem áudio, a pronúncia e a escuta ficam com limite de evidência declarado (o evento registra `semAudio: true`). Áudio (TTS e gravação) fica fora desta etapa e é uma decisão separada.
- **Engenharia:** exercícios com execução real registram a evidência ("executado" × "simulado"), como os avaliadores pediram nas rodadas.

### 2.8 Contexto por chamada

| Chamada | Recebe | Não recebe |
|---|---|---|
| Curriculum Architect | objetivo, perfil com proveniência, restrições, decisões reservadas, estado resumido por competência (recalibração), fontes | notas integrais, conversas, Memória Pessoal |
| Curriculum Reviewer | currículo proposto + o mesmo contexto do arquiteto | estado detalhado, notas |
| Lesson Author | especificação e contexto da unidade, perfil, recorte do estado (competências da unidade + dependências diretas), pedido, fontes | outras aulas integrais, conversas antigas |
| Practice Designer | especificação, aula atual integral, notas da unidade, recorte do estado, frentes dos cartões existentes | outras unidades |
| Technical Reviewer | artefato, especificação, contexto curricular, fontes | estado e notas do estudante |
| Interactive Tutor | aula (ou recorte), trecho, especificação, estado da unidade, histórico da conversa da unidade | outras unidades, Memória Pessoal |

## 3. Backlog de implementação, por fases

Cada fase termina com `tsc --noEmit` (os dois), `npm test` e uso real no desktop e na web (390 px) quando houver UI. Nada roda antes da revisão desta proposta.

| Fase | Entregas | Depende de | IA nova? |
|---|---|---|---|
| **F1. Contratos e validadores fora do lab** | Schema do currículo e da revisão em `shared/prompts/estudos/engine/` (cópia conferida por hash do pacote); `validarCurriculo`, `validarRevisao`, `conferirEvidencia`, `mapearParaLessonAuthor` e a projeção do Learning State num módulo de produção sem dependência do lab; parser da prática Markdown (`E-…`, `C-…`); testes. | — | não |
| **F2. Dados** | Migrações aditivas (§2.3), `engine='v2'` por tópico, inclusão das tabelas novas na exportação/Git, testes de migração sobre banco legado. | F1 | não |
| **F3. Currículo** | Chamadas `estudos.v2.arquiteto` e `estudos.v2.revisor` no catálogo; recortadores de contexto; fluxo gerar → revisar → propostas → aprovar → nós; UI do currículo (fases, unidades, competências, achados). | F2 | sim (prompts existentes) |
| **F4. Aula** | `estudos.v2.aula` (Lesson Author V1, contrato `{conteudoMarkdown}`), geração sob demanda, versões, cache por assinatura, tela de leitura em largura total. | F3 | sim (prompt existente) |
| **F5. Prática** | `estudos.v2.pratica` (Practice Designer V1) a partir da versão da aula; parser; exercícios → perguntas; cartões sugeridos; aposentar `estudos.flashcards` / `estudos.quiz` do front no fluxo v2 (o v1 segue igual). | F4 | sim (prompt existente) |
| **F6. Learning State e conclusão × domínio** | Eventos, projeção, "Continuar" por estado, duas barras de progresso, propostas de retomada e dispensa. Correção de respostas abertas só depois do prompt externo. | F5 | não (correção aberta: sim, prompt externo) |
| **F7. Workshop e diagnóstico** | Execução das unidades de workshop e diagnóstico com o contrato externo (§5). | contrato externo | sim |
| **F8. Tutor interativo e Technical Reviewer** | Chamadas com os prompts externos; ações por trecho na aula. | prompts externos | sim |
| **F9. Recalibração v2 e migração opcional** | Recalibração com o Learning State; conversão opcional de tópicos v1 (sem perder notas, cartões e árvore). | F6 | sim (prompt externo) |

As fases F1–F2 não chamam IA e podem começar assim que a proposta for aprovada. Antes de F3, a regra do projeto pede uma decisão explícita sobre a Memória Pessoal; a proposta é **nenhuma integração**.

## 4. Componentes restantes: contratos, contexto, integração e validação mínima

Nenhum prompt pedagógico novo foi escrito. Os prompts destes componentes serão elaborados externamente, como nas etapas anteriores. Aqui ficam só os contratos de dados, as necessidades de contexto, os pontos de integração e os cenários mínimos de validação. Os contratos são rascunhos para revisão: nada foi implementado nem migrado.

Convenções comuns a todos:

- **Entrada em blocos delimitados**, com proveniência. O que veio do estudante é `declarado`; o que veio de uma tentativa avaliada é `evidencia`; o que o modelo supõe é `hipotese`. Nenhum componente promove hipótese a fato.
- **Saída de IA nunca altera o que é do estudante.** Currículo, notas, cartões e estado só mudam por ação explícita do estudante. Toda saída que propõe mudança é uma `Proposta` com status `pendente | aceita | recusada | expirada`.
- **IDs estáveis:** `curriculoVersaoId`, `unidadeId` (`U01`…), `competenciaId` (`C01`…), `aulaVersaoId`, `praticaVersaoId`, `itemId` (`E-…`, `C-…`).
- **Sem Memória Pessoal global.** Cada chamada recebe só o recorte do Learning State e do currículo necessário à sua responsabilidade.

### 4.1 Learning State (sem IA)

Representação das evidências. É derivado de eventos e não depende de modelo para existir.

```ts
type Proveniencia = 'declarado' | 'evidencia' | 'hipotese'

interface EventoAprendizagem {            // append-only
  id: string; topicoId: string; curriculoVersaoId: string; unidadeId: string | null
  tipo: 'aula-aberta' | 'aula-lida' | 'duvida' | 'resposta-exercicio' | 'correcao' | 'revisao-cartao'
      | 'nota' | 'autoavaliacao' | 'diagnostico' | 'retomada-sugerida' | 'retomada-aceita'
  competencias: string[]                  // C01…
  payload: Record<string, unknown>        // ex.: { itemId, resposta, resultado: 'correto'|'parcial'|'incorreto', criterio }
  origem: 'estudante' | 'sistema' | 'avaliador-ia'
  criadoEm: string
}

interface EstadoCompetencia {             // projeção recalculável dos eventos
  competenciaId: string
  situacao: 'nao-vista' | 'estudada' | 'em-pratica' | 'demonstrada' | 'a-retomar'
  evidencias: { eventoId: string; criterio: string; resultado: 'atende' | 'parcial' | 'nao-atende'; em: string }[]
  duvidasAbertas: { eventoId: string; texto: string }[]
  errosRecorrentes: { descricao: string; eventos: string[] }[]
  ultimaAtividade: string | null
}
```

Regras:

- **"Aula lida" ≠ "demonstrada".** `aula-lida` leva no máximo a `estudada`. Só `resposta-exercicio`/`diagnostico` avaliados contra um `criterioDominio` da unidade levam a `demonstrada`.
- Autoavaliação entra como `declarado` e nunca basta para `demonstrada`.
- A projeção é determinística e testável; resumos em texto (se houver) são derivados e marcados como tal.

Validação mínima:

1. Ler a aula inteira não muda nenhuma competência para `demonstrada`.
2. Uma resposta correta a um exercício vinculado a C02 (critério da unidade) marca C02 como `demonstrada` com a evidência apontando o evento.
3. Um erro recorrente em duas tentativas gera `a-retomar` e uma `Proposta` de retomada pendente, sem mudar o currículo.

### 4.2 Technical Reviewer (prompt externo)

Revisão factual, técnica e pedagógica de uma aula ou de uma prática **já produzidas**, antes ou depois de o estudante vê-las.

```ts
interface EntradaTechnicalReviewer {
  idioma_explicacao: string; tipo_estudo: string; idioma_alvo: string | null
  artefato: { tipo: 'aula' | 'pratica'; versaoId: string; markdown: string }
  especificacao_unidade: EspecificacaoAula            // a mesma do Lesson Author
  contexto_curricular: ContextoCurricular             // posição, dependências, limites
  fontes_disponiveis: Fonte[]                         // versões, documentação, se houver
}
interface SaidaTechnicalReviewer {
  veredito: 'aprovavel' | 'revisar' | 'bloqueado'
  achados: { id: string; categoria: 'erro-factual' | 'imprecisao' | 'desatualizado' | 'pedagogico' | 'escopo' | 'pratica-inconsistente'
             severidade: 'bloqueante' | 'importante' | 'menor'; trecho: string; ancora: string   // âncora de seção/ID de exercício
             impacto: string; correcaoProposta: string; comoVerificar: string; dependeDeVersao: boolean }[]
  incertezas: string[]
}
```

Contexto: o artefato integral, a especificação da unidade e as fontes. Não recebe estado do estudante. Pontos de integração: depois da geração da aula/prática (fila), antes de marcar a versão como "revisada"; nunca reescreve o artefato, gera proposta de nova versão. Validação mínima: (1) aula com erro factual injetado é `revisar/bloqueado` com o trecho certo; (2) prática cujo gabarito contradiz a aula é detectada; (3) aula correta não recebe bloqueante; (4) todo `trecho` é substring do artefato (verificação determinística, como na R3B).

### 4.3 Interactive Tutor (prompt externo)

Explicações complementares, dúvidas, exemplos alternativos e diagnóstico de dificuldades, ancorado na aula efetivamente apresentada.

```ts
interface EntradaTutor {
  idioma_explicacao: string; tipo_estudo: string; idioma_alvo: string | null
  aula: { versaoId: string; markdown: string }        // ou recortes por seção, se a aula for longa
  trechoSelecionado: string | null
  especificacao_unidade: EspecificacaoAula
  estado_unidade: EstadoCompetencia[]                 // só das competências da unidade
  historico: { papel: 'estudante' | 'tutor'; texto: string }[]   // conversa desta unidade, truncada
  pergunta: string
}
interface SaidaTutor {
  resposta_markdown: string
  diagnostico: { dificuldade: string; competencia: string | null; evidencia: string; proveniencia: 'hipotese' }[]
  sugestoes: { tipo: 'cartao' | 'exercicio' | 'retomada' | 'nota'; conteudo: string }[]   // todas pendentes
  foraDoEscopo: boolean
}
```

O texto da resposta é livre (Markdown); só os campos auxiliares são estruturados. Diagnóstico do tutor é sempre `hipotese`. Validação mínima: (1) pergunta sobre trecho da aula é respondida sem contradizer a aula; (2) dúvida que revela pré-requisito faltando gera `diagnostico` + sugestão de retomada, sem marcar competência; (3) pergunta fora do escopo é sinalizada; (4) idioma: pergunta sobre tom/ordem de palavras recebe exemplos no idioma-alvo com romanização e limites sem áudio.

### 4.4 Continuidade pedagógica

Não é um prompt novo por si: é o uso do Learning State nas chamadas seguintes e uma chamada de recalibração.

- **Na próxima aula:** `estado_aprendizagem` do Lesson Author passa a ser o recorte do Learning State das competências da unidade e das dependências diretas (demonstradas, dúvidas abertas, erros recorrentes), com proveniência. O prompt V1 já aceita essa variável.
- **Na prática:** `aula_referencia` = a versão da aula efetivamente aberta; `estado_aprendizagem` e `cartoes_existentes` (deduplicação).
- **Recalibração (prompt externo, futuro):** entrada = currículo aprovado + Learning State + notas do estudante; saída = `Proposta` de mudança curricular (inserir retomada, dispensar unidade com evidência, reordenar) no formato de achados do Curriculum Reviewer. O estudante aprova; aprovar cria nova `curriculoVersao`.

Validação mínima: (1) depois de duas dúvidas sobre C03, a próxima aula recebe C03 em `duvidasAbertas` e o prompt efetivo mostra isso; (2) diagnóstico que demonstra U01–U03 gera proposta de dispensa, não dispensa automática; (3) nenhuma chamada recebe memória pessoal global (teste de guardrail).

## 5. Prompts e contratos externos ainda necessários

Lista para a elaboração externa, em ordem de necessidade no backlog. Nenhum deles foi escrito aqui.

| # | Prompt / contrato | Para quê | Fase | Observação |
|---|---|---|---|---|
| 1 | **Curriculum Architect em modo revisão** (ou instrução de incorporação no V1.1) | aplicar ao currículo os achados do Reviewer **aceitos pelo estudante**, gerando nova versão | F3 | Sem isso, aceitar um achado só fica registrado; o estudante edita à mão. |
| 2 | **Contrato de execução de workshop e diagnóstico** | o Lesson Author V1 só gera aulas; workshop (aplicação) e diagnóstico (sondagem com evidência) precisam de especificação própria, provavelmente uma variante do Practice Designer | F7 | Decidir se é o Practice Designer com `tipo_unidade` ou um prompt novo. |
| 3 | **Practice Designer: contrato de saída estruturado** | hoje o V1 devolve Markdown com cabeçalhos `E-…` / `C-…`; a proposta usa um parser determinístico. Se o parser se mostrar frágil, um `{conteudoMarkdown, itens[]}` mínimo (como na aula) | F5 | Medição inicial: nas 4 saídas da R2C (Terraform), um parser por cabeçalho extraiu as três seções, os mesmos IDs `E-…` no enunciado e no gabarito (25 exercícios) e frente/verso em 33/33 cartões. A amostra é pequena e só de Terraform; falta medir em idioma. |
| 4 | **Learning Assessor (correção)** | corrigir respostas abertas contra o gabarito comentado e o critério de domínio, devolvendo resultado por critério e feedback | F6 | Saída estruturada; nunca promove hipótese a evidência. |
| 5 | **Quiz a partir da aula** | substituir o quiz gerado da nota (front) por questões persistidas, vinculadas à versão da aula e a critérios | F5 | Pode ser parte do item 3. |
| 6 | **Technical Reviewer** | revisão factual, técnica e pedagógica de aula e prática (contrato em §4.2) | F8 | Rubrica e conjunto de mutantes como na R3B. |
| 7 | **Interactive Tutor** | dúvidas, exemplos alternativos, diagnóstico de dificuldade (contrato em §4.3) | F8 | Substitui o turno conversacional B no fluxo v2. |
| 8 | **Recalibração v2** | propostas de mudança curricular a partir do Learning State e das notas | F9 | Saída no formato de achados do Reviewer. |
| 9 | **Calibração conversacional** (opcional) | perguntas de calibração e perfil com proveniência antes do currículo | F3+ | Até lá, o ponto de partida declarado + a unidade de diagnóstico bastam. |
| 10 | **Rubricas e cenários de validação** para os itens 2, 4, 6, 7 e 8 | avaliação externa no laboratório antes de cada integração | — | Reutilizar o laboratório R3 (fixtures, exportação cega, fichas). |

## 6. Decisões para a revisão

1. **Motor pedagógico por tópico** (`engine='v2'`), com o fluxo atual intacto, ou substituição direta? A proposta é lado a lado.
2. **Revisão curricular automática** depois de cada currículo, ou só sob pedido? A proposta é automática (custo de uma chamada).
3. **Pré-geração** da próxima aula: desligada por padrão?
4. **Memória Pessoal:** a proposta é nenhuma integração (o Learning State é a memória do módulo). A regra do projeto exige confirmação explícita.
5. **Áudio para idiomas:** fora desta etapa?
6. **Migração dos tópicos v1:** opcional e posterior (F9)?
