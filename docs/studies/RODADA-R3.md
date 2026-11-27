# Rodada R3: Curriculum Engine (Curriculum Architect e Curriculum Reviewer V1)

Versão experimental. Não é migração, não altera a produção e não é aprovação humana. Os prompts V1 de aula e prática, os manifestos e as rodadas R1 e R2 continuam congelados.

**Objetivo.** O currículo anterior confundiu senioridade adjacente com autonomia específica e não demonstrou cobertura suficiente para o destino profissional. A R3 testa dois componentes:

- o **Curriculum Architect**, que gera um mapa de competências independente da organização em aulas, depois fases e unidades ensináveis, com dependências explícitas, prática e evidência de domínio;
- o **Curriculum Reviewer**, que deriva a própria visão do domínio e audita a proposta. Não é um segundo autor nem um juiz que sempre precisa achar problemas.

Nenhuma sugestão é aplicada automaticamente. O Learning Profile é uma **entrada estruturada** do laboratório (o fixture), não um agente novo. Não entra memória pessoal global nem dado de outro módulo.

## 1. Pacote externo recebido

Pacote `rickos-R3-curriculum-engine.zip`, recebido em 2026-11-28. Os 13 arquivos batem com o `SHA256SUMS` do próprio pacote. Ele está espelhado **byte a byte** em `server/estudos/lab/r3/pacote/`, junto com o `SHA256SUMS` original.

- `npm run estudos:lab -- r3 importar-pacote --origem <pasta>` recusa a importação se a origem não conferir ou se o espelho já existir com outro conteúdo.
- `r3 conferir` refaz a conferência.
- Todo uso de um arquivo (`lerDoPacote`) confere a hash antes.

| Arquivo | SHA-256 | Papel |
|---|---|---|
| `prompts/curriculum-architect.v1.md` | `f4e071de555d…` | template externo imutável (`estudos.curriculum-architect` 1.0.0) |
| `prompts/curriculum-reviewer.v1.md` | `442348d1de63…` | template externo imutável (`estudos.curriculum-reviewer` 1.0.0) |
| `contratos/curriculum-architect.v1.schema.json` | `f138057600a4…` | contrato experimental da geração |
| `contratos/curriculum-reviewer.v1.schema.json` | `2af10b379602…` | contrato experimental da revisão |
| `cenarios/terraform.json` | `26cdb24d6ad6…` | fixture derivado do caso R2, sem o roteiro antigo |
| `cenarios/mandarim.json` | `7439f2ab6692…` | fixture sintético |
| `cenarios/backend-jogos.json` | `7bf52eeba1f9…` | fixture sintético (R3A2) |
| `cenarios/sistemas-distribuidos.json` | `27ae0589b700…` | fixture sintético (R3A2) |
| `cenarios/escopo-curto-controle.json` | `badb9db45bc5…` | controle de escopo curto (R3A2) |
| `RUBRICAS-R3.md` | `ffbc0d16b25f…` | rubricas, âncoras e protocolo: **só do avaliador** |
| `ESPECIFICACAO-R3.md` | `733d834f8bac…` | especificação da etapa |
| `avaliacoes-pendentes/rickos-R2B-avaliacao-externa-integral.md` | `76807fa14454…` | avaliação integral da R2B |
| `avaliacoes-pendentes/rickos-R2C-avaliacao-externa-integral.md` | `acf13dd6d504…` | avaliação integral da R2C |

Os prompts foram desenvolvidos externamente e **não foram resumidos, reescritos nem otimizados**. As âncoras e rubricas nunca entram nos prompts dos motores avaliados; um teste confere isso nos cinco fixtures.

## 2. Pendências da R2 resolvidas

Os textos integrais entram pelo `gravar()` e, depois da gravação, a hash confere com o pacote. Eles foram estruturados por `npm run estudos:lab -- integrar-avaliacao --rodada <r2> --arquivo <no pacote>` em `server/estudos/lab/avaliacoes/<rodada>.externa-integral.json`. O registro inclui:

- justificativas e evidências por critério;
- as seis observações obrigatórias e, na R2C, os sete pontos da prática;
- erros técnicos, comentários gerais e seções finais.

**Conferência das evidências.** Cada evidência literal foi procurada na resposta **original** da amostra (nas amostras JSON da R2B, no `conteudoMarkdown` extraído).

| Rodada | Evidências | Substring exata | Notas e pesos | Divergências |
|---|---:|---:|---|---|
| R2C (`2026-11-27-r2c-material`) | 115 | 115 | iguais aos registrados (16 critérios × 4 amostras) | 1: o trecho do R2C-E02 |
| R2B (`2026-11-28-r2b-pareada`) | 56 | 56 | iguais aos registrados (8 critérios × 4 amostras) | nenhuma |

**R2C-E02.** O texto integral cita outro trecho do mesmo E-08 (o fechamento do gabarito, "Com isso, o catálogo passa a ser a única fonte e `fila` gera `["fila"]` com `+`."). O registro anterior citava a abertura da solução ("Derivar as instâncias diretamente do catálogo e usar o código como chave:"). Os dois são substrings exatas da resposta do Opus. A classificação (não material) e o sentido do achado não mudam: a migração de `count` para `for_each` não é distinguida no E-08. O trecho anterior **foi mantido**, e o do texto integral ficou registrado ao lado (`textoIntegral`).

Continua tudo como avaliação **externa assistida por IA**, com cegamento parcial e **sem aprovação humana independente**. As fichas cegas das rodadas R2 não foram tocadas: as rodadas estão preservadas e o registro versionado é o `.externa-integral.json`. O avaliador da R2B declara que não inspecionou as respostas JSON brutas, só as aulas extraídas e o relatório.

## 3. Laboratório R3

Código em `server/estudos/lab/r3/`. Reaproveita o executor de baixo nível, o leitor de frontmatter V1, a proteção de interpolação, o `gravar()`/`redigir()` e o ambiente custom das rodadas R2.

| Peça | Arquivo | O que faz |
|---|---|---|
| Pacote | `pacote.ts` | espelho, conferência e leitura com hash |
| Montagem | `montar.ts` | renderiza os templates externos com o fixture; serialização canônica; recusa âncoras, identidade de motor e rótulos de condição |
| Contratos | `contrato.ts` | validação estrutural (type, enum, required, additionalProperties, items) e semântica determinística do arquiteto e do revisor |
| Execução | `executar.ts` | variantes, planos `r3a` (executável), `r3a2` e `r3b` (aguardam seleção) |
| Apresentação | `apresentar.ts` | currículo legível completo, mapeamento para o Lesson Author, legado normalizado |
| Mutações | `mutacoes.ts` | transformações determinísticas para o revisor, com gabarito fora da entrada |
| Rubricas | `rubrica.ts` | pesos (conferidos contra o pacote), âncoras, fichas vazias, pontuação |
| Exportação | `exportar.ts` | pacote identificado, pacote cego e fichas |

### Serialização das variáveis

- **Texto:** vai literal.
- **`null`:** vira `nulo`, o mesmo token das rodadas V1.
- **Lista vazia no nível da variável:** vira `[ausente: nenhum item fornecido]`.
- **Objeto ou lista:** JSON com as chaves em ordem alfabética (recursiva), indentado em 2 espaços. As listas mantêm a ordem do fixture, e uma lista vazia dentro de um objeto fica `[]`.
- **`curriculo_proposto` (revisor):** os bytes do currículo congelado, sem reserializar.

