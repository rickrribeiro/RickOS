# Learning Engine (Estudo guiado)

Fonte de verdade da arquitetura, dos contratos e das decisões do **Estudo guiado**. O uso do módulo Estudos como um todo está em [`docs/estudos.md`](../estudos.md). O histórico das avaliações que levaram a estas escolhas está em [`HISTORICO-BENCHMARKS.md`](HISTORICO-BENCHMARKS.md). Persistência, integridade e operação do banco estão em [`docs/banco-integridade-e-operacao.md`](../banco-integridade-e-operacao.md).

## 1. Dois modos complementares

Estudos tem dois modos, escolhidos em "＋ Novo estudo". Não são versões concorrentes do motor; na interface nunca aparecem como v1/v2.

| | Estudo guiado (Learning Engine) | Estudo livre (caderno) |
|---|---|---|
| Para quê | formação gerada e revisada pela IA | acompanhar estudos feitos em fontes externas |
| O que tem | currículo, calibração, diagnóstico, aulas, prática, workshops, tutor, avaliação por critério, continuidade | tópicos manuais, notas, fontes, flashcards com SRS, quizzes sob demanda, sugestões aprovadas uma a uma |
| Marca no banco | `study_topics.engine = 'v2'` | `NULL` ou `'v1'` |

- A IA do caderno recusa tópicos guiados; o "Continuar" da home aplica as heurísticas do caderno só a estudos livres.
- Compartilham SRS (Revisões, Testar), biblioteca e exportação.
- Nenhum tópico é migrado de um modo para o outro.
- "Futuros" cria tópicos livres; para um estudo guiado futuro, crie-o e pause.

## 2. Princípios

1. **Revisão não é aprovação.** Toda proposta gerada por IA recebe uma revisão automática ligada à versão exata. Nada aparece como "aprovado pela IA"; só o estudante aprova, explicitamente.
2. **Nada é gerado antecipadamente.** Geração sob demanda, com ação visível, dedupe e cancelamento. Mudar o estado de aprendizagem não regenera nada sozinho.
3. **Memória Pessoal não entra nas chamadas pedagógicas.** Nenhuma chamada do Estudo guiado recebe nem produz memória pessoal, notas integrais de outras unidades ou contexto de outros projetos. Única exceção, localizada e explícita: no formulário de criação, "Preencher com minha base de conhecimento" sugere valores a partir da Memória Pessoal (política `estudos.briefing`); só o perfil salvo pelo estudante vai às chamadas. Ver [`docs/estudos.md`](../estudos.md).
4. **Notas do estudante nunca mudam automaticamente.** Currículo, notas e cartões nunca mudam em silêncio.
5. **Áudio fora do escopo.** Fala, escuta e pronúncia ficam *não verificáveis*, nunca "erradas" nem "demonstradas". Um curso de idioma nunca aparece como dominado por omissão.
6. **Domínio só com evidência.** Leitura, conclusão manual, autoavaliação, SRS isolado e hipóteses não promovem domínio.
7. **Prompts congelados.** Os prompts e contratos externos são preservados byte a byte (§10). Integração muda dados e código, não o texto do prompt.

## 3. Fonte de verdade e identidade

- **O currículo é a única fonte de verdade pedagógica.** Cada versão tem conteúdo imutável (os bytes validados da resposta ou da edição). Status e ponteiros são metadados.
- **A árvore (`study_nodes`) é projeção.** Aprovar uma versão cria ou atualiza fases e unidades (`origin='v2'`, `v2EntityUid`). Unidade que saiu da versão fica arquivada (`v2Archived`), com nota e cartões preservados. Status, notas e nós manuais são camada pessoal.
- **IDs `U01`/`C01` são locais à versão.** Unidades, competências e critérios têm identidade estável (`uid`). Uma versão nova recebe um mapeamento explícito (`preservada`, `alterada`, `dividida`, `fundida`, `removida`, `nova`) proposto e **confirmado pelo sistema**: `preservada` exige conteúdo equivalente (fingerprint); ID removido nunca é reutilizado; sem mapeamento, identidade nova.
- **Critério** (`cr-…`) = currículo + unidade (ou entrega final, ou competência) + posição + fingerprint do texto. Texto alterado é outro critério: a evidência antiga fica no histórico e não é transferida.
- **Unicidade:** um currículo ativo por tópico; uma versão atual por (unidade estável, tipo de artefato); uma prática atual por versão de aula. A primeira geração válida vira a atual; regenerações esperam seleção explícita.

