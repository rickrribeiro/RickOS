# Hooks, eventos por fornecedor e retomada

> **Proveniência:** todo mapeamento abaixo é **derivado da documentação pública, não validado** com payload real
> (`validado: false` em `shared/decisoes/adaptadores.ts`). Os testes usam fixtures sintéticos. Para validar, rode à mão
> `node scripts/decisoes/capturar-payloads.mjs preparar` (repositório temporário, hooks de projeto, gravação
> sanitizada na origem, sem chamada paga automática) e compartilhe só o `resumo-sanitizado.json`.

## Claude Code (hooks de projeto: `.claude/settings.local.json`)

| Hook | Evento neutro | Observação |
|---|---|---|
| SessionStart | `sessao.inicio` | |
| SessionEnd | `sessao.fim` | o hook "onde parei" já existente (`projects:claudeSession`) também alimenta a Central |
| UserPromptSubmit | `turno.inicio` | só o fato; o prompt é descartado pelo filtro |
| Stop | `turno.fim` | fim de turno, **não** de sessão |
| StopFailure | `turno.falhou` | |
| Interrupt | `turno.interrompido` | nunca vira sucesso |
| SubagentStart / SubagentStop | `subagente.inicio` / `subagente.fim` | contador de subagentes ativos |
| Notification (`permission_prompt`, `elicitation_dialog`) | `interacao.pedida` | outros tipos são ignorados |

Nunca usados: `WorktreeCreate`/`WorktreeRemove` (o rickOS não gerencia worktrees de agentes por hook),
`PreToolUse`/`PostToolUse` (conteúdo de ferramenta). Os hooks são **não bloqueantes**: o script
`rickos-observacao.mjs` sai sempre com 0, não escreve no stdout (não injeta contexto nem decide nada) e desiste em
2 s se a Central estiver fora do ar.

## Codex

* **Hooks** (`.codex/hooks.json` do projeto): SessionStart, SessionEnd, UserPromptSubmit, Stop, PermissionRequest,
  SubagentStart, SubagentStop. O Codex exige revisão de confiança dos hooks pelo próprio usuário; o rickOS nunca a
  força nem a contorna.
* **`codex exec --json`** (execuções gerenciadas pelo rickOS, gateway de IA): o JSONL bruto **não** é guardado; só o
  tipo de evento (`thread.started`, `turn.started`, `turn.completed`, `turn.failed`) vira evento neutro. Fim do
  processo = `sessao.fim`; cancelamento ou tempo esgotado = `turno.interrompido`.

## Origem da sessão

| Origem | Quem roda | O que a Central sabe | Retomar |
|---|---|---|---|
| externa | você, no terminal | só o que os hooks colados mandam | o agente consulta a resposta pela CLI (polling explícito) |
| gerenciada | rickOS (`codex exec`, delegação) | início/fim do processo e eventos do JSONL | o agente consulta pela CLI |
| controlável | Prompt Runner | turnos, pedidos de permissão, resultado | **entregar** manda a resposta como mensagem da pessoa (`conv:send`, que usa `--resume`) |

## Suporte dos fornecedores à retomada (6B.7; derivado da documentação, não validado)

* **Claude Code:** retomada por `--resume <id>` / `--continue` (o Prompt Runner já usa `--resume` e
  `--input-format stream-json`). Não há canal suportado para mandar mensagem a uma sessão **interativa** aberta em
  outro terminal; um hook `Stop` poderia bloquear o fim do turno, mas isso tornaria o hook bloqueante, o que a 6B
  proíbe. Por isso: sessão externa consulta pela CLI.
* **Codex:** `codex exec resume <SESSION_ID>` retoma uma execução não interativa; a TUI interativa não expõe entrada
  externa. Mesma conclusão.
* Em nenhum caso o rickOS injeta texto em terminal, simula teclas ou aprova ferramenta.

## Ainda precisa de validação empírica

Nomes de campos e de eventos (principalmente `Interrupt`, `StopFailure`, `notification_type` e os hooks do Codex),
a presença de `session_id`/`cwd` em todos os eventos, e a ordem real de `Stop` × `SessionEnd`. Até lá, os
adaptadores toleram campo ausente ou desconhecido (evento desconhecido é ignorado sem mudar estado).
