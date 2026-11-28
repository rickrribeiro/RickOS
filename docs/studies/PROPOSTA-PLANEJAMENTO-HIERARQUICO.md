# Proposta: planejamento curricular hierárquico (Planner → Phase Designer → composição determinística)

Status: **proposta para aprovação** (2026-11-29). Nada foi ativado:
- nenhum prompt entrou no catálogo ou no gerador de externos;
- não houve geração, migração nem mudança de motor.

Os contratos e o prompt aqui são **rascunhos**.

## 0. Por que

Na mesma entrada, o Architect V1.3 passou de 37 para 43 unidades, mas não decompôs:
- trocou o molde de 5 conceitos por um de 4;
- cada item de conceito passou de 2,3 para 3,5 mecanismos enumerados;
- a densidade por aula subiu de 11,3 para 14.

Ver `PROPOSTA-GRANULARIDADE.md` §10.

A capacidade técnica não é o limite:
- o schema não tem limites;
- o sistema foi testado com 200 unidades;
- o Reviewer recebe o currículo integral.

O limite provável é o comportamento de uma única chamada, que precisa decidir a estratégia **e** especificar dezenas de unidades. Ela tende a comprimir a especificação em vez de expandi-la. A hipótese desta proposta é separar essas duas responsabilidades.

## 1. Arquitetura

| Etapa | Quem | Responsabilidade | Não faz |
|---|---|---|---|
| Planner | IA, 1 chamada | Objetivo, calibração, competências, **inventário de conhecimentos (K-ids)**, fases com escopo, o que cada fase recebe/entrega/reserva, marcos práticos e de integração, entrega final, decisões e lacunas | Especificar unidades |
| Phase Designer | IA, 1 chamada por fase | Unidades da fase (aula, workshop, diagnóstico), na profundidade atual do Learning Engine, com cobertura declarada de cada K da fase | Redecidir a estratégia; ensinar K de outra fase (só propõe revisão do mapa) |
| Composição | Backend, sem IA | IDs definitivos, resolução de referências entre fases, validação, composição no contrato `curriculum-architect.v1` | Chamar IA para concatenar ou renumerar |
| Revisão | Reviewer V1.1, inalterado | Revisa o currículo composto inteiro | — |

**Uso:**
- É uma estratégia **opcional**, escolhida explicitamente, para formações extensas, sobretudo com a preferência "focada". Nunca é obrigatória.
- O Architect V1.3 e os anteriores continuam disponíveis para objetivos pequenos.
- Uma recomendação automática de estratégia pela amplitude do objetivo fica para depois, como sugestão; nunca troca sozinha.

## 2. Contratos (rascunhos)

- `planejamento-hierarquico/contratos/curriculum-planner.rascunho.schema.json`:
  - reaproveita, sem mudança, `titulo`, `objetivoInterpretado`, `calibracao`, `competencias`, `entregaFinal`, `decisoesEmAberto` e `lacunasEVerificacoes` de `curriculum-architect.v1`;
  - acrescenta `inventario[]`: `id` (K), nome, descrição, natureza, competências, fase responsável, tratamento (aprofundar/aplicar/apresentar), prioridade e observação;
  - acrescenta `fases[]`: escopo, `recebe`, `entrega`, `reservadoParaDepois` (com fase e motivo), competências, `marcosPraticos` (com modalidade), limites e `dependeDe`;
  - acrescenta `marcosDeIntegracao[]`.
- `planejamento-hierarquico/contratos/phase-designer.rascunho.schema.json`:
  - `faseId` e `unidades[]`, em que cada unidade é **exatamente** a de `curriculum-architect.v1` (gerada a partir dele) mais `conhecimentos {ensina, retoma, apresenta}` e `requisitosDeOutrasFases` (K-ids);
  - `preRequisitos` aceita só IDs locais da mesma fase;
  - `coberturaDaFase[]`: cada K da fase, com unidades e tratamento; `nao-coberto` exige justificativa;
  - `propostasDeRevisaoDoMapa[]` e `pendencias[]`.

Os dois seguem as regras de saída estrita do motor (todo objeto com `additionalProperties: false` e todas as propriedades obrigatórias), como os contratos atuais. Conferido por script.

