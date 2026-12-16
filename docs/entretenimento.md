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

* **Nenhuma IA automática.** A única chamada de IA é `ent:verificar` (Radar), disparada por clique com confirmação; nada em abertura de tela, cadastro, edição, progresso, boot ou agendador. Testes garantem que os canais de CRUD não chamam o gateway e que abrir o Radar não consulta nada.
* **Memória Pessoal: nenhuma integração** (decisão do usuário). O prompt do Radar recebe só id, título, tipo, franquia, onde parei e último lançamento conhecido: nada de anotações, links, histórico, imagens ou outros módulos.
* **Capas:** só upload manual (E02). Nenhum provedor de metadados ou capas (TMDB, AniList etc.): cancelados na E04 por decisão do usuário.
* **Importação**: planilha na etapa final.

## 4. Limitações e ressalvas

1. **Termos do Grounding with Google Search** (ressalva aceita pelo usuário em 2026-11-30): os termos do Gemini restringem guardar o resultado gerado com grounding (exceção: histórico de conversa, até 2 anos), proíbem extrair partes dele para outro fim/montar base e não preveem guardar links; também falam em uso profissional. O rickOS é pessoal e local; o Radar guarda **só fatos extraídos** (temporada, episódio, capítulo, data, situação) e as **referências das fontes** devolvidas pelo provedor, nunca o texto gerado nem páginas, e mostra as Search Suggestions junto do resultado.
2. **Testes reais (2026-11-30, 4 chamadas no total, 6 obras públicas, banco descartável):**
   * `gemini-3.1-flash-lite`: recusado (HTTP 429): a busca nos modelos 3.x não existe no plano gratuito da chave.
   * `gemini-2.5-flash-lite` + `radar-v1`: respondeu sem pesquisar e repetiu o "onde parei" como último lançamento; nada foi confirmado.
   * `gemini-2.5-flash-lite` + `radar-v3`: pesquisou (6 consultas, 8 s, ~US$ 0,0006 + pesquisa) mas o provedor não devolveu nenhuma fonte; `resultado` fora do contrato e erros factuais (temporadas lançadas marcadas como "anunciadas"). Tudo ficou inconclusivo, exceto uma sugestão relacionada, que levou à regra atual: **sem fonte devolvida pelo provedor, nada é confirmado**.
   * `gemini-2.5-flash` + `radar-v3`: 11 consultas, 3 fontes (reddit, inverse, gamesradar), 32 s, 2.888/4.747 tokens (2.878 de raciocínio), ~US$ 0,013 + até US$ 0,035 de pesquisa. Correto (conferido em busca independente): Dark, Dune: Part Two/Part Three, Severance (T2 e T3 anunciada), Frieren T2 e "The One Piece" (Netflix, fev/2027). Errado: One Piece anime (ep. 1180 com a data de uma semana depois; ep. 1181 com dia exato inventado para "2027"), One Piece mangá (desatualizado: 1198 em vez de 1199, pulou o 1200). Omitiu: Frieren T3 (out/2027), filme One Piece: God Valley, Duna: Prophecy. Sem spoilers. Fontes fracas e ligadas a blocos grandes da resposta.
   * Correções que vieram dos testes: fontes atribuídas pela obra cujo id está no trecho; "anunciado" com dia já passado é recusado; episódio sem temporada vira só numeração absoluta; prompt `radar-v3` (pesquisa obrigatória, progresso só pessoal, sem conhecimento interno, sem evidência = inconclusivo).
   * **Decisão final do usuário (2026-11-30):** manter o Radar como está, no plano gratuito, sem faturamento; limitações de precisão e disponibilidade aceitas. A tela mostra um aviso permanente ("As pesquisas realizadas pela IA podem conter informações incorretas, desatualizadas ou incompletas. Confira as fontes em caso de dúvida.") e um lembrete dispensável (setting `ent_radar_lembrete_dispensado`) com o modelo em uso e o atalho para Configurações → IA. Se o modelo perder a busca no plano gratuito (cota zero, grounding não suportado, faturamento exigido) ou for desativado, aparece uma mensagem clara (`ent.erro.radarSemBusca` / `ent.erro.radarModelo`), sem fallback e sem nova tentativa.
   * **Melhoria futura:** testar modelos Gemini mais recentes para melhorar a precisão e a disponibilidade das pesquisas (com nova autorização de consumo).
   * **Situação:** padrão `gemini-2.5-flash` (o único que pesquisou com fontes), mas a qualidade ainda exige conferir as novidades; a tabela de preços indica que o 2.5 Flash passa a ser atendido pelo 3.5 Flash-Lite a partir de 2026-12-01, cuja busca não existe no plano gratuito. Resultado confiável provavelmente depende de faturamento + modelo 3.x (decisão do usuário).
