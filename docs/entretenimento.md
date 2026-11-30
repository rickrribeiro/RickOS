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
4. **Migração.** As tabelas do módulo entraram de uma vez na E01. Hoje o banco existente migra sozinho com cópia `pre-migracao-*.db` (ver `docs/banco-integridade-e-operacao.md`).

## 5. Ativação no banco existente

As tabelas `ent_*` são objetos novos do schema (sem `ALTER`, sem mudar `user_version`). Na primeira abertura de um banco existente, o app grava `pre-migracao-*.db` e cria as tabelas, sem precisar de autorização.

**Migração 49 (E02):** `ent_franchises.favorite` e `ent_franchises.cover` (`ALTER` dentro de `try/catch`; banco novo já nasce com as colunas). Aplicada na primeira abertura, com a mesma cópia.

## 6. API (`window.api.ent`)

`listar`, `obter`, `franquias`, `historico(filtro)`, `paginaHistorico(filtro)` (cursor), `estatisticas(filtro)`, `criar(input, reqId)`, `atualizar`, `excluir`, `progresso(id, progresso, { correcao }, reqId)`, `avancar(id, passo, reqId)`, `desfazer(token)`, `novoCiclo(id, reqId)`, `editarCiclo(cicloId, { iniciadoEm, terminadoEm })`, `criarFranquia(input, reqId)`, `atualizarFranquia`, `excluirFranquia`, `definirCapa(alvo, id, base64)`, `removerCapa(alvo, id)`, `registrarLancamento`, `excluirLancamento`. `progresso`/`avancar` devolvem `{ obra, desfazer }`. Evento `ent:updated { kind, obraId }`. Nenhum canal chama IA nem busca nada fora.

## 7. Biblioteca (E02)

* **Código:** `shared/entretenimentoBiblioteca.ts` (busca/filtros/ordem/agrupamento, puro e testado) e `src/modules/entretenimento/` (`store/entStore.ts`, `components/`, `lib/`, `entretenimento.css`).
* **Abas:** na E02 só a Biblioteca funcionava; a E03 entregou Visão geral, Livros e Histórico. O Radar continua com o aviso de "próxima etapa" (E04), sem dado fictício e sem botão de IA.
* **Cards agrupados:** franquia com 2 obras ou mais = um card (linhas por tipo; vários filmes viram "N de M assistidos", derivado dos registros). Obra solta ou única da franquia = card próprio. Com filtro, a franquia aparece se alguma obra passar e o card diz "+N fora do filtro"; franquia vazia só aparece sem filtro. A visualização em lista mostra uma obra por linha. A escolha de visualização e a ordem ficam no `localStorage` (`rickos:ent:*`), como as outras preferências por aparelho.
* **Livros** ficam fora da Biblioteca (aba própria; ver E03).
* **Ações de um clique:** o "+1" dos cards aparece em obras em andamento/pausadas; filme não visto ganha "Assisti" (que conclui). Capítulo especial ("Extra 3") desabilita o +1 (atualize à mão). Concluir temporada não conclui a obra.
* **Duplicidade:** cada escrita leva um `reqId`; o servidor (`umaVez` em `rpc.ts`) devolve o mesmo resultado para o mesmo id por 2 min (duplo clique, reenvio). No cliente, uma ação por obra de cada vez (`pendentes`) e formulários travam o segundo envio.
* **Desfazer:** `progresso`/`avancar` fotografam ciclos, status e o último evento da obra; o toast oferece "Desfazer" por 8 s (o servidor aceita por 10 min). Desfazer apaga os eventos criados por aquela ação (o clique acidental não foi consumo) e restaura ciclos e status; recusa se algo mais mudou na obra depois. Os tokens ficam em memória (reiniciar o servidor os descarta).
* **Correção:** "Definir progresso" com "É uma correção" grava evento `correcao` (não conta como consumo, não muda o status) e pode corrigir o último ciclo já fechado.
* **Capas:** o usuário escolhe a imagem (seletor do navegador, `src/api/files.ts`); o navegador reduz para no máximo 600×900 em JPEG (canvas) e envia em base64. O servidor (`capas.ts`) valida formato pelo conteúdo (JPG/PNG/WebP/GIF), até 5 MB, de 64 a 6000 px por lado e a proporção, grava em `<dataDir>/entretenimento/capas/<sha>.ext` e serve em `/api/ent/capa/<arquivo>` (mesma origem e sessão no desktop e na web, cache imutável). Trocar, remover ou excluir apaga o arquivo que ficou sem dono. Franquia sem capa própria mostra a de uma obra dela. Sem capa: placeholder com as iniciais sobre um degradê derivado do acento do tema.
* **Metadados externos (TMDB/AniList):** ficam para a E04, por botão, com chave opcional pela infraestrutura de credenciais.

