# rickOS Compute (Fase 6C)

O objetivo é usar uma máquina auxiliar, disponível só às vezes, para testes, builds e agentes, sem que o Mac passe a
depender dela. Esta execução da fase foi **condicionada a medição**. Ela entregou:

- o fechamento de segurança (6C.0);
- o inventário e o diagnóstico de recursos (6C.1);
- a avaliação documental do Pueue (6C.3);
- o script de medição de máquina (`scripts/compute/medir-maquina.mjs`).

O Compute local e remoto (6C.2, 6C.4–6C.11) **não foi implementado**: depende dos números do script.

## Inventário (6C.1)

| Mecanismo | Onde | Admissão / limite | Observação |
|---|---|---|---|
| Tarefas pesadas | `scripts/pesado.ts`, `scripts/tarefas/vagas.ts` | vagas por arquivo de trava, `RICKOS_TAREFAS_LIMITE` (padrão 2); exclusiva ocupa todas | só coordena quem passa por ele (scripts do `package.json`); não vê processos que um agente abre por conta própria. Agora informa espera e execução separadas |
| Verification Harness | `scripts/verificar.ts`, `verificar-snapshot.ts`, `verificar-intervalo.ts` | camada rápida + relacionados numa vaga | o snapshot valida a árvore exata do commit |
| Integração serial | `scripts/integrar-tarefa.ts` | integra em memória sobre o HEAD e só aplica (fast-forward, `--aplicar`) se o alvo não mudou (saída 3) | resultado de agente volta por aqui; a validação **roda os testes do resultado** no Mac (ver item E) |
| Prompt Runner | `server/aiconv/runner.ts` | fila **por conversa**; sem teto global | cada conversa pode ter um `claude` vivo; worktree por conversa |
| Delegações | `server/services/delegation.ts` | sem teto global; tempo máximo (padrão 120 min) | worktree própria; agente `agentic` |
| Execuções de IA (`ai:start`, gateway) | `server/rpc.ts`, `server/ia/gateway.ts` | sem teto | chamadas curtas, mas um agente com ferramentas pode rodar comandos |
| Busca no Chrome | `server/flights/assisted.ts` | 1 por vez | — |
| Subprocessos | `server/processos.ts` | timeout obrigatório; grupo de processos; ambiente mínimo | sobreviventes do grupo morrem quando o líder sai (6C.0). Quem faz `setsid` escapa |
| Central de Decisões | `server/decisoes/` | observa, não admite | ponto natural para associar host/tarefa depois |
| Worktrees nativas dos agentes | (Claude Code / Codex) | fora do rickOS | invisíveis ao `pesado.ts` |

**Concorrência aninhada (confirmada por leitura de código).** Uma sessão de agente pode abrir:

- um `npm test` (o runner usa `núcleos − 1` workers, cada um um processo `tsx`);
- arquivos de teste que sobem servidores e processos filhos;
- um build;
- subagentes que repetem tudo isso.

Nada disso passa pela admissão do rickOS, exceto o que chama os scripts do `package.json`. O número de sessões não
mede a carga, e quem limita de fato são as vagas do `pesado.ts`.

**Medições sintéticas (Mac de 18 núcleos, 2026-12-14).** São medidas de infraestrutura, não de produtividade dos
agentes.

| Cenário | Parede | CPU (usuário + sistema) |
|---|---|---|
| Suíte completa, nativo (antes das correções da 6C.1) | 36 s | 238 s |
| Suíte completa, sql.js (antes das correções da 6C.1) | 41 s | 209 s |
| Cache do tsx frio | 36 s | +30% |
| Dois motores ao mesmo tempo | 72 s cada | — |
| CPU saturada por 18 processos | 35 s | — |
| Camada rápida (`verificar`) | ~25 s | — |
| Camada lenta | ~15 s | — |

Na camada rápida, o limite é o **fsync do disco** e não a CPU: com 6 processos fazendo fsync em paralelo, um arquivo
de migrações passa de 4 s para 30 s. No macOS, o `fs.fsync` do Node usa `F_FULLFSYNC`.

## Pueue (6C.3): avaliação documental, sem adaptador

Fontes: o README, os releases, o wiki e o CHANGELOG oficiais. A versão mais recente é a **v4.0.5 (2026-11-18)**.
Ele não está instalado no Mac e não foi instalado.

| Critério | Pueue | `pesado.ts` |
|---|---|---|
| Admissão e concorrência | grupos com limite paralelo; padrão 1 por grupo; 0 = ilimitado | vagas numeradas, comum × exclusiva |
| Processo | daemon `pueued` **obrigatório** | nenhum daemon; trava em arquivo |
| Cancelamento | `kill` atinge o grupo de processos da tarefa | sinal repassado; vaga liberada |
| Logs | em disco, `pueue log/follow`. A doc diverge sobre stdout e stderr separados | herda o terminal; agora com a linha de espera e execução |
| Persistência | a fila sobrevive a crash. Tarefas em execução após reinício: não documentado. O upgrade 4.0 apagou o estado | sem fila persistente; vaga órfã é retomada |
| Código de saída | `status --json`, `wait`; o campo de código por tarefa não está documentado nas páginas lidas | código do comando |
| Isolamento | **string de shell** (`sh -c`); **ambiente do cliente copiado no `add`**; TCP opcional com TLS e segredo | argv estruturado; ambiente do chamador |

**Decisão: não adotar agora e manter o `pesado.ts`.** No Mac, o Pueue duplicaria a fila existente e traria um
daemon e duas propriedades que a 6B.0 removeu: execução via shell e ambiente herdado com credenciais. Ele só
agregaria valor como **fila local do worker** (persistência entre desconexões do SSH). Mesmo nesse caso, teria de
rodar com ambiente mínimo e `--escape`, e só se a medição mostrar que vale executar no worker. A reavaliação fica
para depois dos números.

