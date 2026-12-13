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
