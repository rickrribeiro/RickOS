# Proposta técnica: entrevista pedagógica antes da formação (Study Interview)

Status: **proposta para revisão** (2026-11-28). Nada foi implementado. O prompt será elaborado externamente. Prompts congelados, a calibração inicial (C1–C3) e o Diagnostic Designer ficam como estão.

## 1. Responsabilidades: três conversas diferentes

| Componente | Pergunta que responde | Quando | Saída |
|---|---|---|---|
| **Study Interview** (novo) | *O que* a pessoa quer, *para quê*, com que profundidade, aplicações, preferências, restrições e decisões reservadas | criação assistida do estudo guiado | **proposta de briefing** nos campos existentes, com proveniência |
| **Initial Calibration** (C2, pronto) | *De onde* começar: incertezas sobre o conhecimento atual que mudam o plano | depois do briefing aprovado, opcional, recomendada pelo portão | proposta de ponto de partida (amostras e declarações limitadas) |
| **Diagnostic Designer** (congelado) | lacunas localizadas **dentro** do currículo | unidade diagnóstica com finalidade | sondagem da unidade |

Regras de fronteira:
- **A entrevista não testa conhecimento.** Nada de tarefas ou exercícios: isso é calibração.
- **A entrevista pode perguntar o nível declarado** ("você já usou?", "até onde?"). Essa resposta é **declaração** e alimenta `nivelEspecifico` e "o que já sei".
- **Sem repetição na calibração:** ela recebe o perfil aprovado (o seu contrato já diz "briefing aprovado") e não repete o que foi declarado.
- **Calibração só se necessário:** se a entrevista deixou o ponto de partida claro, o portão recomenda ensino direto.

### 1.1 Duas suficiências diferentes e esclarecimentos (já implementado)

"Suficiente" na calibração quer dizer **suficiente para escolher o ponto de partida**, não suficiente para planejar a formação. O contrato `initial-calibration.v1` já devolve, em qualquer status, `incertezas: [{ id, descricao, impactoNoCurriculo }]`. Usamos isso **sem prompt novo** (commit da camada de esclarecimentos):

- **Esclarecimento opcional:** cada incerteza aparece com "o que muda no plano", antes de gerar (na proposta, no painel do ponto de partida e no "Editar"). É pergunta de contexto ou objetivo, nunca teste.
- **Responder:** a resposta entra no perfil como declaração (`perfil.declarado.esclarecimentos`: pergunta, impacto, resposta, data) e sai das incertezas residuais, **sem chamada de IA**.
- **Em branco:** a incerteza segue **explícita** para o Architect (hipótese em aberto, não decisão escondida).
- **Editar o briefing** preserva os esclarecimentos. Depois de existir currículo, a resposta vale para a próxima geração, e o currículo atual não muda.

Na entrevista, o mesmo mecanismo evita reiniciar:
- se a calibração deixar uma incerteza de contexto que a entrevista não resolveu, ela aparece como esclarecimento;
- opcionalmente, "Conversar sobre isto" abre **um turno** da entrevista com essa incerteza como foco (entrada `incertezas_pendentes`, §3), e não uma entrevista nova;
- respostas diretas não pedem chamada nenhuma.

## 2. Fluxo de interação

```
"＋ Novo estudo" → Estudo guiado
   ├─ Criação direta: o formulário de hoje (+ "Preencher com minha base de conhecimento")
   └─ Criação assistida: "O que você quer estudar?" (uma frase livre)
        └ rascunho de estudo criado (não aparece entre os ativos)
        └ contexto da Base de Conhecimento: busca SEM IA (BM25 da política estudos.briefing)
        └ turno 1..n: a IA mostra o que entendeu + 1–3 perguntas (opções com diferenças, resposta livre, "não sei")
           a cada turno a IA também devolve o rascunho do briefing → "Encerrar e revisar" não custa chamada
        └ "Revisar briefing": o MESMO formulário de hoje, pré-preenchido, com proveniência por campo
           (declarado por você · da sua base de conhecimento · sugerido pela IA), editável
        └ "Criar estudo" → perfil v1 (origem "entrevista") → Ponto de partida (portão/calibração) → Architect → …
```

- **Turnos:** sem número mínimo. A IA sinaliza quando já tem o suficiente. O estudante pode encerrar a qualquer momento.
- **Escopo:** a conversa nunca gera, altera ou aprova currículo.

## 3. Contrato proposto `study-interview.v1` (para elaboração externa)

**Entrada** (variáveis controladas pelo servidor):
- `intencao_inicial`: texto literal do estudante;
- `idioma_explicacao`;
- `conversa`: turnos anteriores (papel, texto, ids);
- `briefing_atual`: campos já preenchidos, com proveniência; vem do turno anterior ou do formulário;
- `base_conhecimento`: só sugestões da integração `estudos.briefing`, cada uma com `memoriaId`, categoria, classe (declarado/experiência/hipótese) e data. Vazio se o estudante não permitir;
- `orcamento`: turnos já feitos e um teto suave.
- `incertezas_pendentes`: incertezas de planejamento deixadas pela calibração ou por um turno anterior e ainda não respondidas; `[]` quando não houver. A entrevista não pergunta de novo o que já está no briefing, nos esclarecimentos ou na conversa.

