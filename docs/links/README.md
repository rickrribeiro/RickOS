# Links V2: central de navegação e biblioteca pessoal

Reformulação do módulo **Links** do rickOS: de lista de favoritos para central de navegação que substitui os
favoritos do Safari e o OneTab. Meta prática: trabalhar com menos de dez abas abertas, mesmo com centenas ou
milhares de links salvos.

Princípios que não mudam: **o sistema sugere, o usuário decide**; **IA só por botão** (zero chamadas automáticas);
**nada de cópia de página** (só metadados, classificações e resumos compactos pedidos pelo usuário).

## Documentos

| Documento | O que tem |
|---|---|
| [requisitos.md](requisitos.md) | Visão e requisitos consolidados (fonte: briefing "Links V2", 2026-12-01), com numeração RQ-* usada no resto |
| [auditoria-L0.md](auditoria-L0.md) | Estado real do código e do banco, divergências entre o briefing e o repositório |
| [arquitetura.md](arquitetura.md) | Modelo de domínio, schema proposto, migração, busca, segurança de URLs, IA e retenção, captura Safari |
| [decisoes.md](decisoes.md) | Registro de decisões (ADR-L01…) |
| [backlog.md](backlog.md) | Roadmap L0–L8 e backlog detalhado por tarefa (id, objetivo, escopo, dependências, aceite, testes, status) |
| [aceite-e-testes.md](aceite-e-testes.md) | Matriz de critérios de aceite e plano de testes (inclui os testes de "zero IA") |
| [safari-capture.md](safari-capture.md) | Integração com Safari: o que o PoC comprovou, o que é incerto, testes manuais |
| [progresso.md](progresso.md) | Registro de progresso por fase/tarefa |

Prova de conceito da extensão: [`experiments/safari-capture-poc/`](../../experiments/safari-capture-poc/README.md)
(fora de `src/` e `server/`, não entra em produção).

## Estado

- **L0: aprovada com ajustes em 2026-12-01.**
- **L1 (fundação e tela mínima): concluída em 2026-12-01**, aguardando aprovação para a L2a. Migração do banco real ainda não feita (etapa a autorizar).
- Ordem: L1 → L2a → L3 → L2b → L4 → L5 → L6 → L7 → L8. Andamento em [progresso.md](progresso.md).
