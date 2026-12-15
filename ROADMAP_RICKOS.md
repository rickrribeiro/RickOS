# Roadmap — RickOS

> Padrão RickOS. `##` = área/épico · `###` = funcionalidade · `- [ ]` = tarefa.
> Marcadores: `[ ]` a fazer · `[~]` em andamento · `[x]` feito · `[-]` descartado.
> Opcional no fim do item: `@v1.2` (versão/ciclo) · `!alta` / `!media` / `!baixa` (prioridade).
> Numeração: `#N` logo após o marcador é um ID estável. Item novo = maior número + 1; nunca renumere nem reaproveite.

## Agora (entrega atual)

### Funcionalidade principal
- [ ] #1 Primeira tarefa @v1 !alta
- [ ] #2 Segunda tarefa @v1

## Próximo

- [ ] #3 Melhoria planejada @v2

### Plataforma — Fase 2: modernização (depois da Fase 1: durabilidade e Stable/Development)
- [x] #14 Atualizar o Electron para uma versão suportada (separado da troca de driver do banco) e revisar a segurança do Electron !alta
- [ ] #15 TLS no acesso remoto (celular fora da rede local) !alta
- [ ] #16 Varredura sanitizada de segredos no histórico público e revisão dos artefatos gerados versionados (`dist-electron/`) !alta
- [x] #17 Centralizar os helpers SQL (`getAll`/`getOne`/`run` e equivalentes espalhados por módulo)
- [x] #18 Decidir sql.js × SQLite nativo (`node:sqlite` / `better-sqlite3`) com base no benchmark (`npm run bench:persistencia`) e na análise semântica da Fase 1; WAL, backup online e gravação incremental

### Plataforma — Fase 3: fundação arquitetural e harness
- [x] #19 Recalcular métricas de acoplamento com todos os hubs; contratos públicos e manifestos estáticos por módulo; fronteiras verificáveis
- [x] #20 Propriedade de dados e migrações por módulo
- [x] #21 Contexto hierárquico para agentes; controle global de concorrência de testes, builds e typechecks; lazy loading

### Plataforma — Fase 4: pilotos
- [x] #22 Piloto Hábitos e Metas; depois Agentes, Skills e Jobs (se as dependências confirmarem), com testes de caracterização e commits de movimentação pura separados de mudanças de comportamento

### Plataforma — fases posteriores
- [~] #23 Modularização progressiva (uso, mudança, risco, acoplamento); Engineering Platform; controle de processos; central de decisões; compute opcional; Jarvis com consultas autorizadas; proteção contra prompt injection; otimização contínua @futuro

## Futuro / ideias

- [ ] #4 Ideia para depois

### Laboratório de qualidade de IA
- [ ] #5 Extrair o laboratório de qualidade de IA (`server/estudos/lab/`) para um repositório independente @futuro !baixa
  - Objetivo: versionar o laboratório à parte e avaliar torná-lo uma ferramenta reutilizável por outros projetos, não exclusiva do Learning Engine do rickOS.
  - Situação atual: a produção já não depende do laboratório (nenhum import nem leitura em runtime; fontes congeladas em `shared/prompts/estudos/v2/fontes/`).
  - [ ] #6 Dependências: o laboratório importa o gateway e os motores de IA (`server/ia/gateway`, `server/ia/motores`, `shared/prompts/motores`), `v2/ambiente`, `v2/contrato`, `v2/templateV1`, `estudos/repo`, `tutor`, `material`, `sql`, `database/queries` e os schemas de pedagogia; definir uma interface estável (pacote ou API) em vez de imports relativos.
  - [ ] #7 Integração com o gateway: a chamada `estudos.laboratorio` (catálogo, i18n nos 3 idiomas, MANIFESTO do guardrail) é a porta do laboratório; decidir se continua no catálogo do rickOS ou se o laboratório passa a ter um adaptador próprio de motores, sem contornar o guardrail.
  - [ ] #8 Compatibilidade de contratos: o laboratório lê os prompts e contratos de produção das fontes congeladas (SHA256SUMS e PROVENIENCIA.json); definir como consumir uma versão exata das fontes (hash ou tag) e detectar divergência.
  - [ ] #9 Isolamento dos testes: `lab.test.ts`, `lab-r3.test.ts` e o teste de paridade de `v2-contratos` (montagem de produção = montagem do laboratório) acompanham o laboratório; garantir que a suíte do produto continue completa sem ele e que a paridade tenha um equivalente.
  - [ ] #10 Configuração: script `estudos:lab`, tsconfig próprio (sem quebrar os typechecks do produto), saídas fora da árvore versionada (`docs/studies/benchmark/` ou `RICKOS_LAB_SAIDA`), banco temporário e redação de dados sensíveis preservados.
  - [ ] #11 Versionamento independente: histórico próprio, cópia privada verificável antes da extração, sem reescrever o histórico deste repositório (o código continua consultável até o commit da extração).
  - [ ] #12 Generalização: separar o que é específico do Learning Engine (cenários, rubricas pedagógicas, núcleo R3) do que é reutilizável (execução de variantes por motor, ambientes, avaliação cega, rubricas, indicadores, juiz, relatório, verificação de contratos, métricas de regressão).
  - [ ] #13 Documentação: manter no rickOS a descrição do laboratório como ferramenta de desenvolvimento e o histórico dos benchmarks (`docs/studies/HISTORICO-BENCHMARKS.md`); documentar instalação e uso no repositório novo.
