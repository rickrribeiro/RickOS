# Masterclass vNext: aula rica, autoria externa e prompts candidatos

Pacote externo `rickos-masterclass-vnext.zip`, preservado em `server/estudos/lab/r3/pacote-masterclass-vnext/` pelo importador do laboratório. Os 10 arquivos conferem com o `SHA256SUMS` e a redação não alterou nenhum byte.

A referência de qualidade é a aula de Terraform que o estudante avaliou como 10/10 no ChatGPT. O arquivo `referencia/terraform-introducao.md` é uma **adaptação portátil** dessa aula: os SVGs e controles do ChatGPT viraram Mermaid e `study-block`. A adaptação não foi gerada pelo Codex nem executada, e é usada só para testar o renderizador e comunicar o estilo. Ela nunca entra no prompt de um experimento.

## Fase 1: renderizador da aula rica (sem IA)

O renderizador é `renderMarkdown(md, { rico: true })` (`src/modules/estudos/markdown.tsx`), com componentes em `src/modules/estudos/aula/` e lógica pura em `shared/aulaRica.ts`.

O modo rico vale para:
- as aulas do estudo guiado, geradas ou importadas;
- a prévia da importação.

Os demais usos do `renderMarkdown` não mudam: Estudo livre, Home, Projetos, Prompt Runner e os outros módulos.

| Recurso | Como |
|---|---|
| Código | Fence com linguagem: rótulo, botão copiar e realce feito à mão por tokens. Gramáticas: HCL, TS/JS, Python, shell, YAML, JSON e diff; o resto fica em texto. O realce não perde nem altera caracteres (teste) e o código nunca é executado. A rolagem horizontal fica só dentro do bloco. Código acima de 20 mil caracteres fica sem realce. |
| Mermaid | `mermaid@12.3.0`, carregado sob demanda: só baixa quando a aula tem diagrama. São três barreiras, descritas abaixo. Os diagramas ganham "Ampliar" (Esc fecha) e "Ver o texto do diagrama". |
| study-block | Contrato `study-block.v1` do pacote: `comparison` (2 a 3 colunas no desktop, empilhadas no celular) e `quantity-delta` (dois sliders acessíveis e o cálculo fixo do app). O validador manual segue o schema campo a campo (o teste deriva os casos do schema congelado). Também confere min < max, os valores dentro do intervalo e um orçamento de 8 kB por bloco. Strings são mostradas como texto. A exploração não grava nada nem vira evidência. Bloco inválido mostra o fonte escapado com um aviso discreto. |
| Callouts | `> [!NOTE]`, `[!TIP]`, `[!IMPORTANT]`, `[!WARNING]` e `[!EXAMPLE]`, com Markdown dentro. Um marcador desconhecido vira citação comum. |
| Autoverificação | O título "Soluções…", "Respostas comentadas" ou "Gabarito" fica recolhido em `<details>`. |
| Orçamento | No máximo 15 diagramas e 12 study-blocks por aula. Acima disso, o excedente aparece como fonte. |

As três barreiras do Mermaid:
1. **Filtro do fonte** (`validarMermaid`):
   - só são aceitos `flowchart`/`graph`, `sequenceDiagram`, `stateDiagram-v2` e `erDiagram`;
   - são recusados diretiva `%%{}`, frontmatter, HTML, entidades, `javascript:`/`data:`, links, `click`/`call`, `style`/`classDef`/`class`/`:::` e ícones;
   - limite de 6 mil caracteres e 150 linhas.
2. **Configuração**: `securityLevel: 'strict'`, `htmlLabels: false` (sem `foreignObject`), `suppressErrorRendering`, `maxTextSize` e `maxEdges`, renders em fila com timeout de 5 s. O tema vem das variáveis CSS e é redesenhado quando o tema ou a skin mudam.
3. **Sanitização do SVG** (`dompurify@3.4.18`): sem `script`, `a`, `foreignObject`, `image`, `use`, animação nem atributos `href`/`src`/handlers. Hooks removem CSS com `@import` ou `url()` que não seja `#local`. O SVG entra no DOM como fragmento sanitizado, sem `innerHTML` com texto da IA.

