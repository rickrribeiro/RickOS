# Links V2: registro de progresso

## 2026-12-01 — L7 e L8 concluídas (fim do plano do Links V2; validação manual pendente)

- **L7, enriquecimento (só por botão + confirmação):** `server/links/enriquecimento.ts` busca na hora o texto público (`buscarTextoPublico`, mesmas proteções do `fetchSeguro`, até 1 MB, sem cookies/credenciais) e chama `links.enriquecer`; grava só resumo, conceitos, palavras-chave, data e metadados (`link_enrichment`). Login/paywall/pouco texto/vídeo sem texto público → "sem conteúdo suficiente", nada inventado. Resumo entra na busca e no JSON. Mesmo job/cancelamento da L3 (`iniciarJobPorLink`).
- **Relacionados:** regras (tags, categoria, domínio, palavras do título/resumo); "Analisar com IA" (`links.relacionar`) é outra ação explícita e não grava nada.
- **Retenção local (pendência da L3, resolvida):** uma chamada sintética por motor com sentinela aleatória, mesmas opções do app. Claude Code (`--no-session-persistence`, sem ferramentas): nenhum transcript/sessão criado; sentinela ausente de `~/.claude*`, `$TMPDIR`, `/tmp` e do banco. Codex (`--ephemeral`): nenhuma sessão gravada; `logs_*.sqlite` mudou, mas sem a sentinela. Os dois ficam disponíveis; ChatGPT segue fora das chamadas de Links (não validado). Retenção no provedor externo não é garantida.
- **L8:** Projetos (já havia seletor, filtro e lote) ganham a seção de links na página do projeto; Estudos via `link_study` (menu "Estudos…", lote, filtro, materiais no tópico livre e no guiado); "Criar tarefa no Inbox" com título/descrição revisados, URL na nota e `link_todos`; consultas determinísticas em `server/links/consultas.ts` (canal `links:consulta`). O Jarvis hoje só manda um pedido livre ao CLI, sem ferramentas: a integração conversacional fica para uma fase do próprio Jarvis.
- **Melhorias futuras (não feitas):** embeddings/busca semântica, se a busca convencional não bastar; transcrição de vídeos; agrupamento além dos itens carregados; extensão do Safari (L6).

## 2026-12-01 — L5 concluída (aguardando validação manual; L6 não iniciada)

- **Coleções** (`server/links/colecoes.ts`): grupos manuais ordenados, link em várias, favoritas na Visão geral, filtro `colecaoId`, conversão explícita dos marcados (não desmarca), excluir não apaga links.
- **Sessões** (`server/links/sessoes.ts`): snapshot com URL/título/ordem/janela preservados mesmo se o link mudar ou sumir; da seleção ou de uma captura do Safari (mesma leitura JXA, nada é fechado); restaurar tudo ou parte; itens → links ou → coleção só por ação explícita; renomear, anotar, arquivar, excluir.
- **JSON** `rickos-links` v1 com campos opcionais (arquivos antigos continuam válidos): recorrência, consumo e fila por link; coleções; e, exportando tudo, sessões e filtros salvos (ids remapeados por nome).
- Tabelas novas só no schema (sem migração). Exclusões limpam coleções/vínculos de sessão explicitamente (não dependem de `PRAGMA foreign_keys`).
- Backlog mantido: agrupamento só sobre os itens carregados; validação manual do Safari; retenção em disco dos motores de IA.

## 2026-12-01 — L2b e L4 concluídas (aguardando validação manual; L5 não iniciada)

- **L2b:** apresentação em lista, cards ou agrupada (categoria, domínio, finalidade, tag, grupo de origem), por aparelho; tags extras num popover "+N"; filtros salvos (`link_saved_filters`) criados na lista, fixáveis na navegação e geridos em Organizar; categorias com mesclagem e arrastar; tags com cor e busca.
- **L4:** recorrência pura em `shared/links/recorrencia.ts` (sem acúmulo, dia 31 → último dia, "hoje" do aparelho); migração 52; abrir pelo rickOS conclui a ocorrência; "Para abrir hoje" (concluir, pular, adiar, abrir todos); intenção/estado de consumo e "Concluir…" com destino; fila prioritária manual (`queuePosition`); radar determinístico (`server/links/rotina.ts`, limiares 7/30/60/90 por aparelho, adiar por regra em `link_radar_state`, Biblioteca nunca entra).
- **Visão geral:** Primários → Para abrir hoje → Fila → Inbox → Radar → Categorias → Recentes (espaço para coleções marcado no código).
- Testes: `recorrencia.test.ts`, `rotina.test.ts`, `semIa` e migração atualizados. Sem IA nessas funções.

