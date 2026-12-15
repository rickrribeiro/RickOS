# Arquitetura do rickOS: monólito modular

Um processo servidor (Fastify + banco SQLite único), dois clientes (Electron e web/PWA) e módulos organizados em
**fatias verticais**: cada domínio tem seu servidor (`server/<dom>/`), suas regras puras e tipos (`shared/<dom>*`)
e seu front (`src/modules/<dom>/`). Não é reescrita: este documento formaliza o que os módulos maduros
(Entretenimento, Links, Memória, Passagens, Mensagens, Estudos) já fazem e põe regras verificáveis em cima.
Decisões: `decisoes.md` (ADR-A*). Fases e roadmap: `fases.md`.

## Categorias

Fonte única: `scripts/arquitetura/mapa.ts` (cada arquivo do repositório tem um dono; o prefixo mais longo vence).

| Categoria | O que é | Exemplos |
|---|---|---|
| **shell** | composição: boot, registro de RPC, roteamento por hash, navegação, Electron | `server/index.ts`, `server/main.ts`, `src/App.tsx`, `src/navigation.ts`, `electron/` |
| **domínio** | contexto delimitado de negócio, dono das suas tabelas e regras | entretenimento, links, memoria, mensagens, passagens, estudos, financas, projetos, promptRunner, agentes, habitos, tarefas, timetracker, viagens, calendario, noticias, braindump, configuracoes |
| **integrador** | monta uma visão com dados de vários domínios; não tem regra de negócio própria | home, jarvis |
| **plataforma** | infraestrutura sem regra de negócio | banco (`server/database/`), servidor (config, eventos, segurança, backup, notificações, segredos), i18n, gateway de IA, base do front (`src/api`, `src/components`, stores globais, estilos, ícones), ferramentas (`scripts/`) |
| **hub legado** | arquivo que concentra vários domínios; existe até ser desmontado | `server/rpc.ts`, `server/database/queries.ts`, `server/database/schema.ts`, `src/types/index.ts`, `src/api/createApi.ts`, catálogo de IA |

O menu lateral não define domínio: Inbox e Tarefas são um domínio (`todos`); Hábitos e Metas também; trips,
estadias e passagens aparecem juntas no menu, mas Passagens é um domínio próprio e maduro. Memória é um
domínio com papel transversal por desenho (só se integra por política, `docs/memoria/`).

## Regras de dependência

`→` = pode importar. Verificadas na suíte padrão por `server/__tests__/arquitetura-fronteiras.test.ts`
(regras em `scripts/arquitetura/regras.ts`); o legado fica na baseline (ver Ratchet).

| De \ Para | shell | domínio (mesmo) | outro domínio | integrador | plataforma | hub legado |
|---|---|---|---|---|---|---|
| shell | ✓ | ✓ | ✓ (registro) | ✓ | ✓ | ✓ |
| domínio | ✗ | ✓ | **só a API pública** | ✗ | ✓ | legado (ratchet) |
| integrador | ✗ | — | **só a API pública** | ✗ | ✓ | legado (ratchet) |
| plataforma | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ (exceto registros legados) |

1. **API pública de um domínio:** `server/<dom>/publico.ts` (servidor), `src/modules/<dom>/publico.ts` (front)
   e os arquivos `shared/` do domínio (tipos e regras puras, públicos por definição). O resto é interno.
2. **Plataforma não conhece domínio.** Precisou chamar um domínio a partir da infraestrutura? Inverta: o domínio
   se registra (função de registro chamada pelo shell) e a plataforma chama o que foi registrado.
3. **Sem ciclos**: nenhum ciclo entre módulos (fora shell e hubs) e nenhum ciclo de import de valor entre arquivos.
   Como os ciclos da Onda 2 da Fase 5 foram cortados: [ciclos.md](ciclos.md).
4. **Driver do banco** (`node:sqlite`, `sql.js`) só em `server/database/` (e testes/scripts de banco). Domínio
   acessa o banco por `server/database/sql.ts` (`tx`, `ler`); nunca pelo driver.
5. **Electron** só em `electron/`. O front nunca importa `server/` nem Node; `shared/` não importa `server/` nem `src/`.
6. **Hubs legados** só diminuem (ratchet): código novo de domínio não entra em `rpc.ts`, `queries.ts`,
   `types/index.ts`, `createApi.ts`; usa os contratos e o manifesto do módulo.
7. **Testes** (`__tests__/`, `*.test.ts`) podem importar o que precisarem.
8. **Como os imports são lidos** (`scripts/arquitetura/grafo.ts`): resolução do próprio compilador
   (`ts.resolveModuleName`) com o tsconfig de cada lado (`tsconfig.web.json` para `src/`, `tsconfig.node.json` para
   o resto), então aliases de `paths`, `index`, extensão `.js` e reexports valem como no `tsc`. Reexport
   (`export … from`) é aresta do arquivo que reexporta: um barril que expõe interno de outro domínio viola no
   próprio barril. **Tipo e valor:** as regras de fronteira valem para os dois (`import type`, `export type … from`
   e `import('…').T` não contornam nada); só os **ciclos** consideram apenas imports de valor, porque tipo some no
   build. `import x = require('…')` conta como valor.
