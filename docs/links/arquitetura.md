# Links V2: arquitetura

Proposta técnica resultante da L0. As decisões numeradas estão justificadas em [decisoes.md](decisoes.md). O
schema abaixo é o **alvo**; cada fase cria só o que usa (ver [backlog.md](backlog.md)).

## 1. Visão geral

```
UI (src/modules/links/)  ──►  window.api.links.*  ──►  server/rpc.ts (links:*)  ──►  server/links/
  páginas por visão              createApi.ts            handlers finos              repo.ts       (SQL, transações)
  store Zustand                                                                     url.ts        (normalização, risco)
                                                                                    busca.ts      (filtros → SQL)
                                                                                    importacao.ts (OneTab, HTML, JSON)
                                                                                    recorrencia → shared/links/recorrencia.ts (puro)
                                                                                    radar.ts      (regras determinísticas)
                                                                                    fetchSeguro.ts (título/metadados, L3/L7)
                                                                                    ia.ts         (jobs manuais via executarChamada)
                                                                                    captura.ts    (rota da extensão, L6)
shared/links/  tipos, normalização de URL, recorrência, semântica de filtros (puros, testáveis, usados pelos dois lados)
shared/prompts/links/  prompts (classificar, resumir, relacionados) via definirChamada
```

Segue o molde do Entretenimento (`server/entretenimento/` + `shared/entretenimento*.ts`): lógica de domínio fora de
`queries.ts`, que já tem 3.600 linhas. Testes em `server/links/__tests__/` (`node:test`, banco sql.js em memória),
adicionados ao `npm test`.

## 2. Modelo de domínio

Dimensões independentes (nunca confundidas):

| Dimensão | Cardinalidade | Representação |
|---|---|---|
| Finalidade | 1 por link | `links.purpose` ∈ `inbox` \| `primary` \| `later` \| `library` |
| Arquivado | estado ortogonal | `links.archivedAt` (preserva finalidade, categoria, tags; restaurar = limpar) — ADR-L02 |
| Categoria | 0..1 | `links.categoryId` → `link_categories` |
| Tags | N:N | `link_tags` + `link_tag_map` |
| Coleções | N:N ordenada | `link_collections` + `link_collection_items(position)` |
| Projetos | N:N | `link_projects` → `projects(id)` existente |
| Sessões | snapshot | `link_sessions` + `link_session_items` (URL/título/ordem/janela próprios; `linkId` opcional) — ADR-L07 |
| Filtros salvos | consulta | `link_saved_filters.query` (JSON versionado) |
| Consumo | só `later` (mas não bloqueado nos outros) | `consumeIntent`, `consumeState`, `queuePosition`, `consumedAt` |
| Recorrência | só faz sentido em `primary` | `recurrence` (JSON) + `recurLastDoneOn`, `recurLastOutcome`, `recurSnoozedUntil` |
| Marcado (legado) | flag | `links.checked` preservado; "Abrir marcados" continua até a conversão explícita em coleção (L5) — ADR-L03 |

## 3. Schema alvo

`schema.ts` cria as **tabelas novas** (`CREATE TABLE IF NOT EXISTS`). Colunas novas em `links` e **índices sobre
colunas novas** vão numa migração em `MIGRATIONS`, porque o `SCHEMA` roda antes das migrações e um índice ou seed
que cite coluna ainda inexistente derruba o boot (lição registrada na memória do projeto).

