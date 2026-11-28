# Pendências registradas à parte (2026-11-29)

Nenhuma delas bloqueia o planejamento por fases na instância isolada.

## 1. Entrevista pedagógica

- Estado: **não implementada**. A proposta (`docs/studies/PROPOSTA-ENTREVISTA-PEDAGOGICA.md`) aguarda revisão e o prompt externo.
- O que existe hoje:
  - a preferência de granularidade (`perfil.restricoes.preferencias`) com seletor no Novo estudo e no Editar;
  - o mapeamento determinístico `granularidadeSugerida`, pronto para quando a entrevista existir.
- O planejamento por fases usa o perfil como está: as mesmas variáveis do Architect.

## 2. Amostra 7 (verbosity high)

- Execução: Lesson Author V1.1-json, mesma fixture e mesmo prompt efetivo das Amostras 5–6 (sha `f7e413d2…`).
  - Responses API direta via Sign in with ChatGPT, gpt-6.2-sol, reasoning high, **text.verbosity high**.
- Resultado registrado:
  - 94,8 s; válida (0 erros, 0 avisos); 17.803 caracteres;
  - 1 Mermaid, 3 blocos de código com linguagem, 1 callout, 2 tabelas, 16 títulos;
  - importada e capturada na instância isolada.
- Arquivos: `docs/studies/benchmark/masterclass-vnext/chatgpt-2026-11-28-19-05/` e `para-chatgpt/2026-11-29-seguranca-p0-anexo-amostra-7.md`.
- Pendente: avaliação externa e a decisão sobre verbosity. Uma amostra por condição não prova superioridade.
- A configuração de autoria do produto continua a padrão (Codex, astra, medium), e a investigação de SIWC e verbosity não foi tocada.

## 3. Correção de segurança na instância real

- O commit `449aeec` traz:
  - autenticação obrigatória também no modo local;
  - CORS em allowlist;
  - Host contra DNS rebinding;
  - CSRF.
- A instância real em :4318 roda `npm run dev:web` (tsx watch) sobre a árvore local. Por isso já executa o código atual, inclusive essa correção, e recarrega a cada mudança em `server/`.
- O planejamento por fases fica **desligado** nela: sem `RICKOS_PLANEJAMENTO_HIERARQUICO`, nenhuma tabela é criada e a interface não mostra a opção.
- O build do desktop (`dist-electron`) não foi refeito por mim. Para o TimeTracker.app empacotado receber a correção, é preciso `npm run build` num commit separado (`build: atualiza dist-electron`).

## 4. Migração real (pendente de autorização específica)

- O SQL integral, as garantias e os testes estão em `PROPOSTA-PLANEJAMENTO-HIERARQUICO.md` §12.2. Até agora a migração foi aplicada só em bancos descartáveis e na instância isolada, com a cópia `pre-migracao-v48-v48-*.db`.
- Para aplicar no banco real, depois da revisão, reiniciar a instância real com:
  - `RICKOS_PLANEJAMENTO_HIERARQUICO=1`;
  - `RICKOS_AUTORIZAR_MIGRACAO="<caminho real do timetracker.db>:48->48"`.

  O app faz a cópia pré-migração sozinho. Sem a autorização exata, a abertura falha antes de gravar.
- **Achado anterior a esta mudança, para decidir à parte:** o `PRAGMA foreign_keys` volta a 0 depois de qualquer `saveDb()` (o `db.export()` do sql.js reabre a conexão).
  - No banco vivo, nenhuma FK nem `ON DELETE CASCADE` do app é aplicada.
  - As tabelas do plano têm gatilhos próprios de integridade.
  - Religar o pragma globalmente muda o comportamento de todos os módulos e não foi feito.
