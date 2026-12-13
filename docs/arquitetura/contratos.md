# Contratos públicos tipados

Um módulo expõe seus canais RPC por **um** objeto de contrato em `shared/` (piloto: `shared/entretenimentoContrato.ts`).
Dele saem:

| O quê | De onde |
|---|---|
| nome do canal | `<ns>:<chave>` (`nomeDoCanal`) |
| tipos dos argumentos | inferidos dos validadores (`ArgsDe`); `v.opcional`/`v.reqId` no fim viram parâmetros opcionais |
| tipo do retorno | `retorno<T>()` |
| consulta × comando | `tipo`; consulta não declara efeitos, comando declara (`definirContrato` recusa o contrário) |
| validação em tempo de execução | `validarArgs`: aridade, tipo, inteiro positivo, tamanho, enum; mensagem diz a posição, nunca o valor |
| visibilidade | `remota` (padrão: qualquer cliente autenticado) ou `local` (só deste computador, como `CANAIS_SO_LOCAIS`) |
| registro no servidor | `registrarContrato(handle, contrato, impl)` (`server/contratos.ts`); faltar implementação = erro de tipo |
| cliente do front | `clienteDe(contrato)` (`src/api/contratos.ts`); `window.api.<ns>` tipado sem lista de métodos à mão |

Os canais legados continuam no adaptador antigo (`ipcMain.handle` em `server/rpc.ts`) e na baseline
`scripts/arquitetura/baseline-contratos.json` (namespaces sem contrato). Namespace novo sem contrato, canal registrado
ou chamado à mão num namespace com contrato, ou chamada do front a canal que o servidor não registra: o teste
`arquitetura-contratos` falha (`npx tsx scripts/arquitetura/canais.ts` lista tudo).

## Metadados para agentes

`agente: { sensibilidade, efeitos, reversivel, aprovacaoHumana, duracaoTipicaMs }` descreve o canal para quem for
expô-lo a uma IA. **Não é autorização nem sandbox**: a autenticação continua a da sessão (cookie), e nada aqui
transforma canais em ferramentas de IA. Regras verificadas: canal com efeito `ia` exige `aprovacaoHumana`;
no Entretenimento, exclusões, importação e o Radar (`verificar`) estão marcados assim.

## Adicionar um canal (módulo com contrato)

1. Acrescente a chave no contrato (`canal({ tipo, args, retorno, agente, descricao })`).
2. Implemente no `registrarContrato` do módulo (o TypeScript acusa enquanto faltar).
3. Use `window.api.<ns>.<chave>(…)` no front: o tipo já existe.
4. Consulta nova: dê um exemplo de argumentos no teste "consultas não gravam" (o teste acusa).

Nada em `server/rpc.ts`, `src/api/createApi.ts` nem `src/types/index.ts`.

Decisões: ADR-A03 e ADR-A04 (`decisoes.md`), incluindo por que comando não vira transação automática.
