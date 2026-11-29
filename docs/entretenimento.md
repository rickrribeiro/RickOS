# Entretenimento (Pessoal → Entretenimento)

Gerenciador pessoal de animes, séries, filmes, mangás e livros. Não é catálogo público nem rede social: é a planilha de "onde parei", só que melhor. Três metas de usabilidade: **cadastrar em segundos, atualizar o progresso com um clique, descobrir novidades da coleção inteira com uma ação**.

Plano em fases (E01 fundação → E06 migração/refinamento). Este documento registra a arquitetura e é atualizado a cada fase.

## 1. Arquitetura proposta

Segue o molde dos módulos autocontidos (`server/memory/`, `server/chats/`):

| Camada | Arquivo | Papel |
|---|---|---|
| Domínio puro | `shared/entretenimento.ts` | tipos, listas de status, regras de progresso/ciclo/"em dia"/elegibilidade ao Radar/esquecidas/deduplicação. Sem banco, sem Node: testável e usado pelo front e pelo servidor |
| Repositório | `server/entretenimento/repo.ts` | CRUD transacional (`tx` + `saveDb`), eventos de progresso, ciclos, lançamentos conhecidos |
| RPC | `server/entretenimento/rpc.ts` | canais `ent:*` registrados em `server/rpc.ts`; evento SSE `ent:updated` |
| Cliente | `src/modules/entretenimento/api.ts` | `window.api.ent.*` (lista `ENT_METHODS`, como `memory`) |
| UI | `src/modules/entretenimento/{pages,components,store}` | página `entretenimento` com 5 abas (Visão geral, Biblioteca, Radar, Livros, Histórico) |
| Testes | `server/entretenimento/__tests__/` | `node:test` com banco isolado (`RICKOS_DATA_DIR` temporário) |

A antiga página vazia **Cinema** vira **Entretenimento** (id `entretenimento`, grupo Pessoal).

### Modelo de dados (tabelas `ent_*`, todas novas em `schema.ts`)

| Conceito | Tabela | Observações |
|---|---|---|
| Franquia | `ent_franchises` | opcional; obra existe sem franquia. Nunca se cadastram as obras da franquia automaticamente |
| Obra | `ent_works` | tipo, títulos alternativos, status pessoal, status externo, avaliação 1–5, favorito, prioridade, monitorar, link para continuar, anotações, capa local, ids externos (JSON) |
| Ciclo de consumo | `ent_cycles` | nº do ciclo, início/fim, resultado; **o progresso mora no ciclo** (temporada, episódio, episódio absoluto, temporada concluída, capítulo como rótulo + número derivado, página/total, %, assistido, desconhecido). Reassistir/reler = ciclo novo; os anteriores ficam intactos |
| Evento de progresso | `ent_events` | data, tipo, valor anterior e novo (JSON), ciclo. Base do Histórico |
| Informação externa | `ent_releases` | lançamentos conhecidos (lançado × anunciado, data + precisão, fontes, origem manual/IA); chave de deduplicação única por obra |
| Novidade da IA | `ent_news` | o que o Radar encontrou (inclusive obras relacionadas sugeridas); estado nova/vista/dispensada/adicionada; chave de deduplicação única |
| Resultado de consulta de IA | `ent_ai_queries` | cada execução manual (tipo, obras, modelo, duração, tokens, custo, status ok/parcial/erro, resultado validado, desfecho por obra) |

Nada de linhas por episódio/capítulo: o progresso é um marcador, e o histórico é feito de eventos.

### Regras de domínio (E01)

* **Status pessoal** (quero, em andamento, pausado, concluído, abandonado) é separado do **status externo** (em lançamento, aguardando continuação, continuação anunciada, finalizada, cancelada, desconhecido).
* **"Em dia" é derivado**, nunca gravado: compara o progresso do ciclo ativo com o último lançamento *lançado* conhecido. Sem informação externa → "desconhecido". Em dia ≠ concluído.
* Concluir uma temporada **não** conclui a obra.
* Mudar o status aplica transições de ciclo: começar abre ciclo; concluir/abandonar fecha o ciclo ativo; reassistir abre um ciclo novo.
* Capítulo guarda o rótulo digitado ("1044", "1044.5", "Extra 3") e um número derivado quando dá para comparar.
* Radar: elegíveis = obras audiovisuais e mangás com monitoramento ligado (padrão), em qualquer status exceto abandonado. Livros ficam fora nesta versão.

## 2. Infraestrutura reutilizada

