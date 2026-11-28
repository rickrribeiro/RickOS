# Proposta: granularidade pedagógica do currículo (aulas focadas com profundidade de masterclass)

Status: **aprovada com ajustes e implementada** (2026-11-29). O estado original da proposta está abaixo; a seção 9 registra o que foi feito e onde.

## 0. Ponto de partida (fatos do código e de um currículo real)

**Currículo de referência:** um currículo de Terraform real, gerado pelo Architect V1.1 (rodada `r3-v11`, sol custom), lido sem alterar. Ele tem:
- 6 fases, 27 unidades e 10 competências;
- ~4 conceitos, 2 objetivos e 2 critérios por aula.

**O número de unidades já é alto.** O que pesa é outra coisa:
1. **Conceitos densos:** cada item de `conceitos` costuma ser um mecanismo inteiro. Por exemplo, U07 junta "estado × API", "identidade × atributos observados", "plano normal × refresh-only" e "aplicação não transacional".
2. **Sem porta de entrada:** começa por um diagnóstico e por HCL. A aula "Por que Terraform existe?", que você aprovou, não tem lugar nele.
3. **Um único workshop integrador**, no fim (U26), mais um opcional. As fases intermediárias não terminam em integração.

Para comparação, as Amostras 1–7 mostram que uma unidade introdutória de ~7 conceitos já rende 15–17 mil caracteres.

**Onde uma preferência entra hoje:**
- **Architect, Reviewer e correção** recebem `restricoes_e_preferencias` = `perfil.restricoes` (`declaradas`, `decisoesReservadas`).
- **O Lesson Author não recebe** essa variável: recebe perfil, objetivo, contexto curricular, especificação da unidade, estado, pedido e fontes. Uma preferência registrada ali influencia o planejamento, **não** a escrita da aula. É exatamente o que queremos, para o Lesson Author não virar gerador de resumos.
- O perfil é JSON em `study_v2_profiles.content`: um campo opcional novo **não exige migração**.
- O schema do currículo já tem tudo o que a granularidade precisa:
  - `tipo` (aula, workshop, diagnóstico);
  - `perguntaCentral`, `conceitos`, `relacoes`, `limitesEscopo`, `preRequisitos`, `competencias` e `criteriosDominio`;
  - `fases[].resultado`.

## 1. Quanto o Architect V1.2 já controla a granularidade

**O que já existe no prompt congelado:**
- "Cada unidade precisa caber em uma aula coerente ou um workshop delimitado. Quando uma unidade mistura várias competências independentes que merecem explicação própria, decomponha."
- O **teste de granularidade**: "uma pergunta central coerente… sem precisar expandir implicitamente várias áreas independentes".
- Na V1.2, a orientação de "distribuir mecanismos independentes quando a carga inicial for alta" e de "não dividir ideias inseparáveis nem inflar por quota".
- O teste de entrada por unidade, o arco de descoberta e o uso de `limitesEscopo` para separar apresentar de aprofundar.

**O que falta:**
- Nenhuma ligação explícita entre uma **preferência declarada de duração ou ritmo** e o **tamanho da unidade**.
- O critério de decomposição é por "competências independentes", não por "mecanismos que merecem explicação própria dentro da mesma competência". U07 passa no teste atual mesmo sendo densa.
- Nada pede um **workshop integrador ao fim de conjuntos coerentes**.
- Nada pede que `limitesEscopo` declare sistematicamente o que foi "já ensinado em Uxx / apresentado aqui / aprofundado em Uyy".

**Conclusão:** a V1.2 **permite** currículos focados, mas não **garante** que a preferência do estudante vire unidades menores. Sem uma chamada de teste, não dá para afirmar quanto o modelo respeitaria uma preferência declarada só em `restricoes_e_preferencias`.

## 2. Representação da preferência sem migração nem mudança de schema

