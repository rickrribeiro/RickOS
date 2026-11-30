# Links V2: roadmap e backlog

Status: ⬜ a fazer · 🟨 em andamento · ✅ feito · ⏸ bloqueado/aguardando aprovação.
Cada tarefa vira um commit próprio (`feat(links): …`, `test(links): …`, `docs(links): …`).
Critérios `CA-*` estão em [aceite-e-testes.md](aceite-e-testes.md).

## Roadmap

| Fase | Entrega | Status |
|---|---|---|
| L0 | Auditoria, arquitetura, backlog, PoC Safari | ✅ aprovada com ajustes (2026-12-01) |
| L1 | Fundação: modelo de dados, migração, categorias, tags, projetos, busca, filtros, lote, segurança de abertura | ✅ (aguardando aprovação) |
| L2a | Navegação interna, lista compacta, captura rápida, edição completa (base para a L3) | ⬜ |
| L3 | Importação, Inbox, triagem (com IA manual) e captura do Safari via JXA | ⬜ |
| L2b | Acabamento visual: cards, agrupado, Visão geral completa, gerenciadores com mesclagem, filtros salvos | ⬜ |
| L4 | Recorrência, consumo, fila, radar | ⬜ |
| L5 | Coleções e sessões | ⬜ |
| L6 | rickOS Capture (Safari) | ⬜ |
| L7 | Enriquecimento manual | ⬜ |
| L8 | Integrações, busca semântica sob demanda, revisão final | ⬜ |

**Ordem aprovada: L1 → L2a → L3 → L2b → L4 → L5 → L6 → L7 → L8.** Divisão da L2: dividir a L2 em **L2a** (navegação interna, lista compacta, captura
rápida, edição completa — o mínimo para substituir a página atual) e **L2b** (cards, agrupado, Visão geral completa,
gerenciadores com mesclagem, filtros salvos), executando **L1 → L2a → L3 → L2b → L4…**. Motivo: a triagem das abas
acumuladas (L3) só precisa da lista e do editor; o acabamento visual não deve atrasá-la. Sem mudança de produto.

Desenvolvimento e testes: **nenhum servidor sobre o banco real**; sempre `RICKOS_DATA_DIR=<pasta descartável>`
e `RICKOS_PORT` próprio. A migração do banco real é uma etapa posterior, autorizada explicitamente.

---

## L1 — Fundação e organização

### LK-101 — Utilitários puros de URL
- Objetivo: `shared/links/url.ts` com `urlAbrir`, `urlKey` (exata conservadora), `chaveParecida` (+ diferenças), `dominio`, `esquemaPermitido`,
  `classificarRisco`, `redigir`, `textoDeBusca`.
- Escopo: só funções puras + testes. Sem banco.
- Dependências: —
- Aceite: CA-URL-1…6.
- Testes: `server/links/__tests__/url.test.ts` (IDN, portas, `#/`, utm, query preservada, userinfo, IPs privados v4/v6,
  esquemas perigosos, sem esquema).
- Status: ✅

### LK-102 — Schema e migração v50
- Objetivo: colunas novas em `links`, tabelas `link_categories`, `link_tags`, `link_tag_map`, `link_projects`;
  backfill de `urlKey`, `domain`, `searchText`, `updatedAt = createdAt`, `source = 'legado'`, `isInternal`;
  tags JSON → entidades (nome exibido = primeira grafia vista; `nameKey` = trim + colapsa espaços + minúsculas +
  sem acento).
- Escopo: `schema.ts` (tabelas novas), `db.ts` (`MIGRATIONS` v50 com `ALTER` em `try/catch`, índices, backfill).
  `tags`/`checked` intocados.
- Dependências: LK-101.
- Aceite: CA-MIG-1…6.
- Testes: `migracao.test.ts` com banco sintético na versão 49 (tags variadas, duplicadas por caixa/espaço, JSON
  inválido, URL sem esquema, `checked` misto, 2.000 links) → contagens e associações preservadas; reexecução não
  duplica; cópia isolada do banco existente migrada e conferida fora do repositório (resultado sem dados).
- Status: ✅

### LK-103 — Repositório e RPC do novo modelo
- Objetivo: `server/links/repo.ts` (CRUD completo, categorias, tags, projetos, contadores de abertura) e canais
  `links:*` novos; manter os antigos funcionando até a página nova substituir a antiga.
