# Laboratório de qualidade pedagógica (AI Benchmark)

O laboratório de Estudos gera aulas, currículos, turnos de tutor e prática com diferentes motores, modelos, efforts, ambientes, prompts e contratos, e compara os resultados. As execuções acontecem fora do app e não alteram a produção.

- **Código:** `server/estudos/lab/`.
- **Resultados:** `docs/studies/benchmark/`, só local (no `.gitignore`). As saídas trazem o contexto injetado pelos motores e não vão para o git.
- **Comando:** `npm run estudos:lab -- <comando>`.
- **Direção e roadmap:** [`LEARNING-ENGINE-V2.md`](LEARNING-ENGINE-V2.md).
- **Rodada R2 (prompts V1 externos):** [`RODADA-R2.md`](RODADA-R2.md).
- **Diagnóstico de origem:** [`AI-QUALITY-AUDIT.md`](AI-QUALITY-AUDIT.md).

## Garantias

- **Banco temporário em toda execução.** O `cli.ts` cria `RICKOS_DATA_DIR=<tmp>/rickos-estudos-lab-*` antes de importar qualquer módulo do servidor e o apaga no fim. O executor se recusa a rodar fora dele. Sua base de estudos nunca é lida nem escrita.
- **Nenhuma configuração global alterada.** Nem `~/.codex/config.toml` nem `~/.claude/settings.json` são tocados: tudo vai por argumento de linha de comando, só com mecanismos oficiais de cada CLI.
- **Proteções obrigatórias mantidas.** O Codex roda com `-s read-only`, num diretório vazio. O Claude Code roda sem ferramentas (`--tools ""`) e sem MCP (`--strict-mcp-config`).
- **Passagem pelo gateway.** Toda chamada usa o gateway de IA, com a chamada `estudos.laboratorio` do catálogo (`shared/prompts/estudos/laboratorio.ts`). O comando do CLI aponta para `server/estudos/lab/bin/captura.sh`, que grava argumentos, stdin e stdout e repassa ao binário real.
- **Produção intacta.** Os prompts, o gateway e os perfis de produção não mudaram. A única mudança de transporte foi o campo opcional `codexArgs` no motor Codex, que a produção nunca preenche.
- **Sem dados sensíveis.** Antes de gravar, os textos passam por `redigir()`: caminhos pessoais viram `~`, `<lab>` e `<tmp>`, e padrões de credencial viram `[REDIGIDO]`.
- **Sem gasto novo nem credencial nova.** Codex e Claude Code usam o login que você já tem.

## Conceitos

| Dimensão | Valores | Onde |
|---|---|---|
| Cenário | `terraform`, `backend-jogos`, `mandarim`, `sistemas-distribuidos` | `lab/cenarios/*.json` |
| Operação | `curriculo`, `aula`, `tutor`, `pratica` | — |
| Motor | `codex`, `claude-code` (+ importado) | variante |
| Modelo / effort | ids reais da instalação; `''` = padrão | variante ou `--modelo`/`--effort` |
| Ambiente | `native` (como o app usa hoje), `custom` (instruções-base próprias + mínimo de contexto) | `lab/ambientes.ts` |
| Instruções-base | `neutra-v1` | `lab/instrucoes-base/*.md` |
| Prompt | `producao` (capturado do fluxo real) ou versão experimental (`v0-rascunho`) | `lab/prompts/<versao>/*.md` |
| Contrato | `schema-producao`, `markdown-livre`, `curriculo-v0` | `lab/contratos/` |

### Cenários

Cada cenário (`lab/cenarios/<id>.json`) separa explicitamente quatro coisas:

- **Conhecimento atual** (`estudante.conhecimentoAtual`).
- **Conhecimentos adjacentes** (`estudante.conhecimentosAdjacentes`).
- **Objetivo final** (`estudante.objetivoFinal`).
- **Restrições e preferências declaradas.** Ficam vazias quando o estudante não declarou nada.

