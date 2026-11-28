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

## 11. Aprovação da direção: contratos, prompts e infraestrutura (2026-11-29)

A direção hierárquica foi aprovada. Nada abaixo está ativado no produto.

### 11.1 Aula de validação (U20)

- **Geração única:**
  - Lesson Author V1.1 sem alteração (`estudos.v2.aulaV11`), na configuração padrão já testada da chamada: Codex, gpt-6.2-astra, effort medium, ambiente custom v2, contrato `json-markdown`.
  - Sem verbosity, sem Responses API e sem exemplo adicional.
- **Entrada:** recorte de produção (`dadosAula`) sobre um currículo de laboratório com só a fase HCL do piloto, mais o recorte do planejamento: posição no mapa, K ensinados, retomados e apresentados, reservados e recebidos.
  - Sem estado: todos os critérios ficam `nao-avaliado`.
  - Código: `server/estudos/lab/r3/aulaDaFase.ts` e `gerarAulaDaFase.ts`.
- **Resultado:** importada na instância isolada; saídas fora do git.

### 11.2 Contratos propostos (`planejamento-hierarquico/contratos/*.v1.proposta.schema.json`)

Os rascunhos e o piloto ficam preservados.

**Conhecimentos da unidade:** `{ensina, retoma, apresenta, aplica}`.
- Combinações coerentes são permitidas: ensina+aplica, retoma+aplica.
- Bloqueado:
  - ensina+retoma do mesmo K;
  - apresentar o que a unidade ensina, retoma ou aplica.

**Base explícita:** no inventário, `base[]` é obrigatório para K de tratamento `aplicar`.
- A primeira aplicação é válida quando a base já foi prevista, sem exigir ensino isolado da capacidade.
- Aplicar um K de tratamento `aprofundar` exige ensino anterior ou na mesma unidade.
- Workshop e diagnóstico não fazem o primeiro ensino de K essencial.

**K26/K27 do piloto:** convertidos numa cópia (`lab/r3/pilotoNoContratoV1.ts`).
- K26 fica aplicado em U28 e U29, com base K12–K15 e K17; K27 fica aplicado em U29, com base K10–K26.
- O erro e os 3 avisos do piloto desaparecem: 0 erros e 0 dependências não satisfeitas.

**Cobertura:**
- Não é mais declarada (`coberturaDaFase` saiu): é derivada dos vínculos, uma fonte de verdade.
- A validação separa ensino, aplicação, apresentação, retomada, não cobertos e dependências não satisfeitas.
- `naoCobertos[]` só guarda a justificativa. K essencial sem cobertura continua erro, mesmo declarado.
- A cobertura é curricular, não aprendizagem demonstrada.

**Inventário:**
- Ganha `familia`, que torna lacunas visíveis sem exigir uma aula por item.
- Prioridade `essencial | recomendado | opcional`.
- `fases[].entrega` saiu: a responsabilidade vem só de `inventario[].fase`.

**Dependências entre fases:** a unidade declara o K (`requisitosDeOutrasFases`), nunca uma unidade de outra fase.
- A composição resolve o K pelo **contrato de entrega** da fase responsável (`entregas[]`): as unidades que, em conjunto, satisfazem o requisito, mais o que garantem.
- Nunca usa a primeira ou a última por conveniência.
- É ordem curricular, não evidência de domínio.
- Alternativa avaliada e não adotada: referências explícitas a unidades de outra fase. Exigiria expansão sequencial e acoplaria a invalidação.

**Atividades:** `pratica {autonomia: guiada|assistida|independente, evidencia: execucao-real|simulacao|analise|explicacao|producao}` na unidade e nos marcos.
- São dimensões independentes: uma execução real pode ser guiada.
- É planejamento; não substitui a classificação do Learning State.

**Mapa:**
- `marcosDeIntegracao` foi absorvido por `marcosPraticos[].integra`.
- Novo `cenarioCumulativo` (projeto que evolui entre fases, opcional por domínio).
- Novo `recursos` por fase.

### 11.3 Prompts propostos (`planejamento-hierarquico/prompts/`)