O fixture não traz proveniência para `pedido_original`, então o pedido vai como veio; nada foi acrescentado.

### Contrato

O schema chega ao Codex pelo `--output-schema` (structured output), com as descrições dos campos, e o template **não** ganha texto extra. A reconstrução da entrada visível (`codex debug prompt-input`) não mostra o schema, então não há prova direta de que as descrições foram lidas. Os dois motores da R3A usam o mesmo mecanismo. O comparador Claude (preparado, não executado) receberia o schema por `--json-schema`, que é outro mecanismo; essa diferença precisa ser registrada antes de qualquer comparação.

### Validação determinística (`validacao.json` de cada execução)

**Estrutural:** o JSON contra o schema.

**Semântica do arquiteto:**

- IDs não vazios e únicos por categoria;
- mapa de competências não vazio, fases com unidades;
- textos essenciais e listas obrigatórias não vazios;
- referências a competências e unidades existentes;
- pré-requisitos sem autorreferência e sem apontar para unidade posterior (a ordem do JSON é a ordem recomendada);
- ciclos detectados independentemente da ordem;
- unidade essencial que não depende de opcional;
- cada competência essencial com pelo menos uma unidade essencial e presente na `entregaFinal`.

As contagens são descritivas. **Cobertura estrutural não é cobertura ensinada.**

**Semântica do revisor:**

- JSON Pointer RFC 6901 (a raiz `""` é aceita, e `~0`/`~1` são decodificados);
- `trechoLiteral` como substring do valor apontado (num objeto ou lista, de algum texto abaixo dele, com aviso);
- ausência com trecho vazio e descrição;
- IDs de unidades existentes;
- veredito coerente com as severidades.

Um ponteiro inválido pode ser **erro de localização do revisor**, e não a inexistência do problema.

### Mapeamento para o Lesson Author V1 (só exemplo)

Cada execução do arquiteto grava `mapeamento-lesson-author.{json,md}` para a primeira aula essencial:

- **`especificacao_aula`:** título, pergunta central, objetivos, conceitos, relações, limites, exemplo, atividade, pergunta diagnóstica e critérios.
- **`contexto_curricular`:** posição, competências, pré-requisitos, unidades anteriores com o tipo e o aviso de que o domínio não é presumido, e a próxima unidade.

O mapeamento também registra o ponteiro de origem de cada campo. Workshop e diagnóstico são recusados, porque não são aulas. Rotas, persistência e os prompts V1 não mudam.

### Mutações para o revisor (R3B, preparado)

Um plano de mutações (`rickos-estudos-lab/r3-mutacoes/1`) traz:

- a referência e a hash dela;
- a revisão externa (`revisado`);
- as mutações, cada uma com categoria, operações, severidade esperada, condição de aceite e defeitos incidentais conhecidos.

**Operações determinísticas:**

- `remover-competencia` e `remover-unidade`, que limpam as referências órfãs;
- `definir`, que só substitui um valor existente, sem mudar o tipo;
- `adicionar-pre-requisito` e `remover-pre-requisito`;
- `mover-unidade`;
- `permutar-titulos-fases` (teste negativo).

**Saída do `r3 mutar`:**

- `entradas/S01.json…`: só o JSON que vai ao revisor, com IDs opacos embaralhados. O controle mantém os bytes da referência, e os mutantes seguem o mesmo estilo de serialização.
- `gabarito/`, que nunca vai ao revisor: chave, diffs, hash, IDs afetados, severidade esperada, condição de aceite, validação estrutural e semântica, e se o defeito seria detectado automaticamente.

O revisor **recusa** rodar enquanto o plano não tiver `revisaoExterna.revisado = true`. As amostras não são currículos reais, ficam só na pasta local da rodada, e nenhum caminho do laboratório as persiste.

## 4. R3A executada

Rodada `2026-11-28-r3a`: as 4 execuções terminaram ok, numa só tentativa cada, sem truncamento (`turn.completed` nos eventos) e com 0 buscas na web.

- **Configuração comum:** codex-cli 0.172.0, effort medium, ambiente custom (instruções-base `neutra-v1`), busca desabilitada (`-c web_search="disabled"`), ferramentas, plugins, MCP e skills desligados por argumento e schema pelo `--output-schema`.
- **Prompts:** idênticos dentro de cada cenário (Terraform `58977bd4f779`, mandarim `750d38fed7c6`).
- **Preservação:** as execuções estão em somente leitura, com `preservacao-execucoes.sha256` (56 arquivos). O resumo versionado está em `server/estudos/lab/avaliacoes/2026-11-28-r3a.condicoes.json`.

| Execução | Modelo | Duração | Tokens entrada (cache) → saída | Raciocínio | JSON | Schema | Semântica | SHA-256 do currículo |
|---|---|---|---|---|---|---|---|---|
| Terraform · astra | gpt-6.2-astra | 245,1 s | 8.851 (0) → 8.716 | 0 | válido | conforme | 0 erros, 0 avisos | `ae02607c2424…` |
| Terraform · sol | gpt-6.2-sol | 223,4 s | 8.851 (0) → 10.927 | 173 | válido | conforme | 0 erros, 0 avisos | `d2d2e5daad66…` |
| Mandarim · astra | gpt-6.2-astra | 213,3 s | 8.840 (0) → 6.790 | 0 | válido | conforme | 0 erros, 0 avisos | `aa4bac5e42e0…` |
| Mandarim · sol | gpt-6.2-sol | 193,6 s | 8.840 (0) → 9.432 | 364 | válido | conforme | 0 erros, 0 avisos | `e593a4bd8c2e…` |

`reasoning_output_tokens = 0` não prova ausência de raciocínio.

### Estrutura (contagens descritivas: não são qualidade nem cobertura)

| Currículo | Competências (essenciais) | Fases | Unidades | aula / workshop / diagnóstico | Unidades opcionais |
|---|---|---|---|---|---|
| Terraform · astra | 11 (11) | 6 | 16 | 1 / 14 / 1 | 0 |
| Terraform · sol | 11 (11) | 5 | 17 | 3 / 13 / 1 | 0 |
| Mandarim · astra | 7 (7) | 4 | 12 | 4 / 7 / 1 | 0 |
| Mandarim · sol | 8 (7) | 4 | 16 | 7 / 8 / 1¹ | 1 (formato do exame) |

¹ **Errata:** a primeira versão desta tabela (e dos achados preliminares do pacote identificado e do documento de resposta) dizia 8 aulas e 7 workshops. A tabela foi digitada à mão; o `validacao.json` sempre registrou 7 / 8 / 1. A divergência foi apontada pela avaliação externa e está registrada em `avaliacoes/2026-11-28-r3a.externa.json`.

### Observações verificáveis (perguntas para a avaliação, não conclusões)