3. **Migração.** As tabelas do módulo entraram de uma vez na E01; a E04 não criou tabela nem coluna. O banco existente migra sozinho com cópia `pre-migracao-*.db` (ver `docs/banco-integridade-e-operacao.md`).

## 5. Ativação no banco existente

As tabelas `ent_*` são objetos novos do schema (sem `ALTER`, sem mudar `user_version`). Na primeira abertura de um banco existente, o app grava `pre-migracao-*.db` e cria as tabelas, sem precisar de autorização.

**Migração 49 (E02):** `ent_franchises.favorite` e `ent_franchises.cover` (`ALTER` dentro de `try/catch`; banco novo já nasce com as colunas). Aplicada na primeira abertura, com a mesma cópia.

## 6. API (`window.api.ent`)

`listar`, `obter`, `franquias`, `historico(filtro)`, `paginaHistorico(filtro)` (cursor), `estatisticas(filtro)`, `criar(input, reqId)`, `atualizar`, `excluir`, `progresso(id, progresso, { correcao }, reqId)`, `avancar(id, passo, reqId)`, `desfazer(token)`, `novoCiclo(id, reqId)`, `editarCiclo(cicloId, { iniciadoEm, terminadoEm })`, `criarFranquia(input, reqId)`, `atualizarFranquia`, `excluirFranquia`, `definirCapa(alvo, id, base64)`, `removerCapa(alvo, id)`, `registrarLancamento`, `excluirLancamento`; Radar: `radarEstado`, `radarPlano(escopo)`, `verificar(escopo, reqId)` (o único que chama IA), `novidades({ dispensadas })`, `marcarNovidade(id, status)`, `adicionarRelacionada(id, input, reqId)`. `progresso`/`avancar` devolvem `{ obra, desfazer }`. Evento `ent:updated { kind, obraId }`. Fora `verificar`, nenhum canal chama IA nem busca nada fora.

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

## 9. Radar de novidades (E04)

* **Fluxo:** botão "Verificar novidades" (aba Radar, detalhe da obra ou da franquia, reconsulta das inconclusivas) → confirmação com nº de obras, chamadas e modelo → `ent:verificar` → uma chamada ao Gemini com Google Search para todas as obras monitoradas (lotes só acima de 60, sem quebrar franquias) → validação no servidor → gravação em transação. A chamada segue em segundo plano (a UI acompanha por `ent:updated`); uma por vez (trava no servidor + `reqId`).
* **Elegíveis (no servidor):** anime, série, filme e mangá com monitoramento ligado, em qualquer status menos abandonado. Livros nunca.
* **Arquivos:** `server/ia/motores/gemini.ts` (motor/transporte: busca, uso de tokens, grounding, erros classificados, sem retry nem troca de modelo), `shared/prompts/entretenimento/radar.ts` (prompt `entretenimento.radar`, versão `VERSAO_RADAR`, contrato `RADAR_SCHEMA`), `server/entretenimento/radarContrato.ts` (entrada compacta, lotes, validação, fontes; puro), `server/entretenimento/radar.ts` (execução, persistência, leitura), `shared/entretenimentoRadar.ts` (tipos), `src/modules/entretenimento/components/Radar.tsx` e `store/radarStore.ts`.
* **Guardrail:** `server/ia/motores/gemini.ts` entrou em `TRANSPORTE` (server/ia/__tests__/guardrails.test.ts) como novo motor oficial, **com autorização explícita do usuário (2026-11-30)**, na mesma arquitetura dos motores Claude Code, Codex e ChatGPT; `server/entretenimento/radar.ts` está no MANIFESTO com `entretenimento.radar`. Nenhuma outra proteção foi alterada. O Notícias não foi tocado.
* **Modelo:** padrão `gemini-3.5-flash-lite` desde 2026-12-16 (o `gemini-2.5-flash`, escolhido pelos testes reais da seção 4, passou a responder 404 para chaves novas; a busca do 3.5 Flash-Lite exige faturamento); troca pela setting `ent_radar_modelo` (catálogo de IA). Nos 2.x o JSON é pedido pelo prompt; nos 3+ vai também o JSON Schema. Sem fallback para outro modelo.
* **Validação:** obra omitida, ambígua ou sem item válido = inconclusiva (nunca "sem novidades"); sem fonte devolvida pelo provedor (groundingChunks), nada é confirmado (consultas sem fonte não bastam); "anunciado" com dia exato já passado é recusado; tipo de lançamento coerente com a obra (episódio ≠ capítulo); episódio sem temporada = numeração absoluta; "lançado" com data futura = anúncio; datas com a precisão da fonte (`dataComPrecisao`); títulos sem marcação. Fontes só as do grounding, ligadas à obra pelo trecho que sustentam (`groundingSupports`); links escritos pelo modelo não contam.
* **Persistência (tabelas da E01, sem migração):** fatos confirmados em `ent_releases` (origem `ia`, dedup pela chave; anunciado → lançado nunca volta); novidades em `ent_news` só quando o fato é novo ou muda de forma relevante (anúncio → lançamento, data mais precisa ou remarcada); dispensada continua dispensada; relacionadas (filmes/especiais/spin-offs da franquia) como sugestão, cadastradas só com confirmação. `ent_works.radarCheckedAt/radarOutcome` = última tentativa; `ent_ai_queries` guarda status, desfechos, tokens (inclui raciocínio), pesquisas, custo de inferência e teto do custo de pesquisa (separados), fontes, Search Suggestions, versão do prompt e a mensagem do provedor em caso de erro. Falha nunca apaga o que já estava confirmado.
* **Cálculo local:** "já saiu e você ainda não viu" = `emDia === 'atrasado'` com o último fato confirmado e o progresso ATUAL (reavaliado na gravação, então progresso mudado durante a consulta vale). Consumir faz a pendência sumir sem nova chamada.
* **Consumo:** cada chamada grava `ai_usage` (fonte `entretenimento`); o histórico do Radar mostra tokens, pesquisas e custo estimado. O custo de pesquisa é um teto (não desconta a franquia gratuita; `webSearchQueries` não é a contagem de cobrança).
* **UI:** aba Radar (estado, "Já saiu e você ainda não viu", "Anunciado", "Da mesma franquia", fontes e Search Suggestions, dispensadas recuperáveis, histórico simples), seção Novidades na Visão geral, selo nos cards/lista da Biblioteca e "Lançamentos" no detalhe (último lançado, anunciado, verificado em; aviso se passou de 30 dias, sem consultar sozinho).