- Escopo: criar só com URL (título provisório = domínio + path curto); `markOpened` incrementa `openCount`;
  `updatedAt` e `searchText` em toda escrita; `broadcast('links:changed')`.
- Dependências: LK-102.
- Aceite: CA-CRUD-1…5, CA-IA-0 (zero IA).
- Testes: `repo.test.ts` (inclui spy de `definirMotorDeTeste`).
- Status: ✅

### LK-104 — Categorias e tags (servidor)
- Objetivo: criar, renomear, cor/ícone, reordenar, mesclar (prévia: quantos links mudam), excluir seguro
  (transferir para outra categoria ou desassociar); tags com `nameKey` único, sugestões determinísticas
  (mais usadas + co-ocorrência com as já escolhidas + prefixo), "possíveis redundâncias" (mesmo `nameKey` sem
  acento/plural simples `s`, distância de edição ≤ 1 em nomes ≥ 5 letras) só listadas.
- Dependências: LK-103.
- Aceite: CA-ORG-1…6.
- Testes: `organizacao.test.ts`.
- Status: ✅

### LK-105 — Abertura segura
- Objetivo: toda abertura passa por `esquemaPermitido` no front (web e desktop); `openExternal` web recusa esquemas
  fora da allowlist. Abrir em lote: confirmação acima de 10 abas.
- Escopo: `src/api/createApi.ts` (validação mínima, sem mudar o comportamento de http/https/mailto) e store de Links.
- Dependências: LK-101.
- Aceite: CA-SEC-1, CA-SEC-2.
- Status: ✅

### LK-106 — Busca e filtros no servidor
- Objetivo: `server/links/busca.ts` + `links:query` com filtros (finalidade, arquivado, categoria, tags qualquer/todas,
  sem tags, projeto, domínio, datas de criação e último acesso, origem), ordem e paginação; contagens por
  finalidade para a navegação.
- Dependências: LK-103.
- Aceite: CA-BUSCA-1…4.
- Testes: `busca.test.ts` com 5.000 links sintéticos, tempos medidos e registrados em `progresso.md`.
- Status: ✅

### LK-107 — Operações em massa (servidor)
- Objetivo: `links:bulk({ ids, op })` transacional: finalidade, categoria, tags ±, projetos ±, arquivar, restaurar,
  excluir; `links:bulkPreview` devolve o que muda. Um `saveDb()` por operação.
- Dependências: LK-104.
- Aceite: CA-LOTE-1…3.
- Status: ✅

### LK-108 — Página mínima sobre o novo modelo
- Objetivo: trocar a página atual sem perder funções: lista com busca e filtros, captura só com URL, editor completo
  (progressive disclosure), seletor de tags com autocomplete, seleção temporária + barra de lote, "Abrir marcados"
  e "Abrir por tag" preservados, exclusão com confirmação. i18n em `locales/*/links.ts`.
- Nota: se a divisão L2a for aprovada, a navegação interna completa fica para a L2a; aqui é a tela única.
- Dependências: LK-103…107.
- Aceite: CA-UI-1…4; desktop e 390 px; duas skins × claro/escuro.
- Status: ✅

### LK-109 — Documentação e fechamento da L1
- `docs/links/progresso.md`, `CLAUDE.md` (linha da tabela de caminhos para `server/links/` e testes em `npm test`).
- Status: ✅

---

## L2a / L2b — Nova experiência visual (detalhar ao fim da L1)

L2a = LK-201, LK-203 (só lista compacta), LK-207 (mínimo); L2b = LK-202, LK-203 (cards/agrupado), LK-204,
LK-205, LK-206, LK-208.

| Id | Tarefa |
|---|---|
| LK-201 | Navegação interna (trilho desktop, chips + "Mais" no celular), visão persistida |
| LK-202 | Visão geral: captura rápida, primários, (para abrir hoje — placeholder até L4), coleções favoritas, fila, resumos de Inbox/radar |
| LK-203 | Modos cards / lista compacta / agrupado (categoria, finalidade, tag, projeto); preferências em `localStorage` |
| LK-204 | Primários: fixar, destacar, ordenar por arrastar (HTML5) e por teclado |
| LK-205 | Gerenciadores de categorias e tags (mesclar com prévia, redundâncias, cores, ícones) |
| LK-206 | Filtros salvos (`link_saved_filters`), fixáveis no trilho |
| LK-207 | Mobile dedicado (busca no topo, alvos 40 px, gaveta tela cheia) + screenshots |
| LK-208 | Allowlist de esquemas extras (`obsidian://` etc.) e opção de favicon |

