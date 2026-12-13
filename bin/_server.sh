# Shared helpers for bin/rickos-* (sourced, not executed).
# Starts the rickOS server in the background when it isn't running yet.
#
# Fase 1: estes scripts rodam o servidor A PARTIR DO CHECKOUT (recompilam quando as fontes mudam), então são
# ferramentas de Development: pasta sintética e porta 4320 por padrão (server/ambiente.ts). O uso pessoal com
# os dados reais é o Stable, instalado fora do checkout (scripts/release/, docs/operacao/stable.md).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PORT="${RICKOS_PORT:-4320}"
export RICKOS_PORT="$PORT"
if [ "${RICKOS_ENV:-development}" = "stable" ]; then
  echo "✗ bin/rickos-* rodam o checkout (Development); o Stable usa o lançador do release." >&2
  exit 1
fi
URL="http://127.0.0.1:${PORT}"
LOG_DIR="${HOME}/Library/Logs/rickOS"
PID_FILE="${LOG_DIR}/server.pid"
mkdir -p "$LOG_DIR"

# Node from nvm/homebrew even when launched outside an interactive shell.
if ! command -v node >/dev/null 2>&1; then
  export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
  # shellcheck disable=SC1091
  [ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fi

server_up() {
  curl -fsS --max-time 1 "${URL}/api/health" 2>/dev/null | grep -q '"channels"'
}

# Rebuild the web front + server when the build is missing or older than the sources.
needs_build() {
  local stamp="${ROOT}/dist-server/main.js"
  [ -f "$stamp" ] && [ -f "${ROOT}/dist/index.html" ] || return 0
  [ -n "$(find "${ROOT}/server" "${ROOT}/shared" "${ROOT}/src" "${ROOT}/public" "${ROOT}/index.html" -newer "$stamp" -type f -print -quit 2>/dev/null)" ]
}

# PID of a server started by these scripts (empty if the port belongs to the app / npm run dev).
script_server_pid() {
  [ -f "$PID_FILE" ] || return 0
  local pid
  pid="$(awk '{print $1}' "$PID_FILE")"
  if ps -p "$pid" -o command= 2>/dev/null | grep -q "dist-server/main.js"; then echo "$pid"; fi
}

# Uma busca no Chrome (Skyscanner) em andamento: reiniciar agora a perderia.
server_busy() {
  curl -fsS --max-time 1 "${URL}/api/health" 2>/dev/null | grep -q '"busy":true'
}

# Desliga um PID e ESPERA ele sair (um servidor que fica vivo sem a porta continua
# gravando no mesmo banco que o próximo). Depois de 12 s, força.
stop_pid() {
  local pid="$1"
  kill "$pid" 2>/dev/null || return 0
  for _ in $(seq 1 48); do
    kill -0 "$pid" 2>/dev/null || return 0
    sleep 0.25
  done
  echo "• o servidor ${pid} não saiu em 12 s — forçando" >&2
  kill -9 "$pid" 2>/dev/null
  sleep 0.5
}

build_stamp() {
  stat -f %m "${ROOT}/dist-server/main.js" 2>/dev/null || echo 0
}

# The running script server was started from an older build than the one on disk.
running_is_stale() {
  [ -f "$PID_FILE" ] || return 1
  [ "$(awk '{print $2}' "$PID_FILE")" != "$(build_stamp)" ]
}

ensure_server() {
  cd "$ROOT" || exit 1
  if server_up; then
    local pid
    pid="$(script_server_pid)"
    if [ -n "$pid" ] && { needs_build || running_is_stale; } && server_busy; then
      echo "• há uma busca no Chrome em andamento — a versão nova entra quando você rodar de novo depois que ela terminar"
      echo "✓ servidor já rodando em ${URL}"
      return 0
    elif [ -n "$pid" ] && { needs_build || running_is_stale; }; then
      echo "… código mudou: reiniciando o servidor com a versão nova"
      stop_pid "$pid"
    else
      if [ -z "$pid" ] && needs_build; then
        echo "• servidor rodando é do TimeTracker.app ou do npm run dev — feche-o para usar a versão nova"
      fi
      echo "✓ servidor já rodando em ${URL}"
      return 0
    fi
  fi
  if needs_build; then
    echo "… compilando a versão web (log: ${LOG_DIR}/build.log)"
    if ! npm run build:web >"${LOG_DIR}/build.log" 2>&1; then
      echo "✗ falha no build — veja ${LOG_DIR}/build.log" >&2
      exit 1
    fi
  fi
  echo "… subindo o servidor (log: ${LOG_DIR}/server.log)"
  nohup node "${ROOT}/dist-server/main.js" >>"${LOG_DIR}/server.log" 2>&1 &
  echo "$! $(build_stamp)" >"$PID_FILE"
  for _ in $(seq 1 40); do
    server_up && break
    sleep 0.25
  done
  if ! server_up; then
    echo "✗ o servidor não respondeu — veja ${LOG_DIR}/server.log" >&2
    exit 1
  fi
  echo "✓ servidor rodando em ${URL}"
}
