#!/bin/bash
# Installe le certificat et les profils de signature sur le Mac de GitHub, puis les retire.
#   ios-keychain.sh install    après ios_signing.py, qui a tout déposé dans $RUNNER_TEMP/signing
#   ios-keychain.sh remove
# Les journaux de ce dépôt sont publics : aucun nom n'est affiché, seulement le nombre d'identités trouvées.
set -euo pipefail
KEYCHAIN="$RUNNER_TEMP/signing.keychain-db"
# Xcode 16 et plus récent lisent le second dossier, les plus anciens le premier.
FOLDERS=("$HOME/Library/MobileDevice/Provisioning Profiles" "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles")

case "$1" in
install)
  PASSWORD="$(uuidgen)"
  security create-keychain -p "$PASSWORD" "$KEYCHAIN"
  security set-keychain-settings -lut 21600 "$KEYCHAIN"
  security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
  security import "$RUNNER_TEMP/signing/dist.p12" -P "$IOS_DIST_CERT_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security -f pkcs12 -k "$KEYCHAIN"
  security set-key-partition-list -S apple-tool:,apple: -k "$PASSWORD" "$KEYCHAIN" >/dev/null
  # Le trousseau d'origine reste dans la liste, sinon le Mac ne trouve plus rien d'autre.
  security list-keychains -d user -s "$KEYCHAIN" "$HOME/Library/Keychains/login.keychain-db"
  echo "Identités de signature : $(security find-identity -p codesigning "$KEYCHAIN" | grep -m1 -oE '[0-9]+ identities found'), dont valides : $(security find-identity -v -p codesigning "$KEYCHAIN" | grep -oE '[0-9]+ valid')"
  for folder in "${FOLDERS[@]}"; do
    mkdir -p "$folder"
    cp "$RUNNER_TEMP"/signing/*.mobileprovision "$folder"/
  done
  ;;
remove)
  for profile in "$RUNNER_TEMP"/signing/*.mobileprovision; do
    for folder in "${FOLDERS[@]}"; do rm -f "$folder/$(basename "$profile")"; done
  done
  security delete-keychain "$KEYCHAIN" || true
  rm -rf "$RUNNER_TEMP/signing" "$RUNNER_TEMP/export-options.plist"
  ;;
esac