Se qualquer barreira falhar, a aula mostra o texto original do diagrama e um aviso, sem perder o resto da aula.

**Outras chamadas de IA:** `mdParaContexto` descreve cada study-block em texto para Practice Designer, Learning Assessor, Technical Reviewer e Tutor. Mermaid continua como fence, que já é texto. Uma aula sem study-block chega byte a byte igual, então o hash de entrada das aulas antigas não muda.

**Verificado:**
- testes `aula-rica.test.ts` (15);
- capturas em instância isolada com a referência importada:
  - desktop 1440 px nos temas escuro e claro e celular 390 px;
  - sem rolagem horizontal da página;
  - nenhum erro de console;
  - os 8 SVGs sem conteúdo ativo.

## Fase 2: gerar fora e importar a aula (sem IA no app)

Fica na própria unidade de aula, em "⇄ Gerar fora do rickOS e importar a aula" (`AutoriaExternaV2.tsx`, `server/estudos/v2/autoriaExterna.ts`). Não há segundo módulo.

**Exportar:**
- O briefing usa o **mesmo recorte de produção** do Lesson Author (`dadosAula`): perfil deste estudo, posição no currículo ativo, especificação da unidade, estado e pedido.
- Esse recorte vai no prompt externo congelado em **Markdown puro**: `aula-completa.v1.1` por padrão, `aula-completa.v1` opcional.
- Não vão memória pessoal, notas, gabaritos, segredos nem outros estudos. O teste confere a ausência de nota e de gabarito presentes no tópico.
- O estudante vê o prompt integral antes de copiar ou baixar. O `.md` baixado tem um cabeçalho com currículo, unidade, prompt e o sha256 do briefing.
- Não há automação do navegador nem API paga.

