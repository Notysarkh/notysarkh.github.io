#!/bin/bash
# Essais dans le simulateur d'iPhone (voir README.md). À lancer sur un Mac, après « npm run ios:prepare », la construction
# et « node ios/essais/construire.mjs ».
#   simulateur.sh sonde               vérifications de l'intérieur de l'appli (lecture de photos, bases, anti-robot…)
#   simulateur.sh parcours            sauvegarde en quittant l'appli, puis parcours joués au doigt (ParcoursTests.swift)
#   simulateur.sh captures fr|en      les 8 captures de la fiche App Store
#   simulateur.sh ipad                sur un iPad : debout, couché, puis dans une petite fenêtre (IpadTests)
# SIMULATEUR choisit le modèle, PREFIXE le début du nom des captures (« ipad- »).
set -uo pipefail
cd "$(dirname "$0")/../.."
MODE="$1"
LANGUAGE="${2:-fr}"
MODEL="${SIMULATEUR:-iPhone 18 Pro Max}"
# Le même modèle existe pour plusieurs versions d'iOS : on prend la plus récente.
DEVICE=$(xcrun simctl list devices available | grep "$MODEL (" | tail -1 | grep -oE '[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}')
[ -n "$DEVICE" ] || { echo "Pas de simulateur $MODEL"; xcrun simctl list devices available; exit 1; }
PRODUCTS=ios/App/build/Build/Products/Debug-iphonesimulator
ID=io.github.notysarkh.mediamwa
OUT=ios/essais/sortie
mkdir -p "$OUT/journal" "$OUT/images"
[ "$LANGUAGE" = en ] && { LANGUAGE_TAG=en-GB LOCALE=en_GB; } || { LANGUAGE_TAG=fr-FR LOCALE=fr_FR; }

. ios/essais/commun.sh

# iPad : la barre du haut affiche la date dans la langue du système. On la règle avant de démarrer (les tests lisent les
# Réglages en anglais).
if [ -n "${PREFIXE:-}" ]; then
  [ "$MODE" = ipad ] && SYSTEM=en-GB || SYSTEM="$LANGUAGE_TAG"
  PREFS="$HOME/Library/Developer/CoreSimulator/Devices/$DEVICE/data/Library/Preferences"
  if [ "$(plutil -extract AppleLanguages.0 raw "$PREFS/.GlobalPreferences.plist" 2>/dev/null)" != "$SYSTEM" ]; then
    limit 90 xcrun simctl shutdown "$DEVICE" 2>/dev/null
    mkdir -p "$PREFS"
    defaults write "$PREFS/.GlobalPreferences.plist" AppleLanguages -array "$SYSTEM"
    defaults write "$PREFS/.GlobalPreferences.plist" AppleLocale "${SYSTEM/-/_}"
    say "Langue du système : $SYSTEM"
  fi
fi
if ! xcrun simctl list devices booted | grep -q "$DEVICE"; then
  say "Démarrage de $MODEL"
  limit 60 xcrun simctl boot "$DEVICE"
  limit 300 xcrun simctl bootstatus "$DEVICE" -b | tail -2
fi
say "Prêt"
limit 90 xcrun simctl ui "$DEVICE" appearance light
limit 90 xcrun simctl status_bar "$DEVICE" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 --operatorName ""