**Saída por turno** (JSON, objetos fechados):
```jsonc
{
  "acao": "perguntar" | "propor",
  "mensagemMarkdown": "o que entendi + por que pergunto",
  "perguntas": [{ "id": "P3", "texto": "…", "porQue": "o que muda no plano",
                  "opcoes": [{ "rotulo": "…", "explicacao": "diferença em 1 linha" }],   // opcional
                  "aceitaLivre": true }],                                              // 0–3
  "briefing": {
    "nome": { "valor": "…", "proveniencia": "declarado|base-conhecimento|sugestao-ia", "refs": ["msg:…", "mem:12"] },
    "tipoEstudo": …, "idiomaAlvo": …, "objetivo": …, "nivelEspecifico": …,            // nível só se DECLARADO
    "conhecimentoEspecifico": …, "conhecimentosAdjacentes": [ … ], "preferencias": [ … ],
    "restricoes": [ … ], "decisoesReservadas": [ … ]
  },
  "hipoteses": ["…"], "desconhecidos": ["…"],
  "suficiente": true | false
}
```

**Validação no código:**
- cada `refs` aponta para uma mensagem real do estudante ou uma memória entregue;
- `base-conhecimento` sem `mem:` válido é descartado;
- `nivelEspecifico` só com proveniência `declarado`;
- no máximo 3 perguntas por turno;
- nenhum ID curricular;
- nenhuma tarefa de avaliação (fronteira com a calibração);
- o texto do estudante nunca é reescrito como se fosse dele;
- `pedido_original` continua sendo a **intenção literal**, não um resumo da IA.

**Motor sugerido:** sol custom medium. O modelo precisa conhecer o domínio para sugerir assuntos que o estudante desconhece.

## 4. Persistência, sem migração (v48)

- **Rascunho de estudo:** `study_topics` com `engine = 'v2'` e `status = 'planned'`. O tópico precisa existir porque os eventos exigem `topicId`. Sinalização de rascunho: a biblioteca mostra "rascunho" e o "Continuar" o ignora.
- **Conversa:** eventos `entrevista-mensagem` (papel, texto, runId, saída validada do turno), `entrevista-encerrada` e `entrevista-briefing-aprovado`. Mesmo padrão da conversa do tutor (`tutor-mensagem`).
- **Execuções:** `study_v2_runs`, com operação `entrevista` e `requestKey` `entrevista:<topicUid>:<msgUid>`.
  - A cerca descarta resposta tardia se chegou mensagem nova ou se a entrevista foi encerrada.
  - Cache, cancelamento e retomada no boot ficam como no executor.
- **Briefing aprovado:** perfil v1 com origem `entrevista`. A proveniência por campo fica no evento `entrevista-briefing-aprovado`. O perfil enviado aos motores só carrega o texto aprovado.

## 5. Base de Conhecimento: extensão da exceção localizada

Hoje, a integração #9 sugere valores ao formulário, e a busca roda sem LLM. Na entrevista, as sugestões **entram no prompt da entrevista**: uma ampliação da exceção, que precisa de aprovação explícita.

Alcance proposto:
- **só** a chamada `estudos.v2.entrevista`;
- **só** as sugestões da busca determinística (até ~15 itens / 900 tokens), cada uma com origem;
- **nada** entra no briefing final sem ficar no formulário aprovado;
- os motores pedagógicos continuam sem acesso (o teste de isolamento é estendido ao novo arquivo).

Alternativa mais restrita: a entrevista não vê memórias, e só o formulário final oferece "Preencher com minha base de conhecimento".

## 6. Cancelamento e retomada

- **Sair da tela:** o rascunho fica e a conversa reabre de onde parou, sem chamada.
- **Turno em andamento cancelado:** a mensagem do estudante fica e pode ser reenviada.
- **Falha de um turno:** dá para tentar de novo ou seguir para "Revisar briefing" com o rascunho do último turno válido, ou com o formulário em branco.
- **Descartar rascunho:** ação explícita, com confirmação. Apaga o tópico rascunho.

## 7. Redução de chamadas

- Nenhuma IA ao abrir, ao digitar ou ao retomar. A busca na base de conhecimento é sem LLM.
- **Uma chamada por turno**, com 1 a 3 perguntas agrupadas. Esperado: 2 a 4 turnos.
- O briefing vem **em todo turno**, então encerrar e revisar não custa chamada.
- **Teto suave** (~6 turnos): a IA é instruída a propor o briefing. O estudante continua livre.
- **Calibração só se o portão recomendar** (nível declarado intermediário ou avançado, ou conflito). Uma entrevista clara costuma levar direto ao currículo.
- **A criação direta continua com zero chamadas** até o Architect.

## 8. Reutilização (sem duplicar)

| Peça | Reuso |
|---|---|
| Formulário | `NovoEstudoV2` em modo "revisar briefing", com badges de proveniência |
| Conversa | padrão do tutor: eventos de mensagem, `iniciarV2`, SSE `estudos:v2ia`, visual do painel de conversa |
| Base de Conhecimento | `buscarBriefing` (política `estudos.briefing`), sem novo acesso à memória |
| Portão e calibração | inalterados: recebem o perfil aprovado |
| Executor, catálogo, guardrail e i18n | como as demais chamadas v2 (`estudos.v2.entrevista`) |

## 9. Decisões pedidas

1. **Base de Conhecimento:** ampliar a exceção para o prompt da entrevista (§5), ou manter só o "Preencher" no formulário final?
2. **Nível na entrevista:** pode registrar o nível declarado (`nivelEspecifico`) quando o estudante o disser? Recomendado: sim, só como declaração.
3. **Rascunho como tópico `planned`:** é aceitável, com sinalização visual de rascunho?
4. **Teto suave de turnos:** cerca de 6 serve?