## 4. Revisão, achados e aprovação

- Achados: `pendente → aceito | recusado`; `aceito → incorporado → aplicado` (só quando a versão nova é aprovada); `expirado` quando a base deixou de ser a proposta corrente.
- Aceitar um achado autoriza um rascunho, não aprova nada. A correção (`curriculum-revision.v1`) recebe só os achados aceitos e devolve currículo completo, mudanças e mapeamento; o sistema valida tudo e mostra o diff. A proposta nova tem revisão própria. Não há ciclo automático revisar → corrigir → revisar.
- Edição manual (JSON, avançada) cria um rascunho derivado; a revisão anterior fica desatualizada e nova revisão só a pedido.
- **Aprovar é uma transação** que compara a versão base esperada. Antes de aprovar, a interface mostra uma confirmação presa à proposta exata (nome, versão, origem, fases, unidades, aulas, workshops, diagnósticos, propostas descartadas, versão substituída); o servidor confere `{uid, versao}` e recusa se divergir. Aprovar descarta as outras propostas abertas.
- A proposta mais nova do planejamento por fases aparece em destaque; as demais ficam agrupadas.
- Falha da revisão não perde o currículo: o estudante pode aprovar explicitamente como **não revisado**.

## 5. Execução: cache, dedupe e cerca

- Três identificadores: `requestKey` (o que se quer), `inputHash` (hash canônico da entrada efetivamente enviada: prompt montado, sistema, schema, motor, modelo, effort, ambiente, versão do contrato) e o id da execução.
- **Cache** por `inputHash` e alvo; "gerar nova versão" ignora o cache. **Dedupe** de chamadas simultâneas.
- **Cerca por alvo:** a execução só materializa se ainda for a mais nova do `requestKey` e se a versão alvo não mudou; senão fica histórica (`descartada`).
- **Materialização atômica** (validação, artefato, ponteiro e estado terminal numa transação). Execuções `running` de um processo anterior viram erro no boot. Nada é truncado em silêncio: recortes vão com metadado explícito.
- Canal SSE próprio `estudos:v2ia`, que leva só ids e status (nunca gabarito).

## 6. Fluxo e chamadas de IA

Todas pelo gateway (`executarChamada`), no catálogo de IA e no manifesto do guardrail. Nenhuma recebe Memória Pessoal.

| Etapa | Chamada | Prompt · contrato | Perfil padrão |
|---|---|---|---|
| Calibração inicial | `estudos.v2.calibracao` | Initial Calibration V1 · `initial-calibration.v1` | sol medium |
| Currículo direto | `estudos.v2.arquitetoV13` | Curriculum Architect V1.3 · `curriculum-architect.v1` | sol medium |
| Planejamento por fases | `estudos.v2.planner`, `estudos.v2.phaseDesigner` | Curriculum Planner V1 · Phase Designer V1 (§9) | sol medium |
| Revisão | `estudos.v2.revisorV11` | Curriculum Reviewer V1.1 · `curriculum-reviewer.v1` | sol medium |
| Correção | `estudos.v2.correcao` | curriculum-revision V1 · `curriculum-revision.v1` | sol medium |
| Diagnóstico | `estudos.v2.diagnostico` | Diagnostic Designer V1 · `unit-execution.v1` | sol medium |
| Aula | `estudos.v2.aulaV11` | Lesson Author V1.1, em `{conteudoMarkdown}` · `json-markdown` | astra medium (perfil próprio) |
| Prática | `estudos.v2.pratica` | Practice Designer V1 (Markdown, parser `pratica-md/2`) | sol medium |
| Avaliação | `estudos.v2.avaliacao` | Learning Assessor V1 · `learning-assessor.v1` | sol medium |
| Workshop | `estudos.v2.workshop` | Workshop Designer V1 · `unit-execution.v1` | sol medium |
| Revisão técnica | `estudos.v2.revisaoTecnica` | Technical Reviewer V1 · `technical-reviewer.v1` | sol medium |
| Tutor | `estudos.v2.tutor` | Interactive Tutor V1 · `interactive-tutor.v1` | astra medium |

