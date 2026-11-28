# Learning Engine V2: auditoria do módulo Estudos e proposta de integração

Status: **proposta aprovada condicionalmente pela revisão técnica externa** (2026-11-28), com as correções incorporadas abaixo (§2). F1–F2 autorizadas; F3–F4 autorizadas em desenvolvimento. O fluxo v1 continua o padrão. O andamento da implementação fica em §6. Os componentes adotados são escolhas experimentais ([RODADA-R3 §19–20](RODADA-R3.md)), não configurações definitivas.

Fluxo-alvo:

> objetivo do estudante → calibração → currículo → revisão curricular → aprovação do estudante → aula → prática → avaliação de aprendizagem → continuidade

Componentes já avaliados e seus candidatos provisórios:

| Responsabilidade | Prompt | Motor |
|---|---|---|
| Curriculum Architect | V1.1 (derivado; liberado para integração após a bateria de viabilidade: 86,5 / 91,5 / 89) | Codex sol custom medium (astra como alternativa, sobretudo em escopo curto) |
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


## 2. Arquitetura do fluxo v2 (revisada)

Esta seção incorpora a revisão técnica externa (`REVISAO-TECNICA-INTEGRACAO.md`, espelhada em `server/estudos/lab/r3/pacote-viabilidade-integracao/`). A proposta foi aprovada com a condição de aplicar essas correções; elas valem a partir de F1. Onde a primeira versão desta proposta conflitava com a revisão, vale a revisão; os pontos substituídos estão marcados.

### 2.1 Decisões confirmadas

| # | Decisão |
|---|---|
| 1 | **v2 por tópico, lado a lado com v1.** `study_topics.engine = 'v2'` escolhido explicitamente na criação. **v1 continua o padrão durante o piloto.** Nenhum roteamento automático de motor por tamanho do objetivo; perfis experimentais configuráveis. |
| 2 | **Revisão curricular automática** para cada nova proposta gerada por IA (arquiteto ou correção), ligada à versão exata. Uma edição manual deixa a revisão anterior **desatualizada**: a tela mostra isso e oferece nova revisão (nunca automática por tecla). Falha da revisão não perde o currículo: fica pendente, com nova tentativa, e o estudante pode aprovar explicitamente como **não revisado**. Bloqueantes ficam destacados. Nada é apresentado como "aprovado pela IA". |
| 3 | **Pré-geração desligada.** Geração sob demanda com ação visível, dedupe e cancelamento. A versão atual é reaproveitada até o estudante pedir uma nova; mudar o estado de aprendizagem não regenera nada sozinho. |
| 4 | **Memória Pessoal global: explicitamente não integrada** em nenhuma chamada de Estudos v2. O Learning State é escopo do tópico; nenhuma chamada recebe contexto de outros projetos, notas integrais ou memória global. As outras IAs do rickOS não mudam. |
| 5 | **Áudio nativo fora do MVP.** Os requisitos de modalidade ficam no contrato; o estudante pode registrar evidência externa ou manual com proveniência e limites. Sem mídia avaliável, escuta, fala e pronúncia ficam **não verificáveis**, nunca "erradas" nem "demonstradas". Leitura e escrita não ficam bloqueadas, e um curso de idioma nunca aparece como dominado por omissão. |
| 6 | **Migração de tópicos v1 opcional e posterior.** Nada é convertido automaticamente nem apagado; antes de habilitar: backup/exportação, prévia do mapeamento e teste de ida e volta. |
| 7 | **Notas do estudante nunca são modificadas automaticamente.** |

### 2.2 Fonte de verdade e identidade

- **O currículo é a única fonte de verdade pedagógica.** Cada versão tem conteúdo **imutável** (os bytes validados da resposta ou da edição). Status e ponteiros são metadados mutáveis.
- **A árvore (`study_nodes`) é projeção**, não uma segunda autoridade. Aprovar uma versão cria ou atualiza os nós das unidades. Editar título, ordem, objetivos ou dependências de uma unidade curricular cria um **rascunho derivado**, que só vira versão nova depois de validado e aprovado. Notas, status pessoal (concluída por mim), nós manuais e preferências de visualização são **camadas pessoais** sobre a projeção; não mudam o contrato.
- **IDs `U01` e `C01` são locais à versão.** Nada é vinculado entre versões por igualdade textual de ID. Cada unidade, competência e critério tem **identidade interna estável** (`uid`). Uma versão nova recebe um **mapeamento** explícito (`preservada`, `alterada`, `dividida`, `fundida`, `removida`, `nova`), proposto pela revisão e **confirmado pelo sistema**:
  - origens existem na base e destinos existem na proposta;
  - `preservada` exige conteúdo equivalente (fingerprint igual); se o conteúdo mudou, o sistema registra `alterada`;
  - um ID removido nunca é reutilizado para outro assunto;
  - unidade sem mapeamento recebe identidade nova (conservador).
- **Referência de critério estável:** `curriculoUid + unidade (ou entrega final, ou competência) + posição + fingerprint do texto`. Critério com texto alterado é outro critério: a evidência antiga continua no histórico, mas **não é transferida**.
- **Remoção arquiva**: o nó da unidade removida fica arquivado, com nota e cartões preservados.
- Toda versão registra **versão base, motivo e proveniência** (arquiteto, correção, edição manual).
- **Unicidade:** um currículo ativo por tópico; uma versão atual por (unidade estável, tipo de artefato); uma prática atual por versão de aula. São garantidas por chave primária (ponteiros numa tabela própria) e trocadas em transação. A primeira geração válida vira a atual (não substitui nada); uma regeneração **espera seleção explícita**. Selecionar uma aula antiga mostra só as práticas daquela versão.

### 2.3 Revisão não é aprovação

- Cada achado pendente guarda `curriculumVersionId`, `reviewId`, `findingId` e o hash da base. Estados: `pendente → aceito | recusado`; `aceito → incorporado` (entrou numa proposta) `→ aplicado` (somente quando a versão nova é aprovada); `expirado` quando a base deixou de ser a proposta corrente.
- **Aceitar um achado autoriza um rascunho, não aprova nada.** A correção (`curriculum-revision.v1`) recebe só os achados aceitos e devolve o currículo completo, as mudanças rastreadas e o mapeamento. O sistema valida o currículo com o validador original, o escopo, o grafo, os IDs, o mapeamento e a base corrente, e mostra o **diff**. A proposta nova tem a sua própria revisão. Nenhum ciclo automático (revisar → corrigir → revisar) sem pedido do estudante.
- **Aprovar é uma transação** que compara a versão base esperada: se outra versão foi aprovada no meio, a aprovação é recusada. Currículo, notas e cartões nunca mudam em silêncio.

### 2.4 Assinatura, cache e concorrência

