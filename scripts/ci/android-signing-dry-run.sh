#!/bin/bash
# Essaie android-sign.sh avec de FAUSSES clés, fabriquées ici puis jetées. Lancé à chaque PR par verifier.yml.
set -euo pipefail
cd "$(dirname "$0")/../.."
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
export ANDROID_KEYSTORE_PASSWORD=local-test-placeholder
unset ANDROID_KEY_PASSWORD

# make_store <fichier> <alias> <format> <mot de passe de la clé>
make_store() {
  keytool -genkeypair -keystore "$1" -alias "$2" -storetype "$3" -storepass "$ANDROID_KEYSTORE_PASSWORD" -keypass "$4" \
    -keyalg RSA -keysize 2048 -validity 30 -dname "CN=Prenom Essai, C=FR" >/dev/null 2>&1
}
print_of() {
  keytool -exportcert -keystore "$1" -alias "$2" -storepass "$ANDROID_KEYSTORE_PASSWORD" 2>/dev/null |
    sha256sum | cut -d' ' -f1 | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//'
}
sign() { bash scripts/ci/android-sign.sh "$WORK/in.aab" "$WORK/out.aab" >"$WORK/log.txt" 2>&1; }
no_name() { if grep -q "Prenom" "$WORK/log.txt"; then echo "::error::le nom du certificat est affiché"; exit 1; fi; }
accept() {
  rm -f "$WORK/out.aab"
  sign || { cat "$WORK/log.txt"; echo "::error::refusé à tort : $1"; exit 1; }
  no_name
  [ -s "$WORK/out.aab" ] || { echo "::error::pas de fichier signé : $1"; exit 1; }
  echo "accepté : $1"
}
# refuse <cas> <texte attendu dans le message>
refuse() {
  rm -f "$WORK/out.aab"
  if sign; then echo "::error::accepté à tort : $1"; exit 1; fi
  no_name
  [ ! -e "$WORK/out.aab" ] || { echo "::error::fichier laissé après un refus : $1"; exit 1; }
  grep -qF "$2" "$WORK/log.txt" || { cat "$WORK/log.txt"; echo "::error::mauvais message : $1"; exit 1; }
  echo "refusé : $1"
}

# Un .aab est une archive zip : un petit suffit.
python3 -c 'import sys, zipfile; zipfile.ZipFile(sys.argv[1], "w").writestr("base/essai.txt", "essai" * 1000)' "$WORK/in.aab"

make_store "$WORK/p12" android PKCS12 "$ANDROID_KEYSTORE_PASSWORD"
ANDROID_KEYSTORE_BASE64="$(base64 <"$WORK/p12")"
ANDROID_UPLOAD_SHA256="$(print_of "$WORK/p12" android)"
export ANDROID_KEYSTORE_BASE64 ANDROID_UPLOAD_SHA256
accept "clé au format PKCS12"
ANDROID_KEYSTORE_PASSWORD=faux refuse "mauvais mot de passe" "pas le bon mot de passe"
ANDROID_KEYSTORE_BASE64="" refuse "clé absente" "ANDROID_KEYSTORE_BASE64 absent"
ANDROID_KEYSTORE_BASE64="pas du base64 !" refuse "texte abîmé" "à recopier"
ANDROID_KEYSTORE_BASE64="$(head -c 900 "$WORK/p12" | base64)" refuse "texte coupé" "à recopier"
# Sans l'empreinte d'essai, c'est la vraie qui est attendue.
ANDROID_UPLOAD_SHA256="" refuse "autre clé que celle de Google Play" "mauvais fichier de clé"

make_store "$WORK/autre" autre PKCS12 "$ANDROID_KEYSTORE_PASSWORD"
ANDROID_KEYSTORE_BASE64="$(base64 <"$WORK/autre")" refuse "autre nom de clé" "ne contient pas la clé"

make_store "$WORK/jks" android JKS autre-placeholder
ANDROID_KEYSTORE_BASE64="$(base64 <"$WORK/jks")"
ANDROID_UPLOAD_SHA256="$(print_of "$WORK/jks" android)"
refuse "mot de passe de la clé différent" "ANDROID_KEY_PASSWORD"
ANDROID_KEY_PASSWORD=autre-placeholder accept "clé au format JKS, avec son propre mot de passe"