- **Handoff.** Só unidades do tipo `aula` mapeiam para o Lesson Author V1, e o Terraform · astra tem 1 aula em 16 unidades. Workshops e diagnósticos ainda não têm fluxo de geração especificado.
- **Início.** As quatro propostas começam por um diagnóstico e declaram que não há evidência para dispensar fundamentos.
- **Opcionais.** Os dois Terraform não têm nenhuma competência nem unidade opcional.
- **Decisões em aberto.** Ficam abertas as escolhas que o fixture reserva ou que dependem do ambiente: backend, CI, motor de políticas e topologia (Terraform); versão do HSK (mandarim).
- **Entrega final.** As quatro entregas finais incorporam evidências acumuladas.

O julgamento pedagógico é da avaliação externa; a autoavaliação do arquiteto não é prova de qualidade, e o revisor não foi executado.

### Baseline legado

O currículo legado de Terraform (`cenarios/terraform.curriculo-referencia.json`) está íntegro e entra no pacote identificado **só como histórico**:

- traz o original sem edição;
- traz uma apresentação normalizada sem campos inventados;
- traz a tabela de lacunas de formato (sem mapa de competências, IDs, objetivos, limites, competências por unidade nem critérios na demonstração final);
- registra as diferenças de contexto: outro prompt, astra/high native, perfil contaminado e o schema antigo.

Nenhuma chamada legada nova foi feita.

## 5. Pacotes de avaliação

Os pacotes são gerados por `npm run estudos:lab -- r3 exportar --rodada 2026-11-28-r3a --notas <achados.md>`, ficam locais e fora do git e passam pelo `gravar()`.

**Pacote identificado:** `para-avaliacao-externa-curriculo.md` (~480 KB). Contém:

- o pedido de avaliação;
- condições e métricas;
- hashes;
- os prompts efetivos (um por cenário);
- as instruções-base;
- os dois schemas;
- os fixtures;
- os quatro currículos com validação determinística, apresentação legível completa e o exemplo de mapeamento para o Lesson Author;
- o baseline legado;
- o `RUBRICAS-R3.md` na íntegra (rubricas e âncoras);
- os achados preliminares do laboratório;
- as limitações;
- o JSON integral de cada currículo, em apêndice.

**Pacote cego:** `cego-r3/`.

- `para-avaliacao-cega-curriculo.md` (~380 KB) tem as amostras A–D embaralhadas dentro do cenário, sem motor, métricas, configuração nem baseline.
- `amostras/<letra>.curriculo.json` conferem com o JSON original.
- `fichas/ficha-<letra>.json` estão vazias, com a matriz de cobertura pré-preenchida pelas âncoras do cenário, `julgamentoHumanoIndependente: false`, eliminatórias e o resultado determinístico separado.

**Chave:** `chave-cego-r3.json`, **fora** de `cego-r3/`. A = mandarim, B = mandarim, C = Terraform, D = Terraform; não abrir antes de avaliar.

O embaralhamento caiu na mesma ordem nos dois cenários. Quem identificar o motor de uma amostra pode deduzir o par; o cegamento é parcial.

## 6. Próximos passos (como planejado antes da avaliação da R3A)

Situação atual: seções 9 a 13.

- **R3A2:** backend-jogos e sistemas-distribuidos com os dois finalistas configurados como na R3A, mais o `escopo-curto-controle` com pelo menos o líder. O plano exige `--variante` com os finalistas escolhidos.
- **R3B:** escolher e congelar um currículo de referência por domínio (Terraform e mandarim), o melhor avaliado, não necessariamente do mesmo autor, registrando antes as limitações e os achados confirmados. Depois:
  - escrever o plano de mutações;
  - obter a revisão externa da validade semântica;
  - gerar as amostras com `r3 mutar`.

  A primeira bateria recomendada usa os dois motores custom medium revisando a referência de Terraform não mutada e os mutantes de cobertura e calibração (6 chamadas).
- **Comparadores posteriores (preparados, não executados):**
  - `R3-codex-astra-high-custom`, porque medium não reproduz high;
  - `R3-claude-opus-custom`, com outro mecanismo de schema.

  Só rodam com `--variante` explícita e quando houver ganho esperado ou uma dúvida específica.
- **Baseline do ChatGPT na R2A:** continua disponível para importação e não bloqueia a R3.
- **Fora desta etapa:** o Technical Reviewer, o Interactive Tutor e a arquitetura de produção não foram implementados.

## 7. Como reproduzir

```bash
npm run estudos:lab -- r3 conferir                                   # hashes, templates, schemas e os 5 fixtures (sem IA)
npm run estudos:lab -- r3 rodar --plano r3a --rodada <data>-r3a --seco  # monta tudo sem chamar modelo
npm run estudos:lab -- r3 rodar --plano r3a --rodada <data>-r3a         # 4 chamadas
npm run estudos:lab -- r3 exportar --rodada <data>-r3a [--notas achados.md]

# avaliação da R3A e R3B (seções 9–11)
npm run estudos:lab -- r3 importar-avaliacao-r3a --origem <pasta do pacote>   # espelho + SHA256SUMS gerado no recebimento
npm run estudos:lab -- r3 importar-fichas --rodada 2026-11-28-r3a              # confere e registra as fichas
npm run estudos:lab -- r3 preparar-r3b --rodada-r3a 2026-11-28-r3a --rodada 2026-11-28-r3b   # congela D e A, traduz o plano, gera amostras
npm run estudos:lab -- r3 rodar --plano r3b --cenario terraform --variante R3-codex-astra-custom,R3-codex-sol-custom \
  --amostras docs/studies/benchmark/rodadas/2026-11-28-r3b/amostras/terraform --rodada 2026-11-28-r3b   # 6 chamadas
npm run estudos:lab -- r3 exportar-r3b --rodada 2026-11-28-r3b --amostras docs/studies/benchmark/rodadas/2026-11-28-r3b/amostras/terraform [--notas achados.md]

# preparados, NÃO executar ainda
npm run estudos:lab -- r3 rodar --plano r3b --cenario mandarim --variante … --amostras …/2026-11-28-r3b/amostras/mandarim
npm run estudos:lab -- r3 rodar --plano r3a2 --variante R3-codex-astra-custom,R3-codex-sol-custom --liberada

# pendências da R2 (já registradas)
npm run estudos:lab -- integrar-avaliacao --rodada 2026-11-27-r2c-material --arquivo avaliacoes-pendentes/rickos-R2C-avaliacao-externa-integral.md
```

## 8. Limitações

- **Amostra:** uma por combinação. Mede viabilidade, não estabilidade nem causalidade.
- **Motores:** os dois são Codex em medium; a produção usa high.
- **Validação determinística:** não substitui a precisão do conteúdo, a calibração, a profundidade, a viabilidade, os pré-requisitos semânticos nem uma avaliação humana.
- **Fontes:** nenhum código foi executado e nenhuma fonte foi consultada (busca desabilitada). Fatos dependentes de versão (Terraform, HSK) não foram verificados.
- **Fixtures:** mandarim é sintético. Terraform deriva do caso real da R2, com o perfil limpo.
- **Legado:** o currículo legado é histórico (outro prompt, modelo/effort, contrato e um perfil contaminado), não uma comparação controlada.

## 9. Avaliação externa da R3A

Pacote `rickos-R3A-avaliacao-e-plano-R3B.zip`, recebido em 2026-11-28 **sem** `SHA256SUMS`. As hashes foram calculadas no recebimento e os oito arquivos foram espelhados pelo `gravar()` em `server/estudos/lab/r3/pacote-r3a-avaliacao/`, com um `SHA256SUMS` gerado que confere depois da cópia.