- **Três identificadores distintos:** `requestKey` lógico (o que se quer: "aula da unidade X"), `inputHash` (hash canônico da entrada **efetivamente enviada**) e o id da tentativa (run).
- `inputHash` cobre o prompt montado inteiro (todas as variáveis já serializadas, o template padrão ou sobrescrito), o sistema, o hash do schema, motor, modelo e effort efetivos, o ambiente de execução e a versão do contrato. Timestamps ficam de fora.
- **Cache:** existe artefato com o mesmo `inputHash` e o mesmo alvo → é reaproveitado, sem chamada. "Gerar nova versão" ignora o cache de propósito.
- **Dedupe:** duas chamadas simultâneas com a mesma entrada compartilham a mesma execução.
- **Cerca (fence) por alvo:** ao terminar, a execução só materializa se ainda for a mais nova daquele `requestKey` e se a versão alvo (currículo ativo, base da proposta) não mudou. Caso contrário fica registrada como **histórica** (`descartada`), sem trocar ponteiro nem material atual. "A mais nova vence" vale por unidade e versão alvo; não cancela outras unidades.
- **Materialização atômica:** validação, gravação do artefato, ponteiro e estado terminal da execução numa transação. Uma nova tentativa ou um crash não duplica versões, sugestões, cartões ou questões (chaves únicas: `idempotencyKey` de eventos e tentativas; `(practiceVersionId, itemKey)` na F5).
- **Entrada grande:** nada é truncado em silêncio. Se um recorte for necessário, ele vai com metadado explícito (`recortado: true`, o que ficou de fora).
- **Cancelamento e reinício:** execução cancelada descarta a resposta tardia; execuções `running` de um processo anterior viram erro no boot.

### 2.5 Prática, gabarito e exportação

- **Prática vinculada à versão da aula efetivamente estudada** (F5). Parser estrito: IDs `E-…` únicos, bijeção enunciado/gabarito, IDs `C-…` únicos e campos obrigatórios. Material incompleto não é publicado. O parser é versionado; reprocessar cria uma revisão da projeção e nunca sobrescreve item já respondido. Cartões candidatos não sobrescrevem SRS.
- **Enunciado e gabarito separados antes da tentativa.** As APIs de leitura de diagnóstico e workshop devolvem apenas a parte visível (`apresentacaoMarkdown`, `enunciadoMarkdown`, recursos, entrega). Guia do avaliador, apoios e orientações só saem depois de uma tentativa registrada daquela tarefa.
- **Exportação e importação** levam todas as tabelas v2 com as referências remapeadas: versões, artefatos, tentativas, eventos e um registro mínimo e sanitizado de cada execução (chamada, versão do prompt, modelo, hash de entrada, status, datas), sem prompt nem entrada integral. Nenhum `runId` fica pendurado. Referências dentro de JSON usam `uid`, que sobrevive à importação.

### 2.6 Learning State por critério (substitui a §4.1 da primeira versão)

A primeira versão promovia uma competência inteira a partir de uma resposta correta. **Isso foi rejeitado.** O desenho correto:

- **Tentativa imutável** (resposta, condição, modalidade, execução observada/simulada/declarada) separada da **avaliação versionada**. Correções e revogações são eventos novos (`supersedesEventId`), append-only.
- **Payload discriminado por tipo** de evento, com `idempotencyKey`, origem e proveniência, versão do artefato, referência de critério, modalidade, condição (`independente`, `com-apoio`, `solucao-visivel`), execução e resultado `atende | parcial | nao-atende | nao-verificavel`, evidências localizáveis e versão do avaliador.
- **Estado por critério:** `nao-avaliado`, `nao-verificavel`, `parcial`, `atende`, `nao-atende`, `requer-retomada`, com a autonomia da melhor evidência (`independente` / `com-apoio`).
- **Competência demonstrada** só quando o critério de domínio dela tem evidência suficiente sob a condição de autonomia aplicável. Uma questão de reconhecimento atende um critério específico, não prova produção, transferência nem a competência inteira.
- **Não promovem domínio:** leitura, conclusão manual, autoavaliação, SRS isolado, hipóteses, nem um diagnóstico cujo critério é "registrar dificuldades".
- Evidência avaliada por IA fica marcada como tal. O estudante pode contestar, anexar prova ou corrigir por evento novo.
- **Retenção:** erro posterior ou conflito de evidência leva a `requer-retomada`, com o histórico intacto. "Dois erros seguidos" é uma heurística configurável por critério, que gera sugestão deduplicada, não regra de domínio.
- **Projeção pura por versão:** a evidência só vale para o critério com a mesma identidade e o mesmo fingerprint; mudar o escopo não transfere domínio.
- **Progresso separado em quatro medidas:** conclusão manual, progresso de estudo (aulas abertas), domínio demonstrado (critérios `atende` sobre critérios aplicáveis, com o denominador visível) e evidência não verificável. Nada de porcentagem de "domínio" contando cliques.
- **"Continuar"** recomenda com motivo (próximo ensino, diagnóstico pendente, retomada sugerida). Pré-requisito não demonstrado é sinalizado, mas não trava a leitura nem dispensa unidades automaticamente.
- Eventos de ações do usuário podem ser registrados automaticamente como histórico; isso nunca autoriza alterar currículo, notas, cartões nem promover conhecimento.

### 2.7 Etapas e contexto por chamada

| Etapa | Chamada (prompt · contrato) | Entrada | Saída |
|---|---|---|---|
| Objetivo e calibração | — | pedido, ponto de partida declarado | perfil com proveniência (`declarado`, `evidencias`, `hipoteses`) |
| Currículo | `estudos.v2.arquiteto` (Curriculum Architect V1.1 · `curriculum-architect.v1`) | pedido, perfil, objetivo, restrições e decisões reservadas, estado resumido, fontes | versão proposta |
| Revisão | `estudos.v2.revisor` (Curriculum Reviewer V1 · `curriculum-reviewer.v1`) | o mesmo contexto + o currículo proposto | revisão + achados pendentes |
| Correção | `estudos.v2.correcao` (curriculum-revision V1 · `curriculum-revision.v1`) | o mesmo contexto + base + achados aceitos | proposta nova, mudanças, mapeamento, pendências |
| Diagnóstico | `estudos.v2.diagnostico` (Diagnostic Designer V1 · `unit-execution.v1`) | unidade com referências de critério geradas pelo sistema, contexto curricular, perfil, recorte do estado por critério | tarefas com parte visível e guia privado |
| Aula | `estudos.v2.aula` (Lesson Author `aula-completa` V1 serializada em `{conteudoMarkdown}`) | `especificacao_aula` + `contexto_curricular` (mapeamento da unidade), perfil, recorte do estado, pedido | aula em Markdown, versionada |
| Prática (F5) | Practice Designer V1 | especificação, **versão da aula estudada**, notas da unidade, estado, cartões existentes | exercícios, gabarito, cartões sugeridos |
| Avaliação (F5) | Learning Assessor V1 · `learning-assessor.v1` | tentativa, tarefa, guia, critérios reais, artefatos da resposta, recorte da aula | um resultado por critério |
| Workshop (F7) | Workshop Designer V1 · `unit-execution.v1` | como o diagnóstico | tarefas de aplicação |

Diagnóstico e workshop ficam fora do Lesson Author. Nenhuma chamada recebe Memória Pessoal, notas integrais de outras unidades ou conversas antigas.

### 2.8 Ambiente de execução

As chamadas v2 usam o **ambiente custom** validado no laboratório:
- instruções-base neutras;
- MCP vazio;
- ferramentas, plugins e skills desligados;
- busca desabilitada;
- sandbox read-only num diretório vazio.

Tudo é passado por argumento de execução; nenhuma configuração global do Codex é alterada. Os perfis (modelo e effort) são configuráveis por chamada em Configurações → IA, como as demais.

### 2.9 Modelo de dados (implementado na F2)

Migração aditiva 48. As tabelas novas usam prefixo `study_v2_`; nenhuma tabela v1 muda de significado.

