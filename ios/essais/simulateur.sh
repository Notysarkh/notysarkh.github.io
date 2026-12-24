#!/bin/bash
# Essais dans le simulateur d'iPhone (voir README.md). À lancer sur un Mac, après « npm run ios:prepare », la construction
# et « node ios/essais/construire.mjs ».
#   simulateur.sh sonde               vérifications de l'intérieur de l'appli (lecture de photos, bases, anti-robot…)
#   simulateur.sh parcours            sauvegarde en quittant l'appli, puis parcours joués au doigt (ParcoursTests.swift)
#   simulateur.sh captures fr|en      les 8 captures de la fiche App Store
set -uo pipefail
cd "$(dirname "$0")/../.."
MODE="$1"
LANGUAGE="${2:-fr}"
DEVICE="${SIMULATEUR:-iPhone 17 Pro Max}"
PRODUCTS=ios/App/build/Build/Products/Debug-iphonesimulator
ID=io.github.notysarkh.mediamwa
OUT=ios/essais/sortie
mkdir -p "$OUT/journal" "$OUT/images"
[ "$LANGUAGE" = en ] && { LANGUAGE_TAG=en-GB LOCALE=en_GB; } || { LANGUAGE_TAG=fr-FR LOCALE=fr_FR; }

say() { echo "[$(date +%H:%M:%S)] $*"; }
# macOS n'a pas « timeout » : limite <secondes> commande…
limit() { perl -e 'alarm shift; exec @ARGV or die' "$@"; }

if ! xcrun simctl list devices booted | grep -q "$DEVICE ("; then
  say "Démarrage de $DEVICE"
  limit 60 xcrun simctl boot "$DEVICE"
  limit 300 xcrun simctl bootstatus "$DEVICE" -b | tail -2
fi
say "Prêt"
limit 90 xcrun simctl ui "$DEVICE" appearance light
limit 90 xcrun simctl status_bar "$DEVICE" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 --operatorName ""

# Installe une copie de l'appli avec un script d'essai glissé dans la page, puis la lance. Journal : $OUT/journal/<nom>.txt
start_with() {
  local name="$1" app="$OUT/$1.app"
  LOG="$OUT/journal/$name.txt"
  rm -rf "$app"
  cp -R "$PRODUCTS/App.app" "$app"
  cp -R "$OUT/$name/." "$app/public/"
  sed -i '' "s#</body>#<script type=\"module\" src=\"/$name.js\"></script></body>#" "$app/public/index.html"
  grep -q "$name.js" "$app/public/index.html" || say "ATTENTION : script non glissé dans la page"
  codesign --force --sign - "$app"
  limit 60 xcrun simctl uninstall "$DEVICE" "$ID"
  limit 120 xcrun simctl install "$DEVICE" "$app"
  say "Appli installée ($name)"
  # Le simulateur oublie parfois de lancer l'appli (journal vide) : on recommence.
  for try in 1 2 3; do
    : >"$LOG"
    xcrun simctl launch --terminate-running-process --console-pty "$DEVICE" "$ID" -AppleLanguages "($LANGUAGE_TAG)" -AppleLocale "$LOCALE" >"$LOG" 2>&1 &
    local pid=$!
    for _ in $(seq 1 45); do
      [ -s "$LOG" ] && return 0
      sleep 1
    done
    say "L'appli n'a pas démarré (essai $try)"
    kill "$pid" 2>/dev/null
  done
}
# Attend une ligne du journal : attends <texte> <secondes>
wait_for() {
  for _ in $(seq 1 "$2"); do
    grep -qE "$1" "$LOG" && return 0
    sleep 1
  done
  say "Rien vu pour « $1 » en $2 s. Journal :"
  head -c 5000 "$LOG"
  return 1
}
shot() { limit 14 xcrun simctl io "$DEVICE" screenshot --type=png "$OUT/images/$1.png" >/dev/null 2>&1; }
# Les images reviennent dans le journal de GitHub (en base 64) : on peut les récupérer sans télécharger d'archive.
print_image() {
  sips -s format jpeg -s formatOptions "${2:-80}" ${3:+-Z "$3"} "$OUT/images/$1.png" --out "$OUT/images/$1.jpg" >/dev/null
  echo "IMAGE DEBUT $1"
  base64 -b 6000 -i "$OUT/images/$1.jpg" | sed 's/^/IMG64 /'
  echo "IMAGE FIN $1"
}