| Opção | O que muda | Migração / schema | Prompt | Observação |
|---|---|---|---|---|
| **A. Texto em `restricoes.declaradas`** | nada no código | não | não | Funciona hoje, mas mistura preferência com restrição e é texto livre. |
| **B. Campo estruturado `perfil.restricoes.preferencias`** (recomendado) | `PerfilV2.restricoes.preferencias?: { granularidade?: 'focada' \| 'equilibrada' \| 'extensa'; descricao?: string }`; seletor "Ritmo das aulas" no Novo estudo e no Editar; pergunta na entrevista pedagógica | **não** (JSON do perfil); schema do currículo intacto | não | Vai na mesma variável `restricoes_e_preferencias`. **Ausente = chave omitida**, então o prompt de estudos antigos fica byte a byte igual. |
| C. Versão derivada do Architect (V1.3) | um parágrafo de granularidade e integração | não | **sim** (derivada; V1.2 preservada) | Só se B mostrar que o modelo ignora a preferência. |

**Valores e texto declarado** (orientações, não quotas):
- `focada`: "Prefiro aulas focadas, de sessões geralmente de 15–30 min, com profundidade de masterclass: uma pergunta central por aula, um mecanismo de cada vez."
- `equilibrada`: "sessões geralmente de 30–60 min".
- `extensa`: "masterclasses de imersão; aceito aulas longas".

**Padrão:** nada é enviado. **Sua preferência inicial:** `focada`.

**Onde coletar:**
- **Formulário do estudo guiado:** seletor com as três opções e "não informar".
- **Entrevista pedagógica** (`docs/studies/PROPOSTA-ENTREVISTA-PEDAGOGICA.md`): uma pergunta opcional sobre ritmo e duração de sessão, gravada como declaração. A entrevista já prevê registrar preferências como declaradas, não como hipóteses.

**O Lesson Author continua sem ver a preferência.** A aula fica menor porque a **especificação** é menor, não porque alguém pediu para resumir.

## 3. Efeitos de maior granularidade

| Parte | Efeito | Precisa mudar? |
|---|---|---|
| **Competências** | Mesmas competências, ensinadas por mais aulas. A cobertura passa a ser verificável por unidade. | Não. Recomendação para o Architect (ou V1.3): manter 1–3 critérios por aula, não multiplicar critérios por unidade. |
| **Critérios e Learning State** | Mais critérios estáveis (entidades), cada um mais específico. A projeção por critério aponta lacunas com mais precisão. "Continuar" tem mais passos e cada um é mais curto. | Não. A identidade por critério e a projeção já operam por unidade e critério. |
| **Workshops** | Mais necessários: com aulas focadas, a integração precisa de lugar próprio. | Não no schema (`tipo: workshop` + `preRequisitos`). Sim na especificação do Architect (pedir workshop ao fim de cada fase): campo existente, orientação nova. |
| **Flashcards** | Mais práticas, logo mais cartões sugeridos. Cada aula traz menos conceitos, então menos cartões por prática. O Practice Designer já recebe `cartoes_existentes` (dedupe) e cada cartão é aprovado por você. | Não. Observar o volume do SRS; se crescer demais, ajustar a aprovação em lote, não o prompt. |
| **Avaliação (Assessor)** | Por tentativa e critério: tarefas menores, feedback mais direcionado. | Não. |
| **Tutor** | Por unidade e versão: aula menor dá contexto mais preciso e respostas mais ancoradas. A retomada (`unidadesDeRetomada`, por competência compartilhada) terá mais candidatas, mais próximas. | Não. |
| **Lesson Author** | Especificação menor gera aula focada; as instruções de profundidade, abertura e camadas continuam valendo. | Não. |
| **Revisor do currículo** | Recebe a mesma variável com a preferência, então pode apontar unidades densas demais ou fragmentadas. | Não. |
| **Identidade ao reorganizar** | Dividir ou fundir unidades de um currículo **já aprovado** usa as relações `dividida`/`fundida` (evidências preservadas). | Não. Fora desta proposta: currículos existentes não serão alterados. |

