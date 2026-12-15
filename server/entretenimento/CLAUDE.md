# Entretenimento — contexto do módulo (para agentes)

Módulo de referência da Fase 3 (`docs/arquitetura/modulo-de-referencia.md`). Regras do produto em
`docs/entretenimento.md`. O guia geral (`CLAUDE.md` na raiz) continua valendo inteiro; aqui está só o que é do módulo.

## O que é do módulo

- Código: `server/entretenimento/`, `src/modules/entretenimento/`, `shared/entretenimento*.ts`,
  `shared/prompts/entretenimento/`; traduções `src/i18n/locales/*/entretenimento.ts` e
  `server/i18n/locales/*/entretenimento.ts`.
- Tabelas `ent_*` (dono em `scripts/arquitetura/propriedade.ts`). Outro módulo não lê nem grava nelas.
- Manifestos: `server/entretenimento/manifesto.ts` (contrato, RPC, rota das capas, migrações) e
  `src/modules/entretenimento/manifesto.ts` (página, item da sidebar, `window.api.ent`).

## Mudanças comuns sem tocar em arquivo central

1. **Canal novo:** declare em `shared/entretenimentoContrato.ts` (tipo, argumentos validados, retorno, metadados
   de agente) e implemente em `server/entretenimento/rpc.ts`. O cliente `window.api.ent` e os tipos saem do contrato.
   Consulta com argumento obrigatório: dê um exemplo em `__tests__/contrato.test.ts` (consultas não gravam).
2. **Página nova:** componente em `src/modules/entretenimento/pages/`, entrada em `paginas` e `navegacao` do
   manifesto do front, rótulo em `locales/*/entretenimento.ts` (pt-BR, en, es).
3. **Mudança de schema:** item novo em `migracoes` do manifesto do servidor, id estável `NNNN-descricao`, nunca
   editado depois de aplicado. A primeira migração fecha a reversão de motor para o 341ee46
   (`docs/operacao/migracoes-por-modulo.md`); não altere `server/database/schema.ts` nem `MIGRATIONS`.

Prova: `npm run arquitetura:demonstracao` aplica as três numa cópia temporária e falha se algo sair do módulo.

## Exceções (tocam arquivo central de propósito)

- Chamada de IA nova ou alterada: `shared/prompts/catalogo.ts` + `MANIFESTO` do guardrail (regra absoluta da raiz).
- Ícone novo: `src/icons/packs/default.ts`. Arquivo de tradução novo: índice de `locales/<idioma>/`.
- Depender de outro módulo: só pela API pública dele (`apiPublica` do manifesto / `window.api.<ns>`), nunca pelos
  hubs `queries.ts`, `rpc.ts`, `createApi.ts`, `types/index.ts`.

## Validar

- `npm run verificar` (typechecks, arquitetura e os testes ligados aos arquivos mudados).
- Testes do módulo: `npx tsx --test --import ./server/__tests__/isolamento.ts server/entretenimento/__tests__/*.test.ts`.
- Só dados sintéticos; o Radar (Gemini) nunca roda sozinho nem em teste com rede.
