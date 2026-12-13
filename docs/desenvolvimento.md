# Desenvolvimento: verificação e tarefas pesadas

Para sessões humanas e de agentes (Claude Code, Codex), inclusive várias ao mesmo tempo em worktrees diferentes.

## Verificar antes de commitar e de publicar

| Quando | Comando | O que roda |
|---|---|---|
| antes de cada commit | `npm run verificar` | typecheck dos dois projetos, ratchet das baselines contra HEAD, testes de arquitetura/guardrails e os testes que importam (direta ou transitivamente) algum arquivo alterado |
| trabalho num módulo | `npm run verificar -- --dominio <id>` | o mesmo, com escopo = todos os arquivos do módulo (`scripts/arquitetura/mapa.ts`) |
| só alguns arquivos | `npm run verificar -- --arquivos a.ts b.ts` | idem |
| antes de cada push | `npm run verificar:intervalo` | typecheck de **cada** commit do intervalo (cópias descartáveis via `git archive`) e ratchet contra a base |
| validação final | `npm test` e `npm run test:sqljs` | suítes completas (nativo e sql.js) |

`--motor sqljs` faz o `verificar` rodar os testes relacionados também no sql.js.

## Tarefas pesadas: vagas entre sessões

Várias sessões rodando a suíte completa ao mesmo tempo saturam a máquina. Os scripts pesados do `package.json`
(`npm test`, `test:sqljs`, `build`, `build:web`, `app:build`, `bench:*`, `test:disco-cheio`) passam por
`scripts/pesado.ts`, que pede uma **vaga** numa pasta comum a todas as worktrees do repositório:
`/tmp/rickos-tarefas-<uid>/<hash do .git comum>` (do usuário, modo 700, link simbólico recusado). O `/tmp` foi
escolhido por ser gravável nas sandboxes do Claude Code e do Codex (`workspace-write`); o `.git` comum fica fora
da área gravável do Codex. Chame sempre por `node --import tsx scripts/pesado.ts`: na sandbox do Codex o CLI
`tsx` falha ao abrir o pipe de IPC dele (`listen EPERM`).

- Comum (suíte, build): uma vaga; até `RICKOS_TAREFAS_LIMITE` (padrão **2**) ao mesmo tempo.
- Exclusiva (benchmark, empacotamento): todas as vagas, em ordem crescente, para medir sem interferência.
- Por que vagas e não menos workers por execução: medido com a suíte nativa (18 núcleos), limitar os workers
  de cada execução deixa tudo mais lento (1 execução: 34 s com o padrão, 38 s com 4) e não melhora execuções
  simultâneas (3 ao mesmo tempo: 78 s com o padrão, 79 s com 4, 76 s com 6). O que pesa é o número de execuções
  completas simultâneas: 1 → 34 s, 2 → 54 s cada, 3 → 78 s cada. Duas vagas mantêm boa vazão sem dobrar a
  latência de cada sessão.
- Esperando, a tarefa diz quem ocupa (descrição, worktree, pid, desde quando) a cada 15 s; desiste com código
  **75** depois de `RICKOS_TAREFAS_TIMEOUT` minutos (padrão 30).
- **Typecheck não pede vaga** (medido: `tsc --noEmit` de cada lado ≈ 1 s e ≈ 600 MB com o cache incremental): o
  `verificar` o roda direto. Só os testes relacionados acima de 15 arquivos pedem vaga.
- `npm run tarefas` mostra as vagas ocupadas.
- Interrupção (Ctrl-C, SIGTERM) é repassada ao comando e a vaga é liberada. Processo morto sem liberar (SIGKILL,
  queda) deixa a vaga órfã, retomada pela próxima tarefa (dono morto: mesma lógica da trava de escritor único,
  em arquivos próprios, nunca o `.lock` do banco).
- Subprocesso de uma tarefa que já tem vaga não pede outra (sem deadlock em `test:sqljs` → `npm test`).
- Pasta sem escrita (sandbox que não alcança o `.git` comum): a tarefa roda **sem coordenação, com aviso**; com
  `RICKOS_TAREFAS_ESTRITO=1` ela recusa. Para coordenar mesmo assim, aponte `RICKOS_TAREFAS_DIR` para uma pasta
  comum gravável pelas sessões.
- Tarefas leves (typecheck, testes de um arquivo) não pedem vaga; `npm run verificar` pede vaga só quando os
  testes relacionados passam de 15 arquivos (mudança num arquivo central).
- Na sandbox do Codex o `ps` é bloqueado: uma vaga de processo vivo aparece como "indeterminada" e conta como
  ocupada (espera ou desiste em 75); vaga de processo morto continua sendo retomada.
- Desligar: `RICKOS_TAREFAS=off`.

Limite: só coordena o que passa por `scripts/pesado.ts`. Um `npx tsx --test` solto ou processos de outros
programas não entram na conta.