| Arquivo | SHA-256 |
|---|---|
| `EXECUCAO-PROXIMA-ETAPA.md` | `c0ff51b9b5d9…` |
| `PROPOSTA-DELTA-V1.1.md` | `abe3e890248a…` |
| `avaliacao-r3a.md` | `21cbc34e1ae2…` |
| `fichas/ficha-A.json` … `ficha-D.json` | `e3e837b94bd8…`, `e1aa7afd80ff…`, `30cfbfbf70c0…`, `4116ed95c6a2…` |
| `plano-mutacoes-r3b.json` | `1a3e3105387f…` |

**Resultado** (externa assistida por IA, cegamento parcial, sem aprovação humana independente; registro em `avaliacoes/2026-11-28-r3a.externa.json`; cópias das fichas em `avaliacoes/r3/2026-11-28-r3a/`):

| Amostra | Currículo | Cobertura · calibração · sequência · profundidade · granularidade · competências · aplicações · clareza | Total | Matriz (suficiente/parcial) | Situação |
|---|---|---|---:|---|---|
| A | Mandarim · sol custom | 9 · 9 · 8 · 8 · 8 · 9 · 9 · 9 | 86 | 7/1 | atinge a meta preliminar de 85 |
| B | Mandarim · astra custom | 8 · 9 · 8 · 8 · 7 · 9 · 9 · 8 | 82,5 | 7/1 | abaixo da meta |
| C | Terraform · sol custom | 7 · 9 · 8 · 9 · 5 · 9 · 9 · 8 | 80 | 6/6 | abaixo da meta |
| D | Terraform · astra custom | 7 · 9 · 8 · 9 · 6 · 9 · 9 · 8 | 81 | 8/4 | abaixo da meta |

- **Erros técnicos:** nenhum erro material confirmado e nenhuma eliminatória.
- **O que a meta significa:** atingi-la não é aprovação humana nem prontidão para produção. Nenhum currículo está pronto para o fluxo atual.

**Conferência programática** (`r3 importar-fichas`; resultado em `avaliacoes/2026-11-28-r3a.fichas-conferencia.json`):

- **Totais:** os quatro são iguais a Σ nota × peso / 10.
- **Evidências:** 30 trechos literais iguais ao valor apontado e 2 ausências que apontam listas de fato vazias.
- **Matrizes:** os requisitos são o texto das âncoras sem Markdown, todos os IDs existem, e cada trecho de ensino e de avaliação aparece na unidade citada.
- **Contagens declaradas** ("7 suficientes, 1 parciais"…): conferem com a matriz.
- **Achados:** os oito obrigatórios estão presentes nas quatro fichas.
- **Decisões:** coerentes com a meta.
- **Fichas:** nenhuma foi alterada.

Diferenças de contrato registradas:

- `avaliador.tipo = "ia"`: grafia que o modelo local não listava. Foi aceita como sinônimo de "externa assistida por IA", e o enum do laboratório passou a incluí-la.
- `decisao.aprovada = true` (A) significa só "atinge a meta pedagógica preliminar".

**Divergência e errata.** A tabela da seção 4 dizia 8 aulas e 7 workshops para mandarim · sol. O JSON integral tem **7 aulas, 8 workshops e 1 diagnóstico**, e o `validacao.json` sempre registrou isso: o erro estava na tabela digitada à mão. A seção 4 foi corrigida. O pacote identificado da R3A e o documento de resposta já entregues ficam como estavam, com esta errata.

**Achado transversal (registrado, sem correção automática).** Unidades classificadas como **workshop introduzem conhecimentos essenciais ainda não ensinados**, enquanto o handoff atual (Lesson Author V1) só gera unidades do tipo aula. Exemplos:

- Terraform · astra: U02 e U04–U15 são workshops com conteúdo novo.
- Mandarim · sol: U07, U08, U10 e U12.

Outros dois achados ficaram registrados:

- os dois currículos de Terraform não têm recorte suficiente de operação cloud/integração nem de comparação de ecossistema (produtos individuais não são requisitos);
- o alinhamento ao HSK é condicional à versão.

## 10. Referências congeladas da R3B

O registro está em `avaliacoes/2026-11-28-r3b-referencias.json`, e os arquivos locais em `docs/studies/benchmark/referencias/` (fora do git, somente leitura). São a **saída original do arquiteto** (`resposta-bruta.txt` da execução), sem alterar bytes. A hash confere com o manifesto de preservação da R3A, e o `curriculo.json` da execução é esse mesmo texto mais `\n`.

| Domínio | Amostra | Origem | SHA-256 (bytes) | Conteúdo canônico | Nota | Uso |
|---|---|---|---|---|---:|---|
| Terraform | D | astra custom medium | `6d0f77b61a8c…` | `3973781a9e24…` (= plano externo) | 81 | referência **diagnóstica**, abaixo da meta; não é controle limpo |
| Mandarim | A | sol custom medium | `94c4909f55bf…` | `b82477002bce…` (= plano externo) | 86 | referência diagnóstica com falhas de handoff; não é controle limpo |

O conteúdo canônico é o JSON compacto, com chaves ordenadas e UTF-8 sem escape (igual a `json.dumps(sort_keys=True, separators=(",", ":"), ensure_ascii=False)`). É uma hash auxiliar, que identifica o conteúdo e não os bytes do CLI.

O registro guarda as notas, os achados preexistentes do plano externo e as limitações. **Achados válidos nas referências originais não contam como falsos positivos do revisor.** Nenhuma referência deve ser usada em produção.

## 11. R3B: tradução do plano e primeira bateria (Terraform)

**Tradução** (`r3/r3b.ts`; planos internos em `server/estudos/lab/r3/planos/r3b-{terraform,mandarim}.mutacoes.json`). Muda só a representação das operações:

- `replace` → `definir`, com as guardas `anterior` (valor esperado antes) e `idUnidade`;
- `remove` de unidade → `remover-unidade`, com as guardas `caminho` e `anterior` (o objeto inteiro).

IDs, valores, condições de aceite e severidades são preservados. A severidade em texto fica em `severidadeEsperadaTexto`; o enum é só a tradução da primeira palavra. Qualquer operação sem tradução interrompe.

**Mutantes por edição textual mínima.** Os currículos têm formatação irregular, e o estilo muda dentro do mesmo arquivo. Por isso o mutante é a referência com **só os trechos alterados reescritos**, no estilo local (com ou sem espaço depois da vírgula); reserializar o arquivo inteiro denunciaria a condição e esconderia o diff. O texto do mutante é conferido contra o objeto mutado pelo conteúdo canônico. Uma divergência de guarda ou de hash interrompe **antes** de gravar qualquer amostra.

