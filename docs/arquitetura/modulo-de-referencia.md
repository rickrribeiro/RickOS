# Módulo de referência: Entretenimento

Fase 3, entrega 3.11. Entretenimento é o primeiro módulo completo no formato novo e o molde para os pilotos da
Fase 4. Nenhuma funcionalidade nem tela mudou; só a forma como o módulo se liga ao resto.

## Anatomia

| Peça | Onde | Detalhe |
|---|---|---|
| Manifesto do servidor | `server/entretenimento/manifesto.ts` | contrato `ent:*`, handlers, rota HTTP das capas, `migracoes` |
| Manifesto do front | `src/modules/entretenimento/manifesto.ts` | página (carregada sob demanda), item em Pessoal, `window.api.ent` |
| Contrato público | `shared/entretenimentoContrato.ts` | 29 canais com validação, retorno, tipo consulta/comando e metadados de agente |
| Cliente | `src/modules/entretenimento/api.ts` (`criarEntApi`) | derivado do contrato; `Window['api']` recebe o tipo pelo manifesto |
| Tabelas | `ent_*` em `server/database/schema.ts` | dono declarado em `scripts/arquitetura/propriedade.ts`; mudança nova só por `migracoes` |
| Rotas HTTP | `server/entretenimento/rotas.ts` | registradas depois da guarda de autenticação |
| Dependências de plataforma | `server/configuracoes.ts`, `server/ia/uso.ts`, `window.api.app.openExternal` | nada dos hubs `queries`, `rpc`, `createApi`, `types` |
| Contexto de agente | `server/entretenimento/CLAUDE.md` (+ `AGENTS.md` e a cópia em `src/modules/entretenimento/`, symlinks) | o que é do módulo, receitas, exceções, validação |
| Testes do módulo | `server/entretenimento/__tests__/` | inclui `contrato.test.ts` (consultas não gravam) |

Fora do módulo sobram, de propósito: uma linha em cada raiz de composição (`server/modulos.ts`,
`src/modulos/index.ts`) e a entrada do Radar no catálogo de IA (`shared/prompts/catalogo.ts`, regra absoluta).

## Medição: arquivos tocados por mudança típica

Mesmas três mudanças reais aplicadas numa cópia `git archive` de cada revisão, com typecheck e testes afetados
(`npm run arquitetura:demonstracao` reproduz o "depois"):

| Mudança | `d358b77` (antes da Fase 3) | Fase 3 | Arquivos centrais antes → depois |
|---|---|---|---|
| Canal novo (`ent:contar`) | `server/entretenimento/rpc.ts`, `src/modules/entretenimento/api.ts` | `shared/entretenimentoContrato.ts`, `server/entretenimento/rpc.ts` | 0 → 0 |
| Página nova | componente, 3 locales, **`src/App.tsx`, `src/navigation.ts`, `src/types/index.ts`** | componente, 3 locales, manifesto do front | 3 → 0 |
| Migração nova | **`server/database/db.ts`** (`MIGRATIONS` v54) | manifesto do servidor | 1 → 0 |

O canal já não tocava arquivo central antes (o `createApi` iterava `ENT_METHODS`), mas o tipo e a lista de métodos
eram mantidos à mão e podiam divergir do servidor; agora os dois lados saem do contrato.

No mesmo trabalho, a suíte inteira foi rodada nos dois motores com uma migração de módulo real no manifesto:
quebraram 11 testes cuja fixture forjava um banco legado a partir de um atual (ficava com o registro) e o teste
diferencial (nível e registro contra uma referência antiga). Corrigidos antes de qualquer migração real existir.

## Como replicar em outro módulo

1. Contrato em `shared/<modulo>Contrato.ts` com `definirContrato`; handlers com `registrarContrato`.
2. Manifestos dos dois lados; uma linha em cada raiz (ordem alfabética).
3. Página e navegação pelo manifesto; `window.api.<ns>` por `apis: [{ nome, criar }]` (um item por namespace).
4. Trocar imports de hubs por APIs de plataforma (ou pela API pública de outro módulo).
5. Dono das tabelas em `propriedade.ts`; mudança de schema por `migracoes`.
6. `CLAUDE.md` do módulo (+ symlink `AGENTS.md`) com receitas e exceções.
7. Baselines de arquitetura só diminuem: retire as linhas do módulo.
