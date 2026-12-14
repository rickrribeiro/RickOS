# Harness para agentes (Claude Code e Codex)

Fase 3, entrega 3.8. Objetivo: um agente que pega uma tarefa de um módulo recebe o contexto certo, fica dentro do
módulo e valida só o que mudou, sem orquestrador novo nem ferramenta de monorepo (Nx/Turborepo).

## Contexto hierárquico (fonte única)

- Raiz: `CLAUDE.md` é a fonte; `AGENTS.md` é symlink para ele (Codex lê `AGENTS.md`, Claude Code lê `CLAUDE.md`).
- Módulo: `server/<modulo>/CLAUDE.md` é a fonte; `server/<modulo>/AGENTS.md`, `src/modules/<modulo>/CLAUDE.md` e
  `src/modules/<modulo>/AGENTS.md` são symlinks. Um texto, quatro portas de entrada.
- Só existe contexto de módulo onde ele ajuda: hoje, o Entretenimento (módulo de referência). Banco, IA e
  privacidade já estão na raiz; repetir lá dentro criaria duas versões da mesma regra.

### Canário empírico (2026-12-13)

Tokens aleatórios temporários no `CLAUDE.md` da raiz e no do módulo; sessões novas e não interativas
(`claude -p`, haiku/sonnet, sem ferramentas salvo onde indicado; `codex exec`, sandbox somente leitura), com as
chamadas de ferramenta registradas para garantir que ninguém leu os arquivos de contexto. Canários removidos no fim.

| Sessão começa em | Claude Code 2.1.346 | Codex 0.172.0 |
|---|---|---|
| raiz do repo | raiz ✔ (sonnet; haiku respondeu "nenhum" em 4 de 5 tentativas, ver abaixo) | raiz ✔ |
| raiz, lendo `server/entretenimento/rotas.ts` | raiz ✔ + módulo ✔ (carregado ao ler a pasta) | raiz ✔, módulo ✘ |
| `server/entretenimento/` | raiz ✔ + módulo ✔ | raiz ✔ + módulo ✔ |
| `src/modules/entretenimento/` (symlinks) | raiz ✔ + módulo ✔ | raiz ✔ + módulo ✔ |
| fora do repositório | nenhum ✔ | nenhum ✔ |

Leitura: os dois carregam a hierarquia da raiz até a pasta onde a sessão começa, e symlinks funcionam. Só o
Claude Code carrega o contexto de uma subpasta ao ler arquivos dela; o Codex não. Por isso o `CLAUDE.md` da raiz
manda ler o contexto do módulo antes de editar. Os "nenhum" do haiku na raiz são falso negativo do modelo, não
falta de carga: o mesmo haiku viu o token da raiz em todas as sessões começadas no módulo e numa das duas com o
token no topo do arquivo; o sonnet o viu na primeira tentativa.

## Guardrails executáveis

| Comando | Para quê |
|---|---|
| `npm run escopo -- <modulo> [--base <ref>] [--autorizar <caminho>]` | falha se a mudança sair do módulo; lista o dono de cada arquivo fora |
| `npm run verificar -- --escopo <modulo>` | o mesmo, antes do typecheck e dos testes |
| `npm run verificar -- --dominio <modulo>` | valida o módulo: typechecks, arquitetura, ratchet e os testes de quem depende dele |
| `npm run verificar` | rápido, na pasta de trabalho: o que está staged (mas enxerga a worktree inteira) |
| `npm run verificar:snapshot [-- --escopo <modulo>]` | antes de cada commit, com outros agentes por perto: valida a **árvore exata do index** num mini-repositório descartável (só o staged; nada unstaged, não rastreado ou ignorado), com o node_modules da origem só se o lockfile bater; grava a aprovação por (base, árvore) |
| `npm run verificar:snapshot -- --conferir` | o index atual já foi aprovado? (mudou um byte, não) |
| `npm run verificar:snapshot -- --commit <rev>` | a árvore de um commit (ex.: resultado integrado de uma tarefa) contra o pai |
| `npm run integrar -- --tarefa <pasta\|ref> --nome <n> [--escopo <modulo>] [--aplicar]` | integra o resultado de uma tarefa isolada, em série: materializa, preserva, confere escopo, integra em memória, valida o integrado por snapshot; só faz fast-forward com `--aplicar` |
| `npm run verificar:intervalo` | antes do push: typecheck de cada commit publicado do intervalo + ratchet |
| `npm run arquitetura:demonstracao` | prova que canal, página e migração novos ficam no Entretenimento |
| `npm run check:privacy` | dados pessoais e segredos (repo público) |