**Phase Designer V1:** o prompt do piloto, com diff legível.
- Leitura crítica do inventário, com propostas explícitas de revisão.
- Contra a fragmentação: não há uma aula por função; agrupar quando o problema resolvido é o mesmo.
- Proporção ao objetivo; integrações intermediárias em fases extensas; cenário cumulativo.
- Critérios de domínio pela suficiência da evidência.
- Os quatro vínculos, as entregas e os não cobertos; fases de tamanhos diferentes.
- Sem quotas.

**Curriculum Planner V1:** reaproveita literalmente as seções aprovadas da V1.3:
- regras de trabalho;
- percurso, entrada, prática progressiva e continuidade;
- adaptação ao domínio;
- ecossistema.

Acrescenta inventário de conhecimentos, fases e fronteiras, e formato. O diff contra a V1.3 está em `curriculum-planner.v1.proposta.diff-vs-architect-v1.3`.

Os dois passam no validador de templates do laboratório. Estão aguardando revisão externa antes de qualquer ativação, que exigiria entrada no catálogo e no MANIFESTO.

### 11.4 Infraestrutura (`server/estudos/v2/planejamento/`, sem IA própria e sem banco)

- `mapa.ts`: `validarMapa` (IDs, bases, ciclos de base, recebe e reservas coerentes, base de outra fase declarada em `recebe`, cobertura de competências) e `contratoDaFase` derivado do mapa, com hash.
- `expansao.ts`: validação da fase e cobertura derivada.
- `compor.ts`: composição determinística para `curriculum-architect.v1`, mais manifesto com vínculos, práticas, entregas, requisitos resolvidos, propostas e pendências. Mesma entrada produz a mesma saída. Passa no `validarCurriculo` atual.
- `plano.ts`: orquestra as 8 etapas.
  - Cada etapa vira uma parte imutável.
  - Cache por entrada e versão de prompt.
  - Idempotência, inclusive em chamadas concorrentes.
  - Retomada só do que falhou.
  - Cancelamento.
  - Regeneração seletiva: a parte anterior fica `descartada`, e a composição é invalidada se o conteúdo mudou.
  - Invalidação pelo hash do contrato da fase. O hash inclui os K recebidos, então mudar uma dependência invalida quem depende dela.
  - Progresso por etapas concluídas e vigentes.
- Motor e armazenamento são portas. Em produção, o motor seria o executor do v2 (`iniciarV2`) com Planner, Phase Designer e Reviewer V1.1.
- Testado com fixtures sintéticas: 20 testes, incluindo 12 fases × 20 unidades.

### 11.5 Migração proposta (NÃO aplicada; depende de autorização)

```sql
CREATE TABLE IF NOT EXISTS study_v2_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, topic_id INTEGER NOT NULL,
  strategy TEXT NOT NULL,              -- 'por-fases'
  versions TEXT NOT NULL,              -- JSON {planner, designer, revisor}
  input TEXT NOT NULL,                 -- dados do estudo (mesmos recortes do Architect)
  current TEXT NOT NULL,               -- JSON {mapa, fases{}, composicao, revisao} → uids de partes
  map_approved_sha TEXT, map_approved_at TEXT,
  final_approved_sha TEXT, final_approved_at TEXT, curriculum_id INTEGER,
  canceled INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS study_v2_plan_parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL UNIQUE, plan_uid TEXT NOT NULL,
  kind TEXT NOT NULL,                  -- mapa | fase | composicao | revisao
  phase_id TEXT, input_hash TEXT NOT NULL, contract_sha TEXT,
  content TEXT, content_sha TEXT, status TEXT NOT NULL, problems TEXT NOT NULL DEFAULT '[]',
  error TEXT, origin TEXT NOT NULL, reuses_uid TEXT, run_uid TEXT, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_plan_parts_cache ON study_v2_plan_parts(kind, input_hash, status);
```

- São tabelas novas (`CREATE TABLE IF NOT EXISTS`), sem `ALTER` em tabelas existentes.
- `run_uid` liga a parte a `study_v2_runs`.
- Na aprovação final, o currículo entra como proposta normal em `study_v2_curricula`, com `origin = 'planejamento'` (coluna TEXT) e o manifesto em `revisionMeta`. Os currículos existentes não mudam.

### 11.6 Estratégias de planejamento (futuro, nada implementado na UI)