## 10. Importação (E06)

* **Formato (CSV ou TSV, separador detectado no cabeçalho):** `titulo` (obrigatória), `tipo` (anime, serie, filme, manga/manhwa, livro), `status` (quero, andamento, pausado, concluido, abandonado; vazio = quero), `franquia`, `temporada`, `episodio`, `episodio_absoluto`, `temporada_concluida` (sim/não), `capitulo` (rótulo preservado: "12.5", "Extra 3"), `pagina`, `total_paginas`, `percentual`, `unidade`, `link`, `titulos_alternativos` (separados por ";"), `ano`, `autor`, `nota`, `favorito`, `prioridade`, `interesse_continuacao`, `monitorar`, `notas`, `revisar` (motivo para revisão na prévia), `origem` e `linha` (rastreio da planilha original). Aceita alguns nomes alternativos (ex.: `nome`, `capítulo`).
* **Regras:** progresso só com o que a linha informa (vazio = desconhecido; nada inventado); "quero" nunca leva progresso; temporada concluída não conclui a obra; links e anotações preservados; livro nunca entra em franquia.
* **Prévia (`ent:importarPrevia`, só leitura):** cada linha fica `pronta`, `revisar` (a planilha pede revisão), `existente` (mesmo título ou título alternativo + mesmo tipo já no rickOS), `repetida` (duas vezes no arquivo) ou `erro`. Anime e mangá do mesmo nome são obras diferentes (o tipo faz parte da identidade). Ação padrão: importar as prontas e as para revisar; ignorar existentes, repetidas e com erro. Na prévia dá para corrigir título, tipo, status e franquia e escolher importar, ignorar ou **atualizar** (só para existentes: completa franquia, link, anotações, títulos alternativos e progresso quando estão vazios; nunca sobrescreve).
* **Gravação (`ent:importar`, após confirmação):** `backupDbFile('pre-importacao-entretenimento')` antes; tudo numa única transação (erro em qualquer linha = nada aplicado); franquias criadas só quando citadas e inexistentes; eventos com `NOTA_IMPORTACAO`, então nada importado conta como consumo, estatística ou histórico de consumo, e ciclos importados ficam com "data não informada". A próxima atualização real conta normalmente. Reimportar o mesmo arquivo não duplica (tudo aparece como "já existe"). Sem IA, sem rede, sem migração.
* **Planilha pessoal (Google Sheets colado como texto):** convertida uma vez para o CSV acima, fora do git (dados pessoais). Mapeamento: seção "vendo" → `andamento`, "terminei" → `concluido`, "a ver" → `quero`; coluna "ultimo": "ep N" → episódio, "terminei temporada N" → temporada N concluída, "ultimo N" (mangá) → capítulo, link de leitor → link e capítulo do endereço, texto livre → anotações; coluna "vai continuar?" (previsão sobre a obra, não perda de interesse) → só anotação; o monitoramento continua ligado (padrão), então continuações e spin-offs seguem no Radar. O tipo não existe na planilha: foi definido na análise e marcado para revisão quando não é evidente. Especiais de TV/OVA viram `filme` (o módulo não tem tipo "especial"). Cabeçalhos, lembretes e duplicatas internas não viram obra e ficam listados com o motivo.