```sql
-- links (existente) + migração v50 (L1)
ALTER TABLE links ADD COLUMN purpose TEXT NOT NULL DEFAULT 'inbox';   -- inbox|primary|later|library
ALTER TABLE links ADD COLUMN archivedAt TEXT;
ALTER TABLE links ADD COLUMN urlKey TEXT;            -- chave de deduplicação exata (shared/links/url.ts)
ALTER TABLE links ADD COLUMN domain TEXT;            -- host sem "www."
ALTER TABLE links ADD COLUMN description TEXT;       -- descrição curta
ALTER TABLE links ADD COLUMN note TEXT;              -- anotação pessoal
ALTER TABLE links ADD COLUMN reason TEXT;            -- "por que salvei"
ALTER TABLE links ADD COLUMN categoryId INTEGER REFERENCES link_categories(id) ON DELETE SET NULL;
ALTER TABLE links ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0;      -- destaque em Primários
ALTER TABLE links ADD COLUMN sortOrder REAL;          -- ordem manual em Primários
ALTER TABLE links ADD COLUMN openCount INTEGER NOT NULL DEFAULT 0;   -- aberturas registradas pelo rickOS desde a V2
ALTER TABLE links ADD COLUMN updatedAt TEXT;
ALTER TABLE links ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';  -- manual|legado|colar|onetab|html|json|safari
ALTER TABLE links ADD COLUMN isInternal INTEGER NOT NULL DEFAULT 0;  -- host privado/interno (nunca buscado nem enviado à IA)
ALTER TABLE links ADD COLUMN searchText TEXT;         -- minúsculo, sem acento: título+url+domínio+descrição+nota+motivo(+resumo L7)
CREATE INDEX idx_links_purpose ON links(purpose, archivedAt);
CREATE INDEX idx_links_urlKey  ON links(urlKey);      -- não UNIQUE: duplicata é decisão do usuário (ADR-L05)
CREATE INDEX idx_links_category ON links(categoryId);
CREATE INDEX idx_links_domain ON links(domain);

-- L4 (migração própria)
ALTER TABLE links ADD COLUMN consumeIntent TEXT;      -- assistir|ler|estudar|experimentar|investigar|comprar|fazer|revisitar
ALTER TABLE links ADD COLUMN consumeState TEXT;       -- pending|in_progress|done (NULL = não se aplica)
ALTER TABLE links ADD COLUMN consumedAt TEXT;
ALTER TABLE links ADD COLUMN queuePosition REAL;      -- NULL = fora da fila prioritária
ALTER TABLE links ADD COLUMN recurrence TEXT;         -- JSON RegraRecorrencia (seção 6)
ALTER TABLE links ADD COLUMN recurLastDoneOn TEXT;    -- YYYY-MM-DD da última ocorrência resolvida
ALTER TABLE links ADD COLUMN recurLastOutcome TEXT;   -- done|skipped
ALTER TABLE links ADD COLUMN recurSnoozedUntil TEXT;  -- YYYY-MM-DD

-- L1
CREATE TABLE link_categories (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, nameKey TEXT NOT NULL UNIQUE,
  color TEXT NOT NULL DEFAULT '#6366f1', icon TEXT, sortOrder REAL NOT NULL DEFAULT 0, createdAt TEXT NOT NULL);
CREATE TABLE link_tags (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, nameKey TEXT NOT NULL UNIQUE,
  color TEXT, createdAt TEXT NOT NULL);
CREATE TABLE link_tag_map (linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  tagId INTEGER NOT NULL REFERENCES link_tags(id) ON DELETE CASCADE, PRIMARY KEY (linkId, tagId));
CREATE INDEX idx_link_tag_map_tag ON link_tag_map(tagId);
CREATE TABLE link_projects (linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  projectId INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, createdAt TEXT NOT NULL, PRIMARY KEY (linkId, projectId));
CREATE INDEX idx_link_projects_project ON link_projects(projectId);

-- L2
CREATE TABLE link_saved_filters (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, query TEXT NOT NULL,
  pinned INTEGER NOT NULL DEFAULT 0, sortOrder REAL NOT NULL DEFAULT 0, createdAt TEXT NOT NULL);

-- L3
CREATE TABLE link_imports (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, contentHash TEXT NOT NULL,
  createdAt TEXT NOT NULL, created INTEGER NOT NULL, skipped INTEGER NOT NULL, summary TEXT);   -- sem o conteúdo importado
CREATE TABLE link_ai_proposals (id INTEGER PRIMARY KEY AUTOINCREMENT, linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
  jobId TEXT NOT NULL, chamada TEXT NOT NULL, fields TEXT NOT NULL,            -- JSON só com os campos propostos
  basis TEXT NOT NULL,                                                          -- url_titulo | metadados | conteudo_temporario
  status TEXT NOT NULL DEFAULT 'pending', createdAt TEXT NOT NULL, decidedAt TEXT);   -- pending|applied|partial|rejected
CREATE INDEX idx_link_ai_proposals_link ON link_ai_proposals(linkId, status);

-- L4
CREATE TABLE link_radar_state (linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE, rule TEXT NOT NULL,
  snoozedUntil TEXT, dismissedAt TEXT, PRIMARY KEY (linkId, rule));

-- L5
CREATE TABLE link_collections (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, description TEXT, icon TEXT,
  color TEXT NOT NULL DEFAULT '#6366f1', favorite INTEGER NOT NULL DEFAULT 0, sortOrder REAL NOT NULL DEFAULT 0, createdAt TEXT NOT NULL);
CREATE TABLE link_collection_items (collectionId INTEGER NOT NULL REFERENCES link_collections(id) ON DELETE CASCADE,
  linkId INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE, position REAL NOT NULL, PRIMARY KEY (collectionId, linkId));
CREATE TABLE link_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, note TEXT, source TEXT NOT NULL,
  capturedAt TEXT NOT NULL, archivedAt TEXT, createdAt TEXT NOT NULL);
CREATE TABLE link_session_items (id INTEGER PRIMARY KEY AUTOINCREMENT, sessionId INTEGER NOT NULL REFERENCES link_sessions(id) ON DELETE CASCADE,
  position INTEGER NOT NULL, windowIndex INTEGER NOT NULL DEFAULT 0, url TEXT NOT NULL, title TEXT,
  linkId INTEGER REFERENCES links(id) ON DELETE SET NULL);

-- L6
CREATE TABLE link_captures (captureId TEXT PRIMARY KEY, source TEXT NOT NULL, createdAt TEXT NOT NULL,
  received INTEGER NOT NULL, saved INTEGER NOT NULL, closedReported INTEGER, response TEXT NOT NULL);  -- idempotência + indicador "abas fechadas"

-- L7 (1:1, mantém `links` enxuta)
CREATE TABLE link_enrichment (linkId INTEGER PRIMARY KEY REFERENCES links(id) ON DELETE CASCADE, summary TEXT,
  keyPoints TEXT, keywords TEXT, generatedAt TEXT NOT NULL, meta TEXT);   -- meta: motor, modelo, base, tamanho da fonte; NUNCA o conteúdo
```