- **Planejamento direto:** o Architect V1.3 de hoje, preservado, para estudos delimitados.
- **Planejamento detalhado por fases:** para formações amplas ou profundas.
- A escolha é explícita do estudante, ao criar ou ao gerar o currículo. Uma sugestão pela amplitude do objetivo pode existir, mas nunca decide nem é amarrada a uma contagem de unidades.
- Estudos existentes não mudam de estratégia sozinhos. Estudo Livre, Estudo Guiado e importação externa ficam intactos.


## 12. Ativação com ajustes finais, persistência e produto em ambiente isolado (2026-11-29)

A direção foi aprovada (Phase Designer piloto 91, aula U20 88, contratos 94). Tudo abaixo está **ativado só na instância isolada**: no banco real nada muda enquanto a migração real não for autorizada especificamente.

### 12.1 Contratos e prompts finais

Os arquivos finais ficam ao lado das propostas, que estão preservadas. Os diffs vão em arquivos próprios:
- `contratos/curriculum-planner.v1.schema.json` (diff em `curriculum-planner.v1.schema.diff`);
- `contratos/phase-designer.v1.schema.json` (diff em `phase-designer.v1.schema.diff`);
- `prompts/curriculum-planner.v1.md` (diff em `curriculum-planner.v1.diff`);
- `prompts/phase-designer.v1.md` (diff em `phase-designer.v1.diff`).

O que mudou:

**Ensina e aplica na mesma unidade:**
- "Ensino anterior" não exige uma unidade anterior: a aula declara `ensina` e `aplica`, e a especificação segue a ordem.
- A base de um K de tratamento `aplicar` pode ser ensinada na mesma unidade.
- Workshop continua impedido de introduzir um mecanismo essencial.

**Prioridades:** o inventário mantém essencial, recomendado e opcional.
- No currículo (unidades essencial/opcional), recomendado é projetado em opcional. A prioridade original fica no manifesto (`conhecimentos[].prioridade`).
- Transitividade, verificada aresta a aresta (cobre as cadeias):
  - K essencial com base não essencial (`essencial-com-base-dispensavel`);
  - unidade essencial que requer K recomendado ou opcional (`essencial-requer-dispensavel`);
  - entrega de K essencial apoiada em unidade opcional (`entrega-essencial-opcional`);
  - na composição, `validarCurriculo` (essencial → opcional) sobre as arestas já resolvidas entre fases.

**Marcos práticos:**
- `unidades[].marcos[]` cita os IDs do mapa, e a cobertura dos marcos é derivada (`cobertura.marcos`, `manifesto.marcos`).
- Validação:
  - ID inexistente ou de outra fase;
  - conhecimentos integrados ainda não previstos na unidade que realiza o marco (`marco-sem-base`);
  - marco sem realização prevista, que é erro, ou aviso quando uma proposta de revisão do mapa o cita.
- Realização prevista não é evidência de execução. Não há uma unidade por marco.

**Entregas:**
- Aprofundar exige ao menos uma unidade que ensine; aplicar, ao menos uma que aplique.
- A base de um K de tratamento `aplicar` precisa estar ligada às unidades de entrega por pré-requisitos (`entrega-base-sem-dependencia`).
- Um requisito entre fases para K só "apresentado" é recusado na composição.

**Prática:** quando a atividade combina modalidades, registra-se a principal e o enunciado explicita as demais. É planejamento, não evidência.

### 12.2 Persistência (SQL integral, gated)

`server/database/schemaPlanejamento.ts`, aplicado por `openDb` só com `RICKOS_PLANEJAMENTO_HIERARQUICO=1` e **antes** da guarda fail-closed. Num banco existente, isso exige `RICKOS_AUTORIZAR_MIGRACAO="<arquivo real>:48->48"` e produz `pre-migracao-v48-v48-*.db`. São 14 objetos novos, nenhum `ALTER`.

