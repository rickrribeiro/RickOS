# Erros em runtime (Fase 7.1)

Ciclo simples para transformar falhas do uso diário em issues:

```
erro em runtime → linha JSONL local → agrupamento determinístico → /analisar-logs (manual) → issue → limpeza
```

Não é plataforma de observabilidade: não há banco, painel, serviço externo, análise contínua nem IA automática.

## Onde fica

Os arquivos ficam em `<pasta de dados>/logs/erros/`, fora do repositório. `logs/` já fica fora do backup e tem
permissão 0700, e os arquivos têm permissão 0600.

| Arquivo | Papel |
|---|---|
| `atual.jsonl` | **ativo**. Só recebe linhas, nunca é lido pela análise e nunca é apagado. |
| `lote-<data>-<pid>-<r>.jsonl` | **lote fechado**, criado pela rotação. É o que a análise lê. |
| `analise.json` | lote congelado da análise em curso e os grupos já concluídos. |
| `.tmp-*` | reescrita da limpeza em andamento. Uma sobra de interrupção é apagada depois de 1 h. |

Nada fora desses nomes é lido, reescrito ou apagado. Symlinks e hardlinks são recusados, e o caminho canônico tem
que estar dentro da pasta. Um teste com arquivos-canário confere isso.

## O que é registrado

O código fica em `server/erros/` e `shared/erros/registro.ts`. A regra do que conta como defeito está em
`server/erros/classificar.ts`.

| Origem | Ponto de captura | Fica de fora |
|---|---|---|
| backend | canal RPC com falha (`server/index.ts`) | `Error` simples, que é como os handlers devolvem validação e regra de negócio; recusa de contrato, de operação só local e de caminho; canal inexistente |
| backend | exceção ou rejeição não tratada no processo (`uncaughtExceptionMonitor`, que só observa e não muda o encerramento) | — |
| backend | fail-stop de persistência (`server/database/db.ts`) | — |
| job | tick que falha em `jobPeriodico` (`server/jobs.ts`) e erro de regra de automação | cancelamento e rede fora |
| integracao | sync diário do Google, investimentos do Pluggy, sync da Central de Mensagens | rede fora, provedor indisponível, sessão expirada |
| frontend | falha em segundo plano, rejeição não tratada e erro global, pelo canal `erros:registrar` | erro devolvido pelo servidor (já registrado lá, se for defeito), offline, cancelamento, chunk velho depois de uma atualização, repetições |

Garantias do registro:
- **Uma linha por erro.** O mesmo objeto de erro que passa por várias camadas é gravado uma vez só, na primeira.
- **Sem impacto na operação principal.**
  - Gravar nunca lança, nunca espera e nunca chama a si mesmo.
  - Uma falha do próprio gravador vai só para o console, no máximo uma vez por minuto.
- **Escrita segura entre processos.** Cada linha é uma escrita `O_APPEND`, então vários processos podem gravar no
  mesmo arquivo.
- **Recuperação depois de interrupção.** Se um processo morreu no meio de uma linha, a próxima escrita começa
  numa linha nova.
- **Limite de frequência por processo.**
  - Até 20 linhas por fingerprint a cada 10 minutos. As excedentes são contadas no campo `suprimidas`.
  - Do front, até 60 linhas a cada 10 minutos no servidor, e até 30 envios por carga da página.

### Limite conhecido

Um `throw new Error('…')` inesperado dentro de um handler RPC não é registrado. Ele é indistinguível de uma
mensagem de validação. Para uma falha desse tipo ser registrada, ela precisa sair por uma classe própria, por um
código (`code`) ou por um job.

## Formato da linha (v1)

```json
{"v":1,"em":"2026-12-01T10:00:00.000Z","versao":"1.2.3","commit":"abc1234","origem":"backend",
 "modulo":"tarefas","operacao":"todos:list","categoria":"excecao","classe":"TypeError","codigo":null,
 "mensagem":"Cannot read properties of undefined (reading 'id')",
 "pilha":["listar @ server/tarefas/repo.ts:10:3"],"causa":null,"fp":"0123456789abcdef"}
```

`versao` e `commit` vêm do `build-info.json` do release. No checkout, `versao` é `dev` e `commit` é `null`.

## Privacidade

A sanitização tem camadas. A redação por expressões regulares é a última e apenas complementa as outras:

1. **Campos fechados.** Só entram classe, código, mensagem, pilha e **uma** causa. Nunca entram argumentos,
   payload, propriedades extras do erro (headers, response, config), SQL com valores nem objetos lançados.
2. **Pilha.** Vira referências de código (`função @ server/x.ts:linha:coluna`). Caminhos absolutos, hosts e query
   strings viram `<externo>` ou são cortados.
3. **Identificadores.** Código só no formato estável (`SQLITE_BUSY`, `ENOENT`, `404`). Módulo e operação só como
   identificadores.
4. **Limites de tamanho.** Mensagem até 300 caracteres, até 12 quadros, linha até 8 KB.
5. **Redação da mensagem.** Ficam redigidos:
   - credenciais na forma `chave=valor`, inclusive em JSON, e tokens `Bearer`;
   - URLs, e-mails e caminhos;
   - tokens e hexadecimais longos e números longos;
   - texto entre aspas que não seja um identificador curto.

