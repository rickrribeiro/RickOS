# Registro da implantação real

Procedimento: `docs/PLANO-IMPLANTACAO-2026-11-29.md`. Cada checkpoint só avança com autorização explícita. Aqui só entram hashes, contagens e resultados, sem conteúdo dos dados.

## Checkpoint 1: preparação (2026-11-29, ~20h30)

**Escritores encerrados com SIGTERM/SIGINT:**
- o `dev:web` real (npm → concurrently → `tsx watch server/main.ts` em :4318 + Vite :5317);
- o Electron aberto a partir do repositório.

Conferência:
- nada escuta em :4318;
- nenhum servidor, app ou Electron do rickOS aponta para o diretório de dados padrão;
- a instância isolada (:4399/:5399, outro `RICKOS_DATA_DIR`) continua de pé, para a aprovação do mapa.

**Backup consistente:**
- `<dados>/implantacao-20261129/backup-pre-implantacao.db` (0600 em pasta 0700, com `.sha256`);
- sha256 `104741cba26ed43cde4e7661c87f4ced7120114a17d3a2b6c52bc3b3b1dbe0c0`, idêntico ao real antes e depois da cópia;
- `integrity_check` ok.

**Restauração verificada em ambiente isolado:**
- a cópia do backup foi aberta pelo código do app num diretório de dados temporário;
- versão 48, 111 tabelas, `integrity_check` ok;
- as contagens das 111 tabelas são iguais às do backup.

**Simulação sobre o banco real, sem gravação:**

| | Aprovado | Real agora |
|---|---|---|
| sha estrutural | `d87af5c0…0f0a7dac6` | `d87af5c0…0f0a7dac6` |
| sha com conteúdo | `f3b86c96…205312dd` (mesma cópia) | `f3b86c96…205312dd` |
| violações / registros | 90 / 91 | 90 / 91 |
| excluir / anular / bloqueios | 91 / 0 / 0 | 91 / 0 / 0 |
| violadores / cascata | 85 / 6 | 85 / 6 |
| check depois / fora do plano | 0 / 0 | 0 / 0 |

- Conjunto, ações, grupos e pais ausentes são idênticos.
- O arquivo real continua com o sha `104741cb…`.
- Recuperação: `<dados>/implantacao-20261129/simulacao-real/recuperacao-f3b86c96535a.json` (0600) e `.sha256`.

**Estado:** os escritores do banco real seguem **parados**, aguardando a autorização do Checkpoint 2. Se o app for reaberto antes disso, a aplicação refaz a simulação e só segue se o sha com conteúdo continuar `f3b86c96…`.