case "$MODE" in
sonde)
  start_with sonde
  wait_for "SONDE FIN" 200
  shot sonde
  limit 30 xcrun simctl terminate "$DEVICE" "$ID"
  grep -oE "SONDE (OK|KO|\?|FIN).*" "$LOG"
  print_image sonde 60 1000
  # Un site qui répond « clé fausse » sans autoriser la lecture de sa réponse : la même chose pour le site web que pour l'iPhone ?
  for url in "https://api.discogs.com/database/search?q=test&token=local-test-placeholder" "https://api.discogs.com/releases/249504" \
    "https://api.rawg.io/api/games?search=test&key=local-test-placeholder"; do
    for origin in https://notysarkh.github.io capacitor://notysarkh.github.io; do
      echo "ORIGINE $origin ${url%%\?*} : $(curl -s -m 20 -o /dev/null -D - -H "Origin: $origin" "$url" | tr -d '\r' | grep -iE '^(HTTP|access-control-allow-origin)' | tr '\n' ' ')"
    done
  done
  grep -q "SONDE FIN" "$LOG" && ! grep -q "SONDE KO" "$LOG"
  ;;
captures)
  start_with captures
  for name in 1-accueil 2-photo 3-livres 4-ranger 5-brocante 6-manques 7-prets 8-partager; do
    wait_for "CAPTURE PRETE $name" 200 || break
    shot "$LANGUAGE-$name"
    say "$name"
  done
  grep -oE "CAPTURE(S)? (RATEE|ERREUR).*" "$LOG"
  for f in "$OUT/images/$LANGUAGE"-*.png; do [ -f "$f" ] && print_image "$(basename "$f" .png)" 92; done
  ! grep -qE "CAPTURE(S)? (RATEE|ERREUR)" "$LOG" && grep -q "PRETE 8-partager" "$LOG"
  ;;
parcours)
  # 1. L'appli remplie passe à l'arrière-plan : elle doit écrire sa copie de secours toute seule.
  start_with captures
  wait_for "CAPTURE PRETE 1-accueil" 200 || exit 1
  limit 60 xcrun simctl launch "$DEVICE" com.apple.Preferences
  sleep 8
  DATA=$(limit 30 xcrun simctl get_app_container "$DEVICE" "$ID" data)
  COPY=$(find "$DATA" -path "*backup/mediamwa.json" | head -1)
  [ -n "$COPY" ] || { say "KO : pas de sauvegarde en quittant l'appli"; find "$DATA/Documents" "$DATA/Library" -maxdepth 2; exit 1; }
  say "OK : sauvegarde écrite en quittant l'appli : ${COPY#"$DATA"/} ($(wc -c <"$COPY") octets)"
  cp "$COPY" "$OUT/sauvegarde.json"
  # 2. Téléphone neuf : l'appli réinstallée ne trouve que cette copie (ce que fait la sauvegarde iCloud de l'iPhone).
  limit 60 xcrun simctl uninstall "$DEVICE" "$ID"
  limit 120 xcrun simctl install "$DEVICE" "$PRODUCTS/App.app"
  DATA=$(limit 30 xcrun simctl get_app_container "$DEVICE" "$ID" data)
  mkdir -p "$DATA/$(dirname "${COPY#*/data/Containers/Data/Application/*/}")"
  cp "$OUT/sauvegarde.json" "$DATA/${COPY#*/data/Containers/Data/Application/*/}"
  say "Parcours joués au doigt"
  rm -rf "$OUT/parcours.xcresult"
  (cd ios/App && xcodebuild test-without-building -project App.xcodeproj -scheme App -destination "platform=iOS Simulator,name=$DEVICE" \
    -derivedDataPath build -resultBundlePath "../essais/sortie/parcours.xcresult" 2>&1) >"$OUT/journal/parcours.txt"
  RESULT=$?
  grep -E "Test Case|error:|\*\*" "$OUT/journal/parcours.txt" | head -40
  xcrun xcresulttool export attachments --path "$OUT/parcours.xcresult" --output-path "$OUT/pieces" >/dev/null
  i=0
  for f in "$OUT"/pieces/*.png "$OUT"/pieces/*.jpg "$OUT"/pieces/*.jpeg "$OUT"/pieces/*.heic; do
    [ -f "$f" ] || continue
    i=$((i + 1))
    [ $i -le 14 ] || break
    sips -s format png "$f" --out "$OUT/images/parcours-$i.png" >/dev/null
    print_image "parcours-$i" 60 1000
  done
  grep -E "exportedFileName|suggestedHumanReadableName" "$OUT/pieces/manifest.json" | head -40
  exit $RESULT
  ;;
esac