Ordenação manual usa `REAL` (inserir entre dois itens = média), evitando renumerar a lista inteira.

Sem tabela de eventos de abertura: `openCount` + `lastOpenedAt` + `consumedAt` + estado da recorrência cobrem os
indicadores pedidos sem crescer o banco a cada clique (ADR-L08).

## 4. URL: normalização, deduplicação e risco (`shared/links/url.ts`)

- `url` guarda **exatamente** o que o usuário deu (apenas `trim`). Nunca é reescrita.
- `urlAbrir(url)`: se não houver esquema, prefixa `https://`. É o que vai para o navegador.
- `urlKey` (duplicata **exata**, automática): `URL` parseado; esquema `http`/`https` tratados como iguais; host em
  minúsculas e IDN em punycode; porta padrão removida; `/` final removida só quando o path é `/`; fragmento removido,
  **exceto** rotas de SPA (`#/…`, `#!…`); query **mantida e na ordem original**, removendo apenas parâmetros de
  rastreamento conhecidos (`utm_*`, `fbclid`, `gclid`, `dclid`, `msclkid`, `mc_cid`, `mc_eid`, `igshid`, `_hsenc`,
  `_hsmi`). Lista fechada, testada.
- `urlKeySolta` (**possível** duplicata, só sugerida): `urlKey` sem `www.`, sem `/` final e sem fragmento. Aparece na
  prévia e no gerenciador como "parecidos", nunca é fundida sozinha.
- Esquemas aceitos para salvar: `http`, `https`, sem esquema (vira https). Outros (`mailto:`, apps como `obsidian://`)
  só se estiverem numa allowlist do usuário (L2). `javascript:`, `data:`, `vbscript:`, `file:`, `blob:`, `about:`
  são recusados ao salvar **e** ao abrir.
- `classificarRisco(url)` → `{ interno, sensivel, motivos[] }`:
  - **interno**: `localhost`, IP literal privado/loopback/link-local/CGNAT (100.64/10), IPv6 ULA/link-local,
    nome sem ponto, sufixos `.local`, `.lan`, `.internal`, `.home.arpa`, `.ts.net`, `.corp`. Gravado em `isInternal`.
  - **sensível**: userinfo (`user:pass@`) ou parâmetros com nome de credencial (`token`, `access_token`, `id_token`,
    `refresh_token`, `code`, `key`, `api_key`, `apikey`, `sig`, `signature`, `x-amz-*`, `password`, `pwd`, `secret`,
    `session`, `sessionid`, `auth`, `jwt`). Calculado na hora, não gravado.