## 4. Evitar redundância entre unidades próximas
1. **No currículo (dado, não prompt):** `limitesEscopo` com três marcadores explícitos: "já ensinado em Uxx (só retomar em 1–2 parágrafos)", "apresentado aqui", "aprofundado em Uyy". A V1.2 já pede algo parecido, e a V1.3 tornaria isso obrigatório.
2. **No contexto da aula (código, sem prompt):** hoje o `contexto_curricular` lista só os **títulos** das anteriores. Proposta: incluir, para os **pré-requisitos diretos**, a pergunta central e os conceitos já especificados.
   - Assim o Lesson Author sabe o que **não** reexplicar.
   - Muda o hash de entrada só das gerações novas; as aulas existentes não mudam.
3. **Na prática:** `cartoes_existentes` já evita cartões repetidos. Opcional: passar também os títulos das práticas anteriores da mesma fase.
4. **No Revisor:** a preferência e os `limitesEscopo` permitem apontar sobreposição. O prompt atual já procura redundância e lacunas na cobertura.

## 5. Continuidade e integração
- **Encadeamento por pergunta:** a `perguntaCentral` de cada aula nasce da limitação da anterior (usando `relacoes` e `exemplo` com o mesmo cenário evoluindo, por exemplo o mesmo SaaS das amostras).
- **Abertura com ponte:** o Lesson Author V1.1 já pede usar a continuidade real e não reiniciar o curso.
- **Resultado de fase:** cada fase declara `resultado` e termina num **workshop integrador** que usa só o que foi ensinado.
- **Mapa visível:** a lista de unidades por fase já existe na interface. Com fases menores e workshops, o estudante vê o "porquê" do agrupamento.

## 6. Revisar uma unidade ou um conjunto
| Necessidade | Hoje | Proposta (sem IA nova) |
|---|---|---|
| Revisar **uma unidade** | Abrir a aula (versão atual ou outra), Tutor da unidade, nova prática, critérios da unidade | Botão "Revisar esta unidade" que abre a aula, os cartões **dela** e os critérios pendentes. |
| Revisar **um conjunto** | — | "Revisar fase": aulas da fase, critérios por situação (atende, parcial, pendente), sessão de SRS **filtrada pelos cartões das unidades da fase**, e atalho para o workshop. Usa dados existentes (eventos `cartao-sugerido` ligam cartão, artefato e unidade). |
| Revisão guiada por IA de um conjunto | — | Futuro, como chamada nova do catálogo (perguntar sobre Memória Pessoal antes). Não faz parte desta etapa. |

## 7. Exemplo: reorganização do currículo de Terraform (ilustrativo)

Base: o currículo V1.1 de 27 unidades. As durações são orientações; não há quotas.

**Nova fase de entrada (F00) — Por que Terraform existe**
- E01 · Aula: "Por que Terraform existe?". É a sua aula de referência, um panorama que não exige os mecanismos.
- E02 · Aula: "Primeira configuração do zero: do bloco ao recurso criado em ambiente isolado".

O diagnóstico (U01) fica **opcional, depois** da entrada, coerente com a calibração inicial.

**Divisões (um mecanismo por aula):**