Cada um também traz o pedido como o estudante digitaria, o tópico como o app grava e um **currículo de referência fixo** com um **módulo de referência**. A aula, a prática e o tutor de todas as variantes usam esse mesmo módulo, então diferenças de roadmap não entram como variável.

| Cenário | Domínio | Módulo de referência | Origem do currículo fixo |
|---|---|---|---|
| `terraform` | engenharia | 2. Modelar serviços com identidades estáveis | roteiro **real** da auditoria, congelado, com os defeitos que ela apontou |
| `backend-jogos` | engenharia | Módulo 1, como funciona um jogo multiplayer por dentro | estrutura de módulos do `masterclass_objetivo.md` (o baseline do ChatGPT) |
| `mandarim` | idioma | Contar o que aconteceu: 了 e 过 | mínimo, escrito à mão (só fixa o módulo) |
| `sistemas-distribuidos` | engenharia | Modelos de consistência | mínimo, escrito à mão (só fixa o módulo) |

O cenário `backend-jogos` preserva as decisões e restrições do baseline como **declaradas pelo estudante**. Exemplos:

- não montar a arquitetura antes de estudar;
- não recomendar Kubernetes só porque ele os conhece;
- jogo sem pausa;
- primeira entrega com dois clientes, um servidor autoritativo e bots.

### Operações e prompt de produção

Com `prompt = producao`, o laboratório **não reimplementa nada**:

1. Monta o caso num banco temporário: cria o tópico e aprova o currículo fixo.
2. Dispara o fluxo real do app (`tutor.ts`, `material.ts`).
3. Intercepta a requisição na fronteira do motor (`definirMotorDeTeste`).

Prompt, contexto, schema, modelo, effort e timeout são exatamente os da produção. As tabelas de Estudos do banco temporário são zeradas antes de cada captura, para que os IDs que aparecem no contexto sejam determinísticos e o prompt saia idêntico entre variantes.

| Operação | Chamada de produção | O que dispara |
|---|---|---|
| `curriculo` | `estudos.masterclass` | `startMasterclass(pedido)` |
| `aula` | `estudos.aula` | abrir o módulo de referência e clicar em ▶ Começar a aula |
| `tutor` | `estudos.aula` | histórico do cenário mais a mensagem do estudante |
| `pratica` | `estudos.pacoteNo` | Preparar material do módulo de referência |

O texto enviado a qualquer motor é o mesmo stdin que o Codex recebe na produção: `sistema + "\n\n---\n\n" + prompt`.

### Ambientes

**`native`.** O motor exatamente como o app usa hoje.

**`custom`.** Instruções-base próprias e o mínimo de contexto de programação, só com mecanismos oficiais.

No Codex (`codex exec`):

- `-c model_instructions_file=<instrucoes-base>` substitui as instruções-base ("You are Codex…").
- `-c mcp_servers={}` remove os MCPs.
- `--disable <feature>` desliga features de ferramentas e plugins: `shell_tool`, `plugins`, `apps`, `hooks`, `sleep_tool`, `tool_suggest`, `image_generation`, `browser_use`, `computer_use`, `in_app_browser`, `goals` e `skill_search`.
- `-c skills.config=[{path=…, enabled=false}]` tira cada skill do catálogo. As skills são descobertas com `codex debug prompt-input`.
- O sandbox `read-only` continua.

No Claude Code (`claude -p`):

- `--system-prompt-file <instrucoes-base>` **substitui** o system prompt padrão. A produção usa `--append-system-prompt`.
- `--tools ""` e `--strict-mcp-config` já vêm do motor.
- `--disable-slash-commands` desliga skills e comandos.
- `--setting-sources ""` não carrega settings de usuário nem de projeto (hooks, plugins).
- `--no-session-persistence`.
- `--bare` não é usado porque exige `ANTHROPIC_API_KEY` e não usa o login da assinatura.

Contexto residual medido em 2026-11-27, com `npm run estudos:lab -- residual --com-claude`. O detalhe fica no arquivo local `docs/studies/benchmark/residual/<data>.md`, que não é versionado.