- Uso do risco: a URL completa continua salva localmente; a UI mostra um aviso 🔒 e exibe a versão **redigida** por
  padrão (valores sensíveis como `•••`); a exportação JSON avisa; **a IA nunca recebe** userinfo nem valores
  sensíveis, e links internos vão para a IA só como "link interno (domínio omitido)" ou ficam fora do lote, com
  aviso. O backend nunca faz requisição a link interno.

## 5. Busca e filtros

- `searchText` desnormalizado (minúsculo, sem acento via `normalize('NFD')`) atualizado em toda escrita do link.
- Consulta `links:query({ filtros, ordem, limite, offset })` no servidor, montada em `server/links/busca.ts`:
  termo → `searchText LIKE ?` **OU** nome de tag/categoria/coleção/projeto que case (subconsultas `IN`). Termos
  separados por espaço = E. Retorna `{ itens, total }` com tags/categoria em lote (uma consulta por relação, nunca
  por link: sem N+1).
- Semântica de tags: `tagsModo: 'qualquer' | 'todas'` (padrão `qualquer`); `semTags: true` disponível.
- Paginação: 100 por página com "carregar mais"; virtualização só se a medida em L2 mostrar necessidade.
- Medido (auditoria §4): `LIKE` em 20 mil links = ~3 ms. FTS4 existe no sql.js se um dia precisar (ADR-L06).
- `link_saved_filters.query` guarda o mesmo objeto de filtros, com `v: 1` para evoluir.

## 6. Recorrência (`shared/links/recorrencia.ts`, puro)

```ts
type RegraRecorrencia =
  | { tipo: 'diaria' }
  | { tipo: 'semanal'; dias: number[] }          // 0=dom…6=sáb; "semanalmente" = um dia só
  | { tipo: 'mensal'; dia: number | 'ultimo' }   // 1..31 ou último dia
  | { tipo: 'intervalo'; dias: number; inicio: string }  // a cada N dias
```

- **"Hoje" vem do cliente** (`hoje: 'YYYY-MM-DD'` no fuso do aparelho), nunca do relógio do servidor: o servidor
  pode estar numa VPS em outro fuso e, em viagem, o que importa é o dia local de quem usa (ADR-L04).
- **Ocorrência atual** = a data devida mais recente ≤ hoje. **Pendente** se `recurLastDoneOn` < ocorrência atual
  (ou nulo) e `recurSnoozedUntil` (se houver) ≤ hoje. Só existe **uma** pendência: sete dias sem abrir um link
  diário = uma pendência, cuja ocorrência é hoje (RQ-R4).
- Dia 31 (ou 29/30) em mês mais curto: **cai no último dia do mês** (31 → 30/abr, 28 ou 29/fev). Nunca pula o mês.
- `intervalo`: próxima = `recurLastDoneOn + N` (conta a partir da última resolução); antes da primeira, `inicio`.
- Ações: **abrir pelo rickOS** (de qualquer tela) e **concluir** gravam `recurLastDoneOn = hoje`, `outcome = done`;
  **pular** grava `recurLastDoneOn = ocorrência atual`, `outcome = skipped`; **adiar** grava `recurSnoozedUntil`
  sem mudar a regra; alterar a regra limpa o adiamento.
- Datas são `YYYY-MM-DD` de calendário local, sem hora: horário de verão não afeta.

## 7. Radar (determinístico, `server/links/radar.ts`)

Regras com limiar configurável (7/30/60/90 dias, padrão entre parênteses), máximo de 7 itens por regra na visão do
radar e 3 na Visão geral:

| Regra | Condição |
|---|---|
| `recorrencia` | recorrência pendente (seção 6) |
| `inbox_antigo` | `purpose='inbox'` e `createdAt` > limiar (7) |
| `ver_depois_esquecido` | `purpose='later'`, `consumeState` pendente, sem abrir há > limiar (60) |
| `em_andamento_parado` | `consumeState='in_progress'` sem abrir há > limiar (30) |
| `fila_parada` | na fila prioritária há > limiar (30) sem abrir |

`library` e arquivados nunca entram. "Adiar" e "dispensar" gravam em `link_radar_state` (por link e regra) e
**não mudam** finalidade nem estado.