| Antes | Depois (aulas focadas) | Por quê |
|---|---|---|
| U03 Recursos, fontes de dados e contrato do provider (4 conceitos) | U03a "Core × provider: quem conversa com a API" (Core/plugins/API; esquema, argumentos, atributos calculados) · U03b "O ciclo de uma mudança: init, validate, plan e apply" (origem e restrições do provider; fluxo) | Dois mecanismos com exemplos próprios: arquitetura de plugins e ciclo de execução. |
| U05 Grafo, ordenação e valores desconhecidos | U05a "Dependências e ordem" (arestas implícitas, `depends_on`, ordem topológica) · U05b "O que o plano ainda não sabe" (desconhecido × null; data sources no plano ou no apply) | Ordem e desconhecidos são raciocínios diferentes, cada um com sua prática. |
| U07 Estado, observações e falha parcial | U07a "Três verdades: configuração, estado e realidade" (snapshot, identidade, atributos observados, refresh-only) · U07b "Quando o apply falha no meio" (aplicação não transacional, convergência) | A falha parcial exige o modelo mental de estado já sólido. |
| U08 Módulos como interfaces (5 conceitos) | U08a "Módulo como interface" (raiz × filho, entradas e saídas, encapsulamento × abstração excessiva) · U08b "Garantias e providers no contrato" (validação, pré/pós-condições, checks; configuração e aliases de provider) | Desenho da interface × garantias verificáveis. |
| U11 Backend, locking e versões | U11a "Estado compartilhado: backend remoto e locking" · U11b "Proteger o estado: versionamento, backup, bootstrap e acesso" | Coordenação de escritores × proteção e recuperabilidade. |

**Mantidas inteiras (não fragmentar):**
- U16 "Recuperação de estado e reconciliação pós-incidente": linhagem, congelamento de evidência, objetivo de recuperação e inventário formam **uma decisão só**. Dividir obrigaria a ensinar metade de um procedimento.
- U02 (HCL: entradas, tipos, expressões, saídas) e U04 (endereços e chaves estáveis): já são focadas.

**Workshops integradores ao fim de cada fase:**

| Fase | Workshop | Usa |
|---|---|---|
| F01 | W1 "Prever e explicar um plano antes de aplicar" | E02, U02–U06 |
| F02 | W2 "Um módulo consumido por outro time, com testes e evolução segura" | U07a–U10 |
| F03 | W3 "Adotar, refatorar e mover sem recriar nada" | U11a–U15 |
| F04 | W4 "Esteira com política, exceção auditada e dado sensível protegido" | U17–U21 |
| F05 | U26 (mantido) | ensaio integrado final |
| F06 | U27 (opcional) | sandbox |

**Contas:**
- **Antes:** 27 unidades (24 aulas, 1 diagnóstico, 2 workshops).
- **Depois:** ~38 unidades (≈31 aulas, 1 diagnóstico opcional, 6 workshops).
- Mesmas 10 competências; critérios por aula continuam 1–3.

O tamanho de cada aula não é fixado. A expectativa, pelas amostras, é que aulas de 2–3 conceitos fiquem na faixa de sessões de 15–30 min, com espaço para diagrama, analogia e exploração.

**Antes e depois de uma especificação (U07a):**
- `perguntaCentral`: "Se eu mudo o código, o Terraform sabe o que existe de verdade?"
- `conceitos`: configuração desejada × snapshot de estado × API · identidade registrada × atributos observados · plano normal × refresh-only.
- `limitesEscopo`:
  - **Já ensinado:** endereços (U04).
  - **Apresentado aqui:** refresh-only.
  - **Aprofundado depois:** falha parcial (U07b), edição e restauração de estado (U15, U16).
- `exemplo`: o mesmo SaaS das aulas anteriores; alguém muda um atributo no console.

## 8. Recomendação e próximos passos (após aprovação)
1. **Implementar B** (campo `preferencias.granularidade` + seletor + pergunta na entrevista). Sem migração, sem schema e sem prompt; o hash de estudos sem a preferência fica igual.
2. **Implementar o item 4.2** (contexto com conceitos dos pré-requisitos diretos) e a **"Revisar fase"** (item 6), sem IA.
3. **Uma única geração** do Architect V1.2 com `focada`, para um estudo novo de Terraform, com revisão e aprovação normais. Comparar com o currículo acima: unidades densas, workshops por fase, entrada acessível.
4. **Se o modelo ignorar a preferência**, partir para uma **versão derivada V1.3** com um parágrafo sobre:
   - ligar granularidade declarada a recorte;
   - um mecanismo que merece exemplo próprio = aula própria, sem fragmentar o inseparável;
   - workshop integrador ao fim de cada conjunto coerente;
   - `limitesEscopo` com "já ensinado / apresentado aqui / aprofundado em".

   A V1.2 fica preservada e o schema não muda.

