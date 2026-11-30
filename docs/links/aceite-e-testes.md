# Links V2: critérios de aceite e plano de testes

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

### URL e segurança (L1)
| Id | Critério |
|---|---|
| CA-URL-1 | `url` salva é idêntica à fornecida (após `trim`) em 100% dos casos de teste |
| CA-URL-2 | `urlKey` iguala http/https, caixa do host, porta padrão, `/` raiz e utm/fbclid/gclid; **não** iguala query diferente, path diferente nem `#/rota` diferente |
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
| CA-MIG-5 | `pre-migracao-*.db` criado; código antigo (checkout anterior) abre o banco migrado e lista os links |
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
| CA-BUSCA-4 | Paginação estável (mesma ordem entre páginas) |
| CA-LOTE-1 | Lote é uma transação: falha no meio não deixa estado parcial |
| CA-LOTE-2 | Prévia do lote mostra contagem e mudança antes de confirmar |
| CA-LOTE-3 | Seleção temporária nunca altera `checked` |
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
| CA-IA-6 | Claude Code chamado com `--no-session-persistence` e sem ferramentas; nada em `prompt_executions` |
| CA-IA-7 | (L7) texto-sentinela da página não aparece no banco, nos backups, em `prompt_executions` nem em mensagens de erro |
| CA-IA-8 | Proposta informa a base (`url_titulo`, `metadados`, `conteudo_temporario`) |
| CA-IA-9 | Com IA desabilitada/indisponível, todas as funções essenciais funcionam |

### Importação e triagem (L3), recorrência e radar (L4), coleções e sessões (L5), Safari (L6)
Detalhados ao iniciar cada fase; já fixados:

| Id | Critério |
|---|---|
| CA-IMP-1 | Prévia classifica válido / inválido / duplicado no lote / já existe / parecido / grupo / erro de parsing |
| CA-IMP-2 | Reimportar o mesmo arquivo não cria nada novo |
| CA-IMP-3 | Importação é uma transação e um `saveDb()`; falha = nada gravado |
| CA-REC-1 | Diário parado há 7 dias → exatamente 1 pendência |
| CA-REC-2 | Mensal dia 31 → 30/abr, 28/fev (29 em bissexto) |
| CA-REC-3 | "Hoje" é o do cliente; servidor em outro fuso não muda o resultado |
| CA-RAD-1 | Biblioteca e arquivados nunca aparecem no radar |
| CA-RAD-2 | Adiar/dispensar não altera finalidade nem estado |
| CA-SES-1 | Restaurar mostra contagem e permite subconjunto; nenhuma aba abre sem clique |
| CA-SAF-1 | Nenhuma aba é fechada sem `ok` do servidor para ela |
| CA-SAF-2 | Aba que mudou de URL depois da captura não é fechada |
| CA-SAF-3 | Abas privadas não são capturadas sem escolha explícita |
| CA-SAF-4 | Chave de captura só vale na rota de captura; revogar bloqueia na hora |
