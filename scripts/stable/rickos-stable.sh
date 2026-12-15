#!/bin/sh
# Lançador do rickOS Stable: roda o release apontado por <instalação>/atual com a configuração de
# <instalação>/stable.json. Copiado para <release>/bin/ pelo preparar.mjs; use <instalação>/atual/bin/rickos-stable.
#
# Node (determinístico; o LaunchAgent NÃO herda o PATH do nvm do terminal):
#   1. RICKOS_NODE, se definido: tem que ser compatível, senão recusa;
#   2. <instalação>/node (link fixado pelo promover.mjs / runtime.mjs): se existe, tem que ser compatível, senão recusa;
#   3. só se esse link não existe ou aponta para um Node removido (ex.: o nvm apagou a versão antiga): o primeiro
#      compatível entre `node` do PATH, /opt/homebrew/bin/node e /usr/local/bin/node, com AVISO no stderr.
# Compatível = Node 24 >= 24.15 e o mesmo ABI (process.versions.modules) registrado no build-info.json do release.
#   rickos-stable --qual-node   imprime o Node que seria usado e sai (0) ou explica por que nenhum serve (1).
# POSIX sh (macOS/Linux). No Windows, rode o mesmo comando final (node dist-server/main.js) com as variáveis.
set -eu
AQUI="$(cd "$(dirname "$0")" && pwd -P)"
RELEASE="$(dirname "$AQUI")"
INST="$(cd "$(dirname "$0")/../.." && pwd)"
ABI="$(sed -n 's/.*"modules": *"\([0-9][0-9]*\)".*/\1/p' "$RELEASE/build-info.json" 2>/dev/null | head -n 1)"

MOTIVO=""
compativel() {
  { [ -f "$1" ] && [ -x "$1" ]; } || { MOTIVO="$1: não existe ou não é executável"; return 1; }
  v="$("$1" -p 'process.versions.node + " " + process.versions.modules' 2>/dev/null)" || { MOTIVO="$1: não executou"; return 1; }
  ver="${v% *}"; abi="${v#* }"; maj="${ver%%.*}"; resto="${ver#*.}"; min="${resto%%.*}"
  case "$maj$min" in *[!0-9]*|'') MOTIVO="$1: versão ilegível ($v)"; return 1 ;; esac
  if [ "$maj" -ne 24 ] || [ "$min" -lt 15 ]; then MOTIVO="$1: Node $ver fora da faixa >=24.15.0 <25"; return 1; fi
  if [ -n "$ABI" ] && [ "$abi" != "$ABI" ]; then MOTIVO="$1: ABI $abi, o release foi construído com ABI $ABI"; return 1; fi
  return 0
}
falhar() {
  echo "[rickos-stable] $1" >&2
  echo "[rickos-stable] Fixe um Node 24 compatível: node <checkout>/scripts/stable/runtime.mjs --instalacao $INST --node <caminho do node>" >&2
  exit 1
}

NODE=""
if [ -n "${RICKOS_NODE:-}" ]; then
  compativel "$RICKOS_NODE" || falhar "RICKOS_NODE incompatível: $MOTIVO"
  NODE="$RICKOS_NODE"
elif [ -e "$INST/node" ]; then
  compativel "$INST/node" || falhar "$INST/node incompatível: $MOTIVO"
  NODE="$INST/node"
else
  TENTADOS=""
  for c in "$(command -v node 2>/dev/null || true)" /opt/homebrew/bin/node /usr/local/bin/node; do
    [ -n "$c" ] || continue
    if compativel "$c"; then NODE="$c"; break; fi
    TENTADOS="$TENTADOS; $MOTIVO"
  done
  [ -n "$NODE" ] || falhar "nenhum Node compatível ($INST/node ausente ou quebrado$TENTADOS)"
  echo "[rickos-stable] AVISO: $INST/node ausente ou quebrado; usando $NODE encontrado no sistema" >&2
fi

if [ "${1:-}" = "--qual-node" ]; then echo "$NODE"; exit 0; fi
[ -f "$INST/stable.json" ] || { echo "[rickos-stable] $INST/stable.json ausente" >&2; exit 1; }
cd "$RELEASE"
exec "$NODE" -e '
const fs = require("fs"); const { spawn } = require("child_process")
const c = JSON.parse(fs.readFileSync(process.argv[1], "utf8"))
const env = { ...process.env, RICKOS_ENV: "stable", RICKOS_DATA_DIR: c.dataDir, RICKOS_PORT: String(c.port), RICKOS_HOST: c.host || "127.0.0.1" }
if (c.tokenArquivo) env.RICKOS_TOKEN = fs.readFileSync(c.tokenArquivo, "utf8").trim()
const f = spawn(process.execPath, ["dist-server/main.js"], { env, stdio: "inherit" })
for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, () => f.kill(s))
f.on("exit", (code, sig) => process.exit(code ?? (sig ? 1 : 0)))
' "$INST/stable.json"