| Tabela | Conteúdo |
|---|---|
| `study_topics.engine` | `NULL`/`'v1'` = fluxo atual; `'v2'` = piloto |
| `study_nodes.v2EntityUid`, `.v2CurriculumId`, `.v2Archived` | projeção da unidade na árvore |
| `study_v2_topic_state` | um por tópico: currículo ativo e perfil vigente |
| `study_v2_profiles` | perfis (calibração) append-only |
| `study_v2_curricula` | versões imutáveis: uid, versão, base, status, origem, motivo, conteúdo, sha256, metadados da correção, execução |
| `study_v2_entities` | identidades estáveis (unidade, competência, critério) |
| `study_v2_curriculum_map` | ID local de cada versão → identidade estável, relação e fingerprint |
| `study_v2_reviews`, `study_v2_findings` | revisão por versão e achados com estado |
| `study_v2_artifacts`, `study_v2_current` | artefatos versionados por unidade estável (diagnóstico, aula, workshop, prática) e o ponteiro da versão atual |
| `study_v2_attempts` | tentativas imutáveis |
| `study_v2_events` | eventos append-only do Learning State |
| `study_v2_runs` | execuções v2 (requestKey, inputHash, alvo, status, modelo, hashes de template/schema), sem prompt nem entrada |

## 3. Backlog revisado e gates

| Fase | Entrega | Situação nesta etapa |
|---|---|---|
| **F1** | Contratos e validadores extraídos do laboratório; prompts e contratos externos importados como versões independentes; serialização idêntica à do laboratório; referências estáveis de critério; recortadores; projeção pura do Learning State; testes com motor falso | autorizada |
| **F2** | Migração aditiva, versionamento, identidade, eventos, referências e exportação/importação; testes em banco temporário e banco legado; **sem migrar o banco real** | autorizada |
| **F3** | Geração, revisão automática, achados, correção por proposta nova, diff, aprovação explícita em transação; preservação de notas, cartões e histórico; concorrência, cancelamento, falhas e recuperação | autorizada (dev) |
| **F4** | Diagnóstico (Diagnostic Designer) e aula (Lesson Author) como responsabilidades distintas, sob demanda, com versões e cache; leitura confortável no desktop e em 390 px; tentativa de diagnóstico e sugestão de retomada | autorizada (dev) |
| **F5** | Practice Designer + parser estrito + Learning Assessor + estado por critério; cartões sugeridos | dependências preparadas |
| **F7** | Workshop Designer na primeira fatia; nenhum currículo curto termina sem exercício final | dependências preparadas |
| **F8** | Technical Reviewer e Interactive Tutor | prompts externos no próximo pacote |
| **F9** | Recalibração, migração v1, áudio | depois de uso real |

**Gates de cada fase:** testes existentes e os dois typechecks. Fixtures falsos com schema e semântica, falha, truncamento, cancelamento e reinício, troca de versão, cache e concorrência, rollback de aprovação, exportação/importação, notas e cartões preservados, isolamento de tópico e memória, gabarito escondido. Projeção:
- leitura não demonstra;
- resposta correta demonstra só o critério;
- outro critério pendente impede a competência inteira;
- evidência com apoio não prova autonomia;
- ausência de áudio é não verificável;
- tentativa corrigida mantém o histórico;
- mudança de critério não transfere domínio;
- resposta inválida da IA não publica evento.

**Smoke real curto:**
- o currículo congelado de escopo curto (B) para diagnóstico e uma aula de count/for_each;
- depois, prática e avaliação de uma tentativa real (F5);
- um teste de diagnóstico de idioma com o currículo de mandarim (A), sem inventar áudio.

Sem dezenas de gerações, sem aprovação automática, sem migração do banco real.

## 4. Componentes restantes (F8 e além): contratos, contexto, integração e validação mínima

Nenhum prompt pedagógico novo foi escrito. Os prompts destes componentes serão elaborados externamente, como nas etapas anteriores. Aqui ficam só os contratos de dados, as necessidades de contexto, os pontos de integração e os cenários mínimos de validação. Os contratos são rascunhos para revisão: nada foi implementado nem migrado.

Convenções comuns a todos:

- **Entrada em blocos delimitados**, com proveniência. O que veio do estudante é `declarado`; o que veio de uma tentativa avaliada é `evidencia`; o que o modelo supõe é `hipotese`. Nenhum componente promove hipótese a fato.
- **Saída de IA nunca altera o que é do estudante.** Currículo, notas, cartões e estado só mudam por ação explícita do estudante. Toda saída que propõe mudança é uma `Proposta` com status `pendente | aceita | recusada | expirada`.
- **IDs estáveis:** `curriculoVersaoId`, `unidadeId` (`U01`…), `competenciaId` (`C01`…), `aulaVersaoId`, `praticaVersaoId`, `itemId` (`E-…`, `C-…`).
- **Sem Memória Pessoal global.** Cada chamada recebe só o recorte do Learning State e do currículo necessário à sua responsabilidade.

### 4.1 Learning State

Substituída pela §2.6 (estado por critério). O contrato de eventos implementado está em `server/estudos/v2/estado.ts`.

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

## 5. Prompts e contratos externos

**Recebidos em 2026-11-28 e importados como versões independentes** (preservados byte a byte em `shared/prompts/estudos/v2/`, com hash conferida contra o pacote):

| Prompt · contrato | Responsabilidade | Fase |
|---|---|---|
| `curriculum-revision.v1` · `curriculum-revision.v1.schema.json` | correção do currículo a partir dos achados aceitos (proposta completa + mudanças + mapeamento) | F3 |
| `diagnostic-designer.v1` · `unit-execution.v1.schema.json` | execução de unidade de diagnóstico | F4 |
| `workshop-designer.v1` · `unit-execution.v1.schema.json` | execução de unidade de workshop | F7 |
| `learning-assessor.v1` · `learning-assessor.v1.schema.json` | avaliação por critério de uma tentativa | F5 |

**Ainda necessários (próximos pacotes externos):** Technical Reviewer, Interactive Tutor, recalibração v2 e, se o parser se mostrar frágil, um contrato estruturado para o Practice Designer. Um quiz estruturado só depois de um smoke em idioma e em engenharia. A calibração conversacional é opcional e não bloqueia.

## 6. Implementação (F1–F4, ambiente de desenvolvimento)

Situação em 2026-11-28: as fases F1 a F4 estão implementadas atrás da opção por tópico. O fluxo v1 continua o padrão e não mudou; as outras IAs do rickOS também não. Nada de F5, F7 ou F8 foi executado.

### 6.1 Onde está