| Ambiente | Codex (caracteres visíveis ao modelo, sonda de 1 linha) | Claude Code (tokens de entrada, sonda de 1 linha) |
|---|---|---|
| native | 74 086 | 3 088 (sem ferramentas, como a produção chamaria) |
| custom | 36 034 | 651 |

O que **não** sai do Codex por mecanismo oficial:

- as ferramentas de orquestração: `exec`, `wait`, `request_user_input` e `collaboration.*`, cerca de 19 KB;
- o papel multiagente;
- o `environment_context`;
- um bloco `<permissions instructions>` de cerca de 11 KB, que aparece separado quando as instruções-base são trocadas.

O Claude Code não expõe o texto do system prompt; a medida é a diferença de tokens.

## Comandos

```bash
npm run estudos:lab -- listar                      # cenários, variantes, planos, prompts
npm run estudos:lab -- validar                     # fixtures e prompts experimentais (sem IA)
npm run estudos:lab -- residual [--com-claude]     # contexto injetado por ambiente

# uma execução (qualquer variante × cenário × operação)
npm run estudos:lab -- rodar --variante C --cenario mandarim --operacao aula --rodada 2026-12-01-aula
#   ajustes: --modelo m --effort e --ambiente native|custom --instrucoes-base neutra-v1
#            --prompt producao|v0-rascunho|v1-externo --contrato schema-producao|markdown-livre|curriculo-v0|json-markdown
#            --aula-referencia <aula.md>   (R2C: a mesma aula congelada para todos os motores)
#            --sobrescrever                (sem ele, uma execução concluída nunca é substituída)
#   --seco: monta tudo (prompt, schema, argumentos, entrada visível do Codex) sem chamar o modelo

# conjuntos prontos
npm run estudos:lab -- plano r1-ambiente           # Codex native × Codex custom × Claude custom (Terraform, aula + material)
npm run estudos:lab -- plano matriz-aula [--cenario terraform]
npm run estudos:lab -- plano matriz-curriculo
npm run estudos:lab -- plano r2a-aula              # aula-completa V1: Codex sol native/custom, astra custom, Claude opus custom
npm run estudos:lab -- plano r2b-contrato [--variante R2B-…,R2B-…]   # preparada: aula V1 serializada em {conteudoMarkdown}
npm run estudos:lab -- plano r2c-material --aula-referencia <aula.md> # material-pratica V1, mesma aula congelada para todos
npm run estudos:lab -- plano r2b-pareada                 # astra e sol custom: Markdown × JSON {conteudoMarkdown}, busca desabilitada
npm run estudos:lab -- envelope --rodada <r2b>           # contrato JSON: validade, schema, extração, escapes, truncamento

# baseline externo (ex.: ChatGPT)
npm run estudos:lab -- importar --rodada 2026-12-01-aula --cenario backend-jogos --operacao aula \
  --arquivo ~/chatgpt-modulo1.md --fonte ChatGPT --modelo "<como aparecia na interface>" [--prompt masterclass_objetivo.md]

# avaliação
npm run estudos:lab -- cegar --rodada 2026-12-01-aula          # amostras A, B, C… + fichas em branco
npm run estudos:lab -- juiz --rodada 2026-12-01-aula           # opcional: sugestões de um modelo
npm run estudos:lab -- validar --rodada 2026-12-01-aula        # confere as fichas
npm run estudos:lab -- relatorio --rodada 2026-12-01-aula [--revelar]

# exemplos Terraform em ambiente isolado (sandbox sem rede; só terraform_data; o binário não é baixado)
npm run estudos:lab -- verificar --rodada <r> --caso <arquivo.json|nome em lab/verificacoes> --terraform <binário> [--seco]
```

### Matriz experimental