## 8. Importação (`server/links/importacao.ts`)

Fluxo em duas chamadas, como o Entretenimento: `links:importPreview(texto|arquivo)` → prévia sem gravar;
`links:importApply(previewId, decisões)` → transação única + `saveDb()` + registro em `link_imports` (hash do
conteúdo, contagens; **nunca o conteúdo**). Backup com `backupDbFile('pre-importacao-links')` acima de 200 itens.

Formatos (a validar com arquivos reais do usuário em L3, ver LK-301):

- **Colar URLs**: uma por linha ou separadas por espaço; aceita `título - url`/markdown `[t](u)`.
- **OneTab (texto exportado)**: `URL | título` por linha; linha em branco separa grupos. Cada grupo vira um
  agrupamento na prévia, com opção de virar **sessão** (L5) ou só tag/nota.
- **Favoritos HTML** (formato Netscape, exportado pelo Safari em Arquivo → Exportar → Favoritos, e por
  Chrome/Firefox): `<DT><H3>` = pasta, `<DT><A HREF ADD_DATE>` = link. Parser por tokenização tolerante, sem
  DOM nem dependência; a pasta vira sugestão de tag/categoria na prévia, nunca aplicada sem confirmação. A
  "Lista de Leitura" do Safari sai como pasta `com.apple.ReadingList` → sugerida como Ver depois.
- **JSON próprio**: `{ formato: 'rickos-links', versao: 1, … }` (seção 11).

Prévia por item: válido, inválido (motivo), duplicado no lote, já existe (`urlKey`), parecido (`urlKeySolta`), grupo.
Reexecutar a mesma importação: itens com `urlKey` existente são "já existe" (pular por padrão): idempotente.
Importação nunca chama IA (testado, RQ-Z1).

## 9. IA (manual) e retenção

Chamadas no catálogo (`shared/prompts/links/`, módulo `'links'`):

| Id | Fase | Entrada | Saída |
|---|---|---|---|
| `links.classificar` | L3 | lote ≤ 25: id, título, domínio, URL **sanitizada**, anotação; listas de categorias e tags existentes | JSON por item: finalidade, categoria, tags existentes, tags novas com justificativa, título, descrição, intenção, `base` |
| `links.resumir` | L7 | metadados + texto **temporário** da página (truncado) | resumo, conceitos, palavras-chave |
| `links.relacionados` | L8 | metadados/resumos/anotações já salvos de um conjunto escolhido | relações sugeridas |

Execução (`server/links/ia.ts`):

- Sempre a partir de um botão; o servidor recebe a **lista de ids** fixada no clique (escopo não cresce depois).
  Antes de lotes, a UI mostra quantidade, motor/modelo da chamada e lotes; estimativa de tokens só se o motor
  informar, senão "sem estimativa".
- `executarChamada(id, params, { ferramentas: 'nenhuma', claudeArgs: ['--no-session-persistence'], registerChild })`
  em lotes sequenciais; job em memória `{ id, total, feitos, cancelado }`, progresso por `broadcast('links:ia')`,
  cancelamento mata o processo atual e não inicia o próximo lote. **Não** usa `ai:start` (que grava
  `prompt_executions` e liga ferramentas) — ADR-L09.
- Resultado vira `link_ai_proposals` (`pending`). Aplicar é outra ação (por item, por campo ou por lote
  selecionado); rejeitar marca `rejected`. O link não muda antes disso (testado).
- Sem fallback entre motores, sem nova tentativa automática, sem chamadas encadeadas além do lote autorizado.
- Retenção L7: o conteúdo da página é obtido por `fetchSeguro`, truncado, passado em memória e descartado;
  `link_enrichment` guarda só a saída compacta; erros são re-escritos antes do `broadcast` (sem eco do prompt);
  teste com texto-sentinela verifica que ele não aparece no arquivo do banco, nos backups nem em
  `prompt_executions`. Gemini (`gerarComBusca`) não é usado: fica fora de `criarMotor` e do mock de teste.
- Memória Pessoal: nenhuma integração em nenhuma direção (RQ-G7).

## 10. Busca de metadados (`server/links/fetchSeguro.ts`, L3)

Só por ação (botão "Buscar título" ou opção "buscar título ao salvar", **desligada por padrão**), nunca para
`isInternal`:

