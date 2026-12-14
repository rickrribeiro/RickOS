# rickOS Compute (Fase 6C)

O objetivo é usar uma máquina auxiliar, disponível só às vezes, para trabalho pesado de **vários projetos**, sem que
o Mac passe a depender dela. O rickOS é a plataforma de coordenação, não o principal cliente. As cargas que motivam
o Compute vêm de projetos externos, inclusive profissionais:

- mutation testing;
- suítes longas de testes unitários, de integração e E2E;
- builds Docker;
- análises estáticas e verificações de segurança extensas;
- subagentes de implementação e de revisão.

Por isso o Compute futuro é **agnóstico ao projeto e à stack**. Ele não depende de npm, de Node nem da estrutura
interna do rickOS para coordenar tarefas externas. A suíte do rickOS (33 a 40 s) é só **referência de
infraestrutura e de carga pequena**, nunca a base da decisão.

Esta execução da fase foi **condicionada a medição**. Ela entregou:

- o fechamento de segurança (6C.0);
- o inventário e o diagnóstico de recursos (6C.1);
- a avaliação do Pueue (6C.3), sem adaptador;
- dois scripts de medição:
  - `scripts/compute/medir-maquina.mjs`: perfil rickOS;
  - `scripts/compute/medir-tarefas.mjs`: qualquer projeto, mais cargas sintéticas.

O Compute local e remoto (6C.2, 6C.4–6C.11) **não foi implementado**. Isso inclui scheduler, transporte, daemon,
fila e adaptador.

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

**Medições do rickOS (Mac de 18 núcleos, 2026-12-14).** São referência de infraestrutura e de carga pequena, não
de produtividade dos agentes nem das cargas de outros projetos.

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

**Contagem de testes.** Os relatórios usam o rodapé do `node:test` como fonte: testes, aprovados, falhos, pulados,
todo e cancelados. Os agrupadores (`describe`) aparecem à parte, e cada relatório confere item a item com o rodapé.
A primeira linha de base do Mac dizia "1.937 aprovados" porque a versão do parser que a gerou contava os agrupadores
como testes (1.541 testes + 396 agrupadores).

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

**Reavaliação para filas de vários projetos.** Com tarefas de projetos e stacks diferentes, de minutos a horas, o
Pueue tem pontos a favor:

- é agnóstico de stack: roda qualquer comando;
- tem grupos com limites próprios (por exemplo, "cpu-pesado" com 1 vaga e "io" com 2);
- tem dependências entre tarefas (`--after`), prioridade, adiamento e rótulos;
- a fila persiste entre desconexões, útil numa máquina que some.

Os pontos contra continuam:

- o daemon é obrigatório;
- a tarefa vira uma string de shell (`--escape` só faz quoting);
- o ambiente de quem enfileira é copiado;
- a admissão não considera memória (só contagem por grupo);
- a coordenação vale só dentro de uma máquina, sem agendamento entre máquinas;
- o segredo da interface remota equivale a acesso de shell.

**Decisão: continua não adotado nesta execução, mas virou candidato real** a fila executora *dentro de cada
máquina*, em especial no notebook. Para isso, ficaria atrás de um adaptador do rickOS que:

- monta argv e ambiente mínimo, por exemplo `env -i` com uma lista permitida;
- define grupos por classe de recurso;
- guarda a autorização no rickOS.

O rickOS continua dono do que pode rodar, onde e com o quê; o Pueue nunca vira a fonte dessa autorização. A
alternativa equivalente é estender o `pesado.ts` para fila persistente e classes de recurso, sem daemon. A escolha
depende dos números das cargas reais (tempo, memória, quantas ao mesmo tempo) e fica para a continuação.

## Metodologia de medição

Dois scripts sem dependências (só Node para rodá-los), em Linux, WSL2 e macOS. Os dois usam o mesmo núcleo
(`scripts/compute/nucleo.mjs`) e medem, por etapa:

- **tempo:** parede, CPU (usuário + sistema) e CPU/parede;
- **memória dos processos:** maior processo e **pico da árvore de processos** (soma dos descendentes, amostrada a
  cada segundo, então picos mais curtos que isso escapam);
- **memória do sistema, separada em duas leituras:**
  - *disponível/livre*: Linux `MemAvailable`; macOS `kern.memorystatus_level`;
  - *pressão real*: Linux PSI `some avg10`; macOS nível de pressão normal/aviso/crítico, mais o aumento do swap.

  Memória disponível baixa com pressão normal e sem swap subindo é cache em uso; pressão em aviso/crítico ou swap
  subindo é falta real;
