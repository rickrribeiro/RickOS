#!/usr/bin/env bash
# Gera o projeto Xcode do PoC (fora do repositório) e compila sem assinatura.
#   experiments/safari-capture-poc/build.sh [pasta-de-saída]
# O projeto gerado NUNCA é commitado: só a pasta extension/ é a fonte.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${1:-${TMPDIR:-/tmp}/rickos-capture-poc}"
APP="rickOS Capture PoC"
BID="local.rickos.capture.poc"

rm -rf "$OUT"; mkdir -p "$OUT"
xcrun safari-web-extension-converter "$HERE/extension" \
  --project-location "$OUT" --app-name "$APP" --bundle-identifier "$BID" \
  --macos-only --swift --no-open --no-prompt --force

# O conversor (Xcode 26.6) deriva o bundle id do app a partir do nome e quebra o
# prefixo exigido para o .appex embutido. Corrige para "$BID".
PBX="$OUT/$APP/$APP.xcodeproj/project.pbxproj"
sed -i '' "s/PRODUCT_BUNDLE_IDENTIFIER = \"local.rickos.capture.rickOS-Capture-PoC\";/PRODUCT_BUNDLE_IDENTIFIER = $BID;/" "$PBX"

xcodebuild -project "$OUT/$APP/$APP.xcodeproj" -scheme "$APP" -configuration Debug \
  -derivedDataPath "$OUT/dd" CODE_SIGN_IDENTITY="-" CODE_SIGNING_REQUIRED=NO build | tail -3
echo "App: $OUT/dd/Build/Products/Debug/$APP.app"