9. **Limitações:** import local que o compilador não resolve é violação (`import-nao-resolvido`; asset como `.css`
   só precisa existir). `import()`/`require()` com alvo que não é texto literal é invisível ao grafo: é violação
   (`import-indeterminado`) fora de testes; em testes é permitido e não entra nas regras. Carregamento por outros
   meios (caminho montado em tempo de execução para `fs`, `spawn` de outro processo, `new Worker(url)`) não é
   import e não é verificado.

## Contratos

Canais RPC de módulo: contrato público tipado em `shared/` (`contratos.md`, ADR-A03/A04).

## Dados

- Banco principal único (escritor único, WAL, fail-stop: `docs/operacao/persistencia.md`). Sem banco por domínio.
- Cada tabela tem **um** domínio dono, que é o único escritor (`propriedade-dados.md`). Outro
  domínio lê ou escreve por contrato público do dono, não por SQL. Exceções legadas ficam listadas e só diminuem.
- Chaves estrangeiras entre domínios são mantidas quando protegem integridade: fronteira de código não é motivo
  para remover FK.
- Operação que escreve em tabelas de mais de um domínio: um único `tx()` (a atomicidade só existe dentro dele);
  o domínio que coordena chama as funções síncronas dos outros dentro do mesmo `tx()`.

## Comunicação entre módulos

- **Chamada direta** a uma função da API pública do outro domínio. Sem event bus genérico nem broker.
- Notificação para os clientes: `broadcast()` (SSE), como hoje.
- Reação a algo de outro domínio (ex.: Memória ouvindo eventos): função de registro explícita no módulo que
  ouve, chamada pelo shell no boot. Nada de assinatura dinâmica por string.

## Hexagonal só onde paga

Portas e adaptadores existem onde há troca real de implementação ou efeito externo caro de testar:
`ChatProvider` (Beeper/demonstração), provedores de Passagens, motores do gateway de IA, executor do restic.
Para o resto (CRUD de domínio), função + `tx()` basta: nada de interface + service + repository + adapter por
função.

## Onde cada verificação roda

| Verificação | Suíte (`npm test`) | `npm run verificar` (antes do commit) | `verificar:intervalo` (antes do push) | CI na PR |
|---|---|---|---|---|
| fronteiras entre módulos, ciclos, dono de cada arquivo | ✓ | ✓ | — | ✓ |
| dono de cada tabela e chave de settings; escrita em tabela alheia; operação multidomínio fora de `tx()` | ✓ (`arquitetura-dados`) | ✓ | — | ✓ |
| driver e persistência só na camada; sem `tx(async`; unidades de trabalho | ✓ (`arquitetura-banco`) | ✓ | — | ✓ |
| escritas em autocommit (detector, modo erro) | ✓ (toda a suíte) | ✓ (testes relacionados) | — | — |
| catálogo de IA | ✓ (`guardrails`) | ✓ | — | ✓ |
| ratchet das baselines | — | contra HEAD | contra a base | contra a base da PR |
| typecheck | — | ✓ | cada commit | ✓ |
| privacidade | — | — | `check:privacy --range` | ✓ |

CI (`.github/workflows/arquitetura.yml`): só o que é barato e não precisa de segredo nem de macOS; a suíte
completa continua local. Sem hooks de git instalados automaticamente.

## Ratchet

Violação existente quando a regra nasceu fica em `scripts/arquitetura/baseline-violacoes.json` e
`baseline-dados.json` (uma por linha,
`regra | de -> para`, sem número de linha). O teste falha com violação nova **e** com entrada morta (corrigiu,
apague a linha), então a baseline só desce. `scripts/arquitetura/ratchet.ts` compara com a revisão de referência
e barra entrada nova; aumento deliberado só com `RICKOS_BASELINE_AUMENTO="<motivo>"` local, nunca na CI.

**Hubs legados** (`scripts/arquitetura/hubs.ts`, `baseline-hubs.json`, teste `arquitetura-hubs`): mede o que passa
por eles **por nome**, não por linhas (contar linhas premiaria compactar código): `canal` registrado em `rpc.ts` ou
chamado em `createApi.ts`, `export` de `rpc.ts`, `queries.ts` e `src/types/`, `tabela` citada no SQL de
`rpc.ts`/`queries.ts` ou criada em `schema.ts` (responsabilidade de dados nova). Entrada nova falha; mover código
dentro do hub não muda nada; renomear conta como nova (aumento só com motivo, como acima). O catálogo de IA fica de
fora: cresce por regra. Limite: crescimento DENTRO de um handler ou função existente não é medido; isso fica para
a revisão.

## Medir

`npm run arquitetura:baseline -- --json <arquivo fora do repo>` (só lê código e histórico): tamanho por módulo,
imports entre módulos (valor × tipo × dinâmico), ciclos, imports de infraestrutura, tabelas citadas por mais de um
módulo, churn dos hubs, co-alteração domínio × hubs, arquivos por feature e blocos duplicados. Três acoplamentos
diferentes: **contenção de arquivo** (churn/co-alteração), **código** (imports) e **dados** (tabelas). Co-alteração
sozinha não prova acoplamento: um registro central muda junto com tudo sem que os domínios dependam entre si.