## L3 — Captura e triagem

| Id | Tarefa |
|---|---|
| LK-301 | Coletar exemplos reais (OneTab exportado, favoritos HTML do Safari) — **fornecidos pelo usuário**, analisados sem commitar dados pessoais; fixtures sintéticas no mesmo formato |
| LK-302 | Parsers puros (colar, OneTab, HTML Netscape, JSON próprio) + testes |
| LK-303 | Prévia e aplicação transacional, idempotente, `link_imports`, backup acima de 200 itens |
| LK-304 | Modo triagem (individual, lote, atalhos, progresso, desfazer a última, retomável) |
| LK-305 | `fetchSeguro` + "Buscar título" (manual) |
| LK-306 | Chamada `links.classificar` no catálogo + `MANIFESTO`, job manual com escopo/cancelamento, `link_ai_proposals`, UI de aprovação por item/campo/lote |
| LK-307 | Testes RQ-Z1 da fase (zero IA em import/triagem; escopo; proposta não altera antes de aprovar; cancelamento) |
| LK-308 | "Capturar abas do Safari" (caminho B, JXA) com prévia e fechamento opcional confirmado — **se ADR-L10 for aprovada**; antes, testes manuais B1–B4 de `safari-capture.md` |

## L4 — Recorrência e consumo

| Id | Tarefa |
|---|---|
| LK-401 | `shared/links/recorrencia.ts` + testes de calendário (dia 31, fevereiro bissexto, semanas, intervalo, sem acúmulo, fusos) |
| LK-402 | Migração L4 (consumo, fila, recorrência), `link_radar_state` |
| LK-403 | "Para abrir hoje": abrir e registrar, concluir, pular, adiar, abrir todos (explícito) |
| LK-404 | Ver depois: intenção, estados, ações ao concluir, fila prioritária manual |
| LK-405 | Radar determinístico com limiares configuráveis, adiar/dispensar |

## L5 — Coleções e sessões

| Id | Tarefa |
|---|---|
| LK-501 | Coleções (CRUD, ordem, abrir todos/selecionados, membros em lote) |
| LK-502 | Converter "marcados" em coleção (ação explícita, com prévia) |
| LK-503 | Sessões (snapshot, janelas, restauração total/parcial com contagem, arquivar, excluir) |
| LK-504 | Grupo do OneTab → sessão na importação |

## L6 — rickOS Capture (Safari)

| Id | Tarefa |
|---|---|
| LK-601 | Testes manuais do PoC (checklist em `safari-capture.md`) com o usuário — **bloqueia o desenho final** |
| LK-602 | Rota `/api/links/capture` + chave de captura + ajuste do `guarda` (aprovação) + `link_captures` |
| LK-603 | Extensão de produção (popup com finalidade/categoria/tags/anotação, sessão, fechar confirmado) |
| LK-604 | Documentação de instalação/assinatura local |

## L7 — Enriquecimento

| Id | Tarefa |
|---|---|
| LK-701 | `links.resumir` (catálogo), conteúdo temporário via `fetchSeguro`, `link_enrichment` |
| LK-702 | Testes de não retenção (sentinela no banco, backups, `prompt_executions`, transcript) |
| LK-703 | Resumos e palavras-chave entram no `searchText` |

## L8 — Integrações e inteligência avançada

| Id | Tarefa |
|---|---|
| LK-801 | Projetos: referências na página do projeto; decidir convivência com `project_notes.kind='link'` |
| LK-802 | Estudos: vínculo a `study_topics`/`study_sources` sem duplicar lógica |
| LK-803 | Link → tarefa no Inbox geral (explícito) |
| LK-804 | Jarvis: consultas determinísticas (desenho a aprovar, ver divergência D2) |
| LK-805 | Relações e busca semântica sob demanda (embeddings só com aprovação de arquitetura) |
| LK-806 | Revisão final de performance, segurança, exportação/restauração ponta a ponta |