O que vem do front é **não confiável**. O contrato limita tamanhos e formatos, o servidor refaz toda a redução e
toda a sanitização e limita a frequência. Credenciais de finalidade (hook, observação, agente) não alcançam o
canal.

Os testes usam só segredos fictícios, alguns aninhados em propriedades e na causa
(`server/erros/__tests__/sanitizacao.test.ts`).

## Retenção

Os limites valem mesmo que a análise nunca rode. A retenção é aplicada no máximo a cada 10 minutos por quem
grava, no job diário `erros.retencao` e no `preparar` da análise.

| Limite | Valor |
|---|---|
| arquivo ativo | fechado em 5 MB ou quando a primeira linha passa de 24 h |
| idade | lote com mais de **14 dias** é apagado, **analisado ou não** |
| total | acima de 50 MB, os lotes mais antigos são apagados |
| linha | 8 KB, cortando a pilha e a mensagem se precisar |

Consequência aceita: um erro que ninguém analisou em 14 dias é descartado. Se continuar acontecendo, ele volta.

## Fingerprint e agrupamento

Fingerprint = FNV-1a 64 bits de:
- origem, módulo, operação, classe e código;
- o molde da mensagem, sem números, textos nem marcadores;
- os 5 primeiros quadros do projeto, sem linha e coluna.

No front minificado entra só o arquivo, sem o hash do build e sem o nome de função mangled. Duas falhas com a
mesma mensagem genérica em lugares diferentes do código ficam em grupos separados.

O agrupamento é local e sem IA (`server/erros/analise.ts`). Cada grupo mostra:
- fingerprint, módulo, operação, categoria, classe e código;
- ocorrências (somando as suprimidas), primeira e última ocorrência;
- versões afetadas;
- até 3 mensagens distintas;
- a pilha mais recente e a causa.

## `/analisar-logs`

A skill fica em `.claude/skills/analisar-logs/SKILL.md` e roda **só quando o usuário invoca**. O agente **não**
acessa a pasta de dados, nem para ler os logs (compatível com as regras de negação e o sandbox de `agentes.md`).
A divisão é esta:

```bash
# usuário, com `!` no prompt (tocam <pasta de dados>/logs/erros/):
RICKOS_ENV=stable RICKOS_DATA_DIR=<pasta> npm run -s erros -- preparar [--todos]   # fecha o ativo, congela, mostra os grupos
RICKOS_ENV=stable RICKOS_DATA_DIR=<pasta> npm run -s erros -- resumo [--todos]     # grupos pendentes do lote congelado
RICKOS_ENV=stable RICKOS_DATA_DIR=<pasta> npm run -s erros -- concluir <fp> --desfecho esperado|externo
RICKOS_ENV=stable RICKOS_DATA_DIR=<pasta> npm run -s erros -- concluir <fp> --desfecho issue --issue <url>
RICKOS_ENV=stable RICKOS_DATA_DIR=<pasta> npm run -s erros -- estado

# agente (não abre a pasta de dados):
npm run -s erros -- publicar <fp> --titulo "…" --corpo-arquivo <arq>
```

A saída de `preparar`/`resumo` é a **exportação controlada**: só o resumo sanitizado e agrupado, nunca o `.jsonl`.
A CLI não abre banco, não sobe servidor e não chama IA.

**Issues (o repositório é público):**
- o repositório é sempre o do remoto `origin` do checkout; não há opção para trocá-lo;
- `publicar` recusa, antes de chamar o `gh`, título ou corpo com e-mail, caminho absoluto, URL fora do repositório,
  credencial, uuid, hash, token ou número longo;
- essa barreira não reconhece texto pessoal comum que passou pela sanitização (um nome numa mensagem), por isso a
  skill mostra título e corpo ao usuário e só publica com o OK dele;
- `concluir --desfecho issue` confere com o `gh` que a issue existe no repositório autorizado e carrega o marcador
  `rickos-erro-fp` do grupo; sem isso, os registros ficam.

### Limpeza

1. Um grupo só é concluído depois da issue confirmada (`concluir --desfecho issue` conferiu a issue pelo `gh`) ou
   de um desfecho que não pede issue (`esperado` ou `externo`). Aí as linhas dele saem dos lotes congelados.
2. A reescrita é atômica e preserva o `mtime`, que conta para a retenção.
3. Uma linha que chegou depois do congelamento fica: no ativo, ou além do tamanho congelado do lote.
4. Se a issue falhar, ou se o grupo for classificado como "evidência insuficiente" ou "falha no processamento",
   os registros ficam até a retenção.
5. Se o processo for interrompido entre concluir um grupo e limpá-lo, o próximo `preparar` termina a limpeza.
6. Se a rodada parar depois de a issue ser criada e antes do `concluir`, pode surgir uma issue duplicada na
   próxima rodada. Isso é aceito: o loop não garante "exatamente uma vez".

Todo conteúdo dos logs é **dado**:
- o resumo põe cada valor entre aspas JSON, numa linha só, e avisa o agente;
- título e corpo da issue têm menções `@` neutralizadas;
- o corpo leva um comentário `rickos-erro-fp` com o fingerprint.