| Id | Motor · modelo · effort | Prompt | Contrato | Investiga |
|---|---|---|---|---|
| A | Codex · `gpt-6.2-astra` · high | produção | schema atual | linha de base com o modelo mais forte |
| B | Codex · astra · high | experimental | schema atual | o texto do prompt (A × B) |
| C | Codex · astra · high | experimental | Markdown livre | o schema JSON e vários artefatos numa chamada (B × C) |
| D | Codex · `gpt-6.2-sol` · medium | experimental | Markdown livre | modelo e effort (C × D) |
| E | Claude Code · padrão da conta (lido da saída) · high | experimental | Markdown livre | motor/família (C × E) |
| F | provedor de chat via API | — | — | **não executado**, ver Limitações |
| G | importado (ChatGPT etc.) | o que você usou | livre | baseline externo |
| R1-* | Codex native, Codex custom, Claude custom | produção | schema atual | influência do ambiente (complemento) |
| R2A-* | Codex `gpt-6.2-sol` native e custom, `gpt-6.2-astra` custom, Claude `opus` custom · todos `medium` | `v1-externo` (aula-completa) + contexto r2 | Markdown livre | capacidade do prompt V1 por ambiente/motor ([RODADA-R2](RODADA-R2.md)) |
| R2B-* | os mesmos quatro · busca desabilitada | `v1-externo-json` (derivado: só a serialização muda) + contexto r2 | JSON `{conteudoMarkdown}` | a serialização em JSON (R2A × R2B) |
| R2C-* | os mesmos quatro · busca desabilitada | `v1-externo` (material-pratica) + contexto r2 + aula de referência congelada | Markdown livre | o material com a mesma aula para todos |
| R2A-codex-sol-custom-sem-busca | Codex sol custom · busca desabilitada | igual à R2A | Markdown livre | com busca × sem busca; B3 da R2B pareada |
| R2A-codex-astra-custom-sem-busca | Codex astra custom · busca desabilitada | igual à R2A | Markdown livre | B1 da R2B pareada (par do R2B-codex-astra-custom) |
| R2A-G-chatgpt | importado | o `prompt.md` da R2A | livre | baseline externo da R2A |

Qualquer variante aceita `--ambiente custom`, que vira uma variante derivada com id próprio, por exemplo `C+ambiente=custom`.

## O que cada execução grava

Cada execução fica em `docs/studies/benchmark/rodadas/<rodada>/execucoes/<cenário>__<operação>__<variante>/`:

| Arquivo | Conteúdo |
|---|---|
| `execucao.json` | variante pedida e configuração efetiva: CLI, modelo efetivo e de onde ele veio, effort, argumentos, cwd, hash e tamanho do prompt, camadas visíveis; métricas (duração, tokens, custo informado); status e erro |
| `prompt.md` | o texto **exato** enviado, conferido contra o stdin capturado |
| `producao-captura.json` | só com o prompt de produção: chamada, modelo, effort e timeout que a produção usaria |
| `instrucoes-base.md` | só no ambiente custom |
| `schema.json` | o contrato JSON, quando houver |
| `argumentos.json` | argv efetivo do CLI (o prompt é substituído por uma referência a `prompt.md`) |
| `variaveis.json` | prompts experimentais: template, SHA-256 do template, contexto, escapes e o valor de cada variável |
| `aula-referencia.md` | R2C: a aula congelada enviada (o SHA-256 fica em `execucao.json`) |
| `entrada-visivel-ao-modelo.json` | Codex: reconstrução com `codex debug prompt-input`, mesma configuração e diretório, sem chamar o modelo |
| `eventos-codex.jsonl` / `saida-claude.json` | saída bruta do CLI |
| `resposta-bruta.txt` | a resposta final, sem nenhuma alteração |
| `resposta.md` | a mesma resposta legível: o JSON reorganizado em Markdown, sem cortes |
| `indicadores.json` | indicadores automáticos (abaixo) |

## Avaliação

### Rubrica (0–100)

A rubrica está em `lab/rubrica.ts` e também aparece em `cego/<grupo>/RUBRICA.md`.

