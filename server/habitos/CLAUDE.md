# Hábitos e Metas — contexto do módulo (para agentes)

Piloto A da Fase 4, no formato do módulo de referência (`docs/arquitetura/modulo-de-referencia.md`). O guia da raiz
(`CLAUDE.md`) continua valendo inteiro; aqui está só o que é do módulo `habitos`.

## Responsabilidade e dados

- Hábitos (cadastro, ativo/inativo, marcação por dia) e metas mensais (`free`, `project`, `study`, alvo e progresso).
- Tabelas próprias: `habits`, `habit_entries`, `goals` (dono em `scripts/arquitetura/propriedade.ts`). Outro módulo
  não lê nem grava nelas; o schema existente continua em `server/database/schema.ts` (sem migração nesta fase).
- Código: `server/habitos/` (`repo.ts`, `rpc.ts`, `manifesto.ts`), `src/modules/habits/`, `src/modules/goals/`,
  `shared/habitos.ts` (tipos), `shared/habitosContrato.ts`; traduções `locales/*/habits.ts` e `locales/*/goals.ts`.

## Invariantes

- Datas são texto local `YYYY-MM-DD` (mês `YYYY-MM`) decididas no cliente; o servidor não converte fuso.
  `completedAt` é ISO (horário real da marcação). Intervalos são inclusivos.
- Uma marcação por (hábito, dia): `toggleEntry` faz upsert; desmarcar grava `completed = 0` e `completedAt = NULL`.
  `getEntriesRange` devolve só as concluídas.
- Excluir hábito apaga as marcações dele na mesma transação (não depende de `foreign_keys`).
- Metas do mês: pendentes primeiro, depois por id. `refId` aponta para projeto ou tópico de estudo conforme `kind`,
  sem chave estrangeira (o módulo só guarda o id; nome vem de `window.api.projects` / `window.api.study`).
- Canais `habits:*` e `goals:*` mantêm nomes, ordem de argumentos e retornos dos clientes existentes.

## Entradas e APIs públicas

- Servidor: `server/habitos/manifesto.ts` (contratos `habits` e `goals`, sem jobs, rotas nem migrações).
- Front: `src/modules/habits/manifesto.ts` (páginas `habits` e `goals`, itens em Organização, `window.api.habits`
  e `window.api.goals`).
- Outros módulos: `window.api.habits` / `window.api.goals`, `useHabitosDoDia()` de `src/modules/habits/publico.ts`
  e os tipos de `shared/habitos.ts`. Nunca o `store/` interno.
- Dependências autorizadas: plataforma (`server/database/sql.ts`, `server/contratos.ts`, `src/api/contratos.ts`,
  `src/i18n`) e, só na página de metas, `window.api.projects` e `window.api.study` para os nomes das referências.

## Validar

- `npm run escopo -- habitos` (tarefa do módulo não sai dele) e `npm run verificar`.
- Testes: `npx tsx --test --import ./server/__tests__/isolamento.ts server/habitos/__tests__/*.test.ts`
  (caracterização pelos canais e contrato; consulta nova com argumento obrigatório precisa de exemplo em
  `contrato.test.ts`).
