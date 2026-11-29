# Fontes congeladas do Learning Engine

Prompts, contratos e instruções-base usados em produção pelo Estudo guiado, preservados **byte a byte**.

- `prompts/`, `contratos/`, `instrucoes-base/`: as fontes. Nunca edite uma fonte; uma versão nova é um arquivo novo.
- `proveniencia/`: diffs que derivam cada versão da anterior, propostas e rascunhos do planejamento por fases.
- `PROVENIENCIA.json`: origem, base, diff e SHA-256 de cada fonte.
- `SHA256SUMS`: hashes de todos os arquivos desta pasta, conferidos pelos testes.

`shared/prompts/estudos/v2/externos.gerado.ts` é gerado a partir daqui por `npx tsx server/estudos/v2/gerarExternos.ts`. O teste `v2-contratos` confere que o gerado bate com as fontes. O código de produção nunca lê arquivos do laboratório (`server/estudos/lab/`).
