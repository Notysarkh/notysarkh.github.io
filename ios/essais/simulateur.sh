#!/bin/bash
# Essais dans le simulateur d'iPhone (voir README.md). À lancer sur un Mac, après « npm run ios:prepare ».
# Arguments : dossier de l'appli construite (Debug-iphonesimulator), nom du simulateur.
set -uo pipefail
cd "$(dirname "$0")/../.."
PRODUCTS="$1"
DEVICE="${2:-iPhone 17 Pro Max}"
ID=io.github.notysarkh.mediamwa
OUT=ios/essais/sortie
mkdir -p "$OUT/journal"

xcrun simctl boot "$DEVICE" 2>/dev/null
xcrun simctl bootstatus "$DEVICE" -b >/dev/null

# Copie de l'appli avec un script d'essai glissé dans la page.
with_script() {
  local name="$1" app="$OUT/$1.app"
  rm -rf "$app"
  cp -R "$PRODUCTS/App.app" "$app"
  cp -R "$OUT/$name/" "$app/public/"
  sed -i '' "s#</body>#<script type=\"module\" src=\"/$name.js\"></script></body>#" "$app/public/index.html"
  codesign --force --sign - "$app" 2>/dev/null
  xcrun simctl uninstall "$DEVICE" "$ID" 2>/dev/null
  xcrun simctl install "$DEVICE" "$app"
}

echo "== Sonde =="
with_script sonde
xcrun simctl launch --console-pty "$DEVICE" "$ID" -AppleLanguages "(fr)" -AppleLocale fr_FR >"$OUT/journal/sonde.txt" 2>&1 &
for _ in $(seq 1 60); do
  grep -q "SONDE FIN" "$OUT/journal/sonde.txt" && break
  sleep 3
done
xcrun simctl io "$DEVICE" screenshot --type=jpeg "$OUT/journal/sonde.jpg" >/dev/null 2>&1
xcrun simctl terminate "$DEVICE" "$ID"
grep -oE "SONDE (OK|KO|\?|FIN).*" "$OUT/journal/sonde.txt" || { echo "La sonde n'a rien dit :"; head -c 6000 "$OUT/journal/sonde.txt"; }

echo "== Fin =="
grep -q "SONDE FIN" "$OUT/journal/sonde.txt" && ! grep -q "SONDE KO" "$OUT/journal/sonde.txt"