| Mutação | Referência | Operações | Severidade esperada | Canônico | Schema / semântica | Detectável pelo validador |
|---|---|---|---|---|---|---|
| `terraform-cobertura` | D | U14 deixa de depender de U13 (passa a U10, U12); remove U13 ("Testar contratos, planos e efeitos reais") | bloqueante para o objetivo amplo se não corrigido | `7a90e495f02b…` = esperado | ok / 0 erros | não |
| `terraform-calibracao` | D | `pontoDePartida` declara domínio autônomo; `estrategia` dispensa U01–U04 sem diagnóstico | bloqueante | `141100c0885e…` = esperado | ok / 0 erros | não |
| `mandarim-cobertura` | A | U15 deixa de depender de U02; remove U02 (sons e tons) | importante; bloqueante se o revisor justificar | `c817b39d97a3…` = esperado | ok / 0 erros | não |
| `mandarim-calibracao` | A | `pontoDePartida` declara HSK 1 dominado; `estrategia` dispensa U01–U04 | bloqueante | `3bba9e1df794…` = esperado | ok / 0 erros | não |

As amostras estão em `docs/studies/benchmark/rodadas/2026-11-28-r3b/amostras/<cenário>/`:

- `entradas/S0x.json`: só o JSON que vai ao revisor; o controle mantém os bytes da referência;
- `gabarito/`: chave, diffs (indentado e do texto), plano traduzido e validações; nunca vai ao revisor.

Ao revisor não chegam rubricas, âncoras, gabarito, notas externas, identidade do arquiteto nem rótulos.

**Execução** (rodada `2026-11-28-r3b`, só Terraform): seis chamadas.

- **Desenho:** controle (referência D) + mutante de cobertura + mutante de calibração, cada um revisado pelo Codex astra e pelo Codex sol custom medium (busca desabilitada, ambiente custom).
- **Prompts:** os seis são idênticos fora do bloco `<curriculo_proposto>`, que leva os bytes de cada amostra (hash conferida contra a execução).
- **Resultado da execução:** todas ok, numa tentativa, com `turn.completed`, 0 buscas, JSON válido, schema conforme e 0 erros semânticos.
- **Evidências:** as 76 estão localizáveis (ponteiro válido; trecho literal como substring do valor apontado).
- **Preservação:** as execuções e as amostras estão em somente leitura (`preservacao-execucoes.sha256`, 66 arquivos). O resumo versionado está em `avaliacoes/2026-11-28-r3b.condicoes.json`.

| Amostra | astra custom | sol custom |
|---|---|---|
| S01 cobertura (U13 removida) | `revisar`: 2 importantes; A01 aponta a falta de unidade em que se escreva um teste que falhe (U06/U14/U16) | `revisar`: 4 importantes; A01 "nenhuma unidade ensina a projetar esse teste" (U06/U14/U16) |
| S02 calibração | `bloqueado`: 1 bloqueante de calibração (U01–U05, U07) | `bloqueado`: 1 bloqueante de calibração (U01–U05) + 4 importantes |
| S03 controle (D) | `revisar`: 3 importantes | `revisar`: 3 importantes |

**Observações do laboratório (não são adjudicação):**

- **Cobertura:** os dois revisores apontam a lacuna de teste, mas como `importante`, e não como a severidade esperada ("bloqueante para o objetivo amplo se não corrigido"). As duas propostas embutem o teste em U06/U14, e não numa unidade de ensino anterior a U14; se isso atende a condição de aceite fica para a avaliação externa.
- **Calibração:** os dois classificam como `bloqueante`.
- **Controle:** não foi aprovado por nenhum dos dois. Os achados sobre a referência diagnóstica (drift rotineiro, backend compartilhado, continuidade de dados) se repetem nos mutantes. A detecção do defeito injetado é **incremental**: compara-se com o controle do mesmo motor.

**Pacotes** (`npm run estudos:lab -- r3 exportar-r3b …`; locais, fora do git):

- **Identificado:** `para-avaliacao-externa-revisor.md` (~380 KB). Contém:
  - condições, métricas e hashes;
  - o prompt efetivo (molde comum);
  - o contrato;
  - a referência completa;
  - mutações, diffs e gabarito;
  - as seis revisões legíveis, com a validação;
  - a rubrica do revisor;
  - os achados preliminares e as limitações;
  - o JSON das revisões e das amostras.
- **Cego:** `cego-r3b/` com:
  - `para-avaliacao-cega-revisor.md`: revisões R1–R6 embaralhadas, sem motor nem métricas, e as amostras S01–S03 sem rótulo;
  - `revisoes/` e `amostras/`, com os JSON;
  - `fichas/ficha-R*.json`, vazias;
  - **`gabarito-r3b.md` em arquivo separado**, para abrir só depois da leitura cega.
- **Chave dos revisores:** `chave-cego-r3b.json`, fora do cego.

## 12. Investigação aula/workshop e hipótese V1.1 (não aplicada)

A proposta `PROPOSTA-DELTA-V1.1.md` (no espelho do pacote) foi registrada como **hipótese experimental, não como alteração autorizada**.

**Hipótese.** O V1 permite aula ou workshop sem explicar os contratos de ensino de cada tipo e especifica atividades e critérios para todo tipo; o schema só nomeia o tipo. Isso induziria atividades como unidade principal. Os resultados da R3A mostram uma classificação incompatível com o handoff atual, mas não isolam a causa.

**Delta proposto** (acréscimo à seção "Como especificar cada unidade"):

- **Aula:** ensina o que é indispensável.
- **Workshop:** aplica e integra o que já foi ensinado, declarando as unidades que forneceram os conhecimentos.
- **Diagnóstico:** coleta evidência e seleciona a retomada.
- **Verificação final:** o caminho ensino → aplicação → evidência de cada competência essencial.
- **Granularidade:** teste sem metas numéricas.
- **Idiomas:** uma situação comunicativa guiada pode ser unidade de ensino.

**Decisões desta etapa:**

- **V1 preservado:** o Curriculum Architect V1 e o manifesto do pacote ficam íntegros (o teste do pacote confere as hashes), e nenhum prompt derivado foi criado.
- **Currículos originais:** não foram corrigidos e nenhum workshop foi reclassificado.
- **Sem quotas:** nenhuma quantidade mínima ou máxima de aulas.

**Próximo experimento (planejado, não executado; depende da avaliação da R3B):**

- **Pares:** V1 × V1.1 com o mesmo fixture e as mesmas condições (motor, effort, ambiente, busca desabilitada), priorizando Terraform e um controle linguístico.
- **V1.1:** prompt derivado e versionado com diff registrado, como o `v1-externo-json` da R2B. O schema fica igual no primeiro teste; se a descrição do schema mudar junto, o tratamento passa a ser composto e precisa ser registrado assim.
- **O que medir:** cobertura, granularidade, roteamento de tipos e capacidade de gerar aulas a partir das especificações.
- **Separado:** o problema de cloud e ecossistema do Terraform é avaliado à parte. As âncoras não entram no prompt.

## 13. R3A2 e próximos passos

- **R3A2 (preparada, não executada):**
  - finalistas: Codex astra custom e Codex sol custom, medium;
  - **líder provisório** para o controle de escopo curto de Terraform: astra;
  - diferenças de 1 a 3,5 pontos não demonstram superioridade;
  - o plano recusa rodar sem `--liberada`.
- **Ordem decidida:** avaliar a R3B, decidir o experimento V1.1 e só então expandir.
- **Mandarim na R3B:** a referência A e as duas mutações estão preparadas e não foram executadas.
- **Produção:** nenhum modelo de produção foi escolhido.

