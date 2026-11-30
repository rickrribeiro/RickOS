# Links V2: registro de progresso

## 2026-12-01 — L0 aprovada com ajustes

- Histórico local da L0 sanitizado (commits da L0 reescritos antes de qualquer push; nenhum dado pessoal).
- Política permanente de privacidade do repositório (`CLAUDE.md`, `docs/seguranca.md`, `npm run check:privacy`).
- ADRs atualizadas: L01 (compatibilidade × recuperação), L05 (duplicata exata conservadora), L06 (garantias da
  busca), L08 (sem contagem retroativa), L09 (retenção verificada por motor), L10 (JXA no Electron, janelas
  escolhidas antes da leitura, fechamento sem ambiguidade), L13 (validação na conexão).
- Ordem aprovada: L1 → L2a → L3 → L2b → L4 → L5 → L6 → L7 → L8.

## 2026-12-01 — L0 concluída (aguardando aprovação)

Feito:
- Auditoria do módulo, schema, migrações, gateway de IA, retenção, segurança do servidor, UI, integrações
  ([auditoria-L0.md](auditoria-L0.md)).
- Inspeção do schema real numa cópia isolada, fora do repositório (conteúdo não registrado).
- Benchmark sintético de busca em sql.js (LIKE × FTS4; FTS5 indisponível): tabela na auditoria §4.
- PoC Safari: extensão MV3 gerada e compilada (BUILD SUCCEEDED, sem assinatura); protocolo de confirmação por item
  validado com `curl` contra `mock-server.mjs` (falhas simuladas, idempotência, CORS); JXA enumerou abas das janelas
  visíveis com título e URL (nada registrado).
- Documentos: requisitos, arquitetura, decisões (ADR-L01…L13), backlog, aceite e testes, Safari.

Não feito / pendente:
- Testes manuais do Safari (checklist A1–A11 e B1–B4 em [safari-capture.md](safari-capture.md)).
- Exemplos reais de exportação do OneTab e de favoritos HTML (LK-301), a fornecer pelo usuário.

Pré-requisito da L1: nenhum servidor sobre o banco real; desenvolvimento com `RICKOS_DATA_DIR` e porta próprios.

Decisões que pedem aprovação: ADR-L03 (legados → Inbox, marcados preservados), ADR-L10 (Safari: JXA antes da
extensão), divisão L2a/L2b e ordem L1 → L2a → L3 → L2b.