**Rascunho do prompt:** `planejamento-hierarquico/prompts/phase-designer.rascunho.md`.
- Mantém as variáveis do Architect e acrescenta `mapa_global` e `contrato_fase`.
- Reaproveita a redação já aprovada da V1.3 (dimensionamento, teste de separação, prática progressiva).
- Acrescenta a única regra contratual nova: **cada item de `conceitos` nomeia um conceito ou mecanismo**, não uma lista.
- O template passa no validador do laboratório (`validarTemplateV1`).
- O prompt do Planner ainda não foi escrito: depende do resultado da prova de conceito.

## 3. Referências entre fases

- O **K-id** é a moeda entre fases. O Planner o define uma vez, e as fases nunca citam unidades umas das outras.
- Dentro de uma fase, as unidades usam IDs locais (U01…) e `preRequisitos` locais.
- Uma dependência de outra fase é um K-id recebido (`requisitosDeOutrasFases`). A composição o resolve para a unidade, de fase anterior, que declarou `ensina` daquele K. Se houver várias, usa a primeira que o aprofunda; as demais ficam no manifesto.
- Assim, cada fase depende só do **mapa**, não do resultado das outras. É o que permite gerar, repetir e invalidar fases isoladamente.
- Custo dessa escolha: o designer não vê os exemplos concretos das fases anteriores. A continuidade de cenário fica a cargo dos marcos do mapa. Se a prova de conceito mostrar perda de continuidade, a alternativa é um modo sequencial que recebe o índice compacto das fases anteriores, ao custo de serializar e acoplar a invalidação.

## 4. Composição e validação (determinísticas)

1. Validar cada resultado de fase contra o schema e o contrato:
   - `faseId` correto;
   - K-ids existentes, com `ensina` só em K da própria fase (exceções devem estar em `propostasDeRevisaoDoMapa`);
   - `preRequisitos` locais anteriores;
   - competências do mapa;
   - `coberturaDaFase` contendo todos os K da fase.
2. Montar a ordem: fases na ordem do mapa e unidades na ordem da fase. Atribuir IDs definitivos (`U001…`) e reescrever os `preRequisitos` locais.
3. Resolver `requisitosDeOutrasFases` para IDs definitivos de fases anteriores. Um K recebido sem unidade que o ensine é erro, e um K que aponta para fase posterior também.
4. Remover os campos extras (`conhecimentos`, `requisitosDeOutrasFases`) e guardá-los no **manifesto de composição** (ver §6).
5. Montar o objeto `curriculum-architect.v1`:
   - competências, calibração, entrega final, decisões e lacunas vêm do Planner;
   - as fases vêm do Planner, com as unidades dos designers.
6. Rodar o validador existente (`validarSaidaArquiteto`): IDs, ciclos, referências e cobertura essencial.
7. Rodar as checagens extras, que bloqueiam ou avisam:
   - K essencial sem unidade (bloqueia);
   - K ensinado em duas fases (aviso);
   - títulos duplicados (aviso);
   - unidade sem K (aviso);
   - propostas de revisão do mapa pendentes (aviso visível ao estudante).
8. A identidade da primeira versão sai de `identidadePrimeiraVersao`, como hoje.

## 5. Persistência, versionamento, cache e retomada

**Execuções:** reutilizam `study_v2_runs` e o executor (`iniciarV2`), com o que ele já tem:
- `requestKey` × `inputHash`, cache, dedupe e cancelamento;
- cerca de alvo e estados terminais;
- operações novas `planejador` e `fase` (a coluna é TEXT, então não há migração).

**Resultados intermediários (mapa e fases):**
- Nenhuma tabela atual serve sem distorção:
  - `study_v2_artifacts` exige currículo e unidade;
  - `study_v2_events` alimenta a projeção de aprendizagem.
- Recomendo **uma tabela nova**, `study_v2_plan_parts`: uid, topicId, planUid, tipo (mapa | fase), faseId, contractSha256, content, contentSha256, runId, status (ok | invalidada | descartada) e createdAt.
- É um `CREATE TABLE IF NOT EXISTS` em `schema.ts`, não um `ALTER`. Ainda assim, **depende da sua autorização**.
- A prova de conceito não precisa dela.

**Versionamento e invalidação:**
- O mapa tem hash. Cada fase tem um **hash de contrato**: o recorte do mapa que ela recebe (contrato da fase, mapa compacto, perfil e preferências).
- Se o mapa mudar, recalculam-se os hashes de contrato:
  - fases com hash igual continuam válidas e vêm do cache, sem nova chamada;
  - fases com hash diferente ficam **invalidadas** e aparecem como tais, nunca reaproveitadas em silêncio.