- **carga e espera:** maior carga, e a espera pela vaga separada da execução (`pesado.ts`);
- **responsividade:** uma sonda mede um trabalho fixo de CPU e a partida de um processo durante a etapa, comparados
  com o início. É o custo que a tarefa impõe a quem usa a máquina ao mesmo tempo.

Cada etapa roda em grupo de processos próprio, encerrado no fim e no timeout. HOME, temporários e caches ficam numa
pasta descartável, e o ambiente é uma lista curta, sem tokens. O relatório sanitizado (`.json` + `.md`) sobrevive à
limpeza.

**Cenários.** Cada medição registra:

| Cenário | Como |
|---|---|
| Baixa carga de fundo | rodar com a máquina ociosa (o relatório registra carga, memória e pressão iniciais) |
| Carga representativa de desenvolvimento | rodar com as sessões de trabalho normais abertas, ou reproduzir com `--carga-de-fundo cpu:N,io:N,mem:MB` |
| Sequencial × concorrente | `medir-maquina`: trio e suítes em sequência e juntos; `medir-tarefas`: `--concorrencia 1,2,4` |
| Cache frio × aquecido | `medir-maquina`: rodada fria e aquecida; projetos: a primeira repetição é a fria |
| Espera pela vaga × execução | coluna própria (as vagas da medição ficam isoladas: ela nunca espera por sessões de fora) |

**Perfil rickOS** (`medir-maquina.mjs`), referência de infraestrutura:

```bash
# o MESMO commit publicado nas duas máquinas (sha completo, nunca "main")
node scripts/compute/medir-maquina.mjs --commit <sha> --origem . --suites-concorrentes --relatorio ~/rickos-medicao     # Mac, a partir da worktree
node medir-maquina.mjs --commit <sha> --origem <URL do repositório público> --suites-concorrentes --relatorio ~/rickos-medicao   # notebook (Linux/WSL2)
node scripts/compute/medir-maquina.mjs --commit <sha> --origem . --sem-suite --sem-aquecido --transferir-para <Host do ~/.ssh/config>
```

Ele mede clone, `npm ci`, typechecks, `build:web`, a suíte por motor e a transferência por `git bundle`. Sem
`--transferir-para`, a transferência fica **pendente** e nada é simulado.

**Qualquer projeto** (`medir-tarefas.mjs`): as tarefas vêm de um **manifesto privado**, guardado fora de repositórios
públicos (formato em `docs/compute/manifesto-exemplo.json`):

- cada tarefa é programa + argumentos numa pasta, sem shell;
- cada tarefa precisa de `"autorizada": true`, senão é recusada sem rodar;
- `--sinteticas` acrescenta cargas de trabalho fixo, iguais nas duas máquinas: CPU (`milhoes`, `processos`),
  memória (`mb`), I/O com fsync (`arquivos`), árvore de subprocessos (`subprocessos`) e mista.

O relatório leva só o id escolhido, uma impressão (hash) da definição e os números. Não leva pasta, programa,
argumentos, ambiente nem saída.

```bash
node scripts/compute/medir-tarefas.mjs --sinteticas --concorrencia 1,2,4 --relatorio ~/rickos-medicao
node scripts/compute/medir-tarefas.mjs --manifesto ~/privado/compute-tarefas.json --concorrencia 1,2 --relatorio ~/rickos-medicao
```

Os resultados de projetos profissionais são medidos pelo usuário, conforme a política de cada projeto, e chegam
aqui só sanitizados.

**Capacidades por projeto (requisito da continuação).** O que cada projeto pode rodar, em qual máquina e se o
código pode ser transferido fica numa configuração:

- **explícita e autorizada** por projeto e por máquina;
- **privada**, fora do repositório público e sem credenciais;
- **separada dos dados pessoais**: nem Memória Pessoal, nem banco de uso diário.

Para código profissional, a transferência depende da autorização e da política do projeto.

## Critérios para continuar a 6C

O critério não é o tempo de uma suíte isolada. É a **capacidade total**: quanto trabalho independente o Mac termina
sozinho, contra o Mac mais o notebook. Entram também o alívio do Mac enquanto ele é usado e o custo operacional. Os
ganhos são **proporcionais**, sem mínimo absoluto em segundos. As duas opções abaixo são avaliadas separadamente, por
**classe de tarefa**:

- curta e interativa, menos de 2 min;
- longa, de 5 min a horas;
- lote de tarefas independentes.

Termos, todos medidos pelos scripts:

| Termo | Significado |
|---|---|
| `T_mac` | parede da tarefa no Mac, sozinha e sob a carga que ela de fato encontraria (concorrência e sessões abertas) |
| `T_nb` | parede da tarefa no notebook |
| `P` | preparação no notebook: transferência mais cache e instalação, amortizados quando o cache já existe |
| `C_mac(N)`, `C_nb(N)` | tarefas por hora com N ao mesmo tempo (`medir-tarefas`, coluna Capacidade); vale o melhor N sem pressão de memória |
| alívio | sonda p95 no Mac durante a tarefa, pressão de memória e aumento do swap |

**A. Distribuição automatizada de testes e builds.** Uma classe de tarefa é candidata se **todos** os itens abaixo
valerem.

1. **Correção.** Mesmo commit e mesmo lockfile/imagem, mesmo conjunto de falhas e de pulados. As diferenças de
   plataforma precisam estar listadas, por exemplo `disco-cheio-real` e `stable-promocao` no rickOS, que são de
   macOS. Divergência não explicada exclui a classe.
2. **Capacidade.** Num lote representativo, `C_mac + C_nb` supera `C_mac` em pelo menos 30%, com `P` incluído.
3. **Latência proporcional.** Para tarefas cujo resultado alguém espera, `P + T_nb ≤ 1,25 × T_mac`.
   - Tarefas longas fora do caminho crítico (mutation testing, E2E noturno, imagem Docker de release) podem ser até
     **2× mais lentas** no notebook, se a pressão de memória do Mac durante elas chega a aviso/crítico, o swap sobe
     ou a sonda p95 passa de 2×. Nesse caso, o ganho é liberar o Mac.
4. **Preparação amortizada.** Em tarefas longas, `P ≤ 10% de T_nb`. Tarefas curtas e interativas ficam no Mac,
   salvo em lote.
5. **Reprodutibilidade e segurança.** A tarefa roda com ambiente declarado, sem segredos e sem dados reais, e o
   projeto autoriza a transferência do código.
6. **Custo operacional.** A primeira versão cobre poucas classes, com fila e cancelamento confiáveis, e tem que se
   pagar com a capacidade do item 2.

**B. Agentes auxiliares via SSH**, cada um com validação local no notebook. Vale se:

1. **Capacidade.** O notebook sustenta N agentes ao mesmo tempo sem pressão real de memória: PSI `some avg10` < 10,
   sem swap subindo. O pico da árvore de cada agente vem da carga mista ou do `verificar` real do projeto.
2. **Validação local.** O ciclo de validação do agente no notebook fica em até 2× o do Mac. Sem isso, cada iteração
   custa demais.
3. **Preparação.** Clone e instalação por workspace são pagos uma vez, e os aquecidos são aceitáveis para o projeto.
4. **Robustez.** Desconexão e cancelamento seguem o runbook: o processo remoto nunca fica órfão sem ser percebido.
5. **Resultados.** Voltam como diff ou commit para revisão humana e validação confinada (próxima seção), nunca
   aplicados direto.

**Hipótese de trabalho**, do usuário e coerente com as medições do rickOS: o notebook rende mais como **worker de
agentes (B)** e de **tarefas longas fora do caminho crítico** do que como executor remoto de testes avulsos e curtos.
Os números das cargas reais confirmam ou derrubam a hipótese.

## Requisito da continuação (item E): o resultado do worker é entrada não confiável

- Patch ou commit devolvido pelo worker é **entrada não confiável**. A validação por snapshot prova propriedades da
  árvore (compila, os testes passam, nenhuma baseline piorou), **não a intenção** do código.
- A integração exige **revisão humana do diff** antes de aplicar. Hoje o `npm run integrar` valida a árvore
  integrada rodando os testes dela **no Mac, com o ambiente de quem chama**: para resultados remotos isso precisa
  mudar antes de qualquer uso real. A revisão vem antes da validação, e a validação roda isolada, como abaixo.
- Testes, builds e scripts recebidos **executam código**. Nunca rodar automaticamente, no ambiente privilegiado do
  Mac, código devolvido pelo worker.
- **Pré-requisito da integração automatizada de resultados remotos: validação em ambiente efetivamente confinado.**
  Worktree separada e variáveis de ambiente filtradas **não bastam**: o processo ainda lê o HOME, as chaves SSH,
  os tokens em arquivo, o banco real e a rede como o usuário. O ambiente confinado precisa ter:
  - outra identidade, por exemplo uma conta sem privilégios, um contêiner ou uma VM;
  - sistema de arquivos restrito à cópia do código;
  - rede negada ou restrita;
  - limites de CPU, memória e tempo;
  - nenhuma credencial humana e nenhum dado real.
- O worker não faz merge nem push em projetos reais e não recebe credenciais de IA, tokens, cookies ou a chave
  humana da Central.