**Riscos:**
- **Inflar o número de unidades:** o Revisor vigia; não há quotas.
- **Volume de cartões no SRS:** a aprovação continua manual.
- **Mais passos em "Continuar":** cada passo é mais curto.
- **Fragmentação artificial:** o teste de granularidade e a regra "inseparável junto" valem.

## 9. Implementação (após a aprovação)

**Preferência** (`shared/granularidade.ts`):
- Mora em `perfil.restricoes.preferencias = { granularidade?: focada|equilibrada|extensa, descricao? }`, no JSON do perfil versionado. Sem migração.
- Formulário de criação/edição do Estudo guiado: seletor "Ritmo das aulas" e complemento livre.
- `restricoesParaIA` monta o que vai em `restricoes_e_preferencias`: só o Architect, o Revisor, a correção e a calibração recebem. O Lesson Author não recebe.
- Sem preferência, o objeto é idêntico ao de antes, e o hash de entrada não muda (teste).
- A orientação de `focada` é a declaração aprovada: índice de livro técnico, 15–30 min como orientação, sem número ideal de unidades.

**Entrevista pedagógica:**
- O contrato `study-interview.v1` ainda **não existe** no código: é só proposto. O contrato da calibração não tem campo de preferência e não foi alterado.
- `granularidadeSugerida(preferencias)` faz o mapeamento determinístico para quando a entrevista existir. Ela só sugere e devolve `null` quando a resposta é ambígua. O estudante confirma no formulário.
- Nenhum prompt ou schema de entrevista foi mudado.

**Continuidade** (`server/estudos/v2/recortes.ts`, `continuidadeDosPreRequisitos`):
- Para a aula e para o workshop, o contexto curricular ganha os pré-requisitos **diretos**: id/título, pergunta central, conceitos e limites de escopo.
- Cada pré-requisito vem com três situações separadas:
  - "Previsto no currículo (especificação, não prova de ensino)";
  - estudo registrado (concluída, aberta, sem registro);
  - ponteiro para os critérios que são a evidência de domínio.
- Também lista os aprofundamentos previstos depois (unidades posteriores com competências em comum, até 6).
- Referências inexistentes ou não anteriores são marcadas como inválidas. Aulas anteriores nunca entram inteiras.

**Revisar unidade / Revisar fase** (`RevisaoV2.tsx`, `server/estudos/v2/revisao.ts`):
- Sem IA.
- Separa leitura, atividade e evidência (critérios). Lista as lacunas (parcial, não atende, requer retomada) e os workshops integradores relacionados.
- "Revisar N cartões" abre o SRS filtrado pelos nós das unidades (`QueueFilters.nodeIds`): não cria estado, não duplica cartão, não reinicia o histórico.
- Vale a versão ativa do currículo. A revisão transversal por competência fica para depois.

**Não mudou:**
- prompts congelados (Architect V1.2, Lesson Author V1.1) e schemas;
- currículos existentes;
- motores, a investigação de verbosity e a segurança.

**Testes:** `server/estudos/__tests__/v2-granularidade.test.ts` (6 testes).

**Geração real:** ver o retorno da formação focada de Terraform (fora do git, em `docs/studies/benchmark/`).

## 10. Architect V1.3 e Reviewer V1.1 (2026-11-29)

**Versões derivadas** (redação aprovada inserida literalmente; os diffs só acrescentam texto, e a única linha trocada é a `version` do frontmatter, que não vai ao modelo):

