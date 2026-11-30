# Links V2: registro de decisões

Formato curto: contexto → decisão → consequência. Status: **proposta** (aguardando aprovação na saída da L0),
**aceita**, **substituída**.

## ADR-L01 — Evoluir a tabela `links` em vez de criar outra

- Contexto: tabela simples; código antigo faz `SELECT *`.
- Decisão: migração aditiva (`ALTER ADD COLUMN`) + tabelas satélite. Nada é apagado nem renomeado; `tags` (texto) e
  `checked` ficam congelados como legado.
- Consequência: rollback de código funciona com o banco migrado (o código antigo ignora as colunas novas e
  `purpose` tem padrão). Status: proposta.

## ADR-L02 — Arquivado é estado, não finalidade

- Contexto: o briefing lista Arquivados como finalidade, mas exige "preservar classificações ao arquivar" e restaurar.
- Decisão: `purpose` ∈ inbox/primary/later/library; `archivedAt` separado. A visão "Arquivados" filtra
  `archivedAt IS NOT NULL`; as demais, `IS NULL`.
- Consequência: restaurar devolve o link exatamente para onde estava. Status: proposta.

## ADR-L03 — Migração não infere finalidade; "marcados" continuam funcionando

- Contexto: `checked` significa "incluir em Abrir marcados". O briefing proíbe presumir que marcado =
  Primário.
- Decisão (recomendada): todos os links existentes vão para **Inbox** com `source = 'legado'`; `checked` é preservado e
  o botão "Abrir marcados" continua existindo (na Visão geral e em Primários) até o usuário convertê-lo, por ação
  explícita em L5, numa coleção "Abrir marcados".
- Alternativa: legados marcados → Primário. Rejeitada por ser inferência.
- Status: **proposta, pede aprovação** (risco baixo, mas é decisão de produto sobre dados existentes).

## ADR-L04 — "Hoje" da recorrência vem do aparelho

- Contexto: servidor pode rodar numa VPS; o uso pode acontecer em viagem, em outro fuso; desktop e celular são clientes do mesmo servidor.
- Decisão: toda consulta que depende do dia recebe `hoje: 'YYYY-MM-DD'` do cliente (fuso do aparelho). Regras de
  recorrência são funções puras em `shared/links/recorrencia.ts`. Dia > fim do mês → último dia do mês.
- Consequência: dois aparelhos em fusos diferentes podem ver "hoje" diferente por algumas horas; aceitável e
  previsível. Status: proposta.

## ADR-L05 — Deduplicação exata por `urlKey`, nunca fusão automática

- Decisão: `urlKey` (normalização conservadora, lista fechada de parâmetros de rastreamento) identifica
  duplicata exata; `urlKeySolta` só sugere "parecido". Índice não-único: o usuário pode manter dois registros da
  mesma URL se quiser (ex.: contas diferentes). Importação pula "já existe" por padrão.
- Status: proposta.

## ADR-L06 — Busca com `LIKE` sobre coluna desnormalizada

- Contexto: sql.js sem FTS5; medido `LIKE` em 20 mil links ≈ 3 ms; FTS4 ≈ 0,3 ms mas exige manter tabela virtual
  sincronizada e não faz substring no meio da palavra.
- Decisão: `searchText` minúsculo/sem acento + `LIKE`. FTS4 só se uma medição real futura justificar.
- Status: proposta.

## ADR-L07 — Sessões guardam snapshot próprio, com vínculo opcional ao link

- Contexto: sessão precisa da ordem e URL originais mesmo que o link seja editado ou excluído; não queremos dezenas
  de links novos no Inbox a cada captura de sessão.
- Decisão: `link_session_items` guarda URL/título/posição/janela; `linkId` é preenchido quando já existe link com a
  mesma `urlKey` ou quando o usuário promove o item a link. Excluir o link mantém o item da sessão.
- Status: proposta.

## ADR-L08 — Sem log de eventos de abertura

- Decisão: `openCount`, `lastOpenedAt`, `consumedAt` e campos de recorrência. Nada de tabela por clique.
- Consequência: não dá para mostrar histórico detalhado de aberturas; o briefing não pede. Status: proposta.

## ADR-L09 — IA de Links pelo gateway, sem `ai:start`, sem transcript persistido

- Contexto: `ai:start` grava prompt+resposta completos em `prompt_executions` e liga ferramentas; o motor Claude
  Code grava transcript do CLI em disco por padrão; Codex já é efêmero.
- Decisão: `server/links/ia.ts` chama `executarChamada` com `ferramentas: 'nenhuma'` e
  `claudeArgs: ['--no-session-persistence']`; jobs com escopo fixo, progresso por SSE, cancelamento via
  `registerChild`; resultados em `link_ai_proposals`. Nenhuma mudança no gateway compartilhado.
- Consequência: o usuário continua trocando motor/modelo/prompt em Configurações → IA. Status: proposta.

## ADR-L10 — Captura pelo Safari: automação primeiro, extensão depois

- Contexto: o PoC compilou a extensão (Xcode 26.6, Safari 26.5), mas sem certificado o Safari desliga "Permitir
  extensões não assinadas" a cada vez que fecha; a persistência com equipe pessoal é incerta e Developer ID custa
  US$ 99/ano. O `guarda` recusa origem `safari-web-extension://`. Já a automação (JXA) enumerou as abas das janelas
  visíveis com título e URL, sem nenhuma mudança de segurança no servidor.
- Decisão (recomendada):
  1. **L3**: "Capturar abas do Safari" no rickOS desktop via JXA executado pelo servidor local (`server/links/safari.ts`,
     disponível só quando o servidor roda em macOS), lendo **apenas** URL/título/posição → prévia → salvar →
     fechar opcional só das confirmadas, revalidando URL. Web/celular: colar/importar.
  2. **L6**: extensão com rota dedicada `/api/links/capture` + chave de captura própria (origem de extensão
     liberada só ali), se os testes manuais e a decisão de assinatura forem favoráveis. Alternativa à rota: a
     extensão fala com o app contêiner (`SFSafariWebExtensionHandler`), que faz a requisição sem `Origin`.
- Limitações aceitas no caminho B: sem detecção de janela privada (prévia obrigatória; testar), só o grupo de abas
  visível, só macOS com servidor local.
- Status: **proposta, pede aprovação** (mudança de ordem do produto: captura do Safari antecipada; L6 mexe em
  `server/seguranca.ts`; possível custo recorrente de assinatura).

## ADR-L11 — Componentes de UI dentro do módulo

- Contexto: não há design system compartilhado; componentes equivalentes vivem no Entretenimento e na Memória.
- Decisão: criar `src/modules/links/components/ui/` copiando os padrões; não mover nem refatorar os de outros
  módulos agora. Se a L2 mostrar que são genéricos, propor a promoção para `src/components/` como tarefa separada.
- Status: proposta.

## ADR-L12 — Categorias e tags: sugestões sob demanda, nada semeado

- Decisão: banco começa sem categorias e sem tags. Estados vazios oferecem "Criar categorias sugeridas" (lista do
  briefing, com prévia e seleção) e o seletor de tags mostra sugestões iniciais como opções "criar". Tags e
  categorias de Links são tabelas próprias, separadas de `labels` (CRM/Mensagens) e das tags do time tracker.
- Status: proposta.

## ADR-L13 — Busca de título/metadados só por ação e com guarda SSRF

- Decisão: `fetchSeguro` (seção 10 da arquitetura). Opção "buscar título ao salvar" desligada por padrão; nunca para
  links internos; nunca guarda corpo. Favicon por avatar de inicial; imagem só com opção ligada, carregada pelo
  navegador.
- Status: proposta.
