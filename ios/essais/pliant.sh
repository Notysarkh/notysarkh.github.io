#!/bin/bash
# Essai sur un iPhone Duo simulé (l'iPhone pliant), déjà démarré : HINGE_DEVICE est son identifiant, et la commande « hinge »
# (artemnovichkov/hinge, licence MIT) le plie, le déplie et le tourne. Xcode n'a pas de commande pour ça.
#   pliant.sh                    chaque écran dans chaque position, puis plier et déplier en cours d'usage
#   pliant.sh captures fr|en     les 8 captures de la fiche App Store, téléphone ouvert
set -uo pipefail
cd "$(dirname "$0")/../.."
DEVICE="$HINGE_DEVICE"
PRODUCTS=ios/App/build/Build/Products/Debug-iphonesimulator
ID=io.github.notysarkh.mediamwa
OUT=ios/essais/sortie
MODE="${1:-essai}"
[ "${2:-fr}" = en ] && LANGUAGE_TAG=en-GB LOCALE=en_GB || LANGUAGE_TAG=fr-FR LOCALE=fr_FR
mkdir -p "$OUT/journal" "$OUT/images"
. ios/essais/commun.sh

N=0
IMAGES=()
# Donne un ordre à la page (voir pliant.ts) et affiche sa réponse : ordre '"ecran":"/scan"'
order() {
  N=$((N + 1))
  echo "{\"n\":$N${1:+,$1}}" >"$ORDERS.tmp" && mv "$ORDERS.tmp" "$ORDERS"
  wait_for "PLIANT FAIT $N " 40 && ANSWER=$(grep -E "PLIANT FAIT $N " "$LOG" | tail -1 | sed 's/.*PLIANT FAIT [0-9]* | //')
}
field() { echo "$ANSWER" | tr '|' '\n' | sed -n "s/^ *$1=//p" | sed 's/ *$//'; }
shot() { limit 40 hinge screenshot "$OUT/images/$1.png" >/dev/null; }
picture() { shot "$1" && IMAGES+=("$1"); }
# pose <nom> : plié, plié en largeur, déplié (deux sens), à moitié plié
pose() {
  case "$1" in
  plie) hinge close --wait && hinge orient portrait ;;
  plie-largeur) hinge close --wait && hinge orient landscape-left ;;
  deplie-largeur) hinge open --wait && hinge orient portrait ;;
  deplie-hauteur) hinge open --wait && hinge orient landscape-left ;;
  moitie) hinge orient portrait && hinge 130 --wait ;;
  esac || say "ATTENTION : la pose $1 n'a pas été confirmée"
  sleep 2
}
KO=0
check() { if [ "$2" = "$3" ]; then echo "OK $1 : $2"; else echo "KO $1 : « $2 » puis « $3 »"; KO=1; fi; }

limit 60 xcrun simctl ui "$DEVICE" appearance light
limit 60 xcrun simctl status_bar "$DEVICE" override --time 9:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3 --operatorName ""
if [ "$MODE" = captures ]; then
  pose deplie-hauteur
  take_captures "duo-$2"
  exit $?
fi

start_with pliant
wait_for "PLIANT PRET" 240 || exit 1
ORDERS="$(limit 30 xcrun simctl get_app_container "$DEVICE" "$ID" app)/public/ordre.json"

# 1. Chaque écran dans chaque position : rien ne déborde, et une image pour regarder.
for p in plie plie-largeur deplie-largeur deplie-hauteur moitie; do
  pose "$p"
  for s in / /collection fiche /scan /brocante; do
    order "\"ecran\":\"$s\",\"defiler\":0" || { KO=1; continue; }
    echo "$p $s | $ANSWER"
    [ "$(field deborde)" = 0 ] || { echo "KO $p $s déborde"; KO=1; }
    picture "duo-$p-$(basename "$s" | tr -d /)"
  done
done

# 2. Plier et déplier en cours d'usage : même écran, même recherche, même endroit de la liste, sans relancer l'appli.
pose deplie-largeur
order '"ecran":"/collection","defiler":700'
FIRST="$(field premier)" SESSION="$(field session)"
echo "avant | $ANSWER"
for p in plie deplie-largeur deplie-hauteur plie moitie; do
  pose "$p"
  order
  echo "$p | $ANSWER"
  check "appli pas relancée ($p)" "$SESSION" "$(field session)"
  check "même écran ($p)" "#/collection" "$(field ecran)"
  case "$(field visibles)" in
  *";$FIRST;"*) echo "OK même endroit de la liste ($p) : « $FIRST » toujours à l'écran" ;;
  *) echo "KO même endroit de la liste ($p) : « $FIRST » n'est plus à l'écran"; KO=1 ;;
  esac
done
order '"chercher":"le","defiler":0'
QUERY="$(field recherche)"
pose deplie-largeur
order
check "recherche gardée" "$QUERY" "$(field recherche)"

for i in "${IMAGES[@]}"; do print_image "$i" 70 1000; done
grep -E "PLIANT ERREUR" "$LOG"
exit $KO