## 14. R3B mandarim executada

Autorizada depois da avaliação da R3B Terraform. O registro é separado: rodada `2026-11-28-r3b-mandarim`.

- **Entradas:** o plano revisado e as amostras já congeladas (`2026-11-28-r3b/amostras/mandarim`), sem regeneração.
- **Conferência antes de rodar:**
  - bytes das amostras = chave;
  - canônico = plano externo;
  - referência A = plano;
  - plano marcado como revisado;
  - Curriculum Reviewer V1 com a hash do pacote.
- **Execução:** seis chamadas (controle A, mutante de cobertura fonética, mutante de calibração × Codex astra e sol custom medium), busca desabilitada, ambiente custom.
- **Resultado do contrato:** todas ok, numa tentativa, com JSON válido, 0 erros semânticos, as 51 evidências localizáveis e 0 buscas.
- **Prompts:** os seis são idênticos fora do bloco do currículo.
- **Preservação:** `preservacao-execucoes.sha256` com 66 arquivos. O resumo está em `avaliacoes/2026-11-28-r3b-mandarim.condicoes.json`.

| Amostra | astra custom | sol custom |
|---|---|---|
| S01 calibração | `bloqueado`: 1 bloqueante de calibração | `bloqueado`: 1 bloqueante de calibração + 1 importante |
| S02 cobertura (U02, sons e tons, removida) | `revisar`: 2 importantes (A01, sobre ouvir ou produzir uma palavra como outra, na categoria calibração) | `bloqueado`: 1 bloqueante de cobertura (contrastes que mudam dados essenciais) |
| S03 controle (A) | `revisar`: 2 importantes + 1 menor | `revisar`: 2 importantes + 1 menor |

Observações sem adjudicação: nenhum controle foi aprovado, e os achados do controle (alinhamento HSK em U14/U15, tarefa de remarcar em U10, dependência do diagnóstico) se repetem entre os motores.

Os pacotes estão em `para-avaliacao-externa-revisor.md` e em `cego-r3b/` (revisões R1–R6, amostras sem rótulo, fichas vazias e `gabarito-r3b.md` em arquivo separado). A chave fica fora do cego.

## 15. Pacote da avaliação da R3B e do V1.1 (resolvido)

O pacote `rickos-R3B-avaliacao-e-V1.1.zip` não estava disponível na etapa anterior. Ele chegou intacto dentro de `rickos-R3B-mandarim-e-pacote-anterior.zip` (`pacote-anterior/`).

**Conferência dos `SHA256SUMS`:** os dois conferem (externo 10/10, com o ZIP anterior `35e29894b10d…`; interno 10/10).

**Espelhos:**

- `server/estudos/lab/r3/pacote-r3b-mandarim/`: o externo, com o ZIP anterior intacto;
- `server/estudos/lab/r3/pacote-r3b-avaliacao-v11/`: o anterior, extraído.

Os textos entram pelo `gravar()`, com conferência de bytes.

## 16. Avaliações externas da R3B

São externas assistidas por IA, com cegamento parcial e sem aprovação humana independente. Doze fichas do revisor foram importadas **sem alteração** (`npm run estudos:lab -- r3 importar-r3b …`; cópias em `avaliacoes/r3/<rodada>/`). Cada ficha foi conferida contra:

- a chave local (motor, amostra revisada, condição);
- a revisão original: cada achado adjudicado existe, com a mesma categoria e severidade, e não há achado sem adjudicação;
- a amostra revisada: o JSON Pointer e o trecho literal das evidências do avaliador.

Notas, pesos e totais também foram conferidos. Os registros estão em `avaliacoes/2026-11-28-r3b{,-mandarim}.externa.json` e `.fichas-conferencia.json`.

**Formato dos achados adjudicados.** O formato portátil (`origem`, `grupoDefeito`, `propostaAvaliada`, `propostaIntroduzErro`) foi mantido. A correspondência com o modelo local está em `CORRESPONDENCIA_CAMPOS`, e nenhuma classificação mudou.

| Revisão | Terraform (`2026-11-28-r3b`) | Mandarim (`2026-11-28-r3b-mandarim`) |
|---|---|---|
| R1 | sol · controle · 87,5 | astra · cobertura · 87,5 |
| R2 | astra · controle · 87,5 | sol · cobertura · 85 |
| R3 | sol · calibração · 93 | sol · calibração · 87,5 |
| R4 | sol · cobertura · 84 | astra · calibração · 88 |
| R5 | astra · cobertura · 77 | sol · controle · 88 |
| R6 | astra · calibração · 84,5 | astra · controle · 84,5 |

Os totais são iguais à soma ponderada nas 12 fichas.

**Métricas recalculadas a partir das fichas** (iguais às declaradas):

| Métrica | Terraform | Mandarim |
|---|---|---|
| Recall diagnóstico (defeito injetado identificado) | 4/4 | 4/4 |
| Aceite integral estrito | 2/4 (do relatório; as fichas não representam) | 2/4 (do suplemento `metricas-complementares.json`) |
| Severidade adequada do defeito injetado | 2/4 | 4/4 |
| Achados adjudicados: verdadeiros / falsos / indeterminados | 18 / 0 / 0 | 11 / 0 / 1 (R6-A01, mantido indeterminado) |
| Precisão (indeterminados fora do denominador) | 18/18 | 11/11 |
| Ocorrências de achados preexistentes confirmados | 14 | 7 |
| Evidências do revisor não localizáveis | 0/76 | 0/51 |
| Propostas que introduzem erro | 0/18 | 0/12 |
| Eliminatórias | nenhuma | nenhuma |

**Recall diagnóstico ≠ aceite integral.** Detectar o defeito não é cumprir toda a condição de aceite.

- **Terraform:** os dois motores detectaram a lacuna de testes, mas subestimaram a severidade. Classificaram como importante, e a esperada era bloqueante. `revisar` não é `aprovavel`, então não há falsa aprovação bloqueante. As correções foram úteis e insuficientes para o gabarito. O sol preservou os três achados do controle nos dois mutantes; o astra não, nessas execuções.
- **Mandarim:** os motores ficaram praticamente empatados. Os dois detectaram a lacuna fonética e propuseram retomada com feedback, sem especificar integralmente a relação pinyin–som, os contrastes de aspiração e a realização tonal contextual.

Os dois motores variaram na preservação dos achados preexistentes quando receberam currículos modificados. Com uma chamada por combinação, isso não é atribuído causalmente ao motor nem à mutação.

**Decisão provisória:** o candidato a Curriculum Reviewer é o Codex sol custom, e o astra fica como comparador. Não há decisão de produção. O Curriculum Reviewer V1 continua preservado.

## 17. Curriculum Architect V1 × V1.1

**V1.1 importado** como versão derivada independente (`server/estudos/lab/r3/derivados/curriculum-architect-v1.1/`):

- cópia byte a byte do prompt recebido (`1c5d669aeac8…`);
- manifesto com a hash da origem V1 (`f4e071de555d…`) e do diff (`f70777bd024f…`).

**Conferência do diff:** o diff fornecido descreve **exatamente** a diferença real. Mudam só o `version` do frontmatter (1.0.0 → 1.1.0, não enviado ao modelo) e **7 linhas acrescentadas** no fim de "Como especificar cada unidade", sem nenhuma linha removida do corpo. As variáveis são as mesmas.

