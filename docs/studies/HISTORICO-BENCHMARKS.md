# Histórico dos benchmarks do Learning Engine e laboratório

Síntese das avaliações que fundamentaram as escolhas de prompts, contratos, motores e arquitetura do Estudo guiado ([`LEARNING-ENGINE.md`](LEARNING-ENGINE.md)), e como usar o laboratório para avaliações futuras.

O material original (relatórios por rodada, pacotes externos espelhados, fichas, avaliações integrais, evidências e conferências programáticas) foi retirado da árvore. Ele continua consultável no histórico Git até o commit `191fc2e`, em `server/estudos/lab/avaliacoes/`, `server/estudos/lab/r3/pacote-*/` e `docs/studies/` (`AI-QUALITY-AUDIT.md`, `AI-BENCHMARK.md`, `RODADA-R2.md`, `RODADA-R3.md`).

## Natureza das avaliações (vale para tudo abaixo)

- Avaliações **externas assistidas por IA** (ChatGPT), com rubrica do laboratório e cegamento parcial. **Não** são aprovação humana independente.
- **Uma amostra por condição:** nada mede variância; nenhuma diferença marginal tem causalidade forte.
- Revisão estática e documental: os exemplos de Terraform não foram executados (sem binário; o laboratório não baixa binários).
- Meta preliminar de 85/100. Atingi-la não significa prontidão para produção.
- **Erro técnico material é eliminatório**: muda o que o estudante aprenderia ou faria (previsão, gabarito, comando ou configuração errados), independentemente da nota.

## Linha do tempo e decisões

### Auditoria inicial (Estudo livre, 2026-11-27)

Diagnóstico da distância entre o tutor do caderno e uma masterclass de referência no ChatGPT. Causas prováveis, em ordem de impacto:
1. o tutor rodava dentro de um agente de programação (≈ 72 KB de instruções do Codex com prioridade de *developer*, com regras de estilo contrárias ao ensino);
2. saída curta por construção (JSON de muitos campos; aula de poucas centenas de palavras; micro-turnos);
3. nenhuma continuidade entre aulas;
4. instruções do app contaminando o perfil do aluno (textos na primeira pessoa);
5. cobertura limitada para objetivos avançados e sem busca;
6. apresentação estreita, sem listas aninhadas nem Mermaid;
7. pedido do aluno cortado.

Decisões que saíram daí: ambiente **custom** com instruções-base neutras, prompts externos congelados, contratos mínimos, aula rica e, depois, o Estudo guiado como modo próprio.

### R1: influência do ambiente (2026-11-27)

Codex native × Codex custom × Claude custom, aula e material de prática, cenário Terraform, prompts de produção.

| Execução | Nota |
|---|---|
| Aula · Codex native / custom / Claude custom | 70 / 79,5 / 70,5 |
| Material · Codex native / custom / Claude custom | 68,5 / 72 / 79 (reprovada: erro material de ordem lexical) |

Conclusão: o ambiente custom ajuda; o texto dos prompts de produção era o limite principal.

### R2: prompts pedagógicos V1 externos (2026-11-27 a 28)

Prompts `aula-completa.v1` e `material-pratica.v1`, escritos externamente e preservados byte a byte; contexto estruturado separando declarado, evidência e hipótese.

- **R2A (aula):** sol native 83, sol custom 89, astra custom 91, Claude opus custom 87 (reprovado por erro material). A busca na web estava no padrão do CLI e só o sol custom a usou.
- **R2C (material de prática com a mesma aula congelada):** as quatro aprovadas qualitativamente (85,5–89,5 na rubrica especializada), sem erro material.
- **R2B (serialização):** Markdown × `{conteudoMarkdown}`, busca desabilitada. Astra 92 × 91; sol 84,5 × 88,5. Sem degradação sistemática pelo envelope JSON mínimo; os envelopes passaram em todas as verificações funcionais.

Decisões:
- o envelope **`{conteudoMarkdown}`** vira o contrato de persistência da aula (prompt `aula-completa.v1-json`, que muda só a instrução de serialização);
- **busca desabilitada** nos benchmarks controlados e no ambiente de produção;
- candidatos: Lesson Author no Codex astra custom; Practice Designer no Codex sol custom.

### R3: Curriculum Engine (2026-11-28)