| Peça | Arquivo |
|---|---|
| Prompts e contratos externos, byte a byte, com hash conferida | `shared/prompts/estudos/v2/externos.gerado.ts` (gerado por `server/estudos/v2/gerarExternos.ts`) |
| Montagem com as regras do laboratório (serialização, escape de blocos, variável vazia = erro) | `shared/prompts/estudos/v2/base.ts` |
| Chamadas no catálogo de IA (`estudos.v2.arquiteto`, `revisor`, `correcao`, `diagnostico`, `aula`) | `shared/prompts/estudos/v2/*.ts`, `catalogo.ts`, MANIFESTO do guardrail, nomes nos 3 idiomas |
| Contratos e validadores (extraídos do laboratório, que agora reexporta daqui) | `server/estudos/v2/contrato.ts` |
| Compatibilidade de schema com a saída estrita | `server/estudos/v2/schemaEstrito.ts` |
| Validadores das saídas novas (correção, execução de unidade, avaliação, aula) e parte visível | `server/estudos/v2/validadores.ts` |
| Identidade estável, mapeamento confirmado pelo sistema, critérios e diff | `server/estudos/v2/identidade.ts` |
| Learning State (eventos e projeção pura por critério) | `server/estudos/v2/estado.ts` |
| Recortadores de contexto | `server/estudos/v2/recortes.ts` |
| Dados (versões, mapa, revisões, achados, artefatos, ponteiros, tentativas, eventos, execuções) | `server/database/schema.ts` (`study_v2_*`), migração 48 em `db.ts`, `server/estudos/v2/repo.ts` |
| Exportação/importação | `server/estudos/bundle.ts` |
| Executor (cache, dedupe, cerca, ambiente custom) | `server/estudos/v2/executor.ts`, `server/estudos/v2/ambiente.ts` |
| Fluxos (currículo, revisão, achados, correção, edição, diff, aprovação, diagnóstico, aula, tentativa, conclusão, painel, Continuar) | `server/estudos/v2/fluxo.ts`, RPC `estudos:v2*` em `server/estudos/v2/rpc.ts`, SSE `estudos:v2ia` |
| Interface | `src/modules/estudos/v2/` (Formação guiada, piloto), i18n `mp.*` |
| Smoke real em pasta descartável | `server/estudos/v2/smoke.ts` |

### 6.2 Decisões tomadas durante a implementação

1. **Prompts como string TS gerada.** O catálogo também roda no front, onde não há leitura de arquivo. Por isso o texto vai num módulo gerado, e o teste confere o módulo contra as fontes e as fontes contra os `SHA256SUMS`. A montagem de produção é **byte a byte igual** à do laboratório para os três fixtures do arquiteto e para o revisor.
2. **Nenhuma adaptação de schema foi necessária.** Os seis contratos passam na verificação de saída estrita (objetos fechados, `required` completo, só o subconjunto suportado). O validador estrutural ganhou `anyOf` e tipo em lista (usados pelo `curriculum-revision`); para os contratos antigos, o resultado é idêntico.
3. **Ambiente custom em produção.** As chamadas v2 usam as instruções-base neutras (texto idêntico ao do laboratório, conferido em teste), MCP vazio, ferramentas e skills desligadas e busca desabilitada. Tudo vai por argumento; nada global muda. As funções foram movidas do laboratório para `v2/ambiente.ts`, e o laboratório as reexporta.
4. **Perfis por chamada.** Sol medium para arquiteto, revisor, correção e diagnóstico; astra medium para a aula. O arquiteto pode usar astra por tópico (escopo curto). Todos são configuráveis em Configurações → IA.
5. **Diagnostic Designer em sol medium.** Não havia candidato avaliado para ele; segue o perfil das chamadas estruturadas (Practice Designer/Reviewer). É uma decisão experimental.
6. **Contexto curricular de produção.** A primeira linha passou a dizer "versão N, aprovada pelo estudante em …"; no laboratório era "proposta experimental não aprovada". O restante segue a estrutura do mapeamento validado.
7. **Critérios.** A identidade estável é `cr-…`. Cada critério é de uma unidade, da entrega final ou do domínio de uma competência. Uma competência só aparece como **demonstrada** pelo critério de domínio dela, avaliado (por IA ou humano), atendido sem apoio e não contestado. O diagnóstico recebe apenas os critérios da própria unidade, de modo que registrar dificuldade nunca prova a habilidade investigada.
8. **Diagnóstico sem Learning Assessor (F4).** A tentativa é registrada como imutável. A autoavaliação opcional ("consegui", "em parte", "não consegui", "pulei") vira evento **declarado**, que nunca promove domínio. "Não consegui" e "em parte" geram uma sugestão de retomada deduplicada (`study_suggestions`, tipo `v2-retomada`), sem mudar o currículo. A avaliação por critério entra na F5, com o Learning Assessor.
9. **Árvore como projeção.**
   - Aprovar cria ou atualiza fases e unidades em `study_nodes` (`origin='v2'`, `v2EntityUid`).
   - Unidade que saiu da versão fica **arquivada** (`v2Archived`), com nota e cartão preservados.
   - Status todo/doing/done, notas e nós manuais são camada pessoal.
   - A conclusão manual grava evento e muda o status do nó, sem afetar domínio.
10. **Um currículo ativo e uma versão atual por unidade.** São garantidos por chave única (`study_v2_topic_state.topicId`, `study_v2_current(unitUid, kind)`). A primeira geração vira a atual; regenerações esperam escolha.
11. **Edição manual** é edição avançada (JSON) e cria um rascunho derivado. O editor mantém os IDs locais; o sistema infere preservada/alterada pelo conteúdo e registra isso como inferência. A revisão anterior fica marcada como desatualizada; nova revisão só a pedido (ou se `autoReviewEdits` estiver ligado, padrão desligado).
12. **Canal SSE próprio** (`estudos:v2ia`). Os ids de execução v2 são de outra tabela e colidiriam com os do tutor v1 no `estudos:ia`.
13. **Exclusão de tópico limpa as tabelas v2 explicitamente.** O `PRAGMA foreign_keys` do sql.js não sobrevive ao `export()` do `saveDb`, então a cascata não é garantida. Sem a limpeza, uids órfãos impediriam restaurar a cópia de um tópico apagado. O problema da cascata é anterior e vale também para o v1; está registrado como pendência.
14. **Cópia de tópico v1 com bytes idênticos.** Colunas v2 vazias e tabelas v2 sem linhas não entram na exportação (testado).
15. **Execuções na cópia.** Vão como registro mínimo: chamada, modelo, hashes, status e datas. O erro sai sem caminhos locais; prompt e entrada não vão.

### 6.3 Testes, migração e ida e volta

- **Suíte:** `npm test` com 391 testes, todos passando, e os dois typechecks. Arquivos novos:
  - `v2-contratos` (20): prompts byte a byte, placeholders, schemas estritos, montagem = laboratório, identidade, validadores, projeção por critério, recortadores;
  - `v2-dados` (7): migração 48 sobre banco legado v47 com dados v1, aprovação transacional com concorrência e rollback, projeção preservando nota e cartão, achados expirados/aplicados, ponteiro único, idempotência, exportação/importação;
  - `v2-fluxo` (10, motor falso): revisão automática da versão exata, cache, "gerar nova", dedupe, resposta inválida, correção por proposta com diff e revisão própria, edição manual, gabarito escondido antes da tentativa, sugestão deduplicada, conclusão ≠ domínio, cerca de versão alvo, cancelamento, reinício, isolamento de contexto e template externo preservado.
- **Migração em banco temporário (legado v47):** cria as 12 tabelas e as 4 colunas, preserva tópico, nó e nota v1 e chega a `user_version` 48. A cópia do tópico v1 sai sem nenhuma chave v2.
- **Ida e volta:** um tópico v2 com versão aprovada, revisão, achado, artefato, ponteiro, tentativa, evento e execução foi exportado, apagado e restaurado. Contagens iguais e 0 referências penduradas em 7 verificações: run da versão, currículo ativo, ponteiro, revisão do achado, artefato da tentativa, currículo do nó e currículo do mapa. Critérios vigentes íntegros depois da restauração.

### 6.4 Smoke real e fluxo funcional

Rodado com `RICKOS_DATA_DIR=<pasta descartável> npx tsx server/estudos/v2/smoke.ts`. O script recusa o diretório padrão do app. Foram 4 chamadas reais ao Codex, no ambiente custom e sem busca:

| Passo | Chamada · perfil | Resultado |
|---|---|---|
| Currículo congelado B (escopo curto) importado como proposta | — | validado, origem `importado` |
| Revisão da versão exata | revisor · sol/medium | ok, 44,6 s; veredito `aprovavel` com 1 achado menor (A01) |
| Aprovação | — | transação; árvore projetada |
| Diagnóstico U01 | diagnóstico · sol/medium | ok, 51,3 s; 2 tarefas, referências de critério válidas, guia fora do enunciado, pendências declaradas (plan real e execução observada não verificáveis) |
| Aula U02 (count) | aula · astra/medium | ok, 89,8 s; 12,8 mil caracteres, com seções, previsão, verificação e solução comentada |
| Diagnóstico U01 de mandarim (currículo A, aprovado como não revisado) | diagnóstico · sol/medium | ok, 69,1 s; 4 tarefas por modalidade (escuta, leitura, fala, escrita) |

No mandarim, escuta e fala vieram com requisito externo (áudio, interlocutor, gravação) e pendência "não verificável". Nenhum áudio foi inventado, e leitura e escrita seguem por texto.

**Interface verificada** numa instância isolada (servidor na porta 4399 e web na 5399, com os dados do smoke), em desktop 1440 px e celular 390 px, com capturas:
- lista de unidades por fase, "Continuar" com motivo, leitura da aula com versão e aviso de "sem revisão técnica";
- diagnóstico com a parte visível;
- aba Currículo com a versão ativa, o perfil do arquiteto e o histórico.

**Teste de navegador na tentativa:**
- antes, nenhum guia;
- depois de registrar a tentativa da T1 com "em parte", o guia e os apoios da T1 aparecem, a T2 continua fechada e as orientações finais só aparecem com todas as tarefas feitas;
- o "Continuar" passou a "Retomar U01: o diagnóstico registrou dificuldade";
- o currículo continuou intacto.

Dois defeitos de layout, encontrados nas capturas, foram corrigidos:
- as abas encolhiam na coluna flex de altura fixa;
- o painel de Markdown tinha altura mínima de editor.

### 6.5 Incidente: migração 48 aplicada ao banco real (resolvido: mantida)

**Causa.** O `npm run dev:web` do usuário (`tsx watch server/main.ts`, sobre o diretório de dados real) recarregou sozinho quando os arquivos do servidor mudaram (às 04:13 e 04:30 de 2026-11-28). Ao abrir, aplicou o SCHEMA e a migração 48. Nenhum teste nem smoke usou o banco real; foi o hot reload do servidor de desenvolvimento.

**Decisão externa:** manter a v48, condicionada à verificação do estado. Não reverter o schema nem restaurar o snapshot v46.

**Verificação (2026-11-28, só leitura, sobre o backup):**
- **Processos:** só o `dev:web` (concurrently → `tsx watch` → servidor 4318; Vite 5317) usava o banco real; não havia app Electron aberto. O `dev:web` foi parado antes de qualquer edição de servidor.
- **Backup consistente:**
  - cópia do arquivo com o servidor parado, mesmo formato do `backupDbFile`: `backup-pre-f5-incidente-v48-20261128-051620.db` no diretório de dados;
  - SHA-256 igual ao original (`5791ad77…`), registrado em `.sha256` ao lado;
  - restaurado numa pasta separada e aberto pelo próprio app (v48, `integrity_check` ok, mesmas contagens).
- **Estado:**
  - `integrity_check` ok e `user_version` 48;
  - em relação ao snapshot de 27/11 (v46): 12 tabelas `study_v2_*` novas e **vazias**; colunas novas `study_topics.engine` e `study_nodes.v2EntityUid`/`v2CurriculumId`/`v2Archived` (além de `startMode`/`startText`, da migração 47, anterior);
  - nenhuma tabela ou coluna removida;
  - nenhum tópico com `engine` não nulo e nenhum nó com dado v2 (nenhuma conversão).
- **Limite da comparação:** as contagens diferem do snapshot de 27/11 pelo uso normal entre as datas (tarefas, nós, aulas). Não há base para afirmar equivalência byte a byte dos dados.
- **Violações de chave estrangeira** (`foreign_key_check`):
  - 2 em `project_events`, já presentes nos snapshots de 26 e 27/11;
  - 27 órfãos de Estudos v1 que referenciam o tópico 4, apagado depois de 27/11.
  
  Os órfãos vêm da cascata do sql.js (o `PRAGMA foreign_keys` se perde depois do `export()`), problema anterior ao incidente e sem relação com as tabelas v2. Fica como backlog separado: teste de `foreign_keys` depois de export/reload e correção isolada antes de migrar tópicos v1.

**Proteção fail-closed** (`server/database/db.ts`, commit `91f5c82`):
- abrir um banco **existente** cujo schema mudaria (`user_version` menor que o alvo ou objeto novo criado pelo SCHEMA) exige `RICKOS_AUTORIZAR_MIGRACAO="<caminho canônico>:<de>-><para>"`;
- a autorização vale para o arquivo real (symlinks resolvidos) e o intervalo exato;
- sem ela, a abertura falha **antes de gravar**, inclusive num hot reload;
- autorizada, copia `pre-migracao-v<de>-v<para>-<data>.db` antes de gravar;
- banco novo não precisa;
- testes (pasta temporária): recusa sem autorização com o arquivo intacto; recusa com caminho via symlink e com intervalo errado; migração autorizada com cópia e dados preservados; reabrir sem mudança abre; objeto novo do SCHEMA na mesma versão é recusado.

Manter a v48 **não** autoriza migrações futuras.

**Serviço do usuário:** depois da proteção, o servidor real foi reaberto **sem watch**, a partir de um worktree congelado no commit da proteção (mesmas portas 4318/5317). Assim as edições de desenvolvimento não recarregam o processo sobre o banco real. Todo o desenvolvimento e os smokes usam `RICKOS_DATA_DIR` isolado.

### 6.6 Desenho das F5, F7 e F8 (revisão F1–F4 e gates)

**Sem migração nova.** Tudo cabe no schema v48:
- **artefatos** (`study_v2_artifacts.kind`): `pratica` (Markdown integral, imutável), `workshop` e `revisao-tecnica`;
- **eventos** (`study_v2_events`, payload discriminado): `pista`, `solucao-revelada`, `tarefa-indisponivel`, `associacao-criterio`, `avaliacao` (com tarefa, modalidade e artefato), `feedback`, `cartao-sugerido` e `tutor-mensagem`;
- **tentativas** em `study_v2_attempts`;
- **cartões** em `study_flashcards` (`suggested`);
- **sugestões** em `study_suggestions` (`v2-*`).

**Ajustes de F1–F4:**
- **Continuidade:** o diagnóstico já tentado não volta ao "Continuar". A dificuldade aponta a aula de retomada pertinente (aulas posteriores que ensinam as competências da unidade), e uma nova sondagem com item inédito é oferecida depois.
- **Contexto do Diagnostic Designer:** passa a listar as unidades de retomada pertinentes (dado de contexto, sem mudar o prompt).
- **Recurso indisponível:** "pular sem penalidade", sem evidência e sem retomada.
- **Projeção:** agrega por amostra (tarefa + modalidade). Uma evidência não verificável não anula outra válida; o último resultado não vira domínio global. Evidência de material com revisão técnica bloqueada fica **suspensa** enquanto o bloqueio estiver pendente.
- **Condição da tentativa determinada pelo servidor:**
  - `independente` só na primeira tentativa, sem pista e sem solução;
  - pista vira `com-apoio`;
  - solução revelada vira `solucao-visivel`, inclusive depois da primeira tentativa;
  - novas tentativas no mesmo item nunca são independentes.
