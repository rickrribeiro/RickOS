#!/bin/bash
# Wrapper do laboratório de Estudos: grava EXATAMENTE o que o motor enviou ao CLI e o que voltou,
# e repassa os mesmos argumentos ao binário real (RICKOS_LAB_REAL). Só é usado pelo laboratório
# (codex_command/claudeCommand do banco temporário); nunca pela produção.
#   RICKOS_LAB_CAPTURA  pasta da execução (args, cwd, stdin, stdout, stderr, schema, exit)
#   RICKOS_LAB_REAL     caminho do binário real (codex ou claude)
set -o pipefail
dir="${RICKOS_LAB_CAPTURA:?RICKOS_LAB_CAPTURA não definido}"
real="${RICKOS_LAB_REAL:?RICKOS_LAB_REAL não definido}"
mkdir -p "$dir"
printf '%s\0' "$@" > "$dir/args.bin"
pwd > "$dir/cwd.txt"
prev=""
for a in "$@"; do
  if [ "$prev" = "--output-schema" ] && [ -f "$a" ]; then cp "$a" "$dir/schema.json"; fi
  prev="$a"
done
tee "$dir/stdin.txt" | "$real" "$@" 2> >(tee "$dir/stderr.txt" >&2) | tee "$dir/stdout.txt"
code=$?
echo "$code" > "$dir/exit.txt"
exit "$code"
