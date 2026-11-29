# Plano seguro de implantação (integridade referencial, planejamento por fases, Electron)

Situação em 2026-11-29: nada foi aplicado ao banco real. A instância real (:4318, `npm run dev:web`) roda o código atual **sem** as flags. O comportamento dela é idêntico ao anterior: FKs só até o primeiro save e planejamento desligado. Na instância isolada (:4399/:5399), as duas flags estão ligadas.

| Flag | O que liga | Real hoje |
|---|---|---|
| `RICKOS_INTEGRIDADE_REFERENCIAL=1` | `PRAGMA foreign_keys` reaplicado depois de cada export e `saveDb` recusando transação aberta | desligada |
| `RICKOS_PLANEJAMENTO_HIERARQUICO=1` | tabelas e interface do planejamento por fases; **exige** a flag acima | desligada |
| `RICKOS_AUTORIZAR_MIGRACAO="<arquivo real>:48->48"` | autoriza a criação das tabelas do planejamento num banco existente; o app faz `pre-migracao-v48-v48-*.db` antes de gravar | — |

## Ordem proposta (cada passo com a sua aprovação explícita)

1. **Tratamento dos órfãos** (`docs/INTEGRIDADE-REFERENCIAL.md` §5):
   - você escolhe a opção por grupo;
   - eu preparo o script, que roda numa **cópia** do banco real com `foreign_key_check = 0` conferido;
   - você revisa o resultado;
   - só então aplico no real, depois de `backupDbFile('pre-orfaos')`, com o app parado.
2. **Integridade no real:** reiniciar o `dev:web` real com `RICKOS_INTEGRIDADE_REFERENCIAL=1` e usar normalmente por um período de observação. Se algum fluxo falhar com `FOREIGN KEY`, a mensagem indica a tabela, e o rollback é tirar a flag.
3. **Migração do planejamento no real:** reiniciar com as duas flags e a autorização exata. O app faz a cópia pré-migração sozinho. São 8 objetos novos e nenhum `ALTER`.
4. **Formação real de Terraform:** hoje está na instância isolada, com uma cópia durável do banco em `docs/studies/benchmark/planejamento-terraform/instancia-isolada/`, fora do git. Depois da aprovação final, há dois caminhos:
   - **(a)** exportar o tópico pelo Estudo guiado e importar no real;
   - **(b)** refazer o plano no real reaproveitando a mesma entrada.

   Decisão sua quando chegarmos lá.
5. **Electron empacotado:**
   - O commit `186a190` atualiza `dist-electron`, que até então era anterior à correção de segurança `449aeec`; agora a inclui.
   - O TimeTracker.app passa a usá-la depois de reiniciado.
   - Quando já existe um servidor em :4318 (o `dev:web`), o app reaproveita esse servidor, que já roda o código atual.

## Rollback

- **Integridade:** remover a flag (volta ao comportamento antigo). Para dados: restaurar `pre-orfaos-*.db`.
- **Planejamento:** remover a flag do planejamento (tabelas ficam, sem uso) ou restaurar `pre-migracao-v48-v48-*.db`.
- **Electron:** `git revert 186a190` e novo build.