- **Guia do avaliador:** separado do feedback ao estudante, numa seção identificada e recolhida.

**F5 — prática e avaliação:**
- **Practice Designer V1** gerado da versão exata da aula aberta (`aula_referencia`).
- **Parser versionado** (`pratica-md/1`, hoje `pratica-md/2`; ver §6.7), ciente de blocos de código:
  - seções obrigatórias, `E-…` únicos com bijeção enunciado/gabarito, `C-…` únicos com frente e verso;
  - a pista é separada do enunciado;
  - material inválido não é publicado.
- **Associação exercício ↔ critério:** explícita, confirmada pelo estudante (evento), sem mapeamento por coincidência. Sem associação, a avaliação é só **formativa**: um critério de sucesso do próprio exercício, que nunca promove domínio.
- **Learning Assessor V1:**
  - recebe apenas a tentativa imutável, o enunciado, o gabarito do item, os critérios associados, a resposta e a condição registrados no servidor;
  - um evento `avaliacao` por critério, com a condição do servidor;
  - reavaliação explícita substitui (`supersedes`);
  - erro de avaliação não perde a tentativa nem cria evento.
- **Cartões:** viram sugestões (categoria, leitura e exemplo), deduplicadas pela frente, aprovadas individualmente ou em lote; o SRS é reaproveitado.
- **Gabarito:** nunca está no payload inicial nem no SSE; sai só por ação de revelar (evento).

**F7 — workshop:**
- **Workshop Designer V1** com liberação **sequencial** das tarefas, decidida pelo servidor: a etapa k só é mostrada depois de tentativa, pulo ou desistência da etapa k−1. A previsão vem antes do trecho de plan; nenhum apply é exigido.
- **Verificação determinística:** se a primeira etapa contiver saída de plan, a sequência é marcada como inadequada (limitação registrada) em vez de simular verificação independente.

**F8:**
- **Technical Reviewer V1 (sol):** sob demanda, por versão exata de aula ou prática (com a aula de referência). Achados com evidências conferidas no material indicado viram sugestões pendentes. Status: não revisado, em revisão, aprovável, revisar ou bloqueado. Nenhuma correção automática.
- **Interactive Tutor V1 (astra):** conversa por unidade e versão, com o trecho selecionado.
  - **Leitura livre** recebe a aula.
  - **Modo exercício** recebe só o visível e a tentativa; nunca o guia.
  - **Revelação:** `requerRevelacao` exige uma ação explícita, que registra o evento.
  - **Pistas:** o pedido de pista marca a tentativa como `com-apoio`.
  - **Hipóteses** nunca são avaliação; as sugestões ficam pendentes.

### 6.7 Implementação das F5, F7 e F8

**Commits** (em `main`, sem push):

| Commit | O quê |
|---|---|
| `91f5c82` | guarda fail-closed de migração (§6.5) |
| `7056c6a` | pacote F8 preservado; Technical Reviewer e Interactive Tutor importados como versões independentes |
| `f901492` | documentação do incidente e desenho das F5/F7/F8 |
| `81e261b` | ajustes F1–F4: continuidade para a aula de retomada, evidência por amostra, condição da tentativa decidida pelo servidor |
| `eae347e` | F5 e F7 no servidor: parser estrito, avaliação por critério, cartões sugeridos, workshop sequencial |
| `7166a05` | interface de prática, avaliação, cartões e workshop; modo foco; controles de versão secundários |
| `a694902` | correções do gate F5/F7: a retomada sempre aponta uma aula; `pratica-md/2` preserva negrito; smoke real |
| `4e3e6e3` | F8 no servidor: Technical Reviewer sob demanda; Interactive Tutor por unidade e versão |
| `df66763` | interface do tutor (painel lateral no desktop, folha inferior no celular) e da revisão técnica |
| `5fe0900` | o feedback guarda a saída integral validada do Learning Assessor; smoke real da F8 |
| `5fd8f46` | fechar o tutor não derruba mais a unidade |

**Onde está:**
- `server/estudos/v2/pratica.ts`: parser `pratica-md/2`.
- `fluxoPratica.ts`:
  - prática e material protegido;
  - pista, revelação e indisponível;
  - associação;
  - tentativa e avaliação;
  - workshop e cartões.
- `fluxoF8.ts`: revisão técnica e tutor.
- `validadores.ts`: `validarSaidaRevisaoTecnica` e `sanearSaidaTutor`.
- **Chamadas no catálogo:** `estudos.v2.pratica`, `.avaliacao`, `.workshop` e `.revisaoTecnica` (sol custom medium); `estudos.v2.tutor` (astra custom medium).
- **Prompts:** em `shared/prompts/estudos/v2/`, gerados dos pacotes congelados. Nenhum prompt pedagógico foi alterado.

**Decisões de implementação:**
- **Sem migração.** O schema continua v48. Os novos tipos usam `kind` de artefato, `type` de evento e `kind` de sugestão.
  - A prática aponta a aula pelo `unitUid` (o uid do artefato da aula).
  - A revisão técnica aponta a versão revisada.
- **Proveniência.** Modalidade, condição e validade são do sistema:
  - a condição sai de `condicaoDaTentativa` (eventos de pista e solução e tentativas anteriores no mesmo item);
  - o Assessor recebe essa condição como dado e não a decide.
- **Associação.** Um critério só é associado se pertence à unidade, se foi confirmado pelo estudante e se ainda não há tentativa no item.
  - Sem associação, a avaliação usa o critério formativo `fm-<item>`, que produz só feedback.
- **Gabarito protegido.** `abrirMaterial` nunca devolve solução, guia ou trecho de plan antes da ação que os libera. O mesmo vale para o cache de execução e para o SSE (`estudos:v2ia` leva só ids e status).
  - A revisão técnica de uma prática esconde as evidências que citam o gabarito até a solução ser revelada.
  - O tutor só recebe o gabarito de um item depois da revelação.
- **Estudo livre preservado.** Revelar a solução é sempre possível, com confirmação. A tentativa seguinte conta como `solucao-visivel`, nunca como independente.
- **Workshop.** O servidor libera as etapas uma a uma. O `MARCAS_PLAN` avisa quando a primeira etapa já mostra saída de plan.
- **Revisão técnica bloqueada suspende a evidência** daquela versão na projeção (`suspensas`), sem apagar nada. As correções propostas viram sugestões `v2-correcao-tecnica`, nunca aplicadas.
- **Tutor:**
  - registra a mensagem do estudante antes de chamar a IA;
  - o histórico vai até 12 mensagens, com a contagem das omitidas;
  - hipóteses sem trecho real da conversa são descartadas, e referências inválidas viram `null`, com aviso;
  - as sugestões ficam pendentes;
  - o modo pista registra um evento `pista` com origem `tutor`, o que torna a próxima tentativa `com-apoio`.
- **Adaptações de representação** (não de conteúdo):
  - o validador do laboratório aceita blocos `<camelCase>` (`{{trechoSelecionado}}`);
  - os rótulos de cartão aceitam `**Campo** — valor`.

**Testes:**
- 410 testes passando, entre eles `v2-pratica` (7), `v2-f8` (5), projeção por amostra, continuidade com sugestão legada e a guarda de migração (4).
- Os dois `tsc --noEmit` passam.