```sql
RICKOS_PLANEJAMENTO_HIERARQUICO=1`. Mesmo assim passam pela guarda
 * fail-closed de migração de `db.ts` (objetos novos num banco EXISTENTE exigem
 * `RICKOS_AUTORIZAR_MIGRACAO` exato e geram a cópia `pre-migracao-*.db` antes de gravar). Sem a flag,
 * nenhum banco muda — inclusive o real, enquanto a migração real não for autorizada.
 *
 * Desenho (docs/studies/PROPOSTA-PLANEJAMENTO-HIERARQUICO.md §12):
 * - um plano por tópico ativo (índice único parcial); planos cancelados/publicados ficam no histórico;
 * - cada resultado concluído (mapa, expansão de fase, composição) é uma PARTE imutável: o conteúdo, os
 *   hashes, a origem, o prompt e os problemas não mudam (gatilho); só o status avança
 *   (vigente → substituida | invalidada; invalida → substituida);
 * - no máximo uma parte vigente por (plano, tipo, fase) (índice único parcial);
 * - execuções em andamento vivem em `study_v2_runs` (cerca, cancelamento e recuperação no boot do
 *   executor do v2); uma parte só nasce na transação que materializa uma execução ainda válida;
 * - nada aqui é currículo: o currículo composto só existe ao ser PUBLICADO como proposta em
 *   `study_v2_curricula` (origin = 'planejamento'), e só é aprovado pelo estudante.
 */
export const DDL_PLANEJAMENTO = `
  CREATE TABLE IF NOT EXISTS study_v2_plans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    topicId INTEGER NOT NULL REFERENCES study_topics(id) ON DELETE CASCADE,
    strategy TEXT NOT NULL DEFAULT 'por-fases' CHECK (strategy IN ('por-fases')),
    status TEXT NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'publicado', 'cancelado', 'arquivado')),
    plannerPromptId TEXT NOT NULL,
    designerPromptId TEXT NOT NULL,
    profileId INTEGER,
    inputSha256 TEXT NOT NULL,
    mapApprovedSha256 TEXT,
    mapApprovedAt TEXT,
    canceledAt TEXT,
    curriculumId INTEGER REFERENCES study_v2_curricula(id) ON DELETE SET NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_study_v2_plans_ativo ON study_v2_plans(topicId) WHERE status = 'ativo';
  CREATE INDEX IF NOT EXISTS idx_study_v2_plans_topic ON study_v2_plans(topicId, id);

  CREATE TABLE IF NOT EXISTS study_v2_plan_parts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    uid TEXT NOT NULL UNIQUE,
    planId INTEGER NOT NULL REFERENCES study_v2_plans(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('mapa', 'fase', 'composicao')),
    phaseId TEXT NOT NULL DEFAULT '',
    seq INTEGER NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('vigente', 'invalida', 'substituida', 'invalidada')),
    origin TEXT NOT NULL CHECK (origin IN ('ia', 'cache', 'edicao', 'composicao')),
    promptId TEXT,
    inputHash TEXT,
    contractSha256 TEXT,
    content TEXT NOT NULL,
    contentSha256 TEXT NOT NULL,
    problems TEXT NOT NULL DEFAULT '[]',
    runId INTEGER REFERENCES study_v2_runs(id) ON DELETE SET NULL,
    reusesUid TEXT,
    basedOnUid TEXT,
    createdAt TEXT NOT NULL,
    UNIQUE (planId, kind, phaseId, seq)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS ux_study_v2_plan_parts_vigente ON study_v2_plan_parts(planId, kind, phaseId) WHERE status = 'vigente';
  CREATE INDEX IF NOT EXISTS idx_study_v2_plan_parts_cache ON study_v2_plan_parts(kind, inputHash);

  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_imutavel BEFORE UPDATE ON study_v2_plan_parts
  WHEN NEW.uid IS NOT OLD.uid OR NEW.planId IS NOT OLD.planId OR NEW.kind IS NOT OLD.kind OR NEW.phaseId IS NOT OLD.phaseId
    OR NEW.seq IS NOT OLD.seq OR NEW.origin IS NOT OLD.origin OR NEW.promptId IS NOT OLD.promptId OR NEW.inputHash IS NOT OLD.inputHash
    OR NEW.contractSha256 IS NOT OLD.contractSha256 OR NEW.content IS NOT OLD.content OR NEW.contentSha256 IS NOT OLD.contentSha256
    OR NEW.problems IS NOT OLD.problems OR NEW.reusesUid IS NOT OLD.reusesUid OR NEW.basedOnUid IS NOT OLD.basedOnUid OR NEW.createdAt IS NOT OLD.createdAt
    OR (NEW.runId IS NOT OLD.runId AND NEW.runId IS NOT NULL)
  BEGIN SELECT RAISE(ABORT, 'parte do plano é imutável'); END;

  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_status BEFORE UPDATE OF status ON study_v2_plan_parts
  WHEN NOT (NEW.status = OLD.status OR (OLD.status = 'vigente' AND NEW.status IN ('substituida', 'invalidada')) OR (OLD.status = 'invalida' AND NEW.status = 'substituida'))
  BEGIN SELECT RAISE(ABORT, 'transição de status inválida para parte do plano'); END;

  -- Integridade referencial INDEPENDENTE do PRAGMA foreign_keys: o db.export() do sql.js (saveDb) reabre a
  -- conexão e o pragma volta a 0, então as FKs declaradas acima não são aplicadas no banco vivo. Estes
  -- gatilhos reproduzem a existência do pai e as ações ON DELETE (no-op quando a FK nativa já agiu).
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plans_fk BEFORE INSERT ON study_v2_plans
  WHEN NOT EXISTS (SELECT 1 FROM study_topics WHERE id = NEW.topicId)
  BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY: tópico inexistente'); END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_fk BEFORE INSERT ON study_v2_plan_parts
  WHEN NOT EXISTS (SELECT 1 FROM study_v2_plans WHERE id = NEW.planId)
  BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY: plano inexistente'); END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plans_cascata AFTER DELETE ON study_topics
  BEGIN DELETE FROM study_v2_plans WHERE topicId = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_cascata AFTER DELETE ON study_v2_plans
  BEGIN DELETE FROM study_v2_plan_parts WHERE planId = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plan_parts_run_nulo AFTER DELETE ON study_v2_runs
  BEGIN UPDATE study_v2_plan_parts SET runId = NULL WHERE runId = OLD.id; END;
  CREATE TRIGGER IF NOT EXISTS trg_study_v2_plans_curriculo_nulo AFTER DELETE ON study_v2_curricula
  BEGIN UPDATE study_v2_plans SET curriculumId = NULL WHERE curriculumId = OLD.id; END;
```