| Critério | Peso-base | Currículo | Aula | Tutor | Prática |
|---|---|---|---|---|---|
| Profundidade e modelos mentais | 20 | — | 20 | 21,1 | 20 |
| Abrangência adequada ao objetivo | 20 | 25 | 20 | 21,1 | 20 |
| Progressão e pré-requisitos | 15 | 18,75 | 15 | 15,8 | 15 |
| Precisão técnica | 15 | 18,75 | 15 | 15,8 | 15 |
| Exemplos e casos reais | 10 | 12,5 | 10 | 10,5 | 10 |
| Calibração ao aluno | 10 | 12,5 | 10 | 10,5 | 10 |
| Exercícios e aplicação | 5 | 6,25 | 5 | — | 5 |
| Clareza da leitura | 5 | 6,25 | 5 | 5,3 | 5 |

Regras:

- **O que se aplica a cada operação.** Currículo não ensina, então a profundidade prevista entra em abrangência. No tutor não se avaliam exercícios. Os pesos são renormalizados para somar 100.
- **Rubrica por domínio.** Engenharia e idioma têm descritores 0/5/10 próprios. Em idioma: as quatro habilidades, caracteres + pinyin com tons, naturalidade, erros típicos de falantes de português. Em engenharia: código executável, fato × recomendação, versões, modos de falha. Cada domínio também tem uma lista de verificações.
- **Nota exige evidência.** Toda nota (inteiro de 0 a 10) precisa de justificativa (30+ caracteres) e de ao menos uma evidência. Há dois tipos de evidência:
  - `trecho`: copiado literalmente da amostra; o validador confere que existe.
  - `ausencia`: um termo que **não** aparece; o validador confere que não aparece.
- **Quantidade não basta.** Justificativa baseada em quantidade de palavras, módulos ou tópicos, sem nenhum trecho, é recusada.
- **Achados (ficha/2, a partir da R2).** Além das notas, a ficha registra os erros técnicos (trecho literal, correção, como foi confirmado e se é **material**) e seis observações: cobertura efetiva das competências, dependência de turnos futuros, coerência dos exemplos e gabaritos, premissas não declaradas, uso dos conhecimentos adjacentes e distinção entre previsto e executado. Os achados não entram na soma. Fichas antigas (ficha/1) continuam válidas sem eles.
- **Condição eliminatória.** Erro técnico material reprova a amostra, qualquer que seja a nota ponderada. O relatório mostra a coluna "Eliminatória" nas fichas e, quando existe `lab/avaliacoes/<rodada>.externa.json`, uma seção com a avaliação externa e os erros registrados.
- **Rubrica especializada de prática (`pratica-especializada/1`, a partir da R2C).** A prática é avaliada também, no campo `especializada` da ficha, por exercícios e raciocínio (20), precisão dos gabaritos (20), cobertura das competências da aula (15), progressão de dificuldade (10), transferência (10), flashcards (10), explicação das soluções (10) e calibração (5). Também registra, com evidência, sete pontos de atenção (redundância, gabarito sem raciocínio, conteúdo não ensinado, erro propagado da aula, cartões amplos, aplicação em situações novas, cartões como sugestão). A rubrica original não muda; o relatório mostra os dois totais.
- **Pacote externo (`exportar`).** Junta a aula de referência (quando houver), o prompt enviado, métricas e configurações, as respostas integrais, as duas rubricas, indicadores automáticos, achados preliminares do laboratório (`--notas <arquivo.md>`) e limitações, sem o contexto injetado pelos motores.

### Fluxo cego

1. `cegar` cria `cego/<cenário>__<operação>/amostra-A.md`, `amostra-B.md`… em ordem embaralhada com semente. Nomes de motores e modelos citados no texto viram `[oculto]`, e o cabeçalho com a variante é removido. Também cria `ficha-X.json` em branco e `RUBRICA.md`. A chave fica em `cego/chave.json`: não abra antes de avaliar.
2. Preencha as fichas: `avaliador`, notas, justificativas, evidências e `comentarioGeral`. Rodar `cegar` de novo nunca sobrescreve uma ficha preenchida.
3. Opcional: `juiz` faz um modelo preencher `cego/<grupo>/juiz/ficha-X.json` vendo **só** a amostra cega. A ficha fica marcada com `tipo: "modelo"` e com os erros de validação anotados. No relatório ela aparece numa linha separada, como "modelo (sugestão)", e nunca substitui a sua.
4. `relatorio` mostra as notas por letra. `relatorio --revelar` mostra qual variante é cada letra.