* Banco/transações/persistência: `getDb`/`saveDb` e o padrão `tx` do `server/memory/repo.ts`.
* Push para os clientes: `broadcast('ent:updated')` + `subscribe`.
* i18n (`src/i18n/locales/*/entretenimento.ts`), ícones (`src/icons/packs/default.ts`), skins/temas por variáveis CSS, `responsive.css`.
* Upload/download: `src/api/files.ts` (capa manual, importação CSV).
* IA: catálogo `shared/prompts/` + gateway + guardrail; `ai_usage` para tokens/custo; chave do Gemini já salva em `gemini_api_key` (criptografada).

## 3. Decisões técnicas

* **Nenhuma IA automática.** Todo `ent:ia*` só roda a partir de um botão; nada em abertura de tela, cadastro, edição, progresso, boot ou agendador. Um teste de regressão (E04) garante que os canais de CRUD não chamam o gateway.
* **Memória Pessoal: nenhuma integração.** A especificação proíbe enviar memórias/contexto pessoal; os prompts do módulo recebem só os dados da tarefa (vale como a resposta exigida pelo CLAUDE.md).
* **Capas nunca são geradas por IA.** A IA (ou o usuário) identifica a obra e os ids externos; o servidor baixa a capa da fonte de metadados pelo id (AniList para anime/mangá e TVmaze para séries, ambos sem chave; TMDB para filmes se houver chave configurada), só de hosts permitidos, e guarda em `<dataDir>/entretenimento/capas/`. O usuário pode substituir a capa manualmente.
* **Importação**: CSV com preview editável; interpretação por IA só por botão.

## 4. Limitações encontradas

1. **Gemini sem pesquisa na internet hoje.** A única integração (`server/services/news.ts`) chama o SDK `@google/genai` com `responseSchema`, sem a ferramenta `googleSearch`, e o gateway não tem motor Gemini (`criarMotor` recusa `gemini`). Proposta para E04: motor Gemini na camada de transporte (`server/ia/motores/gemini.ts`) com **grounding do Google Search** (`tools: [{ googleSearch: {} }]`), devolvendo texto + `groundingMetadata` (URLs das fontes efetivamente consultadas) e uso de tokens. O resultado é validado no servidor; fonte que não veio do grounding ou de URL válida é marcada como não verificada. Sem chave/grounding o Radar recusa rodar, em vez de responder só com o conhecimento do modelo.
2. **JSON estruturado + busca.** Nos modelos 2.5, `googleSearch` não combina com `responseSchema`; nesse caso o prompt pede JSON e o servidor faz o parse e a validação estrita (IDs, tipos, datas, URLs). Em modelos que aceitam os dois, o schema é usado.
3. **Observabilidade do Gemini.** O Notícias não grava `ai_usage`; o motor novo grava (tokens de `usageMetadata`, duração, modelo; custo estimado por tabela de preços local, marcada como estimativa).
4. **Guarda de migração.** Tabelas novas fazem o banco existente recusar a abertura até ser autorizado (`RICKOS_AUTORIZAR_MIGRACAO`, ver `docs/banco-integridade-e-operacao.md`). Por isso todas as tabelas do módulo entram de uma vez na E01: uma autorização só.

## 5. Ativação no banco existente

As tabelas `ent_*` são objetos novos do schema (sem `ALTER`, sem mudar `user_version`). Na primeira abertura de um banco existente depois deste commit, a guarda recusa abrir até autorizar uma vez:

```
RICKOS_AUTORIZAR_MIGRACAO="<caminho do .db>:<versão>-><versão>#<sha dos objetos>" npm run dev:web
```

O valor exato aparece na mensagem de erro (ou em `previsaoDeMigracao`). O app grava `pre-migracao-*.db` antes de criar as tabelas. Depois, reinicie sem a variável.

## 6. API (`window.api.ent`)

`listar`, `obter`, `franquias`, `historico(filtro)`, `criar`, `atualizar`, `excluir`, `progresso(id, progresso, { correcao })`, `avancar(id, passo)`, `novoCiclo`, `criarFranquia`, `atualizarFranquia`, `excluirFranquia`, `registrarLancamento`, `excluirLancamento`. Evento `ent:updated { kind, obraId }`. Nenhum canal chama IA.

## 7. Estado das fases

| Fase | Estado |
|---|---|
| E01 Fundação | concluída: domínio puro, tabelas, repositório, canais `ent:*`, `window.api.ent`, 45 testes |
| E02 Biblioteca | — |
| E03 Experiência pessoal | — |
| E04 IA (enriquecimento, Radar) | — |
| E05 Inteligência de franquias | — |
| E06 Migração e refinamento | — |
