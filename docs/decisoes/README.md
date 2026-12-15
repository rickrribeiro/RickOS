# Central de Decisões e observabilidade de agentes (Fase 6B)

Um lugar para: ver sessões de agentes (Claude Code, Codex) que rodam neste computador, receber **pedidos de decisão**
que os agentes registram sem bloquear o terminal, responder pelo app (desktop ou celular) e ver os **resultados**
(validação e integração) de cada tarefa. Página **IA → Decisões** (`src/modules/decisoes/`); servidor em
`server/decisoes/`; regras puras em `shared/decisoes/` e o vocabulário neutro em `shared/telemetriaDeAgentes.ts`.

## Conceitos (nunca misturados)

| Conceito | O que é | Onde |
|---|---|---|
| Sessão observada | `(motor, sessão)`; origem **externa** (hook), **gerenciada** (`codex exec`, delegação) ou **controlável** (Prompt Runner) | `dec_sessoes` |
| Evento | metadado mínimo de uma fonte (tipo neutro, instante, fonte); deduplicado por `(sessão, id)` | `dec_eventos` |
| Decisão | pergunta de um agente + resposta de uma **pessoa** | `dec_decisoes` |
| Resultado | commit de uma tarefa + validação e integração **desse commit** | `dec_resultados` |

Estados de sessão: `ativa`, `executando`, `aguardando-interacao`, `ociosa`, `concluida`, `falhou`, `interrompida`,
`desconhecido` (observados) e `aguardando-decisao` / `validando` (derivados na leitura). Regras:

* fim de turno ≠ fim de sessão; silêncio nunca conclui nada; ausência de telemetria não é evidência;
* interrupção nunca vira sucesso; evento atrasado é guardado mas não sobrescreve estado mais novo;
* nada de prompt, resposta, argumento/saída de ferramenta, transcrição ou caminho do transcript é persistido.
  Cliente remoto vê só o nome da pasta do workspace.

Uma máquina de estados só (`aplicarEvento` em `shared/decisoes/modelo.ts`): hooks, Prompt Runner, `codex exec` e
delegações emitem no barramento `server/ia/telemetria.ts` (plataforma, sem estado), que a Central assina.

## Três coisas distintas

1. **Decisão humana registrada** (esta Central): a pessoa escolhe; o agente consulta. A resposta chega rotulada
   `decisao-humana-registrada` e **não autoriza** comando privilegiado.
2. **Autorização operacional**: nenhuma. Um pedido do tipo `aprovacao-operacional` é só uma pergunta.
3. **Aprovação nativa de ferramenta** do fornecedor: continua no fluxo do agente (Prompt Runner: `conv:respond`).
   Exceção de exibição: as perguntas (`AskUserQuestion`) pendentes de conversas do **Prompt Runner** aparecem também
   em Decisões pendentes (`conv:pendingQuestions`) e são respondidas ali pelo mesmo `conv:respond`. Sessões do
   terminal não: o rickOS não controla esses processos.

Conteúdo de agente é **não confiável**: mostrado como texto puro (sem Markdown/HTML), com origem visível, nunca
executado nem repassado a outro modelo automaticamente. IA não responde decisão.

## Credenciais

| Credencial | Arquivo (em `<dados>/hooks/`) | Pode |
|---|---|---|
| observação | `observacao.key` | `decisoes:evento`, `decisoes:hook`, `decisoes:resultado` (só local) |
| agente | `agente.key` | `decisoes:solicitar`, `decisoes:consultar`, `decisoes:cancelar` (só local; consultar/cancelar exigem o ticket do pedido) |
| pessoa | cookie do navegador ou `access.key` | responder, arquivar, entregar, listar, ativar/revogar credenciais |

Ativar: **IA → Decisões → Sessões → Ativar e mostrar trechos** (só no computador local). Grava
`<dados>/hooks/central.json` (0600) e devolve os trechos de hook de **projeto** para colar. Nada é instalado em
configuração global de agente. Revogar apaga tokens, configuração e cópias dos scripts.