- `http`/`https`, portas 80/443; resolve o DNS e recusa se **qualquer** endereço for privado/loopback/link-local/
  CGNAT/metadados (169.254.169.254); conecta no IP já validado (`lookup` fixo, contra DNS rebinding);
- redirecionamentos manuais (máx. 3), cada um revalidado;
- timeout total 8 s; lê no máximo 512 KB; só `text/html`; extrai `<title>`, `og:title`, `og:site_name`, `link
  rel=icon`; descarta o corpo; sem cookies, sem credenciais, `User-Agent` genérico;
- falha → link salvo com o que já tem (domínio como título provisório).

Favicon: avatar com a inicial do domínio e cor derivada (sem rede). Imagem de favicon carregada pelo navegador do
usuário só com opção ligada (L2), nunca baixada e guardada pelo servidor.

## 11. Exportação

`links:exportJson` → `ExportFile` (`src/api/files.ts`):

```json
{ "formato": "rickos-links", "versao": 1, "exportadoEm": "…",
  "categorias": [], "tags": [], "links": [{ "url": "…", "titulo": "…", "finalidade": "…", "categoria": "nome",
  "tags": ["nome"], "projetos": [{ "id": 1, "nome": "…" }], "…": "…" }],
  "colecoes": [], "sessoes": [], "filtrosSalvos": [] }
```

Referências por nome/`urlKey` (não por id) para restaurar em outro banco; projetos por id + nome (religados só se
existirem). Restauração = mesma prévia da importação.

## 12. Captura pelo Safari (L6, resumo)

Detalhes e evidências em [safari-capture.md](safari-capture.md).

**L3, caminho B (recomendado primeiro):** `server/links/safari.ts` executa um JXA fixo (sem interpolar entrada do
usuário) que devolve só URL/título/posição/janela; disponível quando `process.platform === 'darwin'` e o servidor
roda localmente (capacidade informada à UI); prévia → `importApply` → fechamento opcional por outro JXA que recebe a
lista `{janela, posição, urlEsperada}`, relê cada aba e fecha de trás para frente só se a URL bater.

**L6, caminho A:**

- Safari Web Extension (MV3) dentro de um app macOS contêiner, gerado com `safari-web-extension-converter` e
  assinado localmente (equipe pessoal do Xcode) — ADR-L10.
- Rota dedicada `POST /api/links/capture` com **chave de captura própria** (gerada e revogável em Configurações →
  Links), aceita **somente** nessa rota; o `guarda` passa a aceitar origem `safari-web-extension://*` apenas ali.
  Rate limit, corpo ≤ 1 MB, ≤ 500 itens. Mudança em `server/seguranca.ts` = pede aprovação.
- Resposta por item (`ok` só depois do `COMMIT` + `saveDb()`), idempotente por `captureId` (`link_captures`).
- A extensão fecha apenas abas confirmadas cuja URL atual é igual à salva; ignora abas privadas e esquemas não
  http(s); nada de conteúdo, cookies ou formulários.

## 13. UI

- Uma página `links` com navegação interna própria (padrão do Entretenimento/Memória: estado no store + última visão
  em `localStorage` `rickos:links:visao`). Desktop: trilho lateral dentro da página (Visão geral, Inbox, Primários,
  Ver depois, Biblioteca, Coleções, Sessões, Radar · filtros salvos fixados · Arquivados, Organizar (categorias e
  tags)). Celular: barra superior com busca + chips roláveis das visões principais e "Mais".
- Preferências de visualização (cards/lista/agrupado, agrupar por) por visão em `localStorage`; nada no servidor.
- Componentes novos em `src/modules/links/components/ui/` (seletor de tags com autocomplete, chips, barra de seleção,
  confirmação, toast de desfazer, seletor de cor/ícone), copiando os padrões de `entretenimento/components/ui.tsx`.
  Sem refatorar outros módulos (ADR-L11).
- i18n em `src/i18n/locales/<idioma>/links.ts` (`t('links.…')`); as chaves `misc.*` antigas saem quando a página
  antiga sair.
- Atalhos da triagem (desktop): `1–4` finalidade, `c` categoria, `t` tags, `n` anotação, `a` arquivar, `s`/`→`
  pular, `o` abrir, `z` desfazer, `Esc` sair.
