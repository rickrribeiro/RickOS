# Fases da modernização e roadmap

Este é o único lugar do roadmap. Os detalhes de cada fase ficam no documento da área e na descrição do PR.

| Fase | Estado | Onde está o detalhe |
|---|---|---|
| 0–5 | entregue | `README.md` desta pasta, `ciclos.md`, `contratos.md`, `propriedade-dados.md` |
| 6A–6E | entregue | `docs/seguranca.md`, `docs/operacao/` (`agentes.md`, `persistencia.md`, `confiabilidade.md`), `docs/compute/` |
| 7: consolidação, performance e dívidas | entregue (PR #5) | abaixo |
| 7.1: Error Feedback Loop | entregue (PR #5) | `docs/operacao/erros-em-runtime.md`, skill `/analisar-logs` |
| 8: integração e promoção | entregue (2026-12-15) | `docs/operacao/promocao.md`, `docs/operacao/stable.md`; abaixo |
| 9: Jarvis | **não iniciada** | — |

## Fase 7, em resumo

- **Arquitetura:**
  - tipos de domínio saíram de `src/types` para `shared/`;
  - `queries.ts` virou só reexportação;
  - acesso entre módulos passa por `publico.ts`;
  - novos contratos para viagens, documentos de viagem, calendário, contatos e notificações.
  - Violações de fronteira: 176 → 18. Hubs: 497 → 447. Namespaces sem contrato: 21 → 16.
  - Os restantes estão justificados no relatório da fase, no PR.
- **Qualidade:**
  - `noUnusedLocals` ligado;
  - lint sem avisos, com `--max-warnings 0`;
  - promessas soltas do front passam por `emSegundoPlano`.
- **Performance** (build de produção, dados sintéticos):
  - primeiro carregamento em pt-BR: 1380 → 681 KB, e 437 → 213 KB em gzip, porque en/es são baixados sob demanda;
  - consultas das telas diárias medidas em três volumes (`scripts/bench/consultas.ts`): nenhum índice novo, porque o ganho não seria visível.
- **Armazenamento:** inventário em `docs/operacao/armazenamento.md`. Prévias Git abandonadas de Estudos entram em relatório; apagar depende de uma opção local.
- **Confiabilidade:** quatro pendências da 6E corrigidas (`docs/operacao/confiabilidade.md`).

## Fase 7.1, em resumo

- **Captura:** RPC com cara de defeito, jobs, integrações (Google, Pluggy, Mensagens, regras), fail-stop de
  persistência, falha não tratada do processo e do front (`erros:registrar`). Condição esperada não vira registro.
- **Formato:** JSONL em `<pasta de dados>/logs/erros/`, campos fechados e sanitizados, fingerprint determinístico.
- **Limites:** 5 MB/24 h por arquivo, 14 dias, 50 MB no total, mesmo sem análise.
- **Análise:** skill `/analisar-logs` (manual) sobre um lote congelado; issue só com confirmação, limpeza por grupo.
- Detalhes: `docs/operacao/erros-em-runtime.md`.

## Fase 8, em resumo

- **8A:** ensaio sintético completo da promoção e runbook (`docs/operacao/promocao.md`).
- **8B:** promoção real em dois degraus (`18df9dc` com motor nativo em v53, depois v57). Antes, cópia fria
  verificada e backup restic com restauração comprovada. O Stable roda por LaunchAgent; PRs #4 e #5 integradas
  com merge commits, e a árvore integrada é a do release em produção.
- **Pendências aceitas:** backup só local (o remoto fica com o usuário); payloads reais de Claude Code e Codex
  ainda não validados (`capturar-payloads.mjs`).

## O que não entra sem pedido explícito

- **Depois da 8:**
  - jobs do agendador legado no invólucro instrumentado;
  - fim do sql.js nos critérios de `docs/operacao/persistencia.md`.
- **9, Jarvis.**
