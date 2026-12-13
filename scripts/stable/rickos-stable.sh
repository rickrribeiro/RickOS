#!/bin/sh
# Lançador do rickOS Stable: roda o release apontado por <instalação>/atual com a configuração de
# <instalação>/stable.json. Copiado para <release>/bin/ pelo preparar.mjs; use <instalação>/atual/bin/rickos-stable.
set -eu
AQUI="$(cd "$(dirname "$0")" && pwd -P)"
RELEASE="$(dirname "$AQUI")"
INST="$(cd "$(dirname "$0")/../.." && pwd)"
[ -f "$INST/stable.json" ] || { echo "[rickos-stable] $INST/stable.json ausente" >&2; exit 1; }
cd "$RELEASE"
exec node -e '
const fs = require("fs"); const { spawn } = require("child_process")
const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
const env = { ...process.env, RICKOS_ENV: "stable", RICKOS_DATA_DIR: c.dataDir, RICKOS_PORT: String(c.port), RICKOS_HOST: c.host || "127.0.0.1" }
if (c.tokenArquivo) env.RICKOS_TOKEN = fs.readFileSync(c.tokenArquivo, "utf8").trim()
const f = spawn(process.execPath, ["dist-server/main.js"], { env, stdio: "inherit" })
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => f.kill(s))
f.on("exit", (code, sig) => process.exit(code ?? (sig ? 1 : 0)))
' "$INST/stable.json"