**Smoke real** (Codex real, base descartável em `RICKOS_DATA_DIR`, uma execução por caso):

| Caso | Resultado |
|---|---|
| prática Terraform U02 (sol) | ok, 74 s, 4 exercícios e 5 cartões |
| workshop Terraform U05 (sol) | ok, 65 s; plan bloqueado até a previsão |
| aula mandarim U03 (astra) | ok, 71 s |
| prática mandarim U03 (sol) | ok, 56 s; textual, cartões por categoria, variantes aceitas, sem evidência oral |
| Assessor Terraform E-01 (critério associado) | atende, independente, 32 s; a reavaliação substitui a anterior |
| parecer do workshop | avaliado, 29 s |
| mandarim E-02 sem associação | formativo, 16 s; não promove domínio |
| revisão técnica da aula original | aprovável, 16 s |
| revisão técnica da cópia com erro injetado | bloqueado, 26 s; evidência literal da frase errada e da tabela que a contradiz |
| tutor, leitura | ok, 12 s |
| tutor, pista E-02 | ok, 11 s; sem vazar o gabarito; a tentativa passou a `com-apoio` |
| tutor, mandarim | ok, 12 s; sem afirmar nada sobre áudio |

**Isolamento:**
- smokes e capturas usaram cópias descartáveis (portas 4399/5399);
- o banco real não foi aberto por nenhum teste nem smoke;
- o `main` atual abre uma **cópia** do banco real sem mudança de schema (v48, `integrity_check` ok, nenhuma cópia `pre-migracao` criada).

### 6.8 Como usar o fluxo completo

1. **Reiniciar o serviço a partir de `main`.** O serviço real ainda roda do worktree congelado em `91f5c82` (sem watch), que não tem F5–F8. Pare-o e suba o `main`:
   - **produção web:** `npm run build:web && npm start`;
   - **desktop:** `npm run dev`.
   
   Nenhuma migração é necessária. A guarda confere e abre a v48.
2. **Não desenvolver sobre o banco real.** Para mexer no código com recarga, use sempre uma pasta isolada: `RICKOS_DATA_DIR=<pasta descartável> RICKOS_PORT=4399 npm run dev:web`.
   - Se uma mudança futura de schema for intencional, a abertura do banco real falha até haver `RICKOS_AUTORIZAR_MIGRACAO="<caminho canônico do .db>:<de>-><para>"`.
   - Com a autorização, uma cópia `pre-migracao-…` é feita antes de gravar.
3. **Criar o estudo:** em Estudos, **"＋ Novo estudo" → Estudo guiado** (ver §6.10).
4. **Montar o currículo:** gerar → revisar → aplicar correções propostas (opcional) → aprovar.
5. **Estudar pelo "Continuar"**, que mostra o motivo e a próxima ação (abrir aula, praticar, diagnóstico, workshop):
   - Na aula: leitura com "Modo foco". O botão **💬 Tirar dúvida** abre o tutor e aceita um trecho selecionado.
   - **Praticar → Gerar prática.** Antes de responder, marque quais critérios o exercício mede; sem marcar, a avaliação é só formativa.
   - Responder → **Pedir feedback** (Learning Assessor). Pista e solução existem e mudam como a tentativa conta.
   - **Cartões sugeridos:** aprovar um a um ou todos; só os aprovados entram no SRS.
6. **Revisão técnica** (opcional, sob demanda): em "⋯ Versões e regeneração" da aula, ou abaixo da prática. Os achados são sugestões e nada é corrigido sozinho.
7. **Workshop:** previsão primeiro; o trecho de plan é liberado depois. Nenhum apply é pedido.

### 6.9 Limitações e pendências

- **Workshop gerado com 2 etapas.** O plan e o parecer ficaram juntos na etapa 2. A liberação sequencial funciona, mas a granularidade depende do prompt congelado.
- **Tutor só em unidades de aula.** No diagnóstico e no workshop, não há tutor (decisão do MVP).
- **Uma execução por caso no smoke.** Não é benchmark: a variação entre execuções não foi medida.
- **Quiz estruturado:** não implementado. A prática é Markdown com parser estrito.
- **Cascata de exclusão do sql.js:**
  - o `PRAGMA foreign_keys` se perde depois do `export()`;
  - o v2 limpa explicitamente, mas o v1 continua dependendo da cascata;
  - restam 27 órfãos v1 do tópico 4 no banco real (§6.5), um backlog separado.
- **`runId` do v1 pendurados** depois da restauração (`study_ai_runs` fica fora da cópia). É uma proposta para a migração de tópicos v1 (F9, fora do escopo).
- **Edição do currículo** é em JSON (avançada); um editor estruturado fica para depois do uso real.
- **Calibração:** é o formulário de criação (perfil declarado).
- **Áudio:** fora do MVP. Fala e escuta nunca aparecem como demonstradas.
- **Fora desta entrega:**
  - F9 e migração ampla de tópicos antigos;
  - Memória Pessoal global (Estudos não consome nem produz memória pessoal);
  - novos benchmarks.

### 6.10 Decisão: dois modos complementares (2026-11-28)

O fluxo anterior **não** será aposentado. Ele atende um caso de uso próprio: acompanhar estudos feitos por fontes externas (cursos, livros, documentação, vídeos). Por isso o produto passa a ter dois modos, com responsabilidades distintas. Eles não são duas versões concorrentes do motor.

**Estudo guiado** (Learning Engine desta integração):
- currículo gerado e revisado pela IA;
- diagnóstico e calibração;
- masterclasses;
- exercícios, workshops e flashcards;
- tutor;
- avaliação por critérios;
- continuidade pedagógica.

**Estudo livre** (fluxo anterior):
- tópicos e subtópicos manuais;
- anotações;
- fontes e materiais;
- flashcards com SRS;
- quizzes e exercícios sob demanda;
- sugestões nas notas com aprovação;
- progresso manual.

Nenhuma geração por IA é obrigatória no Estudo livre.

**O que mudou:**
- **Criação** (`b626df0`): "＋ Novo estudo" abre a escolha entre os dois modos, com a finalidade de cada um.
  - Sem "v1/v2" nem "piloto" na interface, inclusive em Configurações → IA ("Estudo guiado: …").
  - O cartão da biblioteca mostra "🧭 Estudo guiado".
- **Exclusividade do motor** (`bd48231`):
  - a IA do caderno (`startRun`) recusa tópicos guiados;
  - o "Continuar" da home aplica as heurísticas do caderno só a estudos livres; um estudo guiado aparece com `reason: 'guided'`, e o próximo passo fica dentro do estudo;
  - as opções por tempo ignoram nós de estudos guiados.
- **Compartilhado:** SRS (Revisões, Testar), biblioteca e exportação.

**O que não muda:**
- o schema (v48);
- os prompts pedagógicos validados;
- os tópicos existentes, que continuam livres sem migração;
- a Memória Pessoal, que fica fora das chamadas pedagógicas.

**Limitação:** "Futuros" cria tópicos livres; para um estudo guiado futuro, crie-o e pause.

A §1 (auditoria) e o roadmap da F9 (migração de tópicos v1) passam a ser leitura histórica: migrar tópicos livres para o modo guiado deixa de ser objetivo.


### 6.11 Calibração inicial antes do currículo (C1–C3, 2026-11-28)

