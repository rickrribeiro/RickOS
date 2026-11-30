# Links V2: registro de decisões

Formato curto: contexto → decisão → consequência. Status: **proposta**, **aceita**, **aceita com alteração**,
**substituída**. Aprovação da L0 registrada em 2026-12-01 (revisão externa da documentação + decisão do usuário).

## ADR-L01 — Evoluir a tabela `links` em vez de criar outra

- Contexto: tabela simples; código antigo faz `SELECT *`.
- Decisão: migração aditiva (`ALTER ADD COLUMN`) + tabelas satélite. Nada é apagado nem renomeado; `tags` (texto) e
  `checked` permanecem.
- Consequência — compatibilidade e recuperação, sem promessa além do que foi validado:
  1. **Leitura imediatamente após a migração:** o código anterior abre o banco e lista os links (colunas novas
     ignoradas; `purpose` tem padrão). Validado por teste com o banco migrado e as consultas legadas.
  2. **Depois de escritas no modelo V2:** o código anterior **não** interpreta finalidade, categoria, tags
     reutilizáveis, arquivamento nem projetos. A coluna `tags` (JSON) é mantida **espelhada** pelo repositório V2
     (nomes das tags atuais) para que a versão anterior ainda mostre as tags, mas tudo o mais é invisível para ela
     e links criados por ela entram na V2 como Inbox sem relações. Não é rollback de dados.
  3. **Recuperação integral:** só a partir de backup — `pre-migracao-*.db` gravado automaticamente antes da
     migração (restaurar como `timetracker.db` com o servidor parado) e a exportação JSON própria do módulo (L8).
- Status: **aceita** (com a consequência reescrita acima).

## ADR-L02 — Arquivado é estado, não finalidade

- Contexto: o briefing lista Arquivados como finalidade, mas exige "preservar classificações ao arquivar" e restaurar.
- Decisão: `purpose` ∈ inbox/primary/later/library; `archivedAt` separado. A visão "Arquivados" filtra
  `archivedAt IS NOT NULL`; as demais, `IS NULL`.
- Consequência: arquivar e restaurar preservam finalidade, categoria, tags e relações. Status: **aceita**.

## ADR-L03 — Migração não infere finalidade; "marcados" continuam funcionando

- Contexto: `checked` significa "incluir em Abrir marcados". O briefing proíbe presumir que marcado = Primário.
- Decisão: todos os links existentes vão para **Inbox** com `source = 'legado'`; `checked` é preservado e o botão
  "Abrir marcados" continua existindo até o usuário convertê-lo, por ação explícita em L5, numa coleção.
  Enquanto existir, a composição dos marcados continua **editável** (marcar/desmarcar por link). A seleção temporária
  das operações em massa **nunca** altera `checked`.
- Status: **aceita**.

## ADR-L04 — "Hoje" da recorrência vem do aparelho

- Contexto: servidor pode rodar numa VPS; o uso pode acontecer em outro fuso; desktop e celular são clientes do
  mesmo servidor.
- Decisão: toda consulta que depende do dia recebe `hoje: 'YYYY-MM-DD'` do cliente (fuso do aparelho). Regras de
  recorrência são funções puras em `shared/links/recorrencia.ts`. Dia > fim do mês → último dia do mês; sem acúmulo.
- Consequência: dois aparelhos em fusos diferentes podem ver "hoje" diferente por algumas horas. L4 valida esse caso
  explicitamente. Status: **aceita**.

## ADR-L05 — Deduplicação exata conservadora; possíveis duplicatas só sugeridas

- Decisão:
  1. **Duplicata exata** (`urlKey`): serialização WHATWG da URL (`new URL(...).href`), que só iguala o que é a
     mesma URL por definição (caixa de esquema/host, punycode, porta padrão, path vazio). **Não** iguala `http` ×
     `https`, fragmentos diferentes, query diferente (inclusive rastreamento e ordem), path diferente (inclusive `/`
     final) nem userinfo/credenciais diferentes.
  2. **Possível duplicata** (`chaveParecida` + lista de diferenças): ignora protocolo, `www`, userinfo, fragmento,
     `/` final, parâmetros de rastreamento e ordem dos parâmetros. Só sinaliza "revisar"; nunca pula nem funde.
- Índice não único: o usuário pode manter duplicatas de propósito. A URL original fornecida é sempre preservada.
- Importação: só "já existe" exato vem marcado para pular (editável); possíveis duplicatas vêm para importar,
  destacadas.
- Status: **aceita com alteração** (versão anterior igualava http/https, utm e fragmentos na chave exata).

## ADR-L06 — Busca com `LIKE` sobre coluna desnormalizada

- Contexto: sql.js sem FTS5; medido `LIKE` em 20 mil links sintéticos ≈ 3 ms; FTS4 ≈ 0,3 ms mas exige manter
  tabela virtual sincronizada e não faz substring no meio da palavra.
- Decisão: `searchText` minúsculo/sem acento + `LIKE`, com: consultas parametrizadas; `%`, `_`, `\` escapados
  (`ESCAPE '\'`); ordenação sempre com `id` como desempate; paginação; relações carregadas em lote (sem N+1);
  `searchText` recalculado por uma única função em toda escrita, a partir da URL **redigida** (sem credenciais nem
  valores sensíveis). Sem FTS, vetores ou dependências sem necessidade comprovada.
- Status: **aceita**.

## ADR-L07 — Sessões guardam snapshot próprio, com vínculo opcional ao link