## 8. Experiência pessoal (E03)

* **Código puro:** `shared/entretenimentoVisao.ts` (seções da Visão geral e contagens), `shared/entretenimentoHistorico.ts` (agrupamento por dia/intervalos e estatísticas), regras novas em `shared/entretenimento.ts` (`diasParado`/`esquecida`, `proximaUnidade`, unidades de livro, `progressoAoConcluir`, `progressoDoNovoCiclo`, `soAjuste`) e `listaDeLivros` em `shared/entretenimentoBiblioteca.ts`. O front só exibe: nenhuma regra é reimplementada na UI.
* **Consumo × registro:** só são consumo os eventos `progresso`, `temporada_concluida` e `filme_assistido` que não vieram do cadastro. O cadastro grava seus eventos com a nota `cadastro` (`NOTA_CADASTRO`); nos cadastros anteriores à E03, o progresso inicial é reconhecido por ser `progresso` sem "antes" (só o cadastro grava assim). Sem migração de dados. `ObraResumo.ultimoConsumoEm` é a data do último consumo; `ultimaAtividadeEm` continua sendo qualquer evento.
* **Visão geral** (aba inicial): resumo (em andamento, na fila, concluídos, favoritos; livros contados à parte) que abre a Biblioteca/Livros já filtrados; **Continue de onde parou** (em andamento e não esquecidas: prioridade, depois o consumo mais recente; mostra franquia, tipo, progresso, próxima unidade só quando determinável, +1 com desfazer e o link de continuar); **Ficaram para trás**; **Quero assistir e ler** (favoritas, prioridade, cadastro mais recente; "Começar" abre o ciclo sem inventar progresso; filme ganha "Assisti"); **Minha leitura** (livros em andamento, sem capa, com atualização rápida); **Favoritos** que ainda não apareceram nas outras seções e franquias favoritas. Sem IA, sem notificações. O Radar (E04) entra como mais uma seção.
* **Ficaram para trás** (`diasParado`): só obra **em andamento** sem consumo há N dias (padrão 45; 15/30/45/60/90 na própria seção, preferência `ent_dias_esquecida` em `settings`). Nunca: concluída, abandonada, pausada, não iniciada, em dia, nem temporada concluída sem evidência de episódio pendente (só volta a contar com `emDia = atrasado`). Base: último consumo; sem consumo, o início do ciclo ativo; sem ciclo, o cadastro. Metadados, capa, nota e correções não contam. Ações: Retomar (abre o detalhe com "Definir progresso"), Pausar, Abandonar (com confirmação), abrir detalhes.
* **Livros:** aba em lista (título, autor, progresso, status, nota, datas do ciclo), busca por título/autor, filtros por status e favoritos, ordenação (inclui autor). Unidade principal escolhida por livro (`Progresso.unidade`: páginas, capítulos ou %); total de páginas opcional e % só aparece com total conhecido (nunca inventado). Mudar só a unidade ou o total vira evento de correção (ajuste, não leitura). Atualização rápida na linha (+1 cap; página ou % digitados, Enter salva, com desfazer; ao chegar no fim, "Concluir"). Concluir leva à última página/100% quando dá para saber (`progressoAoConcluir`, a mesma regra do filme assistido). Reler mantém unidade e total. Livro nunca entra em franquia nem recebe capa (o servidor recusa), e não é monitorado. No cadastro rápido global o tipo Livro está disponível; dentro da aba Livros já vem selecionado.
* **Ciclos:** o detalhe mostra o ciclo atual em destaque e os anteriores (resultado, datas, progresso); abrir um ciclo antigo mostra os eventos dele, sem tocar no atual. Reassistir/Reler/Assistir de novo só aparece sem ciclo em andamento (um ciclo ativo por obra). `editarCiclo` corrige as datas conhecidas (início; conclusão só de ciclo encerrado; nada no futuro; conclusão ≥ início), não gera evento e invalida o desfazer pendente da obra. A avaliação continua sendo da obra.
* **Histórico:** `paginaHistorico` com cursor estável (instante + id), 80 por página e "Carregar mais". Filtros: período (7/30 dias, este ano, desde o início, datas escolhidas), tipo, franquia, obra e modo. O cliente manda os limites como **meia-noite local** em instantes ISO, e o agrupamento por dia usa o fuso de quem vê. Padrão "só consumo" (consumo + início/conclusão de ciclo, sem o que veio do cadastro); "todas as atividades" mostra correções, status e cadastro (marcado). Avanços seguidos e **encadeados** da mesma obra/ciclo no mesmo dia viram um intervalo ("Cap. 12 → 15 · 3 atualizações", expansível); um salto (correção escondida) quebra o grupo. Os registros continuam individuais no banco.
* **Estatísticas** (`calcularEstatisticas`, no servidor com o mesmo filtro do histórico): episódios, capítulos de mangá, filmes, páginas, temporadas, obras e livros concluídos. Só eventos de consumo registrados; correção, status, cadastro e eventos desfeitos (apagados) não entram. Episódios: diferença na mesma temporada, absoluto quando os dois lados têm, só os da nova temporada na virada (+1 temporada), nada ao pular temporadas. Capítulos: diferença entre inteiros; com decimal no caminho, só os inteiros atravessados (mínimo 1); especiais não contam. % de livro não vira página. Sem horas estimadas. Na tela só aparecem os números maiores que zero.
* **Desfazer (revisado):** recusa se houve qualquer evento depois na obra (outra aba, outro dispositivo, requisição concorrente; testado com dois navegadores), se as datas de um ciclo foram editadas depois, ou se passou o prazo. O "atualizado em" só volta se ninguém editou a obra desde a ação (edição de metadados posterior fica). Continua em memória: reiniciar o servidor descarta os tokens (aceitável para um toast de 8 s).

