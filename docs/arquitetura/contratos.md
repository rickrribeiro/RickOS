# Contratos públicos tipados

Um módulo expõe seus canais RPC por **um** objeto de contrato em `shared/` (piloto: `shared/entretenimentoContrato.ts`).
Dele saem:

| O quê | De onde |
|---|---|
| nome do canal | `<ns>:<chave>` (`nomeDoCanal`) |
| tipos dos argumentos | inferidos dos validadores (`ArgsDe`); `v.opcional`/`v.reqId` no fim viram parâmetros opcionais |
| tipo do retorno | `retorno<T>()` |
| consulta × comando | `tipo`; consulta não declara efeitos, comando declara (`definirContrato` recusa o contrário) |
| validação em tempo de execução | `validarArgs`: aridade, tipo, inteiro positivo, tamanho, enum de texto (`v.um`) ou de número (`v.umNumero`), objeto com campos obrigatórios/opcionais (`v.objetoCom`; chaves extras passam); mensagem diz a posição e o campo, nunca o valor |
| visibilidade | `remota` (padrão: qualquer cliente autenticado) ou `local` (só deste computador, como `CANAIS_SO_LOCAIS`; 403 por proxy ou rede, mesmo autenticado). Em Projetos, todo comando com efeito no host fora do banco (arquivo, processo, git, hooks, delegações) é `local` (Fase 6A.3; o teste de contrato confere) |
| registro no servidor | `registrarContrato(handle, contrato, impl)` (`server/contratos.ts`); faltar implementação = erro de tipo |
| cliente do front | `clienteDe(contrato)` (`src/api/contratos.ts`); `window.api.<ns>` tipado sem lista de métodos à mão |

Os canais legados continuam no adaptador antigo (`ipcMain.handle` em `server/rpc.ts`) e na baseline
`scripts/arquitetura/baseline-contratos.json` (namespaces sem contrato). Namespace novo sem contrato, canal registrado
ou chamado à mão num namespace com contrato, ou chamada do front a canal que o servidor não registra: o teste
`arquitetura-contratos` falha (`npx tsx scripts/arquitetura/canais.ts` lista tudo).

## Metadados para agentes

`agente: { sensibilidade, efeitos, reversivel, aprovacaoHumana, duracaoTipicaMs, conteudo }` descreve o canal para
quem for expô-lo a uma IA. **Não é autorização nem sandbox**: a autenticação continua a da sessão (cookie), e nada
aqui transforma canais em ferramentas de IA. Cada campo do contrato tem uma classe em
`CLASSIFICACAO_DOS_METADADOS` (`shared/contratos/rpc.ts`; o `tsc` exige classificar campo novo):

| Classe | Campos | O que significa |
|---|---|---|
| **verificado** | `tipo` (consulta não grava, testado por módulo), `args` (validados na fronteira, HTTP 400), `retorno` (tipo conferido pelo `tsc`), `visibilidade` (`local` imposto pelo servidor) | garantia em que se pode confiar |
| **declarativo** | `descricao`, `agente.efeitos`, `agente.reversivel`, `agente.sensibilidade` | descrição; só a coerência entre declarações é checada (consulta sem efeitos, comando com efeitos, `ia` exige `aprovacaoHumana`), nunca o comportamento real |
| **reservado** | `agente.aprovacaoHumana`, `agente.duracaoTipicaMs`, `agente.conteudo` | para o futuro Jarvis/orquestrador; hoje ninguém lê. Ficam (não se removem por falta de consumidor) e não valem como mecanismo: quem expuser canais a um agente tem de impô-los |

`conteudo`: `proprio` (digitado ou aprovado pelo usuário, ou calculado localmente) × `externo` (web, resposta de
IA, mensagem de terceiros, arquivo importado, erro de provedor, sem revisão do usuário): **não confiável**, um
agente que o ler trata como dado, nunca como instrução. No Entretenimento: `novidades` e `radarEstado` (Radar) e
`importarPrevia` (CSV); exclusões, importação e o Radar (`verificar`) estão marcados com `aprovacaoHumana`.

`efeitos`: `banco`, `arquivo` (grava fora do banco), `rede`, `ia` e `processo` (roda um programa local que muda
estado fora do banco: git fetch/prune/branch, `gh`, abrir o editor). Ler com um programa sem mudar nada (git log,
status) não é efeito: o canal continua consulta.

## Adicionar um canal (módulo com contrato)

1. Acrescente a chave no contrato (`canal({ tipo, args, retorno, agente, descricao })`).
2. Implemente no `registrarContrato` do módulo (o TypeScript acusa enquanto faltar).
3. Use `window.api.<ns>.<chave>(…)` no front: o tipo já existe.
4. Consulta nova: dê um exemplo de argumentos no teste "consultas não gravam" (o teste acusa).

Nada em `server/rpc.ts`, `src/api/createApi.ts` nem `src/types/index.ts`.

Decisões: ADR-A03 e ADR-A04 (`decisoes.md`), incluindo por que comando não vira transação automática.