| Versão | Arquivo | SHA-256 | Base (SHA-256) |
|---|---|---|---|
| Architect V1.3 | `server/estudos/lab/r3/derivados/curriculum-architect-v1.3/curriculum-architect.v1.3.md` | `2069635609c979a6dea9a8487e49638d684a145805613e93cca77870a55f780a` | V1.2 `d86fa7d6…` |
| Reviewer V1.1 | `server/estudos/lab/r3/derivados/curriculum-reviewer-v1.1/curriculum-reviewer.v1.1.md` | `7fcc1fdda4d0fd8509fc0096cbaa76d4ba367c1e98df56445b34a3356455ac74` | V1 `442348d1…` |

**Onde as seções foram inseridas:**
- Architect:
  - Entrada, Prática progressiva e Continuidade, ao fim de "Percurso como experiência de ensino";
  - Ecossistema, ao fim de "Adaptação ao domínio";
  - Dimensionamento e Teste de separação, ao fim de "Como especificar cada unidade".
- Reviewer: "Viabilidade pedagógica e granularidade", ao fim de "Método de revisão".

**O que não mudou:** variáveis, blocos, schemas (`curriculum-architect.v1`, `curriculum-reviewer.v1`) e versões anteriores.

**Uso:**
- Catálogo: `estudos.v2.arquitetoV13` e `estudos.v2.revisorV11`, com motor, modelo e effort do Architect/Reviewer.
- Padrão: continua V1.1 / Reviewer V1.
- A V1.3 é escolhida no seletor do currículo. O Reviewer V1.1 acompanha a linhagem de propostas da V1.3; uma escolha explícita (`v2Revisar(id, forcar, '1.0' | '1.1')`) prevalece.

**Capacidade para formações extensas** (auditoria com dados sintéticos e motor falso, sem IA):
- O schema não tem `maxItems`/`maxLength`. O validador aceitou 40, 100 e 200 unidades sem descartar nada.
- Com 120 unidades, a proposta foi materializada, revisada e aprovada, e a exportação levou o conteúdo inteiro.
- O Reviewer e a correção recebem o currículo integral, byte a byte.
- O Lesson Author continua seletivo: a lista de aprofundamentos posteriores tem limite de 6, e o restante agora é declarado ("… e mais N"), não omitido em silêncio. A aula 198 de 200 recebe menos de 40 mil caracteres de contexto.
- Interface: 200 unidades abrem em cerca de 0,3 s, no desktop e a 390 px. Um seletor longo alargava o celular e foi corrigido.
- Execução real: o executor aceita saída de até 64 MB; a V1.3 gerou 23 mil tokens para 43 unidades. Não houve truncamento.

**Geração real** (uma só, mesmo perfil, objetivo, modelo, effort e ambiente da V1.2):
- A entrada foi conferida: remontada com a V1.2, reproduz a `inputHash` anterior.
- Resultado: 43 unidades (38 aulas e 5 workshops), não aprovado.
- Revisão pelo Reviewer V1.1: "revisar", com 6 achados importantes.
- Melhorou a decomposição da aplicação AWS, da entrega/governança e da operação. Também melhorou a cobertura: precondition/postcondition/check, Route 53, OPA, HCP Terraform e OpenTofu.
- Não resolveu a forma uniforme: todas as aulas têm 4 conceitos.
- A densidade migrou para dentro dos itens de conceito: 3,5 itens enumerados por conceito, contra 2,3 na V1.2.
- HCL (U03), backend (U14) e refatoração/transferência (U16) continuam agrupados. Funções, expressões `for` e `dynamic` seguem ausentes.
- A comparação completa está fora do git, em `docs/studies/benchmark/granularidade-v13/`.

**Pendências:**
- A entrevista pedagógica continua não implementada. O mapeamento da preferência é só a parte determinística.
- A investigação de verbosity não foi tocada.

**Implantação:**
- Os commits são locais, sem push.
- A instância local em 4318 roda `dev:web` (`tsx watch`) e reinicia sozinha quando `server/` muda. Por isso já executa o código local atual, inclusive a correção de segurança `449aeec`; nenhuma migração nova foi introduzida.
- O `TimeTracker.app` só recebe as mudanças com `npm run build`.
- A VPS não foi tocada.