**Importar:**
- O estudante cola o texto ou envia um `.md` e vê a prévia no **mesmo renderizador**.
- A normalização remove só BOM, CRLF e a cerca ```markdown em volta do documento inteiro.
- Depois da confirmação explícita, a aula vira uma **versão nova imutável** da unidade.
- A cerca de concorrência recusa a importação se o currículo ativo mudou desde que a tela abriu.

**Proveniência, sem migração (schema v48):**
- `study_v2_artifacts` recebe `promptId = 'importacao-externa'`, `runId = NULL` e `inputHash = externo:<sha do briefing ou do conteúdo>`.
- O evento `aula-importada` (`study_v2_events`) guarda a origem declarada (texto livre, opcional), o briefing vinculado (se foi copiado na mesma tela), o sha256 e os ajustes de normalização.
- Não há modelo, execução nem revisão inventados.
- A leitura mostra "Versão N · importada (origem) · sha256 … · não gerada nem revisada pelo rickOS".

**Nunca sobrescreve:**
- Se a unidade já tem versão atual, a importada fica disponível e espera "Usar esta versão", a mesma regra das regenerações.
- Conteúdo repetido não cria versão nova.

**Funciona como uma aula gerada:**
- prática (o Practice Designer recebe a versão escolhida), avaliação, cartões, revisão técnica, tutor e continuidade;
- importar não demonstra domínio nem conclui a unidade;
- a exportação e a restauração do estudo levam a aula e o evento, sem referência pendurada.

**Verificado:** testes `v2-autoria-externa.test.ts` (5) e demonstração na interface (prévia no desktop e no celular, confirmação, "versão atual não mudou").

## Fase 3: prompts candidatos

**Bases:** as duas têm os hashes exigidos pelo pacote.

| Base | Arquivo | sha256 |
|---|---|---|
| Architect 1.1 | `derivados/curriculum-architect-v1.1/curriculum-architect.v1.1.md` | `1c5d669a…` |
| Lesson Author 1.0 | `prompts/v1-externo/aula-completa.v1.md` | `694500e8…` |

Os diffs do pacote, aplicados às bases, reproduzem os derivados byte a byte. O teste faz isso com um aplicador próprio.

**Lesson Author 1.1-json:**
- Arquivo: `derivados/aula-completa-v1.1-json/`.
- É a 1.1 com a **mesma** troca de serialização que gerou a 1.0-json na R2B: a aula continua em Markdown, agora enriquecido, dentro de `{conteudoMarkdown}`, o envelope que o executor já usa.
- O teste prova que a regra reproduz a derivação antiga.
- Há manifesto, diff e hashes.

**Catálogo:**
- `estudos.v2.arquitetoV12`: sol, com as mesmas configurações do Architect.
- `estudos.v2.aulaV11`: astra, com `study_v2_aula_v11_model`/`_effort` próprios (medium por padrão, high configurável sem mexer em mais nada).
- Os dois estão no MANIFESTO do guardrail, com nomes nos 3 idiomas.

**Escolha explícita:**
- A operação continua `arquiteto`/`aula`; o pedido leva a chamada candidata (`VERSOES_PROMPT_V2`).
- O padrão é a produção: Architect 1.1 e Lesson Author 1.0.
- Os seletores ficam ao lado de "Gerar currículo" e em "Versões e regeneração" da aula, com preferência por estudo neste navegador.
- O `promptId` real fica no run e no artefato. Nada troca sozinho, e currículos e aulas existentes não mudam.

**Intactos:** schema curricular, envelope da aula, Practice Designer, Reviewer, Tutor, Technical Reviewer, Assessor, Workshop e Diagnostic. O teste confere os hashes.

## Fase 4: teste focal de esforço

Script `server/estudos/v2/testeEsforco.ts`. Roda só com `RICKOS_DATA_DIR` descartável:
- o mesmo prompt efetivo (fixture do pacote + Lesson Author 1.1-json), contrato, ambiente custom (instruções neutras, sem ferramentas, MCP, skills nem busca) e modelo `gpt-6.2-astra`;
- só o effort muda: medium × high, em paralelo;
- antes de chamar, confere no catálogo local (`codex debug models`) que os dois esforços existem;
- registra a entrada visível ao modelo só como métricas (nunca o conteúdo injetado);
- grava as duas aulas com rótulos neutros sorteados (`amostra-1`/`amostra-2`), as condições, as métricas e o mapa separado, em `docs/studies/benchmark/masterclass-vnext/` (fora do git).

**Execução de 2026-11-28 (codex-cli 0.172.0):**

| | Amostra 1 | Amostra 2 |
|---|---|---|
| Duração | ~135 s | ~123 s |
| Tokens de entrada / saída | 9.134 / 3.991 | 9.134 / 4.048 |
| Tokens de raciocínio reportados | 0 | 0 |
| Validação do envelope | ok | ok |
| Tamanho | ~17,6 mil caracteres | ~17,4 mil caracteres |
| Recursos visuais | 1 Mermaid, 1 callout, 0 study-block | 1 Mermaid, 1 callout, 1 study-block |

- Qual amostra é medium ou high está só no `mapa-cego.json` local, para a leitura continuar às cegas.
- Os dois braços receberam o mesmo prompt montado e a mesma entrada visível ao modelo. Diferem só `id` e `create_time`; o effort é parâmetro da requisição, não texto.
- **Limitação:** o Codex reportou `reasoning_output_tokens = 0` nos dois braços, então o uso não confirma que o high mudou o raciocínio. O catálogo local aceita os dois esforços e o argumento foi enviado.
- Uma amostra por condição não prova superioridade.

Para comparar as duas no mesmo renderizador, foram importadas com rótulos neutros numa instância isolada. A leitura delas revelou um defeito do renderizador: código dentro de negrito aparecia com as crases literais. Foi corrigido com teste.

## Fase 5 (pendente da avaliação do estudante)

Gerar uma formação real de Terraform com o Architect 1.2, com revisão e aprovação normais, e avaliar a primeira aula e a progressão. Não altera o currículo atual.