- **Uma versão por agente em produção, sem seletor.** As versões Architect V1.1/V1.2, Reviewer V1, Lesson Author V1.0-json e V1 (Markdown) foram aposentadas: execuções, revisões e aulas antigas continuam identificadas pelo `promptId` que as produziu (rótulos preservados na interface); toda nova revisão, inclusive de propostas antigas, usa o Reviewer V1.1 e registra essa versão. A autoria externa usa o Lesson Author V1.1 em Markdown.
- Modelo e effort são configuráveis por chamada em Configurações → IA. A aula V1.1 tem perfil próprio (`study_v2_aula_v11_model`/`_effort`).
- **Alternativa ChatGPT (Sign in with ChatGPT):** a aula V1.1 (`estudos.v2.aulaV11`) aceita a Responses API com o plano do usuário como motor alternativo, nunca padrão, com o mesmo prompt. Ver [`docs/ia-sign-in-with-chatgpt.md`](../ia-sign-in-with-chatgpt.md).

### Ambiente de execução

As chamadas usam o ambiente custom (`server/estudos/v2/ambiente.ts`): instruções-base neutras (`fontes/instrucoes-base/neutra-v1.md`, texto conferido em teste), MCP vazio, ferramentas, plugins e skills desligados, busca desabilitada e sandbox read-only num diretório vazio. Tudo por argumento de execução; nenhuma configuração global do Codex é alterada.

## 7. Learning State

- **Tentativa imutável** (resposta, condição, modalidade, execução observada/simulada/declarada) separada da **avaliação versionada**. Correções e revogações são eventos novos (`supersedesEventId`), append-only, com `idempotencyKey` e proveniência.
- **Condição decidida pelo servidor:** `independente` só na primeira tentativa, sem pista e sem solução; pista → `com-apoio`; solução revelada → `solucao-visivel`; novas tentativas no mesmo item nunca são independentes.
- **Estado por critério:** `nao-avaliado`, `nao-verificavel`, `parcial`, `atende`, `nao-atende`, `requer-retomada`, agregado por amostra (tarefa + modalidade). Uma competência só aparece como demonstrada pelo critério de domínio dela, atendido sem apoio e não contestado.
- **Associação exercício ↔ critério** é explícita e confirmada pelo estudante; sem associação a avaliação é só formativa (`fm-<item>`) e não promove domínio.
- Evidência de material com revisão técnica **bloqueada** fica suspensa enquanto o bloqueio durar.
- **Progresso em quatro medidas separadas:** conclusão manual, estudo (aulas abertas), domínio demonstrado (com o denominador visível) e evidência não verificável.
- **"Continuar"** recomenda com motivo (próximo ensino, diagnóstico pendente, retomada). Pré-requisito não demonstrado é sinalizado, mas não trava a leitura. Diagnóstico já tentado não volta; dificuldade aponta a aula de retomada pertinente. Pular (`unidade-pulada`) não é conclusão, domínio nem falha.

## 8. Calibração, granularidade e continuidade

**Calibração inicial** (`shared/calibracaoInicial.ts`, `server/estudos/v2/calibracao.ts`):
- Nível declarado opcional (não conheço / básico ou enferrujado / intermediário / avançado / não informar). Nada é inferido do texto.
- Portão sem IA recomenda (não obriga): nenhum ou básico → ensino direto, mesmo com experiência adjacente forte; intermediário ou avançado → oferecer calibrar; conflito → oferecer calibrar; não informado → começar de forma conservadora.
- "Calibrar" chama `planejar` (1 chamada; `sondar` gera 1–5 sondas e `interpretar` só com resposta real). Sessão registrada só em eventos. O guia privado nunca sai para o cliente.
- O resultado vira uma versão do perfil (origem `calibracao`) com evidências (nunca domínio), hipóteses, ausências e incertezas. Incertezas com impacto no currículo viram **esclarecimentos opcionais**; a resposta entra como declaração, sem IA.

