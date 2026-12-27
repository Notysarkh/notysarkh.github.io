#!/bin/bash
# Signe un .aab pour Google Play : android-sign.sh <non-signe.aab> <signe.aab>
# Lancé par android-signer.yml ; essayé avec une fausse clé par android-signing-dry-run.sh.
# Le journal est PUBLIC et le certificat contient un nom : la sortie des outils Java n'est donc jamais affichée.
set -euo pipefail
IN="$1"
OUT="$2"
# Empreinte de la clé d'envoi connue de Google Play (aussi dans public/.well-known/assetlinks.json).
EXPECTED="${ANDROID_UPLOAD_SHA256:-34:B4:27:A4:1C:77:54:B6:D0:C1:F9:EB:7E:D6:B1:BE:23:E6:14:10:56:5F:F7:B8:BD:79:F2:8B:65:01:0A:BA}"
KEY_ALIAS=android

fail() {
  echo "::error::$1"
  exit 1
}

[ -n "${ANDROID_KEYSTORE_BASE64:-}" ] || fail "Secret ANDROID_KEYSTORE_BASE64 absent de l'environnement google-play."
[ -n "${ANDROID_KEYSTORE_PASSWORD:-}" ] || fail "Secret ANDROID_KEYSTORE_PASSWORD absent de l'environnement google-play."
# Facultatif : seulement si la clé a un autre mot de passe que le fichier.
export ANDROID_KEY_PASSWORD="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"

umask 077
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
STORE="$WORK/upload.keystore"

printf '%s' "$ANDROID_KEYSTORE_BASE64" | tr -d ' \r\n' | base64 -d >"$STORE" 2>/dev/null ||
  fail "ANDROID_KEYSTORE_BASE64 n'est pas le texte complet du fichier de clé : à recopier."

keytool -J-Duser.language=en -exportcert -alias "$KEY_ALIAS" -keystore "$STORE" -storepass:env ANDROID_KEYSTORE_PASSWORD \
  -file "$WORK/cert.der" >"$WORK/log.txt" 2>&1 || {
  grep -qi "password was incorrect" "$WORK/log.txt" && fail "ANDROID_KEYSTORE_PASSWORD n'est pas le bon mot de passe."
  grep -qi "does not exist" "$WORK/log.txt" && fail "Ce fichier de clé ne contient pas la clé « $KEY_ALIAS »."
  fail "Fichier de clé illisible : ANDROID_KEYSTORE_BASE64 est à recopier."
}
FOUND="$(sha256sum "$WORK/cert.der" | cut -d' ' -f1 | tr 'a-f' 'A-F' | sed 's/../&:/g; s/:$//')"
[ "$FOUND" = "$EXPECTED" ] || fail "Ce n'est pas la clé d'envoi connue de Google Play : mauvais fichier de clé."
echo "Clé reconnue."

jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore "$STORE" \
  -storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD \
  -signedjar "$WORK/signed.aab" "$IN" "$KEY_ALIAS" >"$WORK/log.txt" 2>&1 ||
  fail "Signature refusée : si la clé a son propre mot de passe, l'ajouter dans ANDROID_KEY_PASSWORD."

# Relit le fichier signé, comme le fera Google Play.
jarsigner -J-Duser.language=en -verify "$WORK/signed.aab" >"$WORK/log.txt" 2>&1 && grep -q "jar verified" "$WORK/log.txt" ||
  fail "Le fichier signé ne passe pas la vérification."
keytool -J-Duser.language=en -printcert -jarfile "$WORK/signed.aab" >"$WORK/log.txt" 2>&1 || fail "Signature illisible."
grep -qF "$EXPECTED" "$WORK/log.txt" || fail "Le fichier n'est pas signé avec la bonne clé."
mv "$WORK/signed.aab" "$OUT"
echo "Fichier signé et vérifié."