## 9. Testes

* `server/entretenimento/__tests__/`: domínio, repositório, E02 (desfazer, idempotência, capas, franquias), biblioteca (agrupamento/filtros/ordem) e E03 (`e03-visao`, `e03-livros`, `e03-ciclos`, `e03-historico`, `e03-estatisticas`); `fixtures.ts` tem a obra/franquia de exemplo dos testes puros.
* Interface: Playwright contra um servidor descartável (`RICKOS_DATA_DIR` temporário, portas próprias), desktop e 390px. E02: +1/desfazer, cliques repetidos, capítulo especial, filtros parciais, busca por título japonês, cadastro com franquia nova, upload de capa, correção, exclusão de franquia, preferência de visualização. E03: seções da Visão geral e prazo, Retomar/Pausar/Começar, números que abrem filtros, livros nas três unidades (sem total, inline, desfazer, concluir), ciclos (reassistir, consultar e editar datas), histórico (grupos, modos, filtros, fusos de São Paulo e Tóquio), dois dispositivos ao mesmo tempo (SSE e desfazer recusado), três idiomas sem chave crua, skins/temas e estados vazios. Sempre sem canais de IA e sem requisições externas. Os scripts não são versionados (dados de teste).

## 10. Estado das fases

| Fase | Estado |
|---|---|
| E01 Fundação | concluída: domínio puro, tabelas, repositório, canais `ent:*`, `window.api.ent`, 45 testes |
| E02 Biblioteca | concluída: cards agrupados e lista, cadastro rápido, franquias, capas locais, detalhes, progresso com desfazer, busca/filtros/ordenação |
| E03 Experiência pessoal | concluída: Visão geral, Livros, ciclos, Histórico com filtros e grupos, estatísticas simples, desfazer revisado |
| E04 IA (enriquecimento, Radar) | — |
| E05 Inteligência de franquias | — |
| E06 Migração e refinamento | — |