**Granularidade** (`shared/granularidade.ts`): preferência `focada | equilibrada | extensa` (+ descrição) em `perfil.restricoes.preferencias`, enviada ao Architect, Revisor, correção e calibração (não ao Lesson Author). Sem preferência, o hash de entrada não muda.

**Continuidade** (`server/estudos/v2/recortes.ts`): aula e workshop recebem os pré-requisitos diretos (título, pergunta central, conceitos, limites), com três situações separadas (previsto no currículo, estudo registrado, critérios de evidência) e até 6 aprofundamentos posteriores ("… e mais N" quando houver mais). Aulas anteriores nunca entram inteiras.

**Revisar unidade / Revisar fase** (`server/estudos/v2/revisao.ts`, sem IA): separa leitura, atividade e evidência, lista lacunas e abre o SRS filtrado pelos nós das unidades.

## 9. Planejamento por fases

Estratégia **opcional**, escolhida explicitamente na aba Currículo ("Planejamento detalhado por fases"), para formações extensas. O planejamento direto (Architect) continua o padrão.

| Etapa | Quem | Responsabilidade |
|---|---|---|
| Planner | IA, 1 chamada | objetivo, calibração, competências, inventário de conhecimentos (K), fases com escopo, o que cada fase recebe/entrega/reserva, marcos práticos, entrega final, decisões e lacunas |
| Phase Designer | IA, 1 chamada por fase | unidades da fase (aula, workshop, diagnóstico) na profundidade do Learning Engine, com o que cada uma ensina, retoma, apresenta e aplica |
| Composição | backend, sem IA | IDs definitivos, resolução das referências entre fases, validação e montagem no contrato `curriculum-architect.v1` |
| Revisão | Reviewer V1.1 | revisa o currículo composto inteiro |

**Mapa e contratos de fase**
- O K-id é a moeda entre fases: as fases nunca citam unidades umas das outras. Uma dependência de outra fase é um K recebido, resolvido na composição para a unidade de fase anterior que o ensina.
- O contrato de cada fase (resultado, escopo, limites, recursos, marcos, inventário próprio, K recebidos e incremento de cenário) tem hash; cada fase depende só do mapa, o que permite gerar, repetir e invalidar fases isoladamente.
- Validações: prioridades (essencial, recomendado, opcional) com transitividade aresta a aresta; marcos citados pelos IDs do mapa, com base prevista; entregas (aprofundar exige ensino, aplicar exige aplicação ligada por pré-requisitos); requisito entre fases para K só "apresentado" é recusado.
- O mapa tem versões; edição cria versão nova validada, aprovada explicitamente pelo hash exibido.

**Persistência e invalidação** (`server/database/schemaPlanejamento.ts`, `server/estudos/v2/planejamento/`)
- `study_v2_plans`, `study_v2_plan_parts` (partes imutáveis: mapa, expansão de fase, composição) e `study_v2_plan_decisions`, com gatilhos de imutabilidade. Execuções reutilizam `study_v2_runs` (operações `planejador` e `fase`).
- Situação de cada fase (`impacto.ts`): `regenerar`, `compativel`, `revalidar`, `aguarda-fornecedor` ou `dependencia-quebrada` (decisão humana). Partes antigas ficam arquivadas (`substituida`/`invalidada`), nunca apagadas.
- Só há proposta quando todas as fases estão válidas; não existe currículo incompleto visível.

**Composição** (`compor.ts`, `VERSAO_COMPOSICAO = 3`)
- Gera a proposta comum (`origin = 'planejamento'`) com manifesto: hashes do mapa e das fases, execuções, K → unidade, marcos, emendas, lacunas conhecidas e referências resolvidas.
- **Referências narrativas** (`referencias.ts`): IDs locais (`U05`, faixas `U01–U02`, `U05 da F04`), conhecimentos (`K22`) e marcos (`M05`) no texto das unidades são reescritos de forma determinística a partir do texto original da expansão, preservando o token ("U215 (U05 da F15)", «nome» (K22, ensinado em …), "M05 (marco prático da F05: «…»)"). Trechos entre crases, tokens colados a identificadores, referências ambíguas ou inexistentes ficam intactos (com aviso). Nada vira pré-requisito.