**Retomada e falha:**
- Cada fase é independente dada o mapa. A que falhar é repetida sozinha, e as bem-sucedidas não são chamadas de novo, porque o cache é por `inputHash`.
- A composição só acontece quando **todas** as fases estão ok e válidas. Antes disso não existe linha em `study_v2_curricula`, ou seja, não existe currículo incompleto visível como proposta.
- O resultado composto é uma proposta comum (`status = proposto`), revisada pelo Reviewer V1.1 e aprovada explicitamente pelo estudante.
- Cancelamento: o atual, por execução. O "cancelar plano" cancela as fases em andamento.

**Custo:** 1 chamada do Planner mais 1 por fase. Com 8 fases são cerca de 9 chamadas sequenciais, de 5 a 8 min cada; paralelizar é possível depois. O Reviewer recebe o currículo composto, cerca de 60 mil tokens de entrada com 100 unidades.

## 6. Compatibilidade

- A saída final é `curriculum-architect.v1`. Revisão, decisão de achados, edição, aprovação, identidade, projeção na árvore, Lesson Author, revisar unidade/fase e exportação funcionam sem mudança.
- `origin` ganha o valor `planejamento` (coluna TEXT, sem migração), com o rótulo de i18n correspondente.
- `revisionMeta` guarda o manifesto de composição: planUid, hash do mapa, runs e hashes de cada fase, o mapa K → unidade e os avisos.
- `versaoRevisorPara` passa a mandar essa origem ao Reviewer V1.1.
- **Risco: correção.** Hoje a correção (`curriculum-revision.v1`) reescreve o currículo inteiro numa chamada, e é exatamente aí que a compressão reaparece. Com 100 unidades, a correção deveria agir por fase: regenerar só as fases afetadas pelos achados aceitos, com o contrato da fase mais os achados. Isso é implementação futura; antes dela, achados em currículos hierárquicos seriam corrigidos por edição ou regeneração de fase.
- A revisão local × global fica para depois, se o Reviewer V1.1 perder profundidade em currículos longos. Não proponho vários revisores sem evidência.

## 7. Experiência de geração (avaliada, não implementada)

**O que a arquitetura acima já permite:**
- mapa global visível antes da expansão;
- aprovação opcional do mapa (o estudante aprova, então as fases são geradas);
- progresso por fase, com estados pendente, em andamento, ok, falhou e invalidada;
- retomada sem repetir execuções bem-sucedidas;
- cancelamento;
- regeneração seletiva de uma fase.

**Depois de revisar ou regenerar uma fase**, a composição revalida as fronteiras:
- os K recebidos pelas fases seguintes continuam ensinados;
- não surgiram ciclos.

Se algo quebrar, a proposta não é composta e o estudante vê qual fase conflita.

## 8. Prova de conceito: fase "Fundamentos da linguagem HCL"

**Recorte:**
- Usa o V1.3 de Terraform (proposta não aprovada) como contexto global, reduzido a um **mapa provisório**: fases com títulos e resultados, competências e um inventário detalhado só para a fase em foco e as fronteiras imediatas.
- A fase FB isola a linguagem: o U03 do V1.3 e as partes de linguagem de U02, U04 e U05. As unidades do V1.3 não são transportadas como especificação.

**Contrato da fase** (17 K, de K10 a K26), como referências de cobertura, não títulos:
- anatomia;
- tipos primitivos, coleções, object/tuple, null e `optional`;
- variáveis, fontes/precedência e validação;
- locals e outputs;
- expressões e condicionais, strings/templates e funções;
- expressões `for`, splat e funções de coleção, `dynamic`;
- projeto de entradas para mudanças futuras.

**Fronteiras explícitas, reservadas a outras fases:**
- grafo e referências, data sources, valores desconhecidos, identidade com count/for_each e lifecycle vão para FC;
- módulos como interface e provedores vão para FD;
- segredos no estado vão para FE;
- preconditions, postconditions, check e `terraform test` vão para FG.

**Marcos e recursos:**
- prática no console desde o início;
- aplicação integradora local ao fim da fase;
- sem AWS.

**Entrada exata:** ficou em `docs/studies/benchmark/hierarquico-poc/`, fora do git porque contém o perfil do estudante.

