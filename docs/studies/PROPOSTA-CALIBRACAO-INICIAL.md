# Proposta técnica: calibração inicial antes do currículo (Estudo guiado)

Status: **proposta para revisão** (2026-11-28). Nada estrutural foi implementado. Prompts congelados, contratos e currículos existentes não foram alterados.

## 1. O que causa o fluxo invertido hoje

O diagnóstico depois da aprovação não é um acidente de interface. Ele resulta de três peças combinadas.

| # | Peça | Evidência | Efeito |
|---|---|---|---|
| 1 | **Perfil chega ao Architect só com declarações.** O contrato já prevê mais: `perfil_estudante` é "Declarações, evidências, hipóteses e ausências separadas". | `recortes.ts` → `dadosBaseCurriculo` envia `PerfilV2.perfil`; `evidencias` e `hipoteses` ficam sempre `[]` (só a criação e a edição gravam o perfil, e só o declarado) | — |
| 2 | **O Curriculum Architect V1.1 (congelado) faz o que o prompt manda.** Linha 30: "Se faltarem dados, use o menor conjunto de hipóteses razoáveis, **proponha diagnóstico** ou ponte condicional". Linha 38: "o que é apenas declarado pode orientar uma checagem". | `curriculum-architect.v1.1` | com perfil só declarado, abre a formação com uma unidade diagnóstica |
| 3 | **O "Continuar" força o diagnóstico.** `recomendar()` escolhe *qualquer* diagnóstico pendente, mesmo um localizado no meio do currículo, antes de aulas e prática. | `server/estudos/v2/fluxo.ts:400–401` ("Comece pelo diagnóstico…") | — |

O Curriculum Reviewer V1 reforça o padrão. A linha 35 audita "retomada quando domínio não estiver demonstrado", e sem evidência nada está demonstrado.

O Diagnostic Designer V1 **não pode** rodar antes do currículo:
- a entrada `<unidade>` é a "especificação íntegra da unidade, com IDs e referências de critérios fornecidas pelo sistema";
- a saída `unit-execution.v1` é presa a essa unidade.

Usar uma unidade sintética seria abusar do contrato. Os critérios inventados não existiriam no currículo depois.

## 2. Fluxo proposto

```
Novo estudo guiado
 └ briefing (formulário + "Preencher com minha base de conhecimento")            [existe]
 └ CALIBRAÇÃO INICIAL                                                            [novo, opcional]
     portão determinístico (sem IA) ── iniciante declarado / nada a calibrar ──► pula
     └ Initial Calibration: "planejar" ── suficiente ─────────────────────────► perfil calibrado
                                        └ incertezas relevantes ► até 3–5 sondas curtas (pular sempre possível)
                                                                  └ "interpretar" ► perfil calibrado
 └ Curriculum Architect → Reviewer → correção → aprovação                        [existe]
 └ Continuar → primeira aula (introdução)                                        [regra ajustada]
 └ aprendizagem contínua; diagnósticos só localizados                            [Diagnostic Designer preservado]
```

Chamadas de IA antes do Architect:
- **0:** o portão pula;
- **1:** o planejamento conclui que basta;
- **2:** houve sondas, mais a interpretação.

Hoje, o diagnóstico depois da aprovação custa 1 chamada (Diagnostic Designer), mais a avaliação, mais uma possível reformulação do currículo (Architect, Reviewer e correção, com 3 chamadas pesadas). O objetivo é cortar essa reformulação.

## 3. Componentes

### 3.1 Portão determinístico (sem IA)

Decide se **oferece** a calibração. Ela é sempre opcional e pulável.

- **Pula** (e diz por quê):
  - não há conhecimento específico declarado, ou ele é de iniciante ("nunca", "do zero", "iniciante", "nenhum", "não sei");
  - e não há experiência adjacente relevante aprovada no briefing.
  
  O perfil registra a ausência como **ausência**, não como hipótese de domínio.
- **Oferece:** quando há conhecimento específico declarado não trivial, experiência adjacente forte (linhas "Experiência: …" do briefing) ou declarações conflitantes.
- Não usa nenhuma IA por tecla nem ao abrir a tela.