**Emenda versionada de fase** (`emenda.ts`, RPC `estudos:v2PlanoEmendarFase`, sem IA)
- Presa à parte-base exata (uid e sha); idempotente; recusada se a base mudou.
- Só insere workshops em posição declarada e declara vínculos formais com unidades de fases anteriores; não altera unidades existentes, entregas nem o contrato.
- O resultado passa pela mesma validação da fase sem erro novo, vira parte nova (`edicao`, `basedOnUid`), herda as decisões da base e nunca publica sozinho.

**Correção e achados**
- A correção integral (`curriculum-revision.v1`) fica bloqueada para propostas cuja linhagem passa pelo planejamento: perderia a correspondência com mapa, expansões e manifesto. O caminho é regenerar a fase afetada, editar e aprovar o mapa ou emendar a fase, e compor de novo; a edição manual continua disponível.
- Cada achado do Reviewer é associado pelo manifesto à unidade (fase e ID local), aos conhecimentos ou ao mapa global (`achados.ts`).

**Ativação:** as tabelas e a interface dependem do planejamento ativo no banco (variável `RICKOS_PLANEJAMENTO_HIERARQUICO=1` na primeira abertura autorizada, depois marca persistida; exige a integridade referencial). Ver o documento do banco.

## 10. Prompts e contratos (fontes congeladas)

- Fontes em [`shared/prompts/estudos/v2/fontes/`](../../shared/prompts/estudos/v2/fontes/): `prompts/` (14 vigentes), `contratos/` e `instrucoes-base/`, com `SHA256SUMS` e `PROVENIENCIA.json`: para cada versão, situação (vigente ou aposentada), versão, hash da fonte, origem, base e, para as aposentadas e para o material de aprovação (propostas, rascunhos, piloto, diffs), o commit exato e o caminho no Git, a versão substituta e a cópia do laboratório quando houver.
- **Hashes:** o `sha256` da proveniência é o da fonte (template). Cada execução grava em `study_v2_runs.promptSha256` o hash do prompt montado com os dados daquela chamada: identifica a entrada, mas não a reconstitui. A reprodução integral de uma execução antiga não é garantida.
- `shared/prompts/estudos/v2/externos.gerado.ts` é gerado por `npx tsx server/estudos/v2/gerarExternos.ts` (o catálogo também roda no front, onde não há leitura de arquivo). O teste `v2-contratos` confere o gerado contra as fontes, as fontes contra o `SHA256SUMS` e a proveniência.
- Montagem (`shared/prompts/estudos/v2/base.ts`): serialização canônica, escape dos delimitadores de bloco, variável vazia é erro. Formato do template: `server/estudos/v2/templateV1.ts`.
- Todos os contratos passam na verificação de saída estrita do executor sem adaptação (`schemaEstrito.ts`). `study-block.v1` valida só a apresentação da aula rica, não a saída do modelo.
- **Política de versões:** Produção mantém **uma versão vigente por finalidade**; candidatas são desenvolvidas e avaliadas no laboratório; aprovada, a nova versão substitui a anterior em produção (sem seletor novo na interface); a aposentada fica no laboratório só se tiver uso experimental concreto e, de resto, no histórico Git, com os metadados de proveniência preservados em `shared/prompts/estudos/v2/fontes/PROVENIENCIA.json`. Mais de uma versão simultânea em produção só com finalidade funcional ou necessidade de compatibilidade justificada. Passo a passo em `shared/prompts/README.md`.
- O código de produção nunca lê arquivos de `server/estudos/lab/`.

## 11. Prática, workshop, tutor e revisão técnica

- **Prática** gerada da versão exata da aula aberta. Parser estrito versionado (`pratica-md/2`): `E-…` únicos com bijeção enunciado/gabarito, `C-…` únicos, pista separada; material inválido não é publicado.
- **Gabarito protegido:** nunca vai no payload inicial, no cache de execução nem no SSE; só sai por ação de revelar (evento). Revelar é sempre possível, com confirmação, e a tentativa seguinte conta como `solucao-visivel`.
- **Cartões sugeridos** deduplicados pela frente, aprovados um a um ou em lote; só os aprovados entram no SRS.
- **Workshop:** o servidor libera as etapas uma a uma (previsão antes do trecho de plan); nenhum apply é exigido. Uma primeira etapa que já mostra saída de plan é sinalizada.
- **Technical Reviewer:** sob demanda, por versão exata de aula ou prática. Achados com evidência conferida viram sugestões (`v2-correcao-tecnica`), nunca aplicadas. Status: não revisado, em revisão, aprovável, revisar ou bloqueado.
- **Tutor:** por unidade e versão, com o trecho selecionado; em modo exercício recebe só o visível e a tentativa; pedir pista torna a tentativa `com-apoio`; hipóteses nunca são avaliação; histórico de até 12 mensagens, com a contagem das omitidas. Só em unidades de aula.