* **Usabilidade (E06D):** cards sem capa compactos; concluída sem progresso mostra o status; em andamento cadastrada/importada sem progresso mostra "Progresso não informado" e não oferece "+1" (marcaria o 1º episódio/capítulo): abre-se a obra para informar onde parou. O botão Importar fica na barra da Biblioteca (desktop) e no estado vazio.
* **Limitações:** tipos da planilha pessoal foram inferidos na análise (revisáveis na prévia); especiais de TV/OVA entram como filme; uma linha que diz ter terminado o anime e que vai seguir no mangá vira duas obras (anime concluído e mangá na fila), sem capítulo inventado.

* **Importação realizada (2026-12-01):** pela mesma rota da interface (`ent:importar`), após aprovação do usuário. Antes: cópia manual `pre-importacao-entretenimento-manual-20261201-003042.db` e exclusão da obra de teste (One Piece) a pedido; na gravação, backup automático `pre-importacao-entretenimento-20261201-003108.db` (ambos na pasta de dados). Resultado: 79 obras e 3 franquias criadas (One Piece, Hunter x Hunter, Made in Abyss), estatísticas e histórico de consumo zerados (109 eventos, todos com a nota de importação). A franquia de teste vazia foi excluída depois. Os tipos marcados para revisão ficaram como interpretados; o usuário confere no uso (tipo não muda depois de criado: corrigir = excluir e cadastrar de novo). Arquivos pessoais (planilha e CSV) ficam fora do git.
* **Módulo concluído.** Pendências futuras: validar no Electron (`npm run dev` em ambiente isolado + `npm run build` para o TimeTracker.app) e testar modelos Gemini mais recentes para o Radar (lembrete na própria tela).

## 11. Testes

* `server/entretenimento/__tests__/`: domínio, repositório, E02 (desfazer, idempotência, capas, franquias), biblioteca (agrupamento/filtros/ordem) e E03 (`e03-visao`, `e03-livros`, `e03-ciclos`, `e03-historico`, `e03-estatisticas`), E04 (`e04a-registro`, `e04-radar`: contrato, transporte e persistência com o Gemini simulado; nenhum teste chama a IA de verdade), E06 (`e06-importacao`: CSV, prévia, transação, reimportação e estatísticas sem consumo); `fixtures.ts` tem a obra/franquia de exemplo dos testes puros.
* Interface: Playwright contra um servidor descartável (`RICKOS_DATA_DIR` temporário, portas próprias), desktop e 390px. E02: +1/desfazer, cliques repetidos, capítulo especial, filtros parciais, busca por título japonês, cadastro com franquia nova, upload de capa, correção, exclusão de franquia, preferência de visualização. E03: seções da Visão geral e prazo, Retomar/Pausar/Começar, números que abrem filtros, livros nas três unidades (sem total, inline, desfazer, concluir), ciclos (reassistir, consultar e editar datas), histórico (grupos, modos, filtros, fusos de São Paulo e Tóquio), dois dispositivos ao mesmo tempo (SSE e desfazer recusado), três idiomas sem chave crua, skins/temas e estados vazios. Sempre sem canais de IA e sem requisições externas. Os scripts não são versionados (dados de teste).

## 12. Estado das fases

| Fase | Estado |
|---|---|
| E01 Fundação | concluída: domínio puro, tabelas, repositório, canais `ent:*`, `window.api.ent`, 45 testes |
| E02 Biblioteca | concluída: cards agrupados e lista, cadastro rápido, franquias, capas locais, detalhes, progresso com desfazer, busca/filtros/ordenação |
| E03 Experiência pessoal | concluída: Visão geral, Livros, ciclos, Histórico com filtros e grupos, estatísticas simples, desfazer revisado |
| E04 Radar de novidades | concluída (escopo simplificado, limitações do plano gratuito aceitas): correções da E03, motor Gemini com busca, consulta em lote validada, Radar, Visão geral e Biblioteca. Metadados, capas automáticas, enriquecimento e recomendações cancelados |
| E05 | cancelada |
| E06 Importação e encerramento | concluída: importação CSV com prévia/transação/backup, planilha pessoal convertida (79 obras, aguardando aprovação para o banco real), ajustes de usabilidade (cards sem capa compactos, "Progresso não informado", sem "+1" sem ponto de partida). Módulo encerrado; novas melhorias só depois do uso no dia a dia |
