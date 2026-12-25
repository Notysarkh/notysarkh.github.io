# Fonctions communes à simulateur.sh et pliant.sh (variables attendues : DEVICE, PRODUCTS, ID, OUT, LANGUAGE_TAG, LOCALE).
say() { echo "[$(date +%H:%M:%S)] $*"; }
# macOS n'a pas « timeout » : limite <secondes> commande…
limit() { perl -e 'alarm shift; exec @ARGV or die' "$@"; }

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
# Les images reviennent dans le journal de GitHub (en base 64) : on peut les récupérer sans télécharger d'archive.
print_image() {
  sips -s format jpeg -s formatOptions "${2:-80}" ${3:+-Z "$3"} "$OUT/images/$1.png" --out "$OUT/images/$1.jpg" >/dev/null
  echo "IMAGE DEBUT $1"
  base64 -b 6000 -i "$OUT/images/$1.jpg" | sed 's/^/IMG64 /'
  echo "IMAGE FIN $1"
}
# Les 8 captures de la fiche App Store (captures.ts), par la fonction « shot » du script : take_captures <début du nom des images>
take_captures() {
  start_with captures
  # La toute première photo est lente : on en prend une pour rien.
  shot reglage
  for name in 1-accueil 2-photo 3-livres 4-ranger 5-brocante 6-manques 7-prets 8-partager; do
    wait_for "CAPTURE PRETE $name" 200 || break
    shot "$1-$name"
    # Photo prise trop tard : l'appli montrait déjà l'écran suivant.
    grep -q "CAPTURE SUIVANTE $name" "$LOG" && echo "CAPTURE RATEE $name (trop tard)" >>"$LOG"
    say "$name"
  done
  grep -oE "CAPTURE(S)? (RATEE|ERREUR).*" "$LOG"
  for f in "$OUT/images/$1"-*.png; do [ -f "$f" ] && print_image "$(basename "$f" .png)" 92; done
  ! grep -qE "CAPTURE(S)? (RATEE|ERREUR)" "$LOG" && grep -q "PRETE 8-partager" "$LOG"
}