## 12. Aula rica e autoria externa

**Renderizador** (`renderMarkdown(md, { rico: true })`, `src/modules/estudos/aula/`, `shared/aulaRica.ts`), só nas aulas do Estudo guiado e na prévia da importação:
- código com rótulo, copiar e realce próprio (HCL, TS/JS, Python, shell, YAML, JSON, diff), sem perda de caracteres e sem execução;
- Mermaid local (`mermaid@12.3.0`, sob demanda) com três barreiras: filtro do fonte (só `flowchart`/`graph`, `sequenceDiagram`, `stateDiagram-v2`, `erDiagram`; sem diretivas, HTML, links, `click`, estilos), configuração `securityLevel: 'strict'` sem `htmlLabels`, e sanitização do SVG (`dompurify@3.4.18`). Falha → texto original e aviso;
- `study-block` (`comparison`, `quantity-delta`) validado campo a campo contra `study-block.v1`;
- callouts `[!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]`, `[!EXAMPLE]`; soluções recolhidas;
- orçamento: até 15 diagramas e 12 study-blocks por aula.
- Outras chamadas recebem os study-blocks descritos em texto (`mdParaContexto`); uma aula sem study-block chega byte a byte igual.

**Gerar fora e importar** (`AutoriaExternaV2.tsx`, `server/estudos/v2/autoriaExterna.ts`, sem IA no app):
- Exportar: o mesmo recorte de produção do Lesson Author, no prompt externo congelado em Markdown puro (`aula-completa.v1.1` por padrão, `aula-completa.v1` opcional). Não vão memória pessoal, notas, gabaritos nem outros estudos. O estudante vê o prompt integral antes de copiar.
- Importar: colar ou enviar `.md`, prévia no mesmo renderizador, confirmação explícita, versão nova imutável da unidade (cerca de concorrência). Proveniência: `promptId = 'importacao-externa'`, `runId = NULL`, `inputHash = externo:<sha>` e evento `aula-importada`; nada de modelo ou revisão inventados. Nunca substitui a versão atual sozinha. Importar não demonstra domínio nem conclui a unidade.

## 13. Modelo de dados

Migração aditiva 48 (tabelas `study_v2_*`) e, para o planejamento, os objetos de `schemaPlanejamento.ts` (sem `ALTER`).

| Tabela | Conteúdo |
|---|---|
| `study_topics.engine` | `'v2'` = Estudo guiado |
| `study_nodes.v2EntityUid`, `.v2CurriculumId`, `.v2Archived` | projeção da unidade na árvore |
| `study_v2_topic_state` | currículo ativo e perfil vigente por tópico |
| `study_v2_profiles` | perfis append-only (declarado, calibração, esclarecimento) |
| `study_v2_curricula` | versões imutáveis: uid, versão, base, status, origem, motivo, conteúdo, sha256, metadados da correção ou manifesto da composição |
| `study_v2_entities`, `study_v2_curriculum_map` | identidades estáveis e ID local → identidade, relação e fingerprint |
| `study_v2_reviews`, `study_v2_findings` | revisão por versão e achados com estado |
| `study_v2_artifacts`, `study_v2_current` | artefatos por unidade estável (diagnóstico, aula, prática, workshop, revisão técnica) e ponteiro da versão atual |
| `study_v2_attempts`, `study_v2_events` | tentativas imutáveis e eventos append-only do Learning State |
| `study_v2_runs` | execuções (requestKey, inputHash, alvo, status, modelo, hashes de template e schema), sem prompt nem entrada |
| `study_v2_plans`, `study_v2_plan_parts`, `study_v2_plan_decisions` | planejamento por fases |