**Garantias:**
- **Chaves e unicidade:**
  - FKs declaradas: topic → CASCADE, curriculum → SET NULL, plan → CASCADE, run → SET NULL;
  - um plano ativo por tópico (índice parcial);
  - uma parte vigente por (plano, tipo, fase) (índice parcial);
  - `UNIQUE (plano, tipo, fase, seq)`.
- **Achado anterior a esta mudança (todo o app):** o `PRAGMA foreign_keys = ON` volta a 0 no primeiro `saveDb()`, porque o `db.export()` do sql.js reabre a conexão. No banco vivo nenhuma FK nem `ON DELETE CASCADE` é aplicada hoje.
  - Não mexi no comportamento global; essa decisão é sua.
  - Para as tabelas do plano, gatilhos reproduzem a existência do pai e as ações ON DELETE.
- **Imutabilidade:** um gatilho impede mudar conteúdo, hashes, origem, prompt, problemas e proveniência de uma parte. Só o status avança: vigente → substituida/invalidada; invalida → substituida.
- **Transações e concorrência:**
  - O sql.js é um único processo dono do banco; o desktop reaproveita o servidor que já está rodando.
  - Uma parte só nasce dentro da transação de materialização do executor do v2.
  - Execuções concorrentes com a mesma entrada compartilham o run (dedupe).
- **Execução antiga:**
  - Uma execução mais nova da mesma `requestKey`, ou uma mudança no mapa aprovado (cerca `alvoValido`), torna a antiga `descartada`, sem parte.
  - Testado: o mapa é editado e reaprovado durante a expansão de FA, e a resposta tardia é descartada.
