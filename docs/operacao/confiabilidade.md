# Confiabilidade operacional (Fase 6E)

Como o rickOS se comporta quando uma automação falha, é interrompida, dispara duas vezes ou encontra o relógio
mudado. Escopo: o organizador pessoal. O ciclo de vida da Engineering Platform (Prompt Runner, delegações, agentes
entre máquinas) tem planejamento próprio e fica fora.

Nada aqui é garantia de "exatamente uma vez" para efeito externo: nenhum provedor usado (Claude CLI, Gemini, Google,
Pluggy) oferece deduplicação por chave de idempotência. O que existe é "no máximo uma vez" com reivindicação
atômica, ou "pelo menos uma vez" com efeito idempotente, conforme a tabela abaixo.

## Política por job

Semântica: **no máximo uma vez** = reivindicação atômica e persistida antes do efeito, sem repetição automática;
**pelo menos uma vez** = marca depois do efeito, efeito idempotente ou repetição inofensiva.

| Job (gatilho) | Semântica | Motivo | Execução perdida (desligado/suspenso) | O que o usuário vê se falhar |
|---|---|---|---|---|
| `automacoes.agendados` (manifesto; verifica a cada 5 min) | no máximo uma vez por dia local | chamada de IA paga, sem deduplicação no provedor | só a do dia atual, uma por agendamento | chip "falhou" com erro curto + aviso; resultado desconhecido: um aviso agrupado por boot que o detectou; "Rodar agora" é a nova tentativa explícita |
| `automacoes.regras` (manifesto; 1 min) | pelo menos uma vez | efeito interno (aviso, item no Inbox); a regra avalia o estado atual | nenhum catch-up: avalia o estado ao voltar | saúde do job em Automações; erro de uma regra isolada só no log (limitação) |
| regra de orçamento | pelo menos uma vez, identidade regra + mês + categoria | item no Inbox não pode se repetir todo dia | avisa ao voltar se a categoria ainda não foi avisada no mês | — |
| `decisoes.retencao` (manifesto; de hora em hora) | pelo menos uma vez por dia local | poda idempotente | uma poda ao voltar | saúde do job em Automações |
| Memória: `memoryTick` (agendador legado; 5 min) | falha confirmada: até 3 tentativas com backoff; queda no meio da IA: no máximo uma vez | IA paga; só o `housekeeping` (sem IA) é repetido depois de uma queda | um job por período (`dedupeKey`) | página da Memória: jobs com erro; eventos interrompidos com "Tentar de novo" explícito |
| Google Calendar diário 7h (legado) | no máximo uma vez por dia | leitura e gravação local idempotente | roda na primeira verificação do dia | aviso; `google_last_sync`/`google_last_sync_error` em Configurações |
| Radar de projetos (legado; 1 h) | no máximo uma vez por dia | só avisos | um aviso ao voltar | — |
| Investimentos Open Finance (legado; 1 h) | pelo menos uma vez por mês | leitura externa; marca depois do sucesso | roda ao voltar, no mesmo mês | aviso a cada falha (no máximo a cada 6 h) |
| Lembrete de saldo separado (legado; 1 h) | no máximo uma vez por mês | só aviso | um aviso ao voltar | — |
| Passagens: `bootFlights` + `flightsTick` (legado) | execução interrompida fica `interrupted` | consultas externas com orçamento | o monitor vencido roda uma vez | "continue quando quiser" na execução; backoff e Retry-After por provedor |
| Mensagens: sincronização e lembretes (legado) | pelo menos uma vez (lembrete marcado depois do aviso) | avisos internos | lembretes vencidos avisam uma vez | estado da sincronização na Central |
| Backup agendado (legado; 15 min) | conforme `backup/config.json` | cópia local/restic | roda na verificação seguinte | aviso de falha |

Os jobs do agendador legado (`startScheduler` em `server/rpc.ts`) não passam pelo invólucro instrumentado: só os
três dos manifestos. Nenhum legado foi corrigido nesta fase, então nenhum foi migrado.

## Agentes agendados (6E.1)

Estados em `scheduled_jobs` (migração `automacoes:0001-estado-dos-agendados`):

| Estado | Significa | No boot seguinte |
|---|---|---|
| `reivindicado` | tentativa registrada, a chamada não começou | `nao-executado`, dia liberado: pode rodar hoje |
| `em-execucao` | chamada de IA iniciada | `desconhecido`: um aviso agrupado, nunca repetido sozinho |
| `sucesso` / `falha` | desfecho confirmado | — |

- A reivindicação é um `UPDATE` condicional: ligado, sem execução em curso e último dia local **anterior** a hoje.
  Dois disparos simultâneos chamam a IA uma vez; relógio ou fuso voltando para um dia já executado não repete.
- Calendário: a hora é local, do fuso atual do computador (viajando, vale o fuso do lugar). Uma execução por data
  local; voltar para uma data já executada (viagem para oeste) não roda de novo.
- Limite de 30 min por execução (antes não havia: um CLI pendurado travava os dias seguintes).
- "Rodar agora" (`jobs:runNow`) roda mesmo que hoje já tenha rodado, nunca ao lado de uma execução em curso.

## Observabilidade (6E.5)