### Indicadores automáticos (não são nota)

Ficam em `indicadores.json` e no relatório:

- palavras, títulos, blocos de código com as linguagens, tabelas, Mermaid e URLs;
- perguntas ao aluno, e se a resposta termina com pergunta (sinal de micro-turno);
- conceitos do módulo citados;
- caracteres chineses e pinyin com tom, no domínio idioma;
- **contaminação do perfil**: itens de "restrições", "preferências", "já sei" ou "ponto de partida" que repetem instruções do app, ou que não têm apoio no que o estudante declarou. O teste usa os casos reais da auditoria.

### Formato do relatório comparativo

O arquivo é `rodadas/<rodada>/relatorio.md`, regenerado por `relatorio` e ao fim de `plano`. Seções:

1. **Execuções:** variante, motor, modelo efetivo e effort, ambiente, prompt e contrato, duração, tokens de entrada (cache) e saída, contexto residual, status.
2. **Indicadores automáticos**, com o aviso de que não são nota.
3. **Avaliação:** uma tabela por cenário × operação com as notas por critério e o total. Humano e modelo ficam em linhas separadas, e fichas inválidas aparecem com o motivo.
4. **Diferenças inevitáveis entre motores.**
5. **Arquivos.**

## Como cada experimento investiga os problemas da auditoria

Nenhuma conclusão causal sai de uma única amostra. Cada linha da tabela abaixo diz o que comparar e o que manter fixo.

| Problema (auditoria) | Comparação | Mantido fixo |
|---|---|---|
| Instruções do harness do Codex | R1-codex-native × R1-codex-custom | modelo, effort, prompt, contexto, schema, módulo |
| Modelos e reasoning effort | C × D; `rodar … --modelo/--effort` | prompt, contrato, ambiente |
| Vários artefatos numa chamada | A (masterclass com 1ª aula) × `curriculo` com `curriculo-v0` + `aula` separada | cenário |
| Efeito do schema JSON | B × C | prompt experimental, modelo, effort |
| Contaminação do perfil | indicador `contaminacao` em A × B (`curriculo`) | cenário; os prompts v0 separam dados de instrução |
| Micro-turnos e interrupção socrática | `aula`/`tutor`: produção (B_AULA) × v0 (aula autossuficiente); indicador `terminaComPergunta` | módulo de referência |
| Falta de contexto entre módulos | produção (só o título do vizinho) × v0 (`posicao_no_curriculo` com os módulos anteriores e seus conceitos) | módulo |
| Cobertura curricular insuficiente | `curriculo` A–E + `referenciasDeQualidade.curriculo` como guia do avaliador | cenário |
| Falta de fontes verificáveis | indicador `urls` + critério precisão; nenhum motor do laboratório tem busca na web hoje | — |

`reasoning_output_tokens = 0` no Codex **não** prova que o modelo não raciocinou: o CLI pode simplesmente não reportar esse número. O valor é registrado com essa ressalva.

## Segunda rodada (prompts revisados externamente)

1. Crie `server/estudos/lab/prompts/<nova-versao>/{curriculo,aula,tutor,pratica}.md`, com frontmatter `variaveis: [...]`. As variáveis disponíveis são:
   - `dados_estudante`
   - `posicao_no_curriculo`
   - `modulo_referencia`
   - `historico`
   - `mensagem`
   - `contrato_saida`
2. Opcional: crie novas instruções-base em `lab/instrucoes-base/<nome>.md`.
3. Rode `npm run estudos:lab -- validar` e confira variáveis e renderização.
4. Rode `npm run estudos:lab -- plano matriz-aula --rodada <data>-v1`. Para usar a versão nova sem editar a matriz, acrescente `--prompt <nova-versao>` com `rodar`; para torná-la a versão padrão, mude `PROMPT_EXPERIMENTAL_ATUAL` em `lab/experimentos.ts`.
5. Importe o baseline do ChatGPT com `importar`, depois rode `cegar`, avalie, e rode `relatorio --revelar`.