### 3.2 Initial Calibration (componente novo: prompt e contrato externos)

**Contrato proposto `initial-calibration.v1`**, com duas operações do mesmo prompt (`operacao`), ou dois prompts irmãos se a revisão externa preferir.

**`planejar`**
- **Entrada:**
  - `idioma_explicacao`, `tipo_estudo`, `idioma_alvo`, `pedido_original`, `objetivo_formacao`;
  - `perfil_estudante`: o declarado do briefing aprovado;
  - `restricoes_e_preferencias`;
  - `evidencias_anteriores` (§3.5): só as selecionadas pelo estudante.
- **Saída (JSON):**
  ```jsonc
  {
    "status": "suficiente" | "sondar",
    "pontoDePartida": {
      "resumo": "…",
      "porArea": [{ "area": "…", "situacao": "declarado|experiencia|hipotese|ausente", "base": "trecho do perfil" }]
    },
    "incertezas": [{ "id": "I1", "descricao": "…", "impactoNoCurriculo": "o que muda no plano conforme a resposta" }],
    "sondas": [{
      "id": "S1", "incertezaId": "I1",
      "formato": "pergunta|tarefa-curta",
      "enunciadoMarkdown": "…", "tempoEstimadoMin": 2,
      "oQueDiscrimina": "…"           // interno: não aparece antes da resposta
    }],
    "hipotesesDeTrabalho": ["…"]      // usadas se o estudante pular
  }
  ```
- **Regras do prompt** (a elaborar externamente):
  - sondar só incertezas que **mudariam o plano**;
  - no máximo 3–5 sondas e cerca de 10 minutos no total;
  - proporcionais ao que foi declarado; nunca presumir avançado;
  - nada sobre conteúdo que o estudante declarou não conhecer;
  - nunca atribuir domínio;
  - em idioma, não declarar fala nem escuta avaliadas a partir de texto.

**`interpretar`**
- **Entrada:** o plano, mais as respostas literais (ou "pulada" por sonda).
- **Saída:**
  ```jsonc
  {
    "evidencias": [{ "area": "…", "observacao": "…", "sondaId": "S1", "trechoLiteral": "…", "forca": "fraca|moderada" }],
    "hipoteses": ["…"], "ausencias": ["…"],
    "pontoDePartida": { "resumo": "…", "porArea": [ … ] }
  }
  ```

**Validadores do sistema** (código, não prompt):
- `trechoLiteral` é substring da resposta;
- `sondaId` existe;
- os limites de quantidade valem;
- sonda pulada não gera evidência;
- força máxima "moderada": calibração não é domínio de critério.

**Motor sugerido:** sol custom com effort `low` ou `medium`, decidido na revisão externa. São interações curtas.

### 3.3 Integração com o Architect, sem alterar o prompt congelado

- **Destino do resultado:** uma nova versão do perfil (`study_v2_profiles`, origem `calibracao`). Preenche:
  - `perfil.evidencias`, cada uma com a etiqueta "calibração inicial, AAAA-MM-DD, resposta do estudante, não é domínio demonstrado";
  - `perfil.hipoteses`;
  - `perfil.ausencias`, uma chave nova dentro do JSON do perfil, que o contrato já descreve.
- **Pontos de partida por área:** vão como linhas de `perfil.evidencias` ou `perfil.hipoteses`, conforme a situação.
- **Architect e Reviewer** passam a receber as quatro classes separadas, exatamente como o contrato descreve. Nenhuma mudança de prompt.

### 3.4 Dados e Learning State: sem migração (v48)

- **Execuções:** `study_v2_runs`, com operação `calibracao` e `requestKey` `calibracao:<topicUid>:<perfilVersao>:<planejar|interpretar>`. Cache, cerca e cancelamento ficam como hoje.
- **Sessão:** `study_v2_events` (`calibracao-plano`, `calibracao-resposta`, `calibracao-resultado`). Eventos não exigem currículo; artefatos exigem `curriculumId`, por isso não são usados aqui.
- **Learning State:** a projeção **não muda**. Calibração não gera evento `avaliacao` e nunca promove critério.
- **Depois da aprovação:** a calibração continua visível como histórico do perfil.