| Arquivo | SHA-256 |
|---|---|
| `mapa-global-poc.json` | `ac160706a882c52634199682eb275305de2801e5e88bfa84ef654d4ea994a291` |
| `contrato-fase-hcl.json` | `4b5fa97779b8aa1a9c7ee0a8610628b43a467963effb1cc82824a9c956cd5d36` |
| `variaveis-poc.json` | `a020bb1048b1f563d6e6fee507d72fe3bed7d7ee7613e45da6c5c5348d83b2a3` |
| `prompt-montado-poc.md` (30.840 caracteres) | `c15608a31f87a5657ea22c398bd6a9011cee708cef8d80b91e49f40cc4710e38` |
| `phase-designer.rascunho.md` (template) | `a26f4a52a0a0f3935bb343673a26a523559723186fe483cc0174e32df17ca154` |
| `phase-designer.rascunho.schema.json` | `894311cf061f79547ef2b09451c6540d973b49ee9cab982da807d652c179c411` |

- **Montagem:** usa as mesmas regras do laboratório (corpo sem frontmatter, JSON canônico, dados escapados nos 9 blocos). Perfil, objetivo e preferência "focada" são os mesmos da geração V1.3, lidos de uma cópia do banco isolado.
- **Execução proposta, depois da aprovação:**
  - uma chamada pelo laboratório (`npm run estudos:lab`, chamada catalogada `estudos.laboratorio`, banco temporário);
  - Codex gpt-6.2-sol, effort medium, ambiente custom, como o Architect;
  - não exige mudança no produto nem entrada nova no catálogo.
- **Validação do resultado:** por script (schema, K-ids, cobertura, fronteiras) e leitura qualitativa comparada com U03–U05 do V1.3.
- **Critérios de avaliação**, sem número de unidades:
  - conceitos atômicos e forma variável;
  - mecanismos independentes separados;
  - cobertura declarada de todos os K;
  - fronteiras respeitadas;
  - prática progressiva;
  - profundidade potencial de masterclass.

## 9. Decisões pedidas

1. Aprovar ou ajustar os dois contratos-rascunho.
2. Aprovar, ajustar ou substituir por versão externa o rascunho do prompt do Phase Designer. O do Planner vem depois da prova de conceito.
3. Aprovar o mapa provisório e o contrato da fase HCL.
4. Autorizar a única geração da prova de conceito com os parâmetros acima.
5. Só para a implementação completa, se a prova de conceito for bem: a tabela `study_v2_plan_parts` e a origem `planejamento`.

## 10. Piloto do Phase Designer: fase HCL (2026-11-29)

**Preparação:**
- O pacote `rickos-phase-designer-piloto` (prompt `phase-designer.v1-piloto`, derivado do rascunho; os schemas são os rascunhos sem mudança) foi espelhado em `server/estudos/lab/r3/pacote-phase-designer-piloto/` e conferido pelo SHA256SUMS.
- O executor e o validador determinístico ficam em `server/estudos/lab/r3/phaseDesigner.ts` e `pilotoPhaseDesigner.ts`, com teste em `server/estudos/__tests__/lab-phase-designer.test.ts`.

**Execução:** uma só, sem Planner, reparo ou integração ao currículo.
- Configuração: gpt-6.2-sol, effort medium, ambiente custom do v2, schema estrito.
- Tempo e tokens: 334 s, 15 mil tokens de entrada e 16,6 mil de saída.
- Fixture: o mapa provisório e o contrato da fase foram preparados à mão a partir do V1.3, com 18 conhecimentos na fase, 4 recebidos e 9 reservados.
- Os artefatos ficam fora do git, porque a entrada contém o perfil.

**Resultado:** 29 unidades (27 aulas e 2 workshops). A forma é variada (8 combinações) e os conceitos são atômicos: 1,3 item enumerado por conceito, contra 3,5 no V1.3.
- Ganharam aula própria: tipos, null/optional, precedência, validação, locals, outputs, operadores, templates, funções, `for`, splat, funções de coleção e `dynamic`.
- Schema, IDs, referências e fronteiras passaram sem problema.
- **1 erro de contrato:** o conhecimento de aplicação K27 ficou sem vínculo, porque `conhecimentos` não tem a categoria "aplica".

**Fraquezas:**
- 25 unidades têm 1 critério de domínio;
- as oficinas só aparecem no fim da fase;
- faltam funções como `try`/`can`/`coalesce`, porque o inventário de funções era genérico.

**Ajustes sugeridos antes de produção:**
- `conhecimentos.aplica`;
- inventário de funções por família;
- integração intermediária em fases extensas.

Nenhum produto, prompt ativo, currículo ou motor foi alterado.