Curriculum Architect V1 e Curriculum Reviewer V1 (pacote externo), cinco cenários (Terraform, mandarim, backend de jogos, sistemas distribuídos, escopo curto).

- **R3A (arquiteto):** mandarim sol 86, mandarim astra 82,5, Terraform sol 80, Terraform astra 81. Nenhum erro material; granularidade e conceitos novos introduzidos em workshops eram os pontos fracos.
- **R3B (revisor):** mutações controladas e determinísticas sobre currículos congelados (remoção de competência e unidade, dependência posterior, troca de calibração). Doze revisões avaliadas, 77–93; o revisor detecta problemas estruturais e de calibração com evidência literal e JSON Pointer.
- **V1 × V1.1 do Architect:** V1.1 (derivado com acréscimos de redação) melhorou granularidade e roteamento nos dois motores (astra 80 → 87, sol 81,5 → 88), sem perda material de cobertura. Nuvem concreta e ecossistema seguiram insuficientes.
- **Viabilidade (V1.1, uma geração por cenário):** mandarim 86,5, escopo curto 91,5, backend de jogos 89. Contratos válidos, zero erros e avisos semânticos.

Decisões:
- **Architect V1.1** liberado como candidato para integração (sol custom medium; astra como alternativa em escopo curto); **Reviewer V1** em sol custom medium;
- avaliação isolada do Architect encerrada; sem novas comparações de motores por diferenças marginais.

### Integração e masterclass vNext (2026-11-28)

- Prompts externos novos importados como versões independentes: correção, Diagnostic Designer, Workshop Designer, Learning Assessor, Technical Reviewer, Interactive Tutor e Initial Calibration.
- Smoke real por fase (uma execução por caso, base descartável): prática, workshop, avaliação por critério, revisão técnica (inclusive bloqueando uma cópia com erro injetado), tutor e calibração funcionaram como especificado.
- **Masterclass vNext:** aula rica, autoria externa e candidatos Architect V1.2 e Lesson Author V1.1 (+ V1.1-json pela mesma regra de serialização). Teste focal de effort (astra medium × high): saídas equivalentes em tamanho e validade; o Codex reportou zero tokens de raciocínio nos dois braços, então o efeito do effort não foi confirmado.
- **Responses API via Sign in with ChatGPT:** amostras isoladas da aula V1.1 (inclusive com verbosity alta) foram válidas, mas uma amostra por condição não justificou trocar o padrão. A autoria segue no Codex; o ChatGPT fica como alternativa explícita.

### Granularidade, V1.3 e planejamento por fases (2026-11-29)

- **Architect V1.3 e Reviewer V1.1:** redação aprovada inserida literalmente (diffs só de acréscimo). Numa formação extensa, o V1.3 subiu de 37 para 43 unidades, mas não decompôs: manteve forma uniforme (4 conceitos por aula) e aumentou a densidade.
- **Capacidade técnica** não era o limite: schema sem limites, validador e interface testados com 200 unidades, revisor recebendo o currículo integral.
- **Hipótese:** uma única chamada que decide a estratégia e especifica dezenas de unidades comprime a especificação. Daí o **planejamento por fases** (Planner + Phase Designer + composição determinística).
- **Piloto do Phase Designer** numa fase delimitada: piloto 91, aula de validação gerada a partir da fase expandida 88, contratos 94. Direção aprovada; contratos e prompts finais aprovados com ajustes.
- **Uso real:** uma formação extensa gerada por fases foi composta, revisada e aprovada. Ajustes pontuais foram feitos por emenda versionada de fase e as referências narrativas passaram a ser resolvidas na composição. As pendências pedagógicas daquela formação ficam registradas no próprio tópico.

### Consolidação das versões (2026-11-30)

Produção passou a manter uma versão por agente: Curriculum Architect V1.3 (planejamento direto), Curriculum Reviewer V1.1, Lesson Author V1.1-json no app e V1.1 em Markdown na autoria externa. As versões Architect V1.1/V1.2, Reviewer V1 e Lesson Author V1.0-json/V1 foram aposentadas. As que ainda servem a comparações (Architect V1.1, Lesson Author V1 e V1-json, Reviewer V1 do pacote R3) ficaram no laboratório; as demais, no histórico Git, com hash e commit em `PROVENIENCIA.json`.

