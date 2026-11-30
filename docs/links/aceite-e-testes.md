# Links V2: critérios de aceite e plano de testes

> **Atualização 2026-12-01:** vale o "Processo enxuto" do `CLAUDE.md`. Roteiros Playwright, Electron e matrizes de resolução × skin × tema citados abaixo foram feitos até a L3 e **não são mais obrigatórios**: validação de interface é manual, do usuário. Safari/JXA só com executor falso; nunca contra o navegador real.

## Plano de testes

| Nível | Ferramenta | Onde |
|---|---|---|
| Funções puras (URL, recorrência, parsers, filtros) | `node:test` via tsx | `server/links/__tests__/` (entra no `npm test`) |
| Repositório/migração | `node:test` + sql.js em memória com `SCHEMA` + `MIGRATIONS` | idem |
| Zero IA | `definirMotorDeTeste` (molde: `server/entretenimento/__tests__/repo.test.ts`) contando chamadas | `semIa.test.ts` |
| Guardrail do catálogo | `server/ia/__tests__/guardrails.test.ts` (já existente) | — |
| Escala | sintéticos de 1.000 / 5.000 / 20.000 links; tempos medidos e **registrados** em `progresso.md` | `escala.test.ts` |
| Migração no banco real | **só em cópia** em `$SCRATCHPAD`, servidor com `RICKOS_DATA_DIR` e `RICKOS_PORT` próprios | manual, registrado |
| UI | uso real em desktop (Electron) e web 390 px, skins × temas; `npm run screenshots` | manual |
| Safari | checklist manual em `safari-capture.md` | manual com o usuário |
| Typecheck | os dois `tsc --noEmit` | sempre |

Nunca: `tsc` sem `--noEmit`; servidor de teste sobre o banco real; dados pessoais em fixtures commitadas.

## Matriz de critérios de aceite

### Privacidade (todas as fases)
| Id | Critério |
|---|---|
| CA-PRIV-1 | Nenhum dado pessoal real em commits (código, docs, fixtures, screenshots, logs); `npm run check:privacy` sem falhas no stage e no intervalo não publicado |
| CA-PRIV-2 | Fixtures, benchmarks e screenshots 100% sintéticos (`example.com` e afins) |
| CA-PRIV-3 | Validação com banco existente só em cópia isolada fora do repo, apagada ao fim; relatório só passou/falhou |

### URL e segurança (L1)
| Id | Critério |
|---|---|
| CA-URL-1 | `url` salva é idêntica à fornecida (após `trim`) em 100% dos casos de teste |
| CA-URL-2 | `urlKey` (exata) iguala só caixa de esquema/host, IDN↔punycode, porta padrão e path vazio; **não** iguala http × https, fragmentos, query diferente (inclusive utm e ordem), path diferente (inclusive `/` final) nem userinfo diferente. `chaveParecida` detecta essas variações e lista as diferenças, sem nunca pular/fundir |
| CA-URL-3 | `javascript:`, `data:`, `vbscript:`, `file:`, `blob:` recusados ao salvar e ao abrir |
| CA-URL-4 | `isInternal` verdadeiro para localhost, 10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, 100.64/10, ::1, fc00::/7, fe80::/10, nomes sem ponto, `.local/.lan/.internal/.home.arpa/.ts.net` |
| CA-URL-5 | `classificarRisco` detecta userinfo e parâmetros de credencial; `redigir` mascara só os valores |
| CA-URL-6 | Sem esquema → aberto como `https://` |
| CA-SEC-1 | Web/PWA não abre esquema fora da allowlist (teste manual + unidade da função) |
| CA-SEC-2 | Abrir mais de 10 links pede confirmação com a contagem |

### Migração (L1)
| Id | Critério |
|---|---|
| CA-MIG-1 | Contagem de links, URLs, títulos, `createdAt`, `lastOpenedAt`, `checked` idênticos antes/depois |
| CA-MIG-2 | Cada tag do JSON vira associação; variações de caixa/espaço viram **uma** tag; JSON inválido não perde o link |
| CA-MIG-3 | Todos os legados em `purpose='inbox'`, `source='legado'` (ADR-L03, se aprovada) |
| CA-MIG-4 | Migração idempotente (rodar o backfill duas vezes não duplica nada) |
| CA-MIG-5 | Leitura compatível logo após migrar: as consultas legadas leem o banco migrado; `tags` JSON continua espelhada após escritas V2; documentado que recuperação integral é por backup (ADR-L01) |
| CA-MIG-7 | Falha inesperada no meio da migração propaga, não marca `user_version` e não deixa schema parcial dado como concluído; só `duplicate column name` é tolerado |
| CA-MIG-8 | Banco novo (sem links) e banco legado migram; `PRAGMA foreign_key_check` vazio depois |
| CA-MIG-6 | Testado em cópia do banco real; resultado registrado |

