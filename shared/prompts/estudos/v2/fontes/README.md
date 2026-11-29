# Fontes congeladas do Learning Engine

Prompts, contratos e instruções-base **vigentes** do Estudo guiado (uma versão por finalidade), preservados **byte a byte**.

- `prompts/`, `contratos/`, `instrucoes-base/`: as fontes. Nunca edite uma fonte; uma versão nova é um arquivo novo.
- `PROVENIENCIA.json`: situação (vigente ou aposentada), versão, SHA-256 da fonte, origem e base de cada versão; para as aposentadas e para o material de aprovação (propostas, rascunhos, piloto, diffs de derivação), o commit e o caminho no Git, a versão substituta e a cópia do laboratório quando houver. O `sha256` é o da fonte; o hash do prompt montado de cada execução fica em `study_v2_runs.promptSha256`.
- `SHA256SUMS`: hashes de todos os arquivos desta pasta, conferidos pelos testes.

`shared/prompts/estudos/v2/externos.gerado.ts` é gerado a partir daqui por `npx tsx server/estudos/v2/gerarExternos.ts`. O teste `v2-contratos` confere que o gerado bate com as fontes. O código de produção nunca lê arquivos do laboratório (`server/estudos/lab/`).