**Pacote:** `rickos-initial-calibration-v1` (SHA256SUMS conferido, espelho em `server/estudos/lab/r3/pacote-calibracao/`). O `INTEGRACAO-E-GATES.md` prevalece sobre a proposta (`PROPOSTA-CALIBRACAO-INICIAL.md`). O prompt e o contrato `initial-calibration.v1` foram importados byte a byte. O contrato é estrito sem adaptação.

**Commits:** `64caef3` importação · `a4ca119` C1 · `3f9fba7` C2 · `d9613d1` UI da proposta e smoke.

**C1: fluxo e portão** (código, sem prompt):
- **Nível declarado:** escolha estruturada **opcional** no formulário (`nivelEspecifico`: não conheço / básico ou enferrujado / intermediário / avançado / não informar). Nada é inferido de palavras do texto.
- **Portão sem IA** (`shared/calibracaoInicial.ts`) decide a **recomendação**, não o acesso:
  - nenhum ou básico → ensino direto, **mesmo com experiência adjacente forte**;
  - intermediário ou avançado → oferecer calibrar;
  - "não conheço" com conhecimento descrito → conflito, oferecer calibrar;
  - não informado → informar ou começar de forma conservadora (ausência de informação ≠ não sabe).
- **`recomendar()`**, também para estudos existentes:
  - segue a ordem do currículo (nenhum diagnóstico de fase futura é antecipado);
  - o diagnóstico geral inicial fica opcional e fora do "Continuar" quando a formação começa pelo ensino (nenhum ou básico, ou calibração feita ou pulada);
  - um diagnóstico localizado entra quando é o próximo na ordem, com opção de pular;
  - pular (`unidade-pulada`) não é conclusão, domínio nem falha, e a unidade pulada não volta.
- **Abertura sem IA:** objetivo, ponto de partida, etapas e "Começar · primeira aula".

**C2: Initial Calibration V1** (`server/estudos/v2/calibracao.ts`):
- **Sessão só em eventos** (`calibracao-sessao/-plano/-resposta/-resultado/-confirmada/-descartada`): sem artefato curricular, critério sintético nem migração.
- **Chamadas:** "Calibrar" chama `planejar`. `suficiente` dá 1 chamada; `sondar` dá 1–5 sondas e uma segunda chamada, `interpretar`, só se houver resposta real. Todas puladas ou indisponíveis: proposta do sistema, sem chamada.
- **Cerca:** sessão, perfil-base, plano e snapshot das respostas. Briefing editado deixa a sessão obsoleta.
- **Validação semântica** (`validarSaidaCalibracao`):
  - limites (1–5 sondas, soma ≤ 10 min; avisos acima de 3 sondas ou 5 min);
  - IDs e referências;
  - coerência operação × status;
  - trecho literal na resposta exata;
  - nada de evidência para sonda pulada ou vazia;
  - declaração rebaixada a força fraca;
  - em idioma, amostra oral ou auditiva descartada (sem áudio);
  - nenhuma referência curricular inventada.
- **Guia privado** (`oQueDiscrimina`, `indicadoresInterpretacao`): nunca sai para o cliente, nem depois de responder.
- **Proposta:** o estudante confere e escolhe "Usar" ou "Usar e gerar a formação". Isso grava uma versão do perfil (origem `calibracao`) com:
  - `evidencias` estruturadas (sonda, trecho, natureza, força, limites; nunca domínio);
  - `hipoteses` e `ausencias`;
  - `calibracao` (status, ponto de partida, incertezas, limite).
  
  As declarações ficam intactas.
- **"Gerar a formação" sem calibrar** registra o estado factual (`nao-necessaria` pelo portão ou `pulada`). Falha ou cancelamento nunca impedem gerar.
- **Learning State:** intocado.
- **Testes:** 14 (portão, sessão com motor falso, validações negativas) e 4 de recomendação. Suíte: 445/445.

**C3: teste mínimo real** (base descartável, uma execução por caso, sem comparação). Saídas integrais nos anexos para revisão externa.

| Caso | Resultado |
|---|---|
| Terraform: básico/enferrujado, adjacente forte, objetivo sênior | Portão: **ensino direto** (`nao-necessaria`). Architect V1.1 (274 s): 22 unidades, **sem diagnóstico**, começa em U01 "Configuração, provider, estado e objeto real". Reviewer V1 (83 s): `revisar`, sem exigir diagnóstico inicial. Continuar: **U01 (aula)**. Primeira aula gerada (121 s): acessível, usa Kubernetes como analogia sem presumir domínio, laboratório sem conta de nuvem. |
| Mandarim: exposição a HSK 1, sem domínio por habilidade | Portão: ensino direto, com a calibração acionada manualmente. `planejar` (23 s): **`suficiente`, 0 sondas**. Ponto de partida separado em leitura / escrita e digitação / compreensão oral / produção oral, todos "ausente" (não verificado). Nenhuma alegação oral; versão do HSK como incerteza. Sem sondas, não houve `interpretar`, e as respostas sintéticas preparadas não foram usadas. Architect V1.1 (194 s): **manteve U01 "Sondagem de escuta, fala, leitura e mensagem"** como primeira unidade. Reviewer V1 (84 s): `revisar`, sem achado sobre diagnóstico. Continuar: **U02 (aula de pinyin e tons)**, com aviso de que U01 é opcional. Primeira aula (137 s): acessível, situacional e honesta sobre áudio. |
| Kubernetes operators: intermediário declarado (captura da UI) | Portão: **calibrar**. `planejar` real: `suficiente` (experiência com CRDs como ponte; autoria "sem presumir autonomia"; operação "não informado"). |

**Gatilho C4, encaminhado para revisão externa:** no mandarim, o Architect V1.1 abriu a formação com uma sondagem **geral** das quatro habilidades. Isso contraria a hipótese de trabalho da calibração confirmada ("retomada contextualizada… sem exigir avaliação prévia") e exige áudio e resposta oral. Ela tem roteamento para retomadas, então não é inequivocamente redundante. O C1 já impede que ela bloqueie o começo pelo ensino. No Terraform, o V1.1 com perfil básico não incluiu diagnóstico. O Reviewer V1 não exigiu diagnóstico sem justificativa em nenhum dos casos. Nenhum V1.2 foi escrito.

**Limitações:**
- Nas três chamadas `planejar` reais, o modelo escolheu `suficiente` (é o comportamento pedido). Por isso, o caminho `interpretar` só foi exercitado com motor falso.
- Evidências anteriores de outros estudos (C5) não foram implementadas.

**Esclarecimentos de planejamento** (uso real, depois do C3): a calibração concluiu `suficiente`, mas registrou incertezas que mudam o plano ("construir do zero ou assumir infraestrutura existente?", "a empresa usa AWS?"), e não havia como respondê-las antes do Architect.

O contrato **já permitia** o comportamento certo (`incertezas` com `impactoNoCurriculo` em qualquer status). A correção foi só de integração, sem prompt novo:
- as incertezas viram esclarecimentos opcionais na proposta, no painel do ponto de partida e no "Editar";
- a resposta entra como declaração (`perfil.declarado.esclarecimentos`) e sai das residuais, sem chamada de IA (origem `calibracao` ou `esclarecimento`);
- em branco, a incerteza segue explícita para o Architect;
- editar o briefing preserva as respostas;
- testes: 2 novos.

Limitação: o contrato não separa incerteza de contexto de incerteza de conhecimento, então todas aparecem como esclarecimento opcional. A resposta nunca vira evidência.

