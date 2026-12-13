# Arquitetura: registro de decisões (ADR-A*)

Formato curto: contexto → decisão → alternativa descartada → consequência.

## ADR-A01 — Monólito modular com fatias verticais, verificado por regras

- Contexto: hubs legados (`rpc.ts`, `queries.ts`, `types/index.ts`, `createApi.ts`) concentram vários domínios e são
  os arquivos mais alterados; módulos maduros já são fatias (servidor + shared + front) com baixa co-alteração.
- Decisão: formalizar 4 categorias (shell, domínio, integrador, plataforma) + hubs legados, com dono por caminho em
  `scripts/arquitetura/mapa.ts` e regras de dependência testadas na suíte padrão, com baseline para o legado.
- Descartado: microsserviços, bancos por domínio, multi-repo, plugins dinâmicos (custo operacional sem problema que
  justifique num app de um usuário); reorganizar todas as pastas agora (reescrita disfarçada).
- Consequência: código novo segue as regras; o legado entra num ratchet e diminui por módulo (Fase 4).

## ADR-A02 — API pública em `publico.ts`, comunicação por chamada direta

- Decisão: a superfície de um domínio para os outros é `server/<dom>/publico.ts`, `src/modules/<dom>/publico.ts` e
  seus arquivos `shared/`. Integração entre domínios por chamada direta a essas funções; eventos só via `broadcast`
  para clientes e registros explícitos no boot.
- Descartado: `index.ts` como barril (import de diretório expõe tudo sem querer, e `index.ts` já tem outro sentido
  em `src/types` e `server/i18n`); event bus genérico (indireção sem necessidade concreta, esconde dependências do grafo).
- Consequência: uma dependência entre domínios aparece no grafo de imports e é verificável.

## ADR-A03 — Contrato público tipado como fonte única dos canais RPC de um módulo

- Contexto: um canal era definido três vezes (handler em `rpc.ts`, interface + lista `*_METHODS` no front,
  tipo em `src/types/index.ts`), sem validação dos argumentos na fronteira da rede.
- Decisão: `definirContrato(ns, { canal: canal({ tipo, args: [validadores], retorno, visibilidade, agente }) })` em
  `shared/`; servidor (`registrarContrato`) e cliente (`clienteDe`) derivam dele. Validadores mínimos próprios
  (`shared/contratos/rpc.ts`): forma na fronteira; regras de negócio ficam no domínio. Piloto: Entretenimento.
- Descartado: zod/valibot (dependência nova para checar meia dúzia de formas; o projeto não tem biblioteca de
  validação e a validação fina já está nos repositórios); gerar código a partir de um esquema (mais um passo de
  build e uma fonte a mais); converter todos os 52 namespaces agora (fora do escopo; ficam na baseline).
- Consequência: namespace novo nasce com contrato (o ratchet de contratos recusa o contrário); os legados migram por
  módulo na Fase 4.

## ADR-A04 — Consulta × comando: tipo declarado, sem fronteira de transação automática

- Contexto: avaliar o tipo do canal como fronteira de transação (consulta em `ler()`, comando num `tx()` único).
- Decisão: o tipo é declarado e verificado (consulta não declara efeitos; teste prova que as consultas do
  Entretenimento não alteram o banco), mas o adaptador NÃO abre transação.
- Descartado: comando = um `tx()` em volta do handler. Mudaria comportamento: `tx()` exige função síncrona (o handler
  é assíncrono), `verificar` chama o Gemini (segurar a trava de escrita durante a rede), `importar` faz o backup
  antes da transação, e capas gravam arquivo fora do banco. Consulta em `ler()` não muda nada (`ler` só entrega a
  conexão) e não acrescenta garantia.
- Proposta (Fase 4): comandos só de banco expõem uma função síncrona `(c, ...args)` e o adaptador a roda num `tx()`;
  os demais declaram `transacao: 'propria'` e continuam como estão.

## ADR-A05 — Migrações por módulo: nível = 53 + aplicadas; o banco lê os manifestos por import dinâmico

- Contexto: migração por módulo sem perder o que já interpreta `user_version` (recusa do build antigo pelo
  cabeçalho, `--schema-maximo` da reversão de motor, autorização `v<de>-v<para>` do Stable, `rollback.mjs`).
- Decisão: `MIGRATIONS` central congelada em v53; cada migração de módulo aplicada sobe `user_version` em 1, e o
  registro `rickos_migracoes` (chave `<modulo>:<id>`, checksum do SQL normalizado) é a fonte de quais foram
  aplicadas. Ativação preguiçosa: sem pendente, nada muda. O executor (plataforma) carrega `server/modulos.ts`
  (raiz de composição) por import dinâmico na abertura: única exceção à regra plataforma → shell, testada.
- Descartado: (a) época fixa (v54 = "tem registro") com o resto só na tabela: build antigo da mesma época abriria
  banco com migração desconhecida e só a recusaria lendo a tabela; o Stable perderia a autorização por versão.
  (b) lista central de migrações em `db.ts` importando os módulos: inverte a dependência (plataforma conhecendo
  domínio) e cria ciclo de import. (c) injeção pelo boot do servidor: scripts (backup, motor-banco, reparos) que
  abrem o banco sem subir o servidor veriam o nível errado.
- Consequência: a primeira migração por módulo fecha a reversão de motor para o 341ee46 (aviso no log + cópia
  pré-migração; runbook em `docs/operacao/migracoes-por-modulo.md`). Dois builds com conjuntos diferentes e mesmo
  número de migrações têm o mesmo nível; o registro recusa na abertura.