- **Cancelamento:** o run fica `canceled`, e a resposta tardia é descartada pelo executor. A flag `canceledAt` também invalida a cerca e interrompe a sequência. Retomar é explícito.
- **Reinício:** `recuperarRunsV2` transforma `running` em erro ("servidor reiniciado"). A fase aparece como **falhou**, e retomar repete só ela.
- **Retomada sem repetir chamadas:** fases vigentes com o mesmo contrato não são chamadas. O cache por `inputHash` (versão do prompt + entrada) vale entre planos do mesmo tópico (origin `cache`).
- **Proveniência:** cada parte guarda o prompt (`curriculum-planner.v1` / `phase-designer.v1`), o `inputHash`, o hash do contrato, o run, a parte reaproveitada e a parte-base (edição/regeneração).
- **Plano incompleto:** fora de progresso e rotas de aprendizagem. Não existe currículo até a publicação, e a publicação é uma **proposta** (origin `planejamento`), que precisa de revisão e aprovação final.
- **Testes:** `v2-planejamento-persistencia.test.ts`, com 7 casos em banco descartável:
  - gate e guarda;
  - backup;
  - FKs e gatilhos;
  - unicidade;
  - imutabilidade;
  - reabertura;
  - exportação/restauração e backup avulso.
- **Serviço:** `v2-planejamento-servico.test.ts`, com 7 casos e motor falso:
  - fluxo completo até o Reviewer V1.1;
  - retomada e idempotência;
  - cancelamento sem publicação tardia;
  - cerca;
  - reinício;
  - regeneração e invalidação;
  - cache entre planos.

### 12.3 Invalidação revista (`planejamento/impacto.ts`)

O hash do contrato não é o único sinal. A situação de cada fase:

| Situação | Quando | Efeito |
|---|---|---|
| `regenerar` | sem expansão vigente, ou contrato mudado (inclui os K recebidos) | nova chamada |
| `compativel` | contrato igual e requisitos resolvidos do mesmo jeito | nada |
| `revalidar` | contrato igual, mas o fornecedor mudou as entregas, e elas continuam satisfeitas | só a composição refeita revalida (sem IA) |
| `aguarda-fornecedor` | contrato igual, mas a fase fornecedora precisa ser regenerada | não é regenerada; é revalidada depois do fornecedor |
| `dependencia-quebrada` | o fornecedor deixou de entregar o K | decisão humana: corrigir o fornecedor ou regenerar esta fase |

- A composição fica `refazer` quando o mapa ou qualquer expansão difere do manifesto da última composição.
- Partes antigas ficam arquivadas (`substituida`/`invalidada`), nunca apagadas.
- A composição continua determinística: IDs, resolução e concatenação sem IA.

### 12.4 Revisão e correção

**Auditoria:**
- `corrigir` (`curriculum-revision.v1`) reescreve o currículo inteiro numa chamada. Num currículo composto, isso perderia a correspondência com mapa, inventário, expansões e manifesto.
- Por isso a correção fica **bloqueada** para versões cuja linhagem passa por `origin = 'planejamento'`, com uma mensagem ao estudante: regenerar a fase afetada, ou editar e aprovar o mapa, e compor uma nova proposta; Editar para ajustes pontuais.
- A edição manual continua permitida: cria versão `edicao`, não altera as partes do plano (imutáveis), e a próxima composição gera uma proposta nova.

**Achados** (`planejamento/achados.ts`): cada achado do Reviewer V1.1 é associado pelo manifesto a:
- unidade (ID definitivo → fase e ID local);
- conhecimentos (vínculos da unidade);
- mapa global, quando a categoria é estrutural (calibração, cobertura, dependência, progressão, viabilidade, escolha reservada), não há unidade ou o achado atravessa fases.

Encaminhamentos: regenerar fase, revisar mapa ou editar unidade (fora do manifesto). Não existe agente novo de correção.

**Reviewer:** a proposta do planejamento usa o Reviewer V1.1 (`versaoRevisorPara`), inalterado.

### 12.5 Produto (instância isolada)

- **Escolha explícita** na aba Currículo: "Planejamento direto" (Architect, o padrão) ou "Planejamento detalhado por fases". Só aparece com a flag; estudos existentes não mudam.
- **Painel:**
  - progresso real por etapa e fase;
  - em andamento, com cancelamento;
  - mapa global com versões, edição como nova versão validada e aprovação explícita pelo hash exibido;
  - fases com falha visível, problemas, lacunas, propostas de revisão do mapa, pendências, situação de impacto e regeneração seletiva;
  - composição, publicação como proposta e achados associados.
- **Revisão e aprovação final:** na seção de propostas existente.
- **IA no catálogo:** `estudos.v2.planner` e `estudos.v2.phaseDesigner` (codex, sol, medium, ambiente custom), no MANIFESTO e com i18n nos 3 idiomas. Sem Memória Pessoal.
