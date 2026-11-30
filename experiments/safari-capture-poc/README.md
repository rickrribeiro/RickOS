# PoC: rickOS Capture (Safari)

**Prova de conceito da L0 do Links V2. Não é código de produção** e não é importada por `src/`, `server/` nem
`electron/`. Análise completa e checklist de testes manuais em
[`docs/links/safari-capture.md`](../../docs/links/safari-capture.md).

| Arquivo | O que é |
|---|---|
| `extension/` | Safari Web Extension MV3 (popup): diagnóstico do que `tabs.query` entrega; salvar aba atual, selecionadas, janela, todas; fechar só abas confirmadas cuja URL não mudou |
| `build.sh` | gera o projeto Xcode **fora do repositório** (padrão `$TMPDIR/rickos-capture-poc`) com `safari-web-extension-converter`, corrige o bundle id e compila sem assinatura |
| `mock-server.mjs` | servidor sem dependências e sem banco (porta 4399): responde por item, simula falhas (`MOCK_FAIL`), idempotência por `captureId`, CORS só para origens de extensão |
| `applescript/listar-abas.js` | alternativa sem extensão (JXA): lista URL/título/posição das abas das janelas visíveis; não lê conteúdo, não fecha nada |

```bash
experiments/safari-capture-poc/build.sh                      # compila; abrir o .app indicado uma vez
node experiments/safari-capture-poc/mock-server.mjs          # em outro terminal
osascript -l JavaScript experiments/safari-capture-poc/applescript/listar-abas.js | head -c 400
```

O projeto Xcode gerado e o servidor de mentira nunca tocam no banco do rickOS.