## 2026-12-01 — L3 concluída (aguardando aprovação para a L2b)

| Tarefa | Entrega |
|---|---|
| LK-301/302 | Leitura de colar/OneTab, favoritos HTML (Safari/Chrome/Firefox) e JSON próprio, com limites e tempo linear |
| LK-303/304 | Prévia com duplicatas (exata/parecida/no lote), correção, decisões por item e em lote, idempotência (`reqId`), revalidação contra mudanças concorrentes, backup acima de 200 itens |
| LK-305 | Modo triagem do Inbox (atalhos 1–4, desfazer) |
| LK-306 | "Buscar título" só por clique, com proteção SSRF (`fetchSeguro.ts`); só o `<title>` é guardado |
| LK-308 | Captura de abas do Safari via JXA, só no Electron/macOS; fechamento só após salvar, com revalidação de identidade |
| LK-307 | IA só por botão (link, selecionados, Inbox até 500): confirmação com escopo/motor/amostra, propostas por campo, aprovação/correção/rejeição, sem retry automático; Claude Code (`--no-session-persistence`) e Codex (`--ephemeral`); ChatGPT fora |
| LK-309 | Exportação JSON `rickos-links` v1: tudo, resultado atual ou selecionados; integral (restaurável) ou para compartilhar (sem dados privados, omite links sensíveis/internos) |

Testes: unitários com dados sintéticos em `server/links/__tests__/` (Safari só com executor falso). Validação de interface: manual, pelo usuário.

## 2026-12-01 — L2a concluída (aguardando aprovação para a L3)

Antes de começar: o `dev:web` sobre o banco real estava rodando; o usuário o encerrou. Desenvolvimento e
validações só em ambiente isolado (pasta temporária, porta 4399, web 5399) com dados sintéticos.

| Tarefa | Resultado |
|---|---|
| LK-201 | Trilho interno compacto (188 px) no desktop; chips que quebram linha + "Mais" (folha) no celular |
| LK-202a | Visão geral v1 (busca, captura, primários, aguardando organização com classificação manual, categorias, aberturas recentes reais, boas-vindas quando não há links) |
| LK-203a / LK-213 | Lista compacta (38 px por linha) ou confortável; colunas configuráveis; preferências persistem; filtros limpam ao trocar de visão |
| LK-207a | 390 px e 768 px sem rolagem horizontal; menus como folha; alvos de 40 px |
| LK-211 | Captura em todas as visões, destino sempre escrito ao lado ("Vai para: …") |
| LK-212 | Editor reorganizado; confirmação ao descartar; erro não perde dados |
| LK-214 | Electron: CA-SEC-1 e CA-UI-2 validados (ver abaixo) |

Testes:
- `npm test`: 859/859 (inclui o novo teste de zero IA na interface do módulo); typecheck limpo.
- Roteiro Playwright sobre servidor isolado, cenários sintéticos **vazio**, **pequeno** (6 links) e **grande**
  (300 links): 61/61 verificações (fluxos de captura, visão geral, busca, troca de visão, paginação,
  preferências após recarregar, captura contextual, categorias, menu ⋯, lote com prévia, Abrir marcados,
  Abrir por tag, editor; 390/768/1280 px; skins classic/devlytics × escuro/claro; sem erros de console).
- Electron (build versionado, copiado para pasta temporária com outro nome de app, `--user-data-dir` temporário,
  `--use-mock-keychain`, servidor e renderer isolados; `shell.openExternal` substituído no processo principal
  para nada abrir no navegador do usuário): 12/12 — http(s) chega ao sistema; `javascript:`/`data:` recusados
  no renderer; `javascript:`/`file:` recusados pelo processo principal mesmo por IPC direto; `window.open` só
  repassa http(s); abrir pela interface registra a abertura; 1280 e 1000 px sem rolagem horizontal.
- Pasta de dados real: listagem (nomes, datas, tamanhos) e hash do banco idênticos antes e depois.

Limitações: chips da linha compacta podem ser cortados quando há muitas tags (o restante aparece em
"Confortável"); a cópia de URL depende da API de área de transferência (em HTTP na rede local pode falhar e o
app avisa); recarregar a página volta à visão salva, não à categoria aberta.

## 2026-12-01 — Revisão do isolamento dos testes (antes da L2a)