### Encerramento

A investigação de benchmarks está encerrada. As melhorias pedagógicas seguintes devem vir da experiência real de estudo, não de novas rodadas comparativas.

## Limitações e variáveis não controladas

- Uma amostra por variante; prompt e contexto mudaram juntos entre R1 e R2.
- Diferenças inevitáveis entre motores: família de modelo, escala de effort, mecanismo de schema, stdin × argumento, contagem de tokens e o contexto residual de cada CLI no ambiente custom (o Codex mantém ferramentas de orquestração, papel multiagente, `environment_context` e instruções de permissão; não há mecanismo oficial para removê-los).
- A entrada visível do Codex é uma reconstrução (`codex debug prompt-input`), não a requisição interceptada; o system prompt do Claude Code não é exposto.
- A aula de referência da R2C foi gerada por uma das variantes avaliadas.
- Estado de aprendizagem rico não foi testado.
- O juiz automático do laboratório é rascunho e não foi calibrado.

## Laboratório (para avaliações futuras)

`npm run estudos:lab -- <comando>`; código em `server/estudos/lab/`; resultados **só locais**, em `docs/studies/benchmark/` (ignorado pelo git; `RICKOS_LAB_SAIDA` muda o destino).

**Garantias**
- Banco temporário em toda execução: o CLI cria `RICKOS_DATA_DIR` temporário antes de importar o servidor; o executor recusa rodar fora dele.
- Nenhuma configuração global do Codex ou do Claude Code é alterada: tudo por argumento.
- Codex em `-s read-only` num diretório vazio; Claude Code sem ferramentas e sem MCP.
- Toda chamada passa pelo gateway, pela chamada `estudos.laboratorio` do catálogo.
- `redigir()` antes de gravar: caminhos pessoais viram `~`, `<lab>` e `<tmp>`; padrões de credencial viram `[REDIGIDO]`; as regras de comando aprovadas que o Codex injeta no contexto são omitidas.
- O laboratório lê os prompts e contratos de produção das fontes congeladas (`shared/prompts/estudos/v2/fontes/`); a produção nunca lê o laboratório.

**Dimensões:** cenário (`lab/cenarios/*.json`, que separam conhecimento atual, adjacente, objetivo e restrições declaradas), operação (`curriculo`, `aula`, `tutor`, `pratica`), motor, modelo, effort, ambiente (`native`/`custom`), instruções-base, prompt (`producao` capturado do fluxo real, `v0-rascunho`, `v1-externo`, `v1-externo-json`) e contrato (`schema-producao`, `markdown-livre`, `curriculo-v0`, `json-markdown`).

**Comandos principais**

```bash
npm run estudos:lab -- listar | validar | residual [--com-claude]
npm run estudos:lab -- rodar --variante <id> --cenario <id> --operacao <op> [--rodada nome] [--seco] [--modelo m] [--effort e] [--ambiente custom] [--prompt versão] [--contrato c]
npm run estudos:lab -- plano <id> [--rodada nome] [--seco]
npm run estudos:lab -- importar --rodada <r> --cenario <id> --operacao <op> --arquivo <resposta.md> --fonte <ChatGPT> --modelo <como aparecia>
npm run estudos:lab -- cegar | juiz | relatorio [--revelar] | exportar | envelope --rodada <r>
npm run estudos:lab -- verificar --rodada <r> --caso <arquivo.json|nome em verificacoes/> --terraform <binário> [--seco]
npm run estudos:lab -- r3 conferir | rodar --plano <p> | mutar ... | exportar ... | exportar-r3b ...
```

Cada execução grava, na pasta da rodada: configuração efetiva, o prompt exato, argumentos, variáveis, entrada visível ao modelo (só local), saída bruta, resposta legível e indicadores automáticos (que não são nota). A avaliação externa de uma rodada, quando houver, fica em `avaliacao-externa.json` dentro da pasta da rodada.

**Rubrica (0–100):** profundidade, abrangência, progressão, precisão, exemplos, calibração, prática e clareza, com pesos por operação, achados obrigatórios e a regra eliminatória. A R3 tem rubrica própria de currículo (cobertura, calibração, sequência, profundidade, granularidade, competências, aplicações, clareza) e de revisor.