## Script de medição (item C)

Use `scripts/compute/medir-maquina.mjs`: um arquivo único, sem dependências e sem precisar do rickOS rodando.

```bash
# mesmo commit PUBLICADO nas duas máquinas (sha completo, nunca "main")
node scripts/compute/medir-maquina.mjs --commit <sha> --origem . --relatorio ~/rickos-medicao   # Mac, linha de base
node medir-maquina.mjs --commit <sha> --relatorio ~/rickos-medicao                              # Linux/WSL2, do repositório público
node scripts/compute/medir-maquina.mjs --commit <sha> --sem-suite --sem-aquecido --transferir-para <Host do ~/.ssh/config>
```

O script separa e mede cada etapa:

- clone;
- `npm ci` frio e aquecido;
- os dois typechecks;
- `build:web`;
- as três etapas acima em sequência e em paralelo;
- a suíte por motor (com `--suites-concorrentes`, também os dois motores juntos);
- a transferência de um `git bundle` (completo e só do último commit).

Para cada etapa, registra parede, CPU, maior processo, menor memória disponível (no Linux, `MemAvailable`; no macOS,
"indisponível") e maior carga. Os typechecks rodam sem o cache incremental, mais uma medida com ele. Lista também os testes
pulados e os que falharam.

Isolamento: o `HOME`, o cache do npm, a pasta de dados e as vagas ficam numa pasta temporária, e o ambiente passado
é uma lista curta. Sem `--transferir-para`, a transferência fica marcada como **pendente** e nada é simulado. O
relatório sanitizado não leva caminhos, usuário, máquina, destino nem IPs, e continua disponível depois que a pasta
temporária é apagada.

## Critérios para continuar a 6C (item D)

As duas possibilidades são avaliadas em separado. Os números vêm do script, nas duas máquinas, com o mesmo commit.

**A. Distribuir testes e builds para o notebook.** Vale a pena se **todos** os itens abaixo valerem.

1. **Correção.** No mesmo commit e lockfile, a suíte do notebook não pode ter falha. Os únicos pulados aceitos são
   os específicos de plataforma já conhecidos:
   - `disco-cheio-real` (macOS);
   - `stable-promocao` (launchd);
   - os de `win32`.

   Qualquer outra divergência descarta a opção até ser explicada.
2. **Preparação.** Um bundle incremental de até 1 MB transferido em 5 s ou menos. `npm ci` aquecido só quando o
   lockfile muda, e em 90 s ou menos.
3. **Tempo útil sob carga.** O cenário que interessa é o Mac com duas validações simultâneas, medido em 72 s cada.
   Mandar uma delas para o notebook compensa se:

   preparação + suíte do notebook (aquecida, dois motores) < tempo da mesma suíte concorrente no Mac − 15 s

   Com os números de hoje, isso exige **suíte remota ≤ ~50 s por motor**.
4. **Vazão.** O total de tarefas independentes (por exemplo, 4 validações) termina antes com as duas máquinas do
   que só com o Mac, com o custo de preparação incluído.
5. **Responsividade e memória.** Medidas pelo próprio script durante a suíte:
   - carga máxima **> 1,5 × o número de núcleos**; ou
   - lentidão percebida no uso normal durante a medição. A memória disponível do Mac não é medida pelo script.

   Nesses casos, aliviar o Mac é valor mesmo sem ganho de tempo. Caso contrário, o alívio não justifica a
   infraestrutura.

**Descartar a distribuição de testes e builds** se qualquer um destes valer:

- falha não explicada;
- suíte aquecida do notebook > 2 × a do Mac;
- ganho < 20% no tempo do ciclo, ou < 30 s por validação.

Nesse caso, o notebook vira só **máquina de agentes via SSH**.

**B. Agentes auxiliares via SSH.** Avaliado mesmo que a opção A seja descartada. Vale se:

1. com 2 agentes (teto inicial em 16 GB), a memória disponível do notebook (`MemAvailable`) não cai abaixo de 2 GB;
2. o agente consegue se validar no próprio notebook. O `verificar` dele, igual à camada rápida e medido pela suíte
   do script, deve levar **≤ 3 min**. Sem isso, cada iteração do agente custa demais;
3. `npm ci` frio ≤ 10 min (uma vez por workspace) e aquecido ≤ 2 min;
4. a conexão aguenta desconexão e cancelamento conforme o runbook (o processo remoto não pode ficar órfão sem ser
   percebido).

## Requisito da continuação (item E): o resultado do worker é entrada não confiável

- Patch ou commit devolvido pelo worker é **entrada não confiável**. A validação por snapshot prova propriedades da
  árvore (compila, os testes passam, nenhuma baseline piorou), **não a intenção** do código.
- A integração exige **revisão humana do diff** antes de aplicar. Hoje o `npm run integrar` valida a árvore
  integrada rodando os testes dela **no Mac, com o ambiente de quem chama**: para resultados remotos isso precisa
  mudar antes de qualquer uso real. A revisão vem antes da validação, e a validação roda isolada, como abaixo.
- Testes, builds e scripts recebidos **executam código**. A validação de um resultado remoto roda em ambiente
  isolado: worktree descartável, sem credenciais humanas, sem dados reais, sem a pasta de dados, com ambiente mínimo
  e sem permissões desnecessárias. Nunca rodar automaticamente, no ambiente privilegiado do Mac, código devolvido
  pelo worker.
- O worker não faz merge nem push em projetos reais e não recebe credenciais de IA, tokens, cookies ou a chave
  humana da Central.