Exportação e importação (`server/estudos/bundle.ts`) levam todas as tabelas v2 com referências remapeadas; execuções vão como registro mínimo sanitizado. Referências dentro de JSON usam `uid`.

## 14. Onde está

| Peça | Arquivo |
|---|---|
| Fluxos, RPC e painel | `server/estudos/v2/fluxo.ts`, `fluxoPratica.ts`, `fluxoF8.ts`, `rpc.ts` (`estudos:v2*`) |
| Executor e ambiente | `server/estudos/v2/executor.ts`, `ambiente.ts` |
| Contratos e validadores | `server/estudos/v2/contrato.ts`, `validadores.ts`, `schemaEstrito.ts` |
| Identidade, Learning State, recortes | `identidade.ts`, `estado.ts`, `recortes.ts` |
| Dados | `server/database/schema.ts` (`study_v2_*`), `schemaPlanejamento.ts`, `server/estudos/v2/repo.ts` |
| Calibração, prática, revisão de unidade, autoria externa | `calibracao.ts`, `pratica.ts`, `revisao.ts`, `autoriaExterna.ts` |
| Planejamento por fases | `server/estudos/v2/planejamento/` (`mapa`, `expansao`, `compor`, `referencias`, `emenda`, `impacto`, `achados`, `propostas`, `servico`) |
| Aprovação (resumo e propostas) | `shared/aprovacaoCurriculo.ts` |
| Prompts e catálogo | `shared/prompts/estudos/v2/` |
| Interface | `src/modules/estudos/v2/`, i18n `mp.*` e `estudosV2` |

## 15. Como usar

1. Em Estudos, "＋ Novo estudo" → **Estudo guiado**: objetivo, ponto de partida, nível (opcional), ritmo das aulas.
2. Opcional: **Calibrar** e responder os esclarecimentos.
3. Currículo: planejamento direto (gerar) ou por fases (mapa → aprovar mapa → fases → compor → publicar). Revisão automática; aceitar achados, corrigir ou regenerar fases; **aprovar** conferindo a confirmação.
4. Estudar pelo **Continuar**: aula (modo foco, 💬 tirar dúvida), prática (associar critérios, responder, pedir feedback, aprovar cartões), workshop, revisão técnica sob demanda.
5. Desenvolvimento sempre numa pasta isolada: `RICKOS_DATA_DIR=<pasta descartável> RICKOS_PORT=4399 npm run dev:web`.

## 16. Limitações conhecidas

- Workshop com granularidade de etapas dependente do prompt congelado.
- Tutor só em unidades de aula; quiz estruturado não implementado (a prática é Markdown com parser estrito).
- Edição do currículo em JSON (avançada); não há editor estruturado.
- Áudio fora do escopo: fala e escuta nunca aparecem como demonstradas.
- Calibração: o caminho `interpretar` foi exercitado só com motor falso nas execuções registradas; evidências de outros estudos não são consideradas.
- O contrato de calibração não separa incerteza de contexto de incerteza de conhecimento.
- Currículos compostos não usam a correção integral (ver §9).
- Uma execução por caso nos testes reais: a variação entre execuções não foi medida.
- `runId` do Estudo livre ficam pendurados depois de uma restauração (`study_ai_runs` fora da cópia).

## 17. Pendências do produto

- **Entrevista pedagógica** (Study Interview): proposta, não implementada; depende de prompt e contrato externos (a proposta técnica está no histórico até o commit `191fc2e`, em `docs/studies/PROPOSTA-ENTREVISTA-PEDAGOGICA.md`). O mapeamento `granularidadeSugerida` já existe para quando ela existir.
- **Correção por fase** para currículos compostos (hoje: regenerar fase, editar mapa ou emendar).
- **Revisão transversal por competência** (hoje: por unidade ou fase).
- **Recomendação automática de estratégia** (direto × por fases) pela amplitude do objetivo, sempre como sugestão.
- **Paralelizar as fases** do planejamento (hoje sequenciais).
- **Avaliação de verbosity** da Responses API na autoria de aulas (amostra isolada, sem decisão; o padrão segue Codex).
- Pendências pedagógicas de uma formação específica ficam no próprio tópico (achados e decisões), não nesta documentação.
