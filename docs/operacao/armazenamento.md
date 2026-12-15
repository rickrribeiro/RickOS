# Armazenamento: o que cresce (Fase 7D)

Inventário feito pela leitura do código e em ambiente sintético. Nada foi medido no banco nem na pasta de dados
reais. A regra é limpar só onde o crescimento está provado e só dentro de pastas temporárias ou de cache do próprio
app: o padrão é relatar, e apagar exige uma configuração local, desligada por padrão.

## Arquivos em `<dataDir>`

| Local | Cresce? | Limite atual |
|---|---|---|
| `snapshots/` | não | rotação diária, `SNAP_KEEP = 3` (`server/database/db.ts`) |
| `pre-migracao-*.db`, `pre-substituicao-*.db` | 1 cópia por migração/substituição | **sem limite, de propósito**: são o caminho de volta (`docs/banco-integridade-e-operacao.md`); apagar é decisão do usuário |
| `substituicao/<área>` | não | a área de cada operação é removida ao fim (`server/database/substituicao.ts`) |
| `logs/passagens-chrome/` | não | mantém os 40 mais recentes (`server/flights/assisted.ts`) |
| `logs/erros/` | **sim**, com os erros em runtime | **Fase 7.1**: rotação em 5 MB/24 h, retenção de 14 dias e no máximo 50 MB, mesmo sem análise (`docs/operacao/erros-em-runtime.md`) |
| `estudos/preview-<id>` | **sim**: um clone inteiro por tentativa de vínculo Git não confirmada | **Fase 7D**: job `estudos.previasAbandonadas` relata as paradas há mais de 24 h; apaga só com `estudos.limparPreviasAbandonadas = 1` confirmado neste computador (`server/estudos/previas.ts`, teste com canários) |
| `estudos/repo-antigo-*` | 1 por troca de vínculo | sem limite, de propósito: pode ter trabalho não enviado |
| `estudos/divergencias/` | 1 por conflito de sincronização | sem limite, de propósito: é a cópia do usuário que divergiu |
| `estudos/anexos/`, `entretenimento/capas/` | com o uso | dados do usuário |
| worktrees do Prompt Runner | 1 por conversa com worktree | removidos ao descartar ou concluir a conversa (`server/aiconv/git.ts`) |
| backup (restic) | com o uso | retenção do restic, configurável (`docs/operacao/backup.md`) |

## Temporários em `os.tmpdir()`

OCR do Inbox (`rickos-ocr/`, arquivo apagado no `finally`), staging do backup, motores Codex e verificações do
laboratório usam `mkdtemp` e removem a própria pasta. Não há crescimento provado.

## Tabelas

As tabelas que só recebem `INSERT` guardam, quase todas, histórico do usuário: revisões, tentativas, eventos de
projeto, saldos. Por isso não são candidatas a limpeza automática. As de máquina já têm poda:

| Tabela | Poda |
|---|---|
| `notifications` | só as mais recentes ficam |
| `memory_usage`, `dec_eventos` | por idade |
| `flight_cache` | por `expiresAt` |
| `travel_stay_search_history` | só as mais recentes ficam |

Sem poda e geradas pela máquina: `flight_runs`, `flight_provider_usage`, `flight_alert_events` e `ai_usage`. Crescem
uma linha por execução de monitor ou por chamada de IA, ou seja, milhares de linhas por ano. Na medição da Fase 7C, as
consultas ficaram abaixo de 5 ms com 10 mil linhas e entre 4 e 12 ms com 100 mil (`scripts/bench/consultas.ts`).
Não há ganho visível que justifique podá-las agora. `ai_usage` é também o histórico de custo.

Sem `VACUUM` periódico: não há evidência de fragmentação que justifique um.
