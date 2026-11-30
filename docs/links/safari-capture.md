# rickOS Capture: integração com o Safari

Investigação da L0 (2026-12-01). Ambiente: macOS 26.5, Safari 26.5, Xcode 26.6. PoC em
[`experiments/safari-capture-poc/`](../../experiments/safari-capture-poc/README.md).

## Resumo

Há dois caminhos viáveis, e o PoC exercitou os dois:

| | A. Safari Web Extension | B. Automação (JXA/AppleScript) a partir do rickOS |
|---|---|---|
| Onde roda | botão na barra do Safari | botão no rickOS (servidor no mesmo Mac que o Safari) |
| Comprovado no PoC | gera e **compila** (app contêiner + `.appex`) | **enumerou as abas das janelas visíveis com título e URL** |
| Não comprovado | carregar no Safari, `tabs.query`, `fetch` ao servidor, fechar abas | fechar abas (não testado: só com abas descartáveis) |
| Instalação | assinatura: sem certificado, "Permitir extensões não assinadas" **volta a desligar toda vez que o Safari fecha** (documentação da Apple). Equipe pessoal do Xcode: persistência **incerta**. Developer ID: US$ 99/ano (custo recorrente) | uma permissão de Automação (Ajustes → Privacidade → Automação) na primeira vez |
| Acesso a URLs/títulos | Safari só entrega URL/título de abas de sites que o usuário autorizou (prompt por site ou "permitir em todos os sites") | todas as abas das janelas visíveis |
| Navegação privada | `tab.incognito`; extensão só roda em janela privada se o usuário permitir | **não há propriedade** para distinguir janela privada no dicionário do Safari |
| Grupos de abas | sem API de grupos; o que `tabs.query` vê em grupos não visíveis é **incerto** | só o grupo visível de cada janela (sem acesso a grupos) |
| Seleção múltipla de abas | `highlighted` existe na API; comportamento no Safari **incerto** | não exposta |
| Celular (iPhone) | possível no futuro (alvo iOS no mesmo projeto, assinatura obrigatória) | impossível |
| Mudança de segurança no servidor | sim: liberar origem `safari-web-extension://` numa rota dedicada | não: chamada interna, sem rede |

**Decisão (ADR-L10, aceita com restrições):** caminho B na L3, no processo principal do Electron (só via
`window.desktop`, sem RPC), com escolha explícita de janelas **antes** de ler abas (o JXA não identifica janelas
privadas e nenhuma heurística é usada), captura ampla desabilitada salvo autorização consciente, e fechamento só de
abas persistidas e identificadas sem ambiguidade (arquitetura §12). Caminho A reavaliado na L6; nenhuma conta ou
assinatura paga sem aprovação. Na web/celular, a alternativa equivalente é colar URLs ou importar arquivo.

## O que foi comprovado

1. `xcrun safari-web-extension-converter` gera o projeto (app contêiner + extensão) a partir do `manifest.json` MV3.
   O conversor do Xcode 26.6 deriva o bundle id do app a partir do nome e quebra o prefixo exigido para o `.appex`
   (`Embedded binary's bundle identifier is not prefixed…`); o `build.sh` corrige. Build Debug sem assinatura:
   **BUILD SUCCEEDED**.
2. Protocolo "salvar → confirmar por item → fechar só o confirmado" exercitado contra o servidor de mentira
   (`mock-server.mjs`): resposta por item com falhas simuladas, idempotência por `captureId` (reenvio devolve o mesmo
   resultado), CORS só para origens de extensão (origem `https://evil.com` não recebe `Access-Control-Allow-Origin`),
   limite de corpo.
3. JXA lê `url`/`name` das abas das janelas visíveis, inclusive de abas ainda não carregadas (vieram com
   título). Aparecem também páginas internas de extensões (`safari-web-extension:`), que a captura precisa
   ignorar, e a mesma URL aberta em mais de uma aba, que a prévia precisa agrupar.
4. O dicionário do Safari expõe `source` e `text` da aba (conteúdo da página). **O rickOS nunca deve ler essas
   propriedades**; o script do PoC lê só `URL`, `name` e posição.

## O que permanece incerto (testes manuais necessários)

Checklist para executar com o usuário (LK-601). Cada item registra resultado em `progresso.md`.