- Contexto: sessão precisa da ordem e URL originais mesmo que o link seja editado ou excluído; não queremos dezenas
  de links novos no Inbox a cada captura de sessão.
- Decisão: `link_session_items` guarda URL/título/posição/janela; `linkId` é preenchido quando já existe link com a
  mesma `urlKey` ou quando o usuário promove o item a link. Excluir o link mantém o item da sessão. Itens nunca
  viram links permanentes automaticamente.
- Status: **aceita**.

## ADR-L08 — Sem log de eventos de abertura

- Decisão: `openCount`, `lastOpenedAt`, `consumedAt` e campos de recorrência. Nada de tabela por clique.
  `openCount` começa em 0 na migração: **nenhuma contagem retroativa** é inventada para acessos anteriores à V2
  (a UI diz "aberturas registradas desde a V2").
- Status: **aceita**.

## ADR-L09 — IA de Links pelo gateway, sem `ai:start`, sem ferramentas, retenção verificada

- Contexto: `ai:start` grava prompt+resposta completos em `prompt_executions` e liga ferramentas; o motor Claude
  Code grava transcript do CLI em disco por padrão; Codex roda `--ephemeral`.
- Decisão: `server/links/ia.ts` chama `executarChamada` com `ferramentas: 'nenhuma'` e, no Claude Code,
  `claudeArgs: ['--no-session-persistence']`; jobs com escopo fixo, progresso por SSE, cancelamento via
  `registerChild`; resultados em `link_ai_proposals`. Nenhuma mudança no gateway compartilhado. Sem fallback, retry,
  embedding, classificação ou enriquecimento automático.
- Condições da aprovação: **não presumir** que o flag basta. L3 e L7 verificam, por motor disponibilizado, com
  texto-sentinela: transcripts, logs, temporários, histórico de chamadas, erros, backups, SSE, propostas e retenção
  local de prompts (arquitetura §9). Retenção local (rickOS) e retenção no provedor externo são comunicadas
  separadamente; ausência de retenção externa nunca é prometida.
- L1 não implementa nenhuma chamada de IA.
- Status: **aceita como direção**, condicionada à validação real em L3 e L7.

## ADR-L10 — Captura pelo Safari: automação (JXA) na L3, extensão reavaliada na L6

- Contexto: o PoC compilou a extensão, mas sem certificado o Safari desliga "Permitir extensões não assinadas" a
  cada vez que fecha; a persistência com equipe pessoal é incerta e Developer ID tem custo anual. O `guarda` recusa
  origem `safari-web-extension://`. A automação (JXA) enumerou as abas das janelas visíveis com título e URL.
- Decisão:
  1. **L3:** captura via JXA no **processo principal do Electron**, exposta só por `window.desktop` (sem RPC, sem
     rota HTTP: PWA e clientes remotos não controlam o Safari). Scripts constantes; entradas validadas passadas como
     JSON, nunca concatenadas. Fluxo e regras de fechamento na arquitetura §12.
  2. **Janelas privadas:** o JXA não as identifica e **nenhuma heurística** é usada. O usuário escolhe
     explicitamente cada janela antes de qualquer leitura de abas (com "mostrar janela" para identificá-la).
     Captura de todas as janelas fica desabilitada salvo autorização explícita e consciente do escopo, por
     captura. CA-SAF-3 não se considera atendido por haver prévia depois da leitura.
  3. **Fechamento:** só após persistência efetiva no arquivo (`saveDb()` concluído), com autorização na própria
     captura, revalidando janela (id), posição, URL e título; ambiguidade (movida, reordenada, duplicada, mudou de
     URL) = aba fica aberta. Testes só com janelas/abas descartáveis.
  4. **L6:** extensão só depois de reavaliar se o JXA resolve; nenhuma conta, assinatura ou serviço pago sem
     aprovação do usuário. Se seguir, rota dedicada com chave própria (mexe em `server/seguranca.ts`).
- Status: **aceita com restrições** (as restrições acima entram nos critérios CA-SAF-*; implementação na L3).

## ADR-L11 — Componentes de UI dentro do módulo

- Decisão: criar `src/modules/links/components/ui/` copiando os padrões do Entretenimento/Memória; nenhuma
  refatoração global de design system.
- Status: **aceita**.

## ADR-L12 — Categorias e tags: sugestões sob demanda, nada semeado

- Decisão: banco começa sem categorias e sem tags. Estados vazios oferecem "Criar categorias sugeridas" (com prévia e
  seleção) e o seletor de tags mostra sugestões iniciais como opções "criar". Tags e categorias de Links são
  tabelas próprias, separadas de `labels` (CRM/Mensagens) e das tags do time tracker.
- Implementação (L1): as sugestões vivem no i18n do front (`links.sugestoes.*`). Só os grupos genéricos do briefing
  entram (conteúdo, aprendizado, desenvolvimento, carreira, referências, serviços); o grupo "Assuntos" descreve
  interesses pessoais e ficou fora do repositório público (política de privacidade).
- Status: **aceita**.

## ADR-L13 — Busca de título/metadados só por ação e com guarda SSRF

- Decisão: `fetchSeguro` (arquitetura §10). Opção "buscar título ao salvar" desligada por padrão; nunca para links
  internos; nunca guarda corpo; nenhuma IA. Validação de destino no momento da conexão (não numa resolução DNS
  anterior), revalidação a cada redirecionamento. Favicon por avatar de inicial; imagem só com opção ligada.
- Status: **aceita** (implementação e testes de SSRF/rebinding na L3).
