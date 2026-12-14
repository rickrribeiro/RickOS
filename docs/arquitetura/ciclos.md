# Ciclos entre módulos: causas e soluções (Fase 5, Onda 2)

Desde a Onda 2 não há ciclo entre módulos (regra 3 do [README](README.md)); o ratchet impede que volte. Cada
ciclo foi cortado pela **direção de dependência**, não por exceção na regra. Os casos servem de molde.

| Ciclo | Causa | Direção escolhida | Solução |
|---|---|---|---|
| estudos ↔ projetos, home, viagens, ai (via Markdown) | o renderizador de Markdown morava em Estudos e outros módulos o importavam | Markdown é UI de plataforma; Estudos estende | `src/components/markdown.tsx` com ponto de extensão; os blocos ricos ficam em `src/modules/estudos/markdown.tsx` (`f1992fa`) |
| financas/links → banco, ia, servidor | `db.ts` importava regras de Links (migrações 50–52) e de Finanças (31, 32, 41) | a plataforma de banco não conhece domínio | os passos dessas migrações antigas chegam pelo manifesto do módulo (`passosDeMigracaoLegada`); `db.ts` executa pelo número (`919b288`, `e7d8754`) |
| banco ↔ servidor (dentro da plataforma) | `services/secrets.ts` (cifra, usada pelo banco) também lia `settings` | base (ambiente, config, permissões, cifra) ← banco ← serviços (configurações, notificações, backup) | `legacySecrets` foi para `server/configuracoes.ts`; o mapa separa `plataforma:base` de `plataforma:servidor` (`e7d8754`) |
| configuracoes ↔ mensagens (e o resto do ciclo grande) | Mensagens e Notícias importavam `settings/tabs.ts` só para abrir Configurações numa aba | Configurações é integrador: importa os módulos, não o contrário | `openSettings` é navegação de plataforma: `src/store/settingsTabs.ts` (`7be28f1`) |
| tarefas → projetos | TODO/Inbox liam o store de Projetos e o helper de IA dele | projetos → tarefas (agrega e fecha as tarefas da próxima ação) | lista de projetos pelo contrato (`window.api.projects`) num hook de plataforma; helper de IA em `src/api/ia.ts` (`7f916e6`, `d8ce745`) |
| projetos ↔ promptRunner ↔ timetracker | Time Tracker e Prompt Runner liam o store de Projetos; o timer chamava o pedido de "salvar contexto" de Projetos | projetos → timetracker e → promptRunner | hook de plataforma `src/modules/_shared/projetos.ts`; o timer avisa fim/troca de sessão (`aoTrocarSessao`, `src/modules/timetracker/publico.ts`) e Projetos assina (`b7130d0` + `bac05db`) |
| memoria ↔ noticias | Notícias consome a Memória (`newsDigestContext`) e `memory:produceNews` importava a evidência de Notícias | noticias → memoria | a composição do servidor liga a fonte de evidência (`ligarEvidenciaDasNoticias` em `server/rpc.ts`); sem fonte, erro alto (`5bfa7aa`) |

Padrões que resolveram:

1. **Ler um domínio só para escolher/mostrar algo** (lista de projetos): pelo contrato (`window.api.<ns>`), sem
   importar código do módulo.
2. **Infraestrutura usada por domínios** (Markdown, helper de IA, navegação para Configurações): vai para a
   plataforma; o domínio estende por um ponto de extensão quando precisa de algo próprio.
3. **Plataforma que precisa de código de domínio** (passos de migração): o domínio entrega pelo manifesto.
4. **Domínio A precisa reagir a um evento de B, e B já depende de A**: B publica (registro de ouvintes na API
   pública dele) e A assina; ou a composição do servidor liga a função (porta), quando o import direto fecharia um ciclo.

## Ciclos entre arquivos (Fase 5, Onda 6)

| Ciclo | Causa | Solução |
|---|---|---|
| `database/queries.ts` ↔ `i18n` | import de `tt` que sobrou depois que os domínios saíram do hub | import removido (o hub ficou só com plataforma) |
| `chats/components/AiPanel.tsx` ↔ `ChatView.tsx` | `ConfirmSend` morava em `ChatView`, mas só o painel de IA e o lote o usam | `ConfirmSend.tsx` próprio |
| `estudos/v2/FormacaoV2.tsx` ↔ `CurriculoV2.tsx` / `UnidadeV2.tsx` | a tela-mãe exportava `rodando`/`StatusRun` para as filhas | `v2/StatusRun.tsx` (a mãe importa as filhas; as filhas, só o componente) |

5. **Componente compartilhado por irmãos que mora dentro do pai**: arquivo próprio; o pai importa os filhos, nunca
   o contrário.