Atalho por projeto: **Projetos → (projeto) → Código → Central de Decisões → Configurar no projeto** ativa as
credenciais se preciso e junta os trechos a `.claude/settings.local.json` e `.codex/hooks.json` da pasta do projeto
(`server/decisoes/projeto.ts`). Só mexe nas entradas da Central, põe os dois arquivos em `.git/info/exclude` (têm
caminhos locais) e não toca em arquivo versionado nem em JSON inválido. Workspace: só a pasta raiz.

**Limite declarado:** a separação agente × pessoa é aplicada pelo servidor e protege contra **erro** do agente. Não
isola de um processo que consegue ler a chave de acesso humana no disco (mesmo usuário do sistema). O critério 7 do
aceite não é garantia de segurança.

## CLI para agentes

```bash
node <dados>/hooks/rickos-decisoes.mjs --config <dados>/hooks/central.json solicitar \
  --motor claude --sessao "$SESSION_ID" --pergunta "Qual fila usar?" --alternativa "A" --alternativa "B" \
  [--tipo arquitetural|negocio|revisao-de-resultado|aprovacao-operacional|notificacao] [--contexto …] \
  [--recomendacao …] [--consequencias …] [--nao-bloqueante] [--tarefa …] [--artefato <commit|ref>]
# → {"id","ticket","estado":"pendente"}   (guarde o ticket)
… status   <id> --ticket <t>
… resposta <id> --ticket <t>         # sai 5 enquanto pendente
… aguardar <id> --ticket <t> [--intervalo 10] [--maximo 3600]   # polling explícito; 0 respondida, 3 cancelada/arquivada, 4 tempo
… cancelar <id> --ticket <t>
```

No repositório: `npm run decisoes -- --config … <comando>`. Limites por campo em `LIMITES_DA_DECISAO`.

Linha do tempo de uma decisão (a UI mostra cada uma): **pedida → respondida → consultada** (o agente leu) **→
entregue** (só sessão controlável: a pessoa manda a resposta à conversa do Prompt Runner pelo fluxo normal de
`conv:send`) **→ retomada** (próxima atividade observada na mesma sessão; observação, não prova de que foi seguida).
Nenhuma injeção em terminal, nenhuma tecla simulada.

## Resultados

`npm run integrar -- --tarefa … --nome … --sessao <motor>:<id> --central <dados>/hooks/central.json` relata o
resultado (best-effort: Central fora do ar só gera aviso). Validação e integração ficam presas ao **commit**; o ref
`refs/rickos/resultados/...` fica visível para retomar uma integração recusada. A Central não aplica nada.

## Persistência, retenção e reversão

Três migrações de módulo (`server/decisoes/migracoes.ts`), cada uma em commit próprio: `0001-observacao` (v53→v54),
`0002-decisoes` (v54→v55), `0003-resultados` (v55→v56). Ao abrir, o banco ganha a cópia `pre-migracao-v<de>-v<para>-*.db`.
A primeira fecha a reversão de motor (341ee46 e `motor-banco reverter --schema-maximo 53` recusam); voltar = restaurar a
cópia pré-migração. Promoção ao Stable exige `RICKOS_AUTORIZAR_MIGRACAO`.

Retenção (job `decisoes.retencao`, diário): eventos por 30 dias (no máximo 20 mil), sessões terminadas por 90 dias
sem decisão ligada. **Decisões e resultados nunca são apagados automaticamente.**

## Testes

`server/decisoes/__tests__/`: modelo e adaptadores, scripts (hook não quebra com a Central fora do ar), observação
(fontes reais com executores falsos), decisões (CLI real, credenciais, entrega, reinício), resultados, migrações e
duas instâncias isoladas em processos separados. Todos sintéticos; nenhum chama modelo.

Hooks e eventos por fornecedor: [hooks.md](hooks.md).