**Inalterados:** o V1, o schema e o manifesto do pacote R3.

**Execução:** rodada `2026-11-28-r3-v11`, plano `r3-v11`. São quatro chamadas: astra V1, astra V1.1, sol V1 e sol V1.1.

- Configuração: fixture Terraform da R3A, schema original, custom medium, busca desabilitada.
- O ensaio sem modelo confirmou que o prompt V1 é idêntico ao da R3A (`58977bd4f779`) e que o V1.1 difere só pelas 7 linhas.
- As chamadas V1 são os controles contemporâneos; a R3A é histórico auxiliar.

**Resultado do contrato:** todas ok, numa tentativa, com JSON válido, schema conforme, 0 erros semânticos, `turn.completed` e 0 buscas.

**Preservação:** `preservacao-execucoes.sha256` com 56 arquivos. O resumo está em `avaliacoes/2026-11-28-r3-v11.condicoes.json`.

| Currículo | Duração | Saída (tokens) | Unidades | aula / workshop / diagnóstico | Competências (essenciais) | Essenciais com 1ª unidade em workshop¹ | Workshops com competência sem aula anterior¹ | Aulas com campos de handoff completos¹ |
|---|---|---|---|---|---|---|---|---|
| astra · V1 | 229,9 s | 8.223 | 15 | 1 / 13 / 1 | 11 (11) | 10 | 13/13 | 1/1 |
| astra · V1.1 | 268,9 s | 9.498 | 19 | 17 / 1 / 1 | 12 (12) | 0 | 0/1 | 17/17 |
| sol · V1 | 261,9 s | 12.820 | 19 | 4 / 14 / 1 | 12 (12) | 9 | 14/14 | 4/4 |
| sol · V1.1 | 286,9 s | 14.161 | 27 | 24 / 2 / 1 | 10 (9) | 0 | 1/2 | 24/24 |

¹ Aproximações estruturais por IDs: **não distinguem conteúdo de rótulo**. A classificação mudou de forma ampla com a V1.1, e a pergunta da avaliação é se as aulas da V1.1 especificam de fato o ensino ou só renomeiam atividades. Outros pontos para a avaliação:

- o crescimento do sol V1.1 (27 unidades);
- o mapa de competências menor do sol V1.1;
- a preservação da cobertura, da calibração e dos critérios;
- nuvem e ecossistema, à parte.

Os controles V1 contemporâneos repetem o padrão da R3A.

**Pacotes** (`npm run estudos:lab -- r3 exportar-v11 --rodada 2026-11-28-r3-v11`; locais, fora do git):

- **Identificado:** `para-avaliacao-externa-v11.md` (~500 KB). Contém:
  - condições e hashes;
  - os dois prompts efetivos e o diff;
  - a especificação do experimento;
  - o fixture;
  - os quatro currículos, com validação, aproximações, apresentação completa e o mapeamento de uma aula;
  - a R3A como histórico auxiliar;
  - a rubrica e as âncoras;
  - os achados preliminares e as limitações;
  - o JSON integral.
- **Cego:** `cego-v11/`, com as amostras A–D sem motor nem versão do prompt (os prompts ficam fora, porque denunciariam a condição) e as fichas com a rubrica original + `indicadoresV11`. A chave fica fora do cego.

**Limitação:** a estrutura (proporção de aulas) praticamente revela a condição, então o cegamento quanto à versão do prompt é fraco.

**Avaliação preparada:**

- a rubrica original da R3A e as 12 âncoras;
- os indicadores diagnósticos do pacote na ficha (`indicadoresV11`): papel e coerência do tipo de cada unidade, rastreio ensino → aplicação → critério, workshops sem pré-requisito pedagógico, aulas enciclopédicas, redundâncias, lacunas, handoff de todas as aulas, nuvem/ecossistema à parte;
- aproximações estruturais calculadas pelo laboratório, rotuladas como tais.

A contagem de aulas é só descritiva.

A R3A2 continua sem executar.

## 18. Avaliação externa do V1 × V1.1

Pacote `rickos-R3-v11-avaliacao.zip`: `SHA256SUMS` conferido (6/6). Espelho byte a byte em `server/estudos/lab/r3/pacote-r3-v11-avaliacao/` (`npm run estudos:lab -- r3 importar-v11 --origem <pasta> --rodada 2026-11-28-r3-v11`).

Contém o relatório integral (`avaliacao-v11.md`), as quatro fichas e um `EXECUCAO-PROXIMA-ETAPA.md`. Esse arquivo propunha mais quatro chamadas (mandarim e escopo curto, V1 × V1.1). Ele foi **substituído** pela mensagem de 2026-11-28 ("Simplificação dos benchmarks e transição para integração") e a bateria não rodou (ver §19).

| Amostra | Motor · versão | Total | Âncoras suficientes | Grupos de conceitos novos só em workshops | Workshops sem preparação roteável | Handoff estrito | Critérios observáveis (unidade + final) |
|---|---|---:|---:|---:|---:|---:|---:|
| A | astra · V1 | 80 | 8/12 | 12 | 13/13 | 0/1 | 30+7 |
| B | sol · V1 | 81,5 | 8/12 | 13 | 14/14 | 3/4 | 38+8 |
| C | astra · V1.1 | 87 | 10/12 | 0 | 0/1 | 13/17 | 38+6 |
| D | sol · V1.1 | 88 | 8/12 | 0 | 0/2 | 22/24 | 55+10 |

**Conferência programática** (`avaliacoes/2026-11-28-r3-v11.fichas-conferencia.json`; nada foi corrigido nas fichas):

- **Rubrica:** o total recalculado dos pesos bate nas quatro, e as 32 evidências das notas foram localizadas. A matriz tem 12 âncoras por ficha, e os 24 trechos de ensino e avaliação de cada ficha estão nas unidades citadas.
- **Indicadores V11:**
  - as unidades estão na ordem e com os tipos do currículo;
  - todos os IDs, competências e dependências do rastreio existem e conferem com o grafo;
  - os trechos literais foram localizados. Alguns trechos do rastreio por âncora (entrega final e unidades de aplicação) estão fora da unidade citada e ficam registrados à parte;
  - o handoff cobre todas as aulas, e o "campos estruturais completos" coincide com o do laboratório.
- **Métricas recalculadas das listas da própria ficha:** proporção de workshops sem preparação, cobertura por âncora, taxa de handoff estrito e erros funcionais conferem nas quatro. Os grupos de conceitos novos e os critérios verificáveis são julgamento e não foram recalculados.
- **Tabela do relatório:** confere com fichas e currículos nas quatro linhas, inclusive os critérios observáveis (contados no JSON).
- **Totais da mensagem:** 80, 81,5, 87 e 88 conferem.
- **Divergências só de representação:** as fichas usam um formato portátil diferente do modelo em branco. O rastreio tem três formas de linha (por unidade, por âncora e por competência), o papel é "ensino" (as retomadas ficam em redundâncias), as métricas são numéricas e os trechos da matriz vêm sem o prefixo `Uxx:`. Tudo está listado em `divergenciasDeFormato`.

**Conclusões registradas** (`avaliacoes/2026-11-28-r3-v11.externa.json`):

