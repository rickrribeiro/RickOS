# Manifestos e registro de módulos

Cada módulo declara o que traz em manifestos estáticos, um por lado:

| Lado | Arquivo | Declara |
|---|---|---|
| servidor | `server/<modulo>/manifesto.ts` (`definirModuloServidor`) | identidade, dependências, contratos públicos, registro dos handlers RPC, jobs do agendador, API pública |
| front | `src/modules/<modulo>/manifesto.ts(x)` (`definirModuloFront`) | identidade, dependências, páginas (rota `#/<id>`), itens da sidebar, ícones, arquivos/prefixos de traduções, namespaces de `window.api`, widgets |

Migrações por módulo entram no manifesto do servidor na entrega 3.7.

`passosDeMigracaoLegada` (servidor, opcional): código de migrações **centrais antigas** de `db.ts` (por `PRAGMA
user_version`) que dependem do módulo. Número e rótulo ficam congelados em `db.ts`, que chama
`passoDeMigracaoLegada(n)`; o código vem do manifesto, pelo mesmo carregamento dinâmico dos manifestos, para a
plataforma de banco não importar o domínio. Número repetido entre módulos é recusado pelo registro; passo ausente é
erro alto na abertura. Só para migrações que já existem (Links V2: 50–52); migração nova vai em `migracoes`.

## Registro

- Raízes de composição: `server/modulos.ts` e `src/modulos/index.ts`. **Uma linha por módulo, em ordem
  alfabética**: sessões paralelas que acrescentam módulos diferentes não editam a mesma linha.
- `montarRegistro` (`shared/modulos/registro.ts`, puro) valida e ordena: id válido e único, dependências
  existentes e sem ciclo, nenhuma identidade repetida entre módulos (contrato, job, página, namespace de `window.api`,
  arquivo/prefixo de traduções, widget). Ordem topológica com desempate alfabético (independe da ordem da lista).
  Problema = `ErroDeRegistro` com **todos** os problemas: o servidor não sobe e o front não carrega, em vez de um
  módulo sumir calado.
- Derivados no front: `Page` = páginas legadas + `PaginaDeModulos` (literais dos manifestos; uma asserção de tipo
  impede que vire `string`); `PAGES` (App.tsx) = legadas + `paginasDosModulos()`; `NAV_GROUPS` = grupos base +
  `encaixarNavegacao` (grupo e âncora precisam existir).
- No servidor: `rpc.ts` chama `registrarRpc` de cada módulo; `startScheduler`/`stopScheduler` ligam e desligam os
  `jobs` (não rodam nos testes, que sobem sem agendador).

## Verificação (`server/__tests__/arquitetura-manifestos.test.ts`)

- Manifesto no disco que não está na raiz de composição (servidor e front) → falha.
- Lista fora de ordem ou com mais de um módulo por linha → falha.
- Manifesto fora da pasta do módulo que declara, ou id fora do mapa de arquitetura → falha.
- Contrato declarado sem handler registrado → falha.
- Traduções declaradas ausentes num dos 3 idiomas, ou com chave fora do prefixo; ícone fora do pacote padrão → falha.
- Grupo/âncora de navegação inexistente → falha. Casos plantados de duplicata, dependência ausente, ciclo e
  identidade repetida.

## Fora de escopo (de propósito)

Plugins dinâmicos, descoberta automática por glob em tempo de execução, marketplace, module federation. A lista
explícita é a fonte; o teste só garante que ela não esquece ninguém.