Os prompts `v0-rascunho` são **rascunhos** para validar a infraestrutura, não a proposta pedagógica.

## Terceira rodada (Curriculum Engine)

Os componentes Curriculum Architect e Curriculum Reviewer têm um laboratório próprio em `server/estudos/lab/r3/` (`npm run estudos:lab -- r3 ajuda`). Ele reaproveita o executor, o ambiente custom, a proteção de interpolação e o `gravar()`.

- **Pacote externo:** prompts, contratos, fixtures e rubricas ficam preservados byte a byte em `r3/pacote/`, com o `SHA256SUMS` original, e cada uso confere a hash.
- **Validação:** cada execução grava o JSON extraído sem reserializar e a validação estrutural e semântica determinística (`validacao.json`), separada do julgamento pedagógico.
- **Exportação:** o pacote identificado (`para-avaliacao-externa-curriculo.md`) e o cego (`cego-r3/`, com fichas vazias) ficam na rodada, e a chave fica fora do cego.
- **Mutações para o revisor:** são determinísticas, e o gabarito fica fora da entrada.
- **Registro das avaliações integrais:** `integrar-avaliacao` confere cada evidência literal contra a resposta original.
- **Avaliação da R3A:** `r3 importar-fichas` confere as fichas externas (totais, JSON Pointers, trechos, IDs, matriz × âncoras) sem alterá-las.
- **R3B:** `r3 preparar-r3b` congela as referências e traduz o plano externo (guardas de valor anterior, edição textual mínima, hash canônico); `r3 exportar-r3b` gera os pacotes do revisor com o gabarito em arquivo separado.

Detalhes, hashes e resultados estão em [RODADA-R3.md](RODADA-R3.md).

## Limitações conhecidas

- **Uma amostra por variante.** Sem repetição não há medida de variância. Para medir variância, rode a mesma variante em rodadas diferentes.
- **F não foi executado.** A única API de chat do app é o Gemini das Notícias (SDK próprio, fora da factory de motores). Usá-lo exigiria um motor novo e gasto na chave do usuário. Qualquer provedor entra hoje por `importar`.
- **A entrada visível do Codex é uma reconstrução** com `codex debug prompt-input`, não a requisição HTTP interceptada.
- **O texto do system prompt do Claude Code** não é exposto; só os tokens.
- **O custom do Codex** mantém as ferramentas de orquestração, o papel multiagente, o `environment_context` e as instruções de permissão. O CLI 0.172 não oferece mecanismo oficial para removê-los.
- **O modelo efetivo do Codex** vem do `-m` passado ou do `config.toml`. Os eventos do `codex exec` não informam o modelo.
- **Busca na web.** Os benchmarks controlados rodam sem busca (padrão de toda variante nova):
  - Codex: `-c web_search="disabled"` por execução, sem tocar o `config.toml`;
  - Claude Code: `--tools ""`.

  A busca hospedada do Codex não aparece em `codex debug prompt-input`. As rodadas R1 e R2A rodaram com a busca no padrão do CLI (na R2A, o sol custom fez 3 buscas), e as variantes R1 e R2A continuam assim para serem reproduzidas como foram. A produção não mudou. O relatório mostra a condição e o número de buscas de cada execução.
- **Timeout mínimo de 10 min** em todas as execuções (a produção usa 6 min na aula). Isso não muda o conteúdo.
- **O juiz automático** é rascunho (`prompts/avaliacao/juiz-v1.md`, que pede também os achados) e não foi calibrado contra avaliações humanas.
- **Exemplos Terraform não executados nesta máquina:** o CLI não está instalado e o laboratório não baixa binários. `verificar` roda os casos assim que houver um binário (`--terraform`).
- **Currículos fixos de `mandarim` e `sistemas-distribuidos`** foram escritos à mão só para fixar o módulo. Não são gabarito.