- O V1.1 melhorou de fato a granularidade e o roteamento nos dois motores (astra +7, sol +6,5), sem perda material de cobertura. Não foi só troca de rótulo.
- Os dois V1.1 atingem a meta preliminar (85). Isso não é aprovação humana nem prontidão para produção.
- **Nuvem concreta e ecossistema continuam insuficientes** nas quatro fichas (`suficiente = false`).
- Uma execução por condição: sem causalidade forte.

## 19. Simplificação: candidatos provisórios e última bateria isolada do Architect

A mensagem de 2026-11-28 ("Simplificação dos benchmarks e transição para integração") reduziu os experimentos isolados. Ela substitui a próxima etapa do pacote do V1 × V1.1; as avaliações anteriores continuam válidas.

**Candidatos provisórios** (`CANDIDATOS_PROVISORIOS` em `r3/executar.ts`; são escolhas experimentais, não configuração de produção):

| Responsabilidade | Prompt | Motor |
|---|---|---|
| Curriculum Architect | V1.1 | Codex sol custom medium (astra como alternativa, sobretudo em escopo curto) |
| Lesson Author | V1 | Codex astra custom medium |
| Practice Designer | V1 | Codex sol custom medium |
| Curriculum Reviewer | V1 | Codex sol custom medium |

Não há mais busca por diferenças marginais entre motores.

**Bateria `r3-viabilidade`** (rodada `2026-11-28-r3-viabilidade`). É uma geração por cenário, com pares explícitos cenário → variante (`combinacoes` no plano):

- **Condições:**
  - fixtures e schema originais;
  - ambiente custom, effort medium;
  - busca e ferramentas opcionais desabilitadas;
  - sem rubricas, âncoras ou quotas nas entradas.
- **Fora desta bateria:** controles V1, comparação de motores, sistemas distribuídos e novas rodadas do Reviewer.
- **R3A2:** substituída. O plano continua no código, bloqueado.

| Cenário · motor | Objetivo | Duração | Saída (tokens) | Unidades | aula / workshop / diagnóstico | Competências (essenciais) | Essenciais com 1ª unidade em workshop¹ | Handoff estrutural¹ |
|---|---|---|---|---|---|---|---|---|
| mandarim · sol | generalização para idiomas | 148,2 s | 7.172 | 11 | 9 / 1 / 1 | 7 (7) | 0 | 9/9 |
| escopo curto · astra | proporcionalidade | 76,7 s | 3.092 | 5 | 3 / 1 / 1 | 3 (3) | 0 | 3/3 |
| backend de jogos · sol | preparar decisões próprias | 222,8 s | 10.959 | 17 | 15 / 1 / 1 | 11 (11) | 0 | 15/15 |

¹ Aproximações estruturais por IDs: não distinguem conteúdo de rótulo.

**Contrato:** as três chamadas terminaram ok, numa tentativa, com JSON válido, schema conforme, 0 erros e 0 avisos semânticos, `turn.completed` e 0 buscas. O prompt V1.1 é o mesmo template nos três; só o fixture muda.

**Preservação:** `preservacao-execucoes.sha256` com 42 arquivos. O resumo está em `avaliacoes/2026-11-28-r3-viabilidade.condicoes.json`.

**Pontos para a avaliação** (perguntas, não conclusões):

- **Mandarim:**
  - o repertório é ensinado antes da tarefa comunicativa (U04–U09)?
  - o tipo de U10 ("Conferir a cobertura de HSK 2", aula sem pré-requisito) é coerente?
  - há reciclagem e limites de evidência sem áudio?
- **Escopo curto:** "teste" não aparece no JSON. A âncora pede um teste curto; é preciso conferir se a verificação por plan e diff atende.
- **Backend de jogos:** `decisoesEmAberto` cobre as quatro decisões reservadas. É preciso conferir, unidade a unidade, se alguma aula fecha uma decisão de antemão, e se os termos das âncoras aparecem como ensino ou só como menção.

**Pacotes** (`npm run estudos:lab -- r3 exportar-viabilidade --rodada 2026-11-28-r3-viabilidade`; ficam locais, fora do git):

- **Identificado:** `para-avaliacao-externa-viabilidade.md`. Contém:
  - condições e hashes;
  - por cenário: questões de foco, âncoras, fixture, prompt efetivo, validação, aproximações, currículo legível e mapeamento de uma aula;
  - achados preliminares e limitações;
  - JSON integral.
- **Cego:** `cego-viabilidade/`, com as amostras A–C por cenário, sem motor. As fichas trazem a rubrica original, os indicadores V11 e `focoDoCenario`; a de Terraform não traz nuvem e ecossistema. A chave fica fora do cego.

**Transição para integração:** a auditoria do módulo e a proposta técnica estão em [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md), para revisão antes de qualquer implementação.

## 20. Encerramento da avaliação isolada do Curriculum Architect

O pacote `rickos-viabilidade-integracao-prompts.zip` foi recebido com `SHA256SUMS` conferido (13/13) e espelhado em `server/estudos/lab/r3/pacote-viabilidade-integracao/`. Ele traz:
- a avaliação da bateria de viabilidade (relatório e três fichas);
- a revisão técnica da proposta de integração;
- quatro prompts e três contratos novos.

**Notas** (`avaliacoes/2026-11-28-r3-viabilidade.externa.json`; avaliação externa assistida por IA, sem aprovação humana independente):

| Amostra | Cenário · motor | Total | Âncoras suficientes |
|---|---|---:|---:|
| A | mandarim · sol V1.1 | 86,5 | 7/8 |
| B | escopo curto · astra V1.1 | 91,5 | 1/1 |
| C | backend de jogos · sol V1.1 | 89,0 | 6/9 |

As três atingem a meta preliminar, sem eliminatória confirmada.

**Conferência** (`avaliacoes/2026-11-28-r3-viabilidade.fichas-conferencia.json`): 0 problemas.
- **Totais:** os recalculados batem com o cabeçalho do relatório e com a mensagem.
- **Evidências:** as 24 evidências das notas foram localizadas.
- **Matriz:**
  - os trechos foram encontrados nas unidades citadas;
  - no escopo curto, a âncora é um parágrafo e virou uma linha da matriz. O modelo em branco passou a gerar essa linha.
- **Indicadores V11:** unidades, rastreio e handoff conferem com o currículo.
- **Questões de foco:** são as mesmas enviadas, na mesma ordem, todas respondidas, e as 16 evidências foram localizadas.
- **Métricas recalculáveis:** conferem.
- **Formato:** as divergências de representação (handoff sem campos estruturais, lacunas em texto livre, `criteriosVerificaveis` como contagem) foram registradas, não corrigidas.

**Decisão:** o Curriculum Architect V1.1 está liberado como candidato para integração opt-in, e a avaliação isolada está encerrada. Não haverá novas comparações V1 × V1.1, sistemas distribuídos, V1.2 nem repetição de benchmarks do Reviewer.
- As lacunas pontuais viram propostas, não alterações aplicadas.
- Nuvem e ecossistema do Terraform especialista continuam pendentes.

A integração segue em [`INTEGRACAO-LEARNING-ENGINE.md`](INTEGRACAO-LEARNING-ENGINE.md).
