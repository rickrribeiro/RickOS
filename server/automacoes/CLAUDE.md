# Automações — contexto do módulo (para agentes)

Piloto B da Fase 4, no formato do módulo de referência (`docs/arquitetura/modulo-de-referencia.md`). O guia da raiz
(`CLAUDE.md`) continua valendo inteiro; aqui está só o que é do módulo `automacoes`.

## Responsabilidade e dados

- Regras (foco produtivo, revisões acumuladas, branches paradas, orçamento) e agentes agendados (um prompt que a IA
  roda uma vez por dia; a resposta vai ao Inbox). Página `automations`.
- Tabelas próprias: `rules`, `scheduled_jobs` (dono em `scripts/arquitetura/propriedade.ts`). Schema atual em
  `server/database/schema.ts` (sem migração nesta fase).
- Código: `server/automacoes/` (`repo.ts`, `rpc.ts`, `regras.ts`, `agendados.ts`, `job.ts`, `portas.ts`,
  `publico.ts`, `manifesto.ts`), `shared/automacoes.ts`, `shared/automacoesContrato.ts`,
  `shared/prompts/automacoes/`, `src/modules/automations/`; traduções `locales/*/automations.ts`.

## Jobs (manifesto)

- `automacoes.regras` (15 s, depois a cada minuto) e `automacoes.agendados` (20 s, depois a cada 5 min), ligados por
  `startScheduler` e desligados por `stopScheduler`. Nunca rodam em teste (ninguém chama `startScheduler`).
- `jobPeriodico`: um agendamento por job, sem tick sobreposto, desligar cancela e nenhum tick novo começa; erro
  (inclusive fail-stop do banco) é registrado e não escapa.
- Agendado: marca `lastRunAt` (dia local) ANTES de chamar a IA. Falha ao gravar = nada de IA; falha da IA = tenta
  amanhã. Escritas de uma rodada/regra são independentes por desenho (`escritasIndependentes`, listadas no teste de
  arquitetura do banco).
- A IA é a chamada `automacoes.agendado` do catálogo, pelo gateway; testes usam executor falso. Nada aqui integra
  a Memória Pessoal.

## Portas (dependências de outros domínios)

Tarefas, flashcards, orçamentos/transações/categorias e criar item no Inbox são imports diretos das APIs públicas
(`server/<domínio>/publico.ts`). Branches (Projetos, `branchesEscaneadas`) e o comando do Claude (plataforma de IA,
`comandoGlobalDoClaude`) chegam aos motores por parâmetro (`PortasDasAutomacoes`): os jobs do manifesto usam
`PORTAS_PADRAO`, os testes passam fontes falsas (sem git, gh nem IA reais). Nada é ligado pelo hub `server/rpc.ts`.
O módulo não importa hubs.

## Validar

- `npm run escopo -- automacoes` e `npm run verificar`.
- Testes: `npx tsx --test --import ./server/__tests__/isolamento.ts server/automacoes/__tests__/*.test.ts`
  (dos dois motores: acrescente `RICKOS_MOTOR_BANCO=sqljs`).