`server/jobs.ts` (`jobPeriodico`) registra uma vez, para todo job de manifesto, início, fim, desfecho e duração da
execução efetiva (a promessa do tick é esperada), falhas seguidas, última falha (mensagem curta) e disparos ignorados
por sobreposição. A duração usa relógio monotônico; decisões de calendário, relógio de parede a cada disparo.

- Persistido em `settings.plataforma_jobs` só quando o diagnóstico muda (falha, recuperação, primeiro sucesso do
  processo). Um registro por job: retenção limitada por construção.
- Falha ao gravar o diagnóstico vai para o log e não muda o desfecho, não repete o tick nem segura o próximo disparo.
- Interface: Automações → "Execução em segundo plano" separa "recuperou-se" (falha seguida de sucesso) de
  "precisa de atenção" (3 falhas seguidas); cada agente agendado mostra estado, último sucesso e próxima execução.
- Nada de prompt, resposta de IA, credencial ou conteúdo nos registros.

## Retries e integrações (6E.4)

Nenhuma chamada de IA paga tem retry automático (Claude CLI, Codex, ChatGPT e Gemini devolvem o erro classificado).
Exceções existentes e mantidas: Notícias repete só o 429 por minuto (pedido recusado, sem custo; até 2 vezes, até
30 s, respeitando o `retryDelay`); passagens usam backoff, `Retry-After`, timeout por consulta e orçamento por
execução; a memória repete jobs internos até 3 vezes com backoff exponencial e para no limite de orçamento. Nenhum
circuit breaker novo: não houve necessidade demonstrada.

## Evidências

**Defeitos reproduzidos por teste antes da correção** (`server/automacoes/__tests__/confiabilidade.test.ts`; 8 de 9
falhavam antes):

1. Agendado rodava de novo quando o dia local voltava (relógio para trás e troca real de fuso `Asia/Tokyo` →
   `America/Sao_Paulo`): segunda chamada de IA no mesmo dia de calendário.
2. Dois disparos simultâneos chamavam a IA duas vezes (leitura e marcação separadas).
3. Falha da IA não deixava registro nem aviso (perda silenciosa).
4. Queda durante a chamada deixava o dia marcado sem nada que a distinguisse de um sucesso.
5. O executor não recebia limite de tempo.
6. Regra de orçamento criava um item igual no Inbox a cada 24 h (3 itens em 5 dias para a mesma categoria).

7. Memória: um job ou lote de eventos interrompido no meio da chamada de IA voltava sozinho para retentativa (nova
   chamada paga com resultado anterior desconhecido). Agora fica `failed` com "resultado desconhecido"; só o
   `housekeeping` é repetido; a nova tentativa é explícita (`memory:retryInterrupted`, Analisar, Consolidar agora).

**Mitigação implementada e testada, sem reprodução prévia do dano:** retenção das Decisões por dia local (o atraso de
um intervalo de 24 h com o computador suspenso foi deduzido do código); invólucro instrumentado.

**Defeito introduzido e corrigido na própria fase:** a primeira versão do invólucro segurava o job durante a gravação
do diagnóstico (falha intermitente de um teste de ciclo de vida no sql.js); corrigido com teste de regressão.

**Riscos deduzidos do código, não reproduzidos e não corrigidos:** ver "Pendências para a Fase 8".

**Só o uso real confirma:** o comportamento dos timers do Node ao acordar o Mac; o limite com o Claude CLI real (o
caminho gateway → CLI → grupo de processos já é testado com CLI sintético e neto, `fronteiras-execucao.test.ts`); a leitura dos avisos e da página de Automações; a promoção de um Stable para v57.

## Pendências para a Fase 8

Riscos deduzidos do código na 6E. A Fase 7E corrigiu os quatro primeiros, cada um com teste (nativo e sql.js):

| Item | Correção (Fase 7E) | Teste |
|---|---|---|
| Radar de projetos e sync do Google comparavam o dia com `===`; com o fuso voltando para oeste, a data local recuava e a tarefa do dia rodava de novo | `jaFeitoNoDia` (`server/jobs.ts`): `hoje <= último` | `jobs-plataforma.test.ts` |
| Investimentos: durante uma indisponibilidade longa do provedor, um aviso a cada 6 h | um aviso por indisponibilidade; as novas tentativas seguem a cada 6 h; o sucesso zera | só leitura de código (o agendador legado não tem porta de teste) |
| Mensagens: a deduplicação dos avisos de VIP/menção ficava só em memória; um reinício avisava de novo a mesma mensagem | gravada em `chats_avisos_last` (os 500 chats avisados mais recentes) | `chats.test.ts` ("avisos de menção/VIP") |
| Regras: o erro de uma regra era engolido, sem log | log e um aviso por erro novo da regra (`automacoes_regras_erro`); o mesmo erro a cada minuto não repete; a regra que volta a funcionar limpa | `automacoes/confiabilidade.test.ts` |

Continua pendente:

| Pendência | Impacto | Origem |
|---|---|---|
| Jobs do agendador legado fora do invólucro instrumentado (Google, radar, investimentos, saldo separado, memória, passagens, mensagens, backup) | diagnóstico só por log e estados próprios | `startScheduler` |