### 3.5 Evidências anteriores (fase 2)

São competências **demonstradas** (projeção) em **outros estudos guiados**. Entram como uma fonte a mais no "Preencher com minha base de conhecimento", com origem (estudo, critério e data), selecionadas pelo estudante.

É a única classe que pode dizer "demonstrado", e só para o critério do outro estudo. Estudo livre (cartões e notas) não conta como evidência de domínio.

### 3.6 Diagnósticos durante a formação

- **Diagnostic Designer:** preservado, sem mudança.
- **`recomendar()`** (mudança de código, não de prompt):
  - deixa de puxar qualquer diagnóstico pendente para o topo;
  - recomenda um diagnóstico só quando ele é a **próxima unidade na ordem** do currículo (com os pré-requisitos atendidos) ou quando existe retomada ou dificuldade registrada que o envolva;
  - para perfil calibrado como iniciante, um diagnóstico inicial fica disponível ("opcional") e o "Continuar" aponta a primeira aula.
- **Currículos existentes:** não são alterados. Só a recomendação muda, e isso também vale para eles. **Decisão pedida (§6, item 3).**

### 3.7 Experiência inicial

- Depois da aprovação, o "Continuar" leva à **primeira aula**.
- Garantir que ela seja uma introdução que desperte interesse depende de como o currículo começa (decisão do Architect). Não dá para resolver injetando instruções do sistema no `pedido` do estudante, porque o prompt proíbe tratar escolhas do sistema como decisões do estudante.

## 4. O que precisa de elaboração externa

1. **Prompt e schema `initial-calibration.v1`** (§3.2). É necessário: nenhum prompt existente cobre a calibração antes do currículo.
2. **Curriculum Architect V1.2 e Curriculum Reviewer V1.1** (derivados). **Só se** o teste mínimo do §5 mostrar que o V1.1, mesmo com perfil calibrado, continua abrindo a formação com diagnóstico. O delta proposto:
   - um bloco opcional `<calibracao_inicial>` (resultado, ou "pulada pelo estudante");
   - unidades diagnósticas **só com finalidade localizada e justificada**: lacunas antes de um aprofundamento, dificuldade observada, retenção, pré-requisitos de fase avançada, retomada ou recalibração. Nunca automaticamente como primeira unidade;
   - para iniciante ou com conhecimento básico declarado, a primeira unidade é introdução e ensino;
   - no Reviewer: um diagnóstico sem finalidade localizada é um achado; ausência de diagnóstico inicial, com calibração registrada, não é.

## 5. Plano de implementação (após aprovação)

| Fase | Entrega | Depende de |
|---|---|---|
| C1 | `recomendar()` sem diagnóstico forçado; portão determinístico; perfil com `ausencias`; interface de calibração com estado "pulada" (o estudante pode pular e gerar como hoje) | nada (código) |
| C2 | Initial Calibration: catálogo, executor, validadores, eventos, versão do perfil; UI com sondas (texto), resultado antes do Architect e "o que vai para o arquiteto" | prompt e schema externos |
| C3 | Teste mínimo, **sem benchmark**: 2 casos reais (Terraform com experiência intermediária e mandarim iniciante), 1 execução cada. Verifica se o V1.1 ainda abre com diagnóstico | C2 |
| C4 | Architect V1.2 e Reviewer V1.1, se C3 indicar | prompts externos |
| C5 | Evidências anteriores de outros estudos guiados no briefing | C2 |

O teste de C3 compara só o essencial:
- a primeira unidade é aula ou diagnóstico;
- as incertezas da calibração aparecem no currículo como pontes ou retomadas condicionais;
- nada foi presumido como domínio.

## 6. Decisões pedidas

1. **Calibração:** duas operações de um prompt (`planejar`/`interpretar`) ou dois prompts? Qual motor e effort?
2. **Limites das sondas:** 3–5 e cerca de 10 minutos?
3. **`recomendar()`:** aplicar a nova regra também aos estudos guiados existentes? Só muda a ordem de recomendação; currículo e dados ficam intactos. A recomendação aqui é sim.
4. **Ordem das fases:** C1 já, enquanto o prompt externo é elaborado?