### Caminho A (extensão)
1. `experiments/safari-capture-poc/build.sh`, abrir o `.app` gerado uma vez; Safari → Ajustes → Avançado → "Mostrar
   recursos para desenvolvedores web"; Ajustes → Desenvolvedor → "Permitir extensões não assinadas"; Ajustes →
   Extensões → ativar "rickOS Capture (PoC)".
2. `node experiments/safari-capture-poc/mock-server.mjs` (porta 4399; `MOCK_FAIL=0.3` para simular falhas).
3. Popup → **Diagnóstico**: anotar quantas abas `tabs.query({})` vê **antes** de conceder acesso aos sites, e depois
   de "Permitir em todos os sites". Comparar com o que o JXA enumera.
4. Com um grupo de abas não visível: ele aparece em `tabs.query({})`?
5. Selecionar 3 abas com ⌘-clique → **Selecionadas**: `highlighted` funciona?
6. Janela privada aberta com a extensão permitida/não permitida: `incognito` aparece? (o PoC ignora privadas)
7. **Janela atual** com "Fechar após confirmação" e `MOCK_FAIL=0.3`: só as confirmadas fecham? As com falha ficam?
8. Durante a captura, navegar uma das abas para outra URL: ela fica aberta?
9. `fetch` para `http://127.0.0.1:4399` funciona a partir da extensão (http em localhost)? E para a URL pública
   (https) do rickOS, se houver?
10. Fechar e reabrir o Safari: a extensão continua ativa? (esperado: não, sem assinatura)
11. Assinar com a equipe pessoal (Xcode → Signing & Capabilities → Team = Apple ID pessoal) e repetir o item 10.

### Caminho B (automação)
> **2026-12-01:** nenhum teste automatizado contra o Safari real, nem com janela "descartável": um script de teste pegou `windows[0]` (a janela da frente do usuário, não a recém-criada) e fechou uma janela real. A automação se valida com executor falso (`server/links/__tests__/safari.test.ts`); o roteiro abaixo é só para o **usuário** executar manualmente, se quiser.

1. Com uma janela privada **descartável** aberta, listar janelas (só id/índice/quantidade): confirmar que a janela
   privada aparece na lista e que, portanto, a escolha explícita de janelas antes da leitura é obrigatória.
2. Com grupos de abas: confirmar que só o grupo visível é lido.
3. Numa janela **descartável** criada pelo teste (abas de `example.com`), fechar por script depois de revalidar
   janela (id), posição, URL e título: funciona sem afetar as outras? Mover/duplicar uma aba durante o teste deve
   impedir o fechamento dela.
4. Rodar a partir do processo do rickOS desktop (Electron) e do `dev:web`: a permissão de Automação é pedida a quem?
   (Electron/Node/Terminal)

## Desenho de segurança (vale para A e B)

- Captura só de `http`/`https`; páginas de extensão, `about:`, `file:` e afins ficam de fora (contadas na prévia).
- Nada de conteúdo, cookies, formulários, histórico. No caminho B, só `URL`, `name`, posição e janela.
- Prévia obrigatória antes de salvar quando a captura tem mais de uma aba; destino padrão Inbox; opção "salvar como
  sessão".
- Fechar é opcional, desligado por padrão, e só para itens com `ok` do servidor **depois** do `COMMIT` + `saveDb()`.
  Antes de fechar, relê a aba: se a URL mudou ou a aba sumiu/mudou de posição, não fecha.
- Nada vai para a IA. Captura conta como operação convencional (CA-IA-0).
- Caminho A: chave de captura própria, revogável, válida só em `/api/links/capture`; rate limit; corpo ≤ 1 MB,
  ≤ 500 itens; permissões mínimas no manifest (`tabs`, `activeTab`, `storage`, host do rickOS).
- Indicador "abas fechadas pela integração": só o que a própria integração fechou e reportou.

## Fontes

- Apple, *Running your Safari web extension* (configuração "Allow unsigned extensions" se desfaz ao fechar o
  Safari): https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension
- Apple Developer Forums, *tabs.query only returns tabs with urls to which the user granted access*:
  https://developer.apple.com/forums/thread/660646 e *browser.tabs API not working as expected*:
  https://developer.apple.com/forums/thread/662167
- Apple Developer Forums, *Allow unsigned safari web extensions permanently*: https://developer.apple.com/forums/thread/700059
- Apple, *Distributing your Safari web extension*: https://developer.apple.com/documentation/safariservices/distributing-your-safari-web-extension
- Dicionário de scripting do Safari 26.5 (`sdef /Applications/Safari.app`), lido localmente.