shot() { limit 42 xcrun simctl io "$DEVICE" screenshot --type=png "$OUT/images/$1.png" >/dev/null 2>&1; }
# Toutes les 20 s, note ce que fait l'appli : si un essai échoue, on saura si son écran était figé, et par quoi.
watch_app() {
  while sleep 20; do
    local pid
    pid=$(pgrep -f "/App.app/App( |$)" | tail -1)
    [ -n "$pid" ] && limit 15 sample "$pid" 1 -file "$OUT/releves/$(date +%H%M%S).txt" >/dev/null 2>&1
  done
}
# Après un échec : la fin du journal des tests, et quel programme a planté s'il y en a un (l'appli, ou l'outil de test).
explain_failure() {
  echo "ECHEC fin du journal :"
  tail -40 "$OUT/journal/parcours.txt" | cut -c1-400
  for f in "$OUT"/releves/*.txt; do
    [ -f "$f" ] || continue
    echo "RELEVE $(basename "$f" .txt)"
    grep -m1 -A 28 "Thread_.*main-thread" "$f" | cut -c1-170
  done
  for f in "$OUT"/pieces/*.ips; do
    [ -f "$f" ] || continue
    echo "PLANTAGE $(head -1 "$f" | cut -c1-600)"
    tail -n +2 "$f" | node -e '
      const r = JSON.parse(require("fs").readFileSync(0, "utf8"));
      console.log("PLANTAGE", JSON.stringify({ procName: r.procName, launched: r.procLaunch, crashed: r.captureTime, exception: r.exception, termination: r.termination, asi: r.asi }).slice(0, 3000));
      const thread = (r.threads || [])[r.faultingThread] || { frames: [] };
      for (const x of thread.frames.slice(0, 25)) console.log("PLANTAGE  ", ((r.usedImages || [])[x.imageIndex] || {}).name, x.symbol || x.imageOffset);
    '
  done
}
# Joue une classe de tests (ParcoursTests.swift), et rend ses images et ses notes dans le journal : play <classe>
play() {
  say "Joué au doigt : $1"
  rm -rf "$OUT/parcours.xcresult" "$OUT/pieces" "$OUT/releves"
  mkdir -p "$OUT/releves"
  watch_app &
  local watcher=$!
  (cd ios/App && xcodebuild test-without-building -project App.xcodeproj -scheme App -destination "platform=iOS Simulator,id=$DEVICE" \
    -only-testing:"AppUITests/$1" -derivedDataPath build -resultBundlePath "../essais/sortie/parcours.xcresult" 2>&1) >"$OUT/journal/parcours.txt"
  local result=$? i=0
  kill "$watcher" 2>/dev/null
  grep -E "Test Case|error:|\*\*" "$OUT/journal/parcours.txt" | head -40
  xcrun xcresulttool export attachments --path "$OUT/parcours.xcresult" --output-path "$OUT/pieces" >/dev/null
  for f in "$OUT"/pieces/*.png "$OUT"/pieces/*.jpg "$OUT"/pieces/*.jpeg "$OUT"/pieces/*.heic; do
    [ -f "$f" ] || continue
    i=$((i + 1))
    [ $i -le 30 ] || break
    sips -s format png "$f" --out "$OUT/images/parcours-$i.png" >/dev/null
    echo "IMAGE parcours-$i = $(basename "$f")"
    print_image "parcours-$i" 60 1000
  done
  grep -hsE "^NOTE " "$OUT"/pieces/*.txt | sort
  [ $result -eq 0 ] || explain_failure
  grep -E "exportedFileName|suggestedHumanReadableName" "$OUT/pieces/manifest.json" | head -80
  return $result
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
  take_captures "${PREFIXE:-}$LANGUAGE"
  ;;
ipad)
  # Remplit la collection, puis joue les tests sur cette copie de l'appli : elle affiche ses mesures (pliant.ts).
  start_with pliant
  wait_for "PLIANT PRET" 240 || exit 1
  rm -rf "$PRODUCTS/App.app"
  cp -R "$OUT/pliant.app" "$PRODUCTS/App.app"
  play IpadTests
  exit $?
  ;;
parcours)
  # 1. L'appli remplie passe à l'arrière-plan : elle doit écrire sa copie de secours toute seule.
  start_with captures
  wait_for "CAPTURE PRETE 1-accueil" 200 || exit 1
  limit 60 xcrun simctl launch "$DEVICE" com.apple.Preferences
  sleep 8
  DATA=$(limit 30 xcrun simctl get_app_container "$DEVICE" "$ID" data)
  COPY=$(find "$DATA" -path "*backup/mediamwa.json" | head -1)
  # Ce que l'appli a vu en partant (captures.ts) : pause reçue ou non, temps de vie à l'arrière-plan, erreurs.
  grep -E "ESSAI|rror" "$LOG" | cut -c1-300 | tail -60
  if [ -z "$COPY" ]; then
    say "KO : pas de sauvegarde en quittant l'appli"
    # Seulement en retard, ou perdue ? Et l'appli se rattrape-t-elle une fois rouverte (sauvegarde 20 s après l'ouverture) ?
    sleep 15
    find "$DATA" -path "*backup*" | sed 's/^/15 s plus tard : /'
    limit 60 xcrun simctl launch "$DEVICE" "$ID"
    sleep 40
    find "$DATA" -path "*backup*" | sed "s/^/Appli rouverte : /"
    exit 1
  fi
  say "OK : sauvegarde écrite en quittant l'appli : ${COPY#"$DATA"/} ($(wc -c <"$COPY") octets)"
  cp "$COPY" "$OUT/sauvegarde.json"
  # 2. Téléphone neuf : l'appli réinstallée ne trouve que cette copie (ce que fait la sauvegarde iCloud de l'iPhone).
  limit 60 xcrun simctl uninstall "$DEVICE" "$ID"
  limit 120 xcrun simctl install "$DEVICE" "$PRODUCTS/App.app"
  DATA=$(limit 30 xcrun simctl get_app_container "$DEVICE" "$ID" data)
  mkdir -p "$DATA/$(dirname "${COPY#*/data/Containers/Data/Application/*/}")"
  cp "$OUT/sauvegarde.json" "$DATA/${COPY#*/data/Containers/Data/Application/*/}"
  play ParcoursTests
  exit $?
  ;;
esac
