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

## 6. Próximos passos (aguardam a avaliação externa da R3A)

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

# preparados (aguardam a avaliação da R3A)
npm run estudos:lab -- r3 rodar --plano r3a2 --variante <finalista1>,<finalista2>
npm run estudos:lab -- r3 mutar --referencia <curriculo.json congelado> --plano <mutacoes.json> --saida <rodada>/amostras-r3b/terraform
npm run estudos:lab -- r3 rodar --plano r3b --cenario terraform --amostras <rodada>/amostras-r3b/terraform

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
