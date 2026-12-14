# Fases da modernização e roadmap

Este é o único lugar do roadmap. Os detalhes de cada fase ficam no documento da área e na descrição do PR.

| Fase | Estado | Onde está o detalhe |
|---|---|---|
| 0–5 | entregue | `README.md` desta pasta, `ciclos.md`, `contratos.md`, `propriedade-dados.md` |
| 6A–6E | entregue | `docs/seguranca.md`, `docs/operacao/` (`agentes.md`, `persistencia.md`, `confiabilidade.md`), `docs/compute/` |
| 7: consolidação, performance e dívidas | entregue (PR #5) | abaixo |
| 7.1: Error Feedback Loop | **não iniciada** | — |
| 8: integração e promoção | **não iniciada** | pendências em `docs/operacao/confiabilidade.md`, promoção em `docs/operacao/stable.md` |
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

## O que não entra sem pedido explícito

- **7.1, Error Feedback Loop:** coletar erros do log e transformá-los em diagnóstico.
  - A 7E só deixou visíveis os erros de regra, como aviso.
  - O loop em si não foi antecipado.
- **8, integração e promoção:**
  - merge do PR #5 e promoção para Stable (decisões do usuário);
  - jobs do agendador legado no invólucro instrumentado;
  - fim do sql.js nos critérios de `docs/operacao/persistencia.md`.
- **9, Jarvis.**
