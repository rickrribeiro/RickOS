# Links V2: visão e requisitos

Consolidação do briefing "rickOS — Links V2" (2026-12-01). Os ids `RQ-*` são citados no backlog e na matriz de
aceite. Onde a auditoria encontrou uma realidade diferente do briefing, a nota aponta para
[auditoria-L0.md](auditoria-L0.md#divergências).

## Visão

Hoje: muitas abas abertas no Safari, OneTab como depósito esquecido, módulo Links como lista de favoritos
(título, URL, tags em texto, "marcados", último acesso, abrir em lote). Objetivo: fechar uma aba sem medo de
perder o conteúdo ou o motivo pelo qual estava aberta; substituir favoritos e OneTab; suportar milhares de links
com experiência rápida no desktop (Electron) e no celular (PWA).

## Regras transversais

| Id | Regra |
|---|---|
| RQ-G1 | Arquitetura local-first existente (sql.js + Fastify + RPC); sem serviços ou dependências novas sem aprovação |
| RQ-G2 | Desktop e web/celular; skins classic/devlytics × claro/escuro; i18n pt-BR/en/es |
| RQ-G3 | Nenhuma organização, exclusão, movimentação, fusão ou reclassificação silenciosa. Lote = prévia + confirmação |
| RQ-G4 | **IA exclusivamente manual** (lista completa de proibições no briefing §2): nada ao cadastrar, importar, abrir, editar, abrir tela; sem cron/worker/fallback que gaste token; embeddings só manuais |
| RQ-G5 | Todas as funções essenciais funcionam com IA indisponível/desabilitada |
| RQ-G6 | IA pelo gateway existente (`executarChamada`, catálogo, overrides); nada de arquitetura paralela |
| RQ-G7 | Nada da Memória Pessoal ("Base de Conhecimento") entra nos prompts; nada de Links vai para a memória |
| RQ-G8 | Sem cópia de conteúdo: nada de HTML, texto integral, transcrição, PDF, mídia, screenshot ou cache persistente (nem em logs, histórico de IA, jobs, backups) |
| RQ-G9 | Determinístico pode ser automático: normalização, contadores, recorrência, busca, duplicata exata |

## Organização (§3)

| Id | Requisito |
|---|---|
| RQ-O1 | **Finalidade** única por link: Inbox, Primários, Ver depois, Biblioteca; Arquivados restauráveis preservando classificação |
| RQ-O2 | Cadastro só com URL; importados sem classificação chegam ao Inbox |
| RQ-O3 | **Categorias** persistentes (nome, cor, ícone, ordem, contagem); criar, editar, reordenar, mesclar, excluir sem apagar links (transferir ou desassociar) |
| RQ-O4 | **Tags** reutilizáveis: autocomplete, criação rápida, chips, teclado, sugestões determinísticas; gerenciador com renomear, mesclar, excluir, cor, contagem, redundâncias determinísticas; sem duplicata por espaço/caixa; sem fusão semântica automática; sem semear dezenas de tags |
| RQ-O5 | **Coleções** manuais, N:N, ordem manual, abrir todos/selecionados, edição em lote, sem duplicar links |
| RQ-O6 | **Projetos**: N:N com a tabela `projects` existente, respeitando o ciclo de vida |

## Cadastro e metadados (§4)

| Id | Requisito |
|---|---|
| RQ-C1 | Captura rápida só com URL; cadastro completo com progressive disclosure (título, descrição, finalidade, categoria, tags, coleções, projetos, anotação, motivo, periodicidade, intenção, estado) |
| RQ-C2 | Metadados: criação, atualização, último acesso registrado, quantidade de aberturas registradas, origem da captura; domínio derivado |
| RQ-C3 | Título/favicon por busca convencional, opcional, sem IA; falha nunca impede o salvamento |
| RQ-C4 | Diferenciar "aberto pelo rickOS" de acessos externos não observados |
| RQ-C5 | Segurança: esquemas perigosos, XSS, SSRF, redirecionamentos, downloads excessivos, redes internas, vazamento de tokens/credenciais em URLs; URLs internas podem ser salvas e abertas, mas não autorizam fetch do backend nem envio à IA |

## Experiência (§5, §6)

| Id | Requisito |
|---|---|
| RQ-U1 | Navegação interna: Visão geral, Inbox, Primários, Ver depois, Biblioteca, Coleções, Sessões, Radar, Arquivados, Categorias, Filtros salvos, Tags |
| RQ-U2 | Visão geral como superfície de ação: captura, primários, para abrir hoje, coleções favoritas, fila, resumo do Inbox e do radar |
| RQ-U3 | Modos cards / lista compacta / agrupado (categoria, finalidade, tag, projeto); preferência persistida |
| RQ-U4 | Cards/linhas sem URLs gigantes; URL completa acessível |
| RQ-U5 | Mobile próprio: busca, captura, primários, abrir, triagem, filtros, alvos de toque |
| RQ-S1 | Busca convencional em título, URL, domínio, categoria, tags, anotações, descrição, resumos, coleções/projetos |
| RQ-S2 | Filtros combináveis (finalidade, categoria, tags com "qualquer/todas", coleção, projeto, domínio, estado, intenção, datas, recorrência) |
| RQ-S3 | Filtros salvos dinâmicos, fixáveis na navegação, distintos de coleções |
| RQ-S4 | Operações em massa (finalidade, categoria, tags ±, coleções, projetos, arquivar, restaurar, excluir com confirmação, abrir, pedir IA); seleção temporária ≠ marcação persistente; preservar "abrir marcados" e "abrir por tag" |

## Primários e recorrência (§7)

| Id | Requisito |
|---|---|
| RQ-R1 | Primários fixáveis e ordenáveis manualmente |
| RQ-R2 | Periodicidade: nenhuma, diária, semanal, dias da semana, mensal, dia do mês, a cada N dias |
| RQ-R3 | "Para abrir hoje" com ocorrência atual, próxima, última concluída, adiada/ignorada; abrir+registrar, concluir, pular, adiar, alterar, abrir todos (explícito) |
| RQ-R4 | Sem acúmulo: sete dias sem abrir um diário = uma pendência |
| RQ-R5 | Calendário, timezone, virada de dia, meses curtos (regra determinística para dia 31), viagens |
| RQ-R6 | Abrir = pedido ao navegador, não prova de consumo. Sem push, e-mail, tarefa automática ou lembrete externo |

## Consumo (§8)

| Id | Requisito |
|---|---|
| RQ-V1 | Intenção opcional (assistir, ler, estudar, experimentar, investigar, comprar, fazer, revisitar), independente de tags |
| RQ-V2 | Estados pendente / em andamento / consumido, só por ação explícita |
| RQ-V3 | Ao concluir: manter consumido, ir para Biblioteca, virar Primário, arquivar, excluir (confirmação) |
| RQ-V4 | Fila prioritária manual: adicionar, remover, reordenar, abrir, em andamento, consumido; nunca populada sozinha |

## Importação e triagem (§9, §10)

| Id | Requisito |
|---|---|
| RQ-I1 | Colar 1 ou N URLs; OneTab (texto); favoritos HTML (Safari e compatíveis); JSON próprio (import/export) |
| RQ-I2 | Preservar título, URL, pastas, agrupamentos |
| RQ-I3 | Prévia: válidos, inválidos, duplicatas no lote, já existentes, grupos, erros; corrigir/ignorar/confirmar |
| RQ-I4 | URL original sempre preservada; não remover query string indiscriminadamente; dedup exata determinística |
| RQ-I5 | Transacional, resiliente, reexecutável; nunca dispara IA |
| RQ-T1 | Modo triagem para centenas de itens: abrir, editar título, finalidade, categoria, tags, coleções, projetos, anotação, arquivar, excluir, pular, desfazer; individual e em lote; atalhos no desktop; progresso; retomável |
| RQ-T2 | IA assistida por botão (um link, selecionados, Inbox inteiro) com escopo e quantidade visíveis antes; estimativa só se disponível |
| RQ-T3 | Propostas editáveis aprovadas por item/campo/lote; nada muda antes da aprovação; dizer quando a base foi só URL/título |

## Radar, coleções, sessões (§11, §12)

| Id | Requisito |
|---|---|
| RQ-D1 | Radar determinístico: recorrências pendentes, Inbox antigo, Ver depois esquecido, em andamento parado, fila parada; Biblioteca nunca é "atrasada" |
| RQ-D2 | Intervalos configuráveis (7/30/60/90); ações: abrir, adiar (só no radar), fila, consumido, Biblioteca, arquivar, dispensar; poucos itens por vez; sem notificação externa |
| RQ-K1 | Sessões: nome, contexto, data, ordem original, janelas, origem, restauração total/parcial, renomear, arquivar, excluir; snapshot independente das abas; sem duplicar links à toa |
| RQ-K2 | Restaurar mostra contagem e permite subconjunto; nunca abre dezenas de abas sem ação explícita |

## Safari, enriquecimento, integrações (§13–§15)

| Id | Requisito |
|---|---|
| RQ-X1 | Salvar aba atual, selecionadas, janela, todas as janelas, como sessão; finalidade/categoria/tags/anotação opcionais; padrão = Inbox rápido |
| RQ-X2 | Fechar só após persistência confirmada, item a item; erro = aba aberta; fechamento opcional e explícito; não fechar aba que mudou de URL |
| RQ-X3 | Sem navegação privada silenciosa, sem senhas/cookies/formulários/conteúdo, sem histórico, sem IA; permissões mínimas; autenticação, origem e abuso validados |
| RQ-E1 | Enriquecimento manual: resumo, conceitos, palavras-chave, metadados da geração |
| RQ-E2 | Conteúdo obtido só durante a operação; nunca persistido (inclusive em transcripts e logs de IA) |
| RQ-N1 | Projetos, Estudos, Inbox geral (link → tarefa explícita), Jarvis (consultas determinísticas primeiro) |
| RQ-N2 | Links é a fonte única da verdade; nada vai para a memória pessoal |

## Qualidade, migração, indicadores (§16–§18, §21)

| Id | Requisito |
|---|---|
| RQ-Q1 | Milhares de links: índices, busca eficiente, paginação/virtualização se preciso, lote sem N+1, cancelamento, falhas parciais, estados de loading/erro/vazio, teclado, acessibilidade |
| RQ-Q2 | Testes com dados sintéticos (centenas e milhares) com resultados reais registrados |
| RQ-M1 | Migração preserva tudo (URLs, títulos, tags, marcações, último acesso); tags texto → entidades; sem inferir que marcado = Primário |
| RQ-M2 | Migração testada só em cópias e sintéticos; backup e rollback definidos |
| RQ-M3 | Export próprio versionado que restaura classificações, relações, coleções, recorrências e sessões |
| RQ-M4 | Indicadores mínimos e úteis; nunca inventar o que não foi observado |
| RQ-Z1 | Testes de "zero IA" em todas as operações convencionais; IA explícita respeita escopo; propostas não alteram antes de aprovar; falha/cancelamento; conteúdo temporário não persistido |