### CRUD, organização, busca, lote (L1)
| Id | Critério |
|---|---|
| CA-CRUD-1 | Criar só com URL funciona; título provisório derivado |
| CA-CRUD-2 | `markOpened` incrementa `openCount` e grava `lastOpenedAt`; UI diz "aberto pelo rickOS" |
| CA-CRUD-3 | `updatedAt` e `searchText` atualizados em toda escrita |
| CA-CRUD-4 | Excluir pede confirmação; arquivar/restaurar preserva finalidade, categoria e tags |
| CA-CRUD-5 | Vínculo com projeto some se o projeto for excluído (cascade), nada mais muda |
| CA-ORG-1 | Tag duplicada por caixa/espaço/acento é impossível de criar (devolve a existente) |
| CA-ORG-2 | Renomear tag/categoria reflete em todos os links sem tocar nos links |
| CA-ORG-3 | Mesclar mostra prévia (n links afetados) e só aplica após confirmação |
| CA-ORG-4 | Excluir categoria em uso exige escolher: transferir para X ou desassociar; nenhum link é apagado |
| CA-ORG-5 | Redundâncias apenas listadas, nunca mescladas sozinhas |
| CA-ORG-6 | Nenhuma tag/categoria criada sem ação do usuário |
| CA-BUSCA-1 | Busca encontra por título, URL, domínio, descrição, nota, motivo, nome de tag, categoria, projeto; sem acento/caixa |
| CA-BUSCA-2 | Tags "qualquer" × "todas" com semântica testada |
| CA-BUSCA-3 | 5.000 links: consulta com termo + 2 filtros < 50 ms no servidor (medido e registrado) |
| CA-BUSCA-4 | Paginação estável (mesma ordem entre páginas; `id` como desempate) |
| CA-BUSCA-5 | `%`, `_` e `\` no termo são literais; consultas sempre parametrizadas |
| CA-BUSCA-6 | Resultados consistentes após criar, editar, renomear/mesclar tag ou categoria, excluir e mudar finalidade |
| CA-BUSCA-7 | `searchText` não contém userinfo nem valores de parâmetros sensíveis |
| CA-LOTE-1 | Lote é uma transação: falha no meio não deixa estado parcial |
| CA-LOTE-2 | Prévia do lote mostra contagem e mudança antes de confirmar |
| CA-LOTE-3 | Seleção temporária nunca altera `checked` |
| CA-LOTE-4 | Prévia devolve um token do estado afetado; se os registros mudaram e o impacto mudou ao confirmar, o servidor recusa e pede nova prévia |
| CA-LOTE-5 | Sucesso só é informado depois do `saveDb()`; falha de persistência é reportada como falha |
| CA-UI-1 | "Abrir marcados" e "Abrir por tag" continuam funcionando |
| CA-UI-2 | Desktop ≥ 900 px e celular 390 px utilizáveis; skins × temas sem cor fixa |
| CA-UI-3 | Todo texto novo via `t('links.*')` em pt-BR/en/es |
| CA-UI-4 | Estados de carregamento, erro e vazio presentes |

### IA (todas as fases)
| Id | Critério |
|---|---|
| CA-IA-0 | Zero chamadas ao gateway em: cadastrar, editar, importar, abrir, buscar, carregar Visão geral/Inbox, atualizar radar, calcular recorrência, organizar categorias/tags, criar coleção, salvar/restaurar sessão, lote convencional, captura pela extensão |
| CA-IA-1 | Job de IA processa exatamente os ids recebidos; nunca mais |
| CA-IA-2 | Proposta não altera o link antes de "aplicar"; aplicar por campo altera só aquele campo |
| CA-IA-3 | Cancelar interrompe o lote atual e não inicia os seguintes; falha de um lote não derruba os já concluídos |
| CA-IA-4 | Prompt nunca contém userinfo, valor de parâmetro sensível nem host interno |
| CA-IA-5 | Chamadas no catálogo e no `MANIFESTO` (guardrail verde) |
| CA-IA-6 | Claude Code chamado com `--no-session-persistence` e sem ferramentas; nada em `prompt_executions`; retenção verificada por motor (transcripts, logs, temporários, erros, SSE, backups) com sentinela, sem presumir pelo flag |
| CA-IA-10 | L1 não contém nenhuma chamada de IA (guardrail + teste de zero chamadas em todas as operações L1) |
| CA-IA-7 | (L7) texto-sentinela da página não aparece no banco, nos backups, em `prompt_executions` nem em mensagens de erro |
| CA-IA-8 | Proposta informa a base (`url_titulo`, `metadados`, `conteudo_temporario`) |
| CA-IA-9 | Com IA desabilitada/indisponível, todas as funções essenciais funcionam |

### Importação e triagem (L3), recorrência e radar (L4), coleções e sessões (L5), Safari (L6)
Detalhados ao iniciar cada fase; já fixados:

| Id | Critério |
|---|---|
| CA-IMP-1 | Prévia classifica válido / inválido / duplicado exato no lote / já existe (exato) / possível duplicata (com diferenças) / grupo / erro de parsing |
| CA-IMP-4 | Só "já existe" exato vem marcado para pular (editável); possíveis duplicatas nunca são puladas nem fundidas automaticamente |
| CA-IMP-2 | Reimportar o mesmo arquivo não cria nada novo |
| CA-IMP-3 | Importação é uma transação e um `saveDb()`; falha = nada gravado |
| CA-REC-1 | Diário parado há 7 dias → exatamente 1 pendência |
| CA-REC-2 | Mensal dia 31 → 30/abr, 28/fev (29 em bissexto) |
| CA-REC-3 | "Hoje" é o do cliente; servidor em outro fuso não muda o resultado |
| CA-RAD-1 | Biblioteca e arquivados nunca aparecem no radar |
| CA-RAD-2 | Adiar/dispensar não altera finalidade nem estado |
| CA-SES-1 | Restaurar mostra contagem e permite subconjunto; nenhuma aba abre sem clique |
| CA-SAF-1 | Nenhuma aba é fechada sem persistência efetiva (`saveDb()` concluído) daquele item e autorização de fechamento na própria captura |
| CA-SAF-2 | Aba que mudou de URL, de posição com duplicata da mesma URL, de janela, ou qualquer ambiguidade → não é fechada |
| CA-SAF-3 | Nenhuma aba é lida de janela não escolhida explicitamente antes da leitura; captura ampla desabilitada salvo autorização consciente por captura; **prévia posterior não conta** |
| CA-SAF-4 | Chave de captura só vale na rota de captura; revogar bloqueia na hora (L6) |
| CA-SAF-5 | JXA só via `window.desktop` no Electron; nenhum canal RPC/rota HTTP aciona o Safari; scripts constantes, entradas validadas como JSON |
| CA-SAF-6 | JXA nunca lê `source`/`text` das abas |
| CA-SAF-7 | Testes de fechamento só com janelas/abas descartáveis criadas pelo teste |

## Situação ao fim da L1 (2026-12-01)

| Critérios | Situação | Evidência |
|---|---|---|
| CA-PRIV-1, 2, 3 | atendidos | `npm run check:privacy` sem falhas no intervalo não publicado; fixtures e screenshots sintéticos (screenshots ficaram fora do repo); cópia do banco só em pasta privada, apagada |
| CA-URL-1…6 | atendidos | `server/links/__tests__/url.test.ts` |
| CA-SEC-1 | atendido (web e Electron) | web: `podeAbrir` + `openExternal`, nova aba sem `opener`; Electron (validado na L2a, instância isolada): processo principal recusa `javascript:`/`file:` mesmo por IPC direto |
| CA-SEC-2 | atendido | `src/modules/links/lib/abrir.ts` (confirmação acima de 10) |
| CA-MIG-1…8 | atendidos | `migracao.test.ts` + cópia isolada do banco existente (passou) |
| CA-CRUD-1…5, CA-ORG-1…6 | atendidos | `repo.test.ts` |
| CA-BUSCA-1…7 | atendidos | `repo.test.ts`, `escala.test.ts` (9,4 ms com 5.000) |
| CA-LOTE-1…5 | atendidos | `repo.test.ts` (token, atomicidade, `checked` intocado, falha de gravação propaga) |
| CA-UI-1, 3, 4 | atendidos | roteiro Playwright (35 verificações) e i18n nos 3 idiomas (o `tsc` exige as chaves) |
| CA-UI-2 | atendido (web 390/768/1280 px, 2 skins × 2 temas; Electron 1000 e 1280 px) | screenshots em pasta privada, não versionados |
| CA-IA-0, CA-IA-10 | atendidos para a L1 | `semIa.test.ts`: todos os canais `links:*` com o gateway e o `fetch` espionados (0 chamadas); guardrail do catálogo verde |
| CA-IA-1…9, CA-IMP-*, CA-REC-*, CA-RAD-*, CA-SES-*, CA-SAF-* | fases seguintes | — |

## Critérios da L2a (2026-12-01)

| Id | Critério | Situação |
|---|---|---|
| CA-L2A-1 | Navegação interna em desktop (trilho) e celular (chips + Mais), contador do Inbox em destaque, nada de função futura à mostra | atendido |
| CA-L2A-2 | Visão geral só com dados reais; blocos sem dados somem ou viram estado vazio útil | atendido |
| CA-L2A-3 | Lista compacta ≤ 44 px por linha no desktop; URL completa acessível (menu, redigida); seleção ≠ marcado | atendido (38 px) |
| CA-L2A-4 | Captura só com URL em todas as visões (menos Arquivados), destino sempre à vista, sem classificação silenciosa | atendido |
| CA-L2A-5 | Editor: erro não perde dados; fechar com alterações pede confirmação; categoria nova sem sair | atendido |
| CA-L2A-6 | Preferências persistem por aparelho; filtros temporários limpam ao trocar de visão | atendido |
| CA-L2A-7 | Sem rolagem horizontal em 390, 768, 1000 (Electron) e 1280 px; alvos de toque ≥ 40 px abaixo de 900 px | atendido |
| CA-L2A-8 | Zero IA na interface do módulo (teste estático) e em todos os canais (teste dinâmico) | atendido |