- Removida a variável opcional `RICKOS_PROIBIR_DADOS_REAIS` (introduzida na L1): dependia de alguém lembrar de
  configurá-la. No lugar, isolamento automático: `npm test` pré-carrega `server/__tests__/isolamento.ts` (pasta
  temporária nova por processo) e `dataDir()` recusa, dentro do test runner do Node, pasta fora do temporário.
  `npm run dev`/`dev:web` não mudam. Testes: `server/__tests__/isolamento.test.ts`.
- Exemplos dos testes da L1 trocados por nomes inequivocamente sintéticos (commits locais reescritos).

## 2026-12-01 — L1 concluída (aguardando aprovação para a L2a)

Tudo testado em pasta temporária / servidor isolado (`RICKOS_DATA_DIR` próprio, porta 4399, web 5399) com
dados **sintéticos** (`example.com`/`.org`/`.net`). O banco real não foi
aberto por nenhum servidor desta fase.

| Tarefa | Resultado |
|---|---|
| LK-101 | `shared/links/url.ts` + 22 testes (esquemas perigosos inclusive disfarçados, host:porta sem esquema, IDN, IPv4 em notações alternativas, IPv6/mapeado/NAT64, sufixos internos, credenciais em query e fragmento, redação, LIKE) |
| LK-102 | Migração 50 (aditiva, SAVEPOINT, só `duplicate column name` tolerado) + 10 testes: 2.000 links sintéticos, banco novo, falha injetada em 3 etapas, erro real na abertura (arquivo intacto, versão 49), consultas legadas, idempotência, `foreign_key_check`. Cópia isolada do banco existente migrada fora do repositório: **passou** nos 5 critérios (versão, colunas legadas idênticas, Inbox/legado, `foreign_key_check`, `integrity_check`); cópia apagada |
| LK-103/104/106/107 | `server/links/{repo,busca,rpc}.ts`: 23 testes de repositório, teste de zero IA/zero rede exercitando **todos** os canais registrados, escala sintética |
| LK-105 | `openExternal` valida esquema também na web e detecta pop-up bloqueado; o processo principal do Electron não mudou |
| LK-108 | Página nova; roteiro Playwright sobre servidor isolado: 35 verificações passaram (captura, recusa de `javascript:`, busca sem acento, visões, filtro por tag + "Abrir por tag", lote com prévia, marcados intactos, editor com progressive disclosure, autocomplete/criação de tag, URL sensível mascarada, exclusão de categoria exige escolha, abertura sem `opener` e registrada, "Abrir marcados", 390 px sem rolagem horizontal e alvos de 40 px, skins classic/devlytics × escuro/claro sem erros de console) |

### Medições (sintéticas, sql.js, Node 24; mediana de 10)

| Links | termo + 2 filtros (página de 100) | lista sem filtro | 2 termos | contagens | prévia de lote (1.000 ids) | aplicar lote (1.000 ids + `saveDb`) |
|---|---|---|---|---|---|---|
| 1.000 | 3,2 ms | 1,7 ms | 2,7 ms | 0,2 ms | 2,7 ms | 4,7 ms |
| 5.000 | 9,4 ms | 2,7 ms | 7,9 ms | 0,8 ms | 3,3 ms | 9,6 ms |
| 20.000 | 33,1 ms | 4,4 ms | 24,0 ms | 2,9 ms | 2,6 ms | 7,5 ms |

CA-BUSCA-3 (< 50 ms com 5.000): atendido. "Aplicar lote" inclui gravar o arquivo, cujo custo cresce com o banco
**inteiro** (o banco de teste só tem links); num banco grande o `saveDb` domina.

### Limitações conhecidas

- **Electron não foi aberto nesta fase**: o renderer é o mesmo da web (testado) e o processo principal não mudou,
  mas falta a validação manual no desktop.
- Web/PWA: navegadores aceitam poucas abas por clique; as bloqueadas são contadas e informadas ("permita pop-ups").
- Os quatro serviços do servidor (LK-103/104/106/107) estão num único commit, por serem a mesma camada.
- Ordem manual de Primários, cards, visão agrupada, gerenciador completo e filtros salvos: L2a/L2b.
- Sugestões iniciais de tags só com os grupos genéricos do briefing (o grupo "Assuntos", de interesses pessoais,
  ficou fora do repositório público; o usuário cria esses nomes ao usar).
- **Migração do banco real pendente**: qualquer servidor iniciado a partir deste código sobre o banco real aplica a
  migração 50 na abertura (com `pre-migracao-*.db`). Fazer só na etapa autorizada.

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