Os caminhos de um módulo saem do mapa de arquitetura (`scripts/arquitetura/mapa.ts`), fonte única; os
manifestos usam o mesmo id e o teste `arquitetura-manifestos` garante que cada manifesto está numa pasta do seu
módulo. Traduções declaradas pelo manifesto (`locales/<idioma>/<modulo>.ts`) contam como do módulo.

Descartado: caminhos declarados no próprio manifesto (duplicaria o mapa, que cobre também os módulos sem
manifesto, e poria caminhos de arquivo no bundle do front); hook de git instalado automaticamente (mexeria na
configuração local sem pedir; o comando roda no `verificar` e na CI quando o usuário quiser); Nx/Turborepo
(exigiria reestruturar o repo em pacotes, fora do escopo).

### Verificação por snapshot (6A.4)

`scripts/snapshot/snapshot.ts`. A árvore do index sai de `write-tree` sobre uma cópia do index (o real não é
regravado). O snapshot é um repositório descartável em `$TMPDIR/rickos-snapshot-<uid>/<pid>-<hex>`: `git init
--template=`, objetos da origem por `alternates`, `read-tree` + `checkout-index`, `HEAD` = base, hooks desligados e
configuração global/de sistema ignorada. Lá dentro `git diff --cached` é exatamente a mudança, então `verificar.ts`,
`eslint` (arquivos alterados) e `check:privacy` rodam sem adaptação, com pasta de dados temporária e na vaga de
tarefa pesada da origem. Lockfile do snapshot diferente do instalado (`node_modules/.package-lock.json`), ou
package.json que não bate com o lockfile: recusa antes de rodar (saída 2). Index que muda durante a validação:
aprovação só da árvore validada e saída 3. SIGINT/SIGTERM limpam a pasta; pasta de processo morto por SIGKILL é
removida na execução seguinte. Escolhido em vez de worktree temporária (`git worktree add` registra a worktree no
repositório e dispara `post-checkout`) e de cópia da worktree (levaria o que não está staged).

### Integração serial de tarefas (6A.5)

`scripts/snapshot/integracao.ts`. Não há gerenciador de worktrees novo: a tarefa roda isolada no que já existe
(worktree nativa do Claude Code, `--worktree`/`.claude/worktrees/`; worktree do Prompt Runner e das delegações,
`server/aiconv/git.ts`). Agente só leitura ou que produz relatório não precisa de worktree; só quem muda código.
Integração, uma por vez por repositório (fila `pastaDaFila('integracao')` + fila no processo):

1. **materializa** o resultado num commit: worktree da tarefa = HEAD dela + o não commitado (index temporário, com o
   `.gitignore` e o excludesFile do usuário; a worktree não é tocada); ou um ref. Fica em `refs/rickos/resultados/`.
2. **escopo**: arquivos desde a base da tarefa; fora do módulo (`escopo.ts`) = recusa.
3. **integra em memória** sobre o HEAD do alvo (`git merge-tree --write-tree`, sem worktree nem index); conflito =
   recusa com a lista. O commit integrado (pai = alvo, um só pai) fica em `refs/rickos/integracoes/`.
4. **valida** a árvore integrada por snapshot (`--commit`), contra o alvo.
5. **aplica** só com `--aplicar`, por fast-forward, se a branch ainda está no alvo validado, com hooks desligados.

Qualquer recusa deixa a branch como estava e o resultado na ref preservada (apagar: `git update-ref -d <ref>`).
Limitações: os commits da tarefa viram um commit só ao integrar sobre um alvo que andou; não há limpeza automática
de worktrees nem de refs preservadas.
