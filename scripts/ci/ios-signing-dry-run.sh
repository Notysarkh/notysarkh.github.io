#!/bin/bash
# Essaie la préparation de la signature avec un FAUX certificat et un FAUX profil, fabriqués ici puis jetés : aucun compte Apple.
# Marche sur Linux (vérifications) et sur un Mac (trousseau, projet Xcode, outil d'envoi). Lancé à chaque PR par ios.yml.
set -euo pipefail
cd "$(dirname "$0")/../.."
ID=io.github.notysarkh.mediamwa
WORK="$(mktemp -d)"
export RUNNER_TEMP="$WORK" IOS_TEAM_ID=ESSAI12345 IOS_DIST_CERT_PASSWORD=local-test-placeholder

openssl req -x509 -newkey rsa:2048 -nodes -days 60 -keyout "$WORK/key.pem" -out "$WORK/cert.pem" \
  -subj "/UID=ESSAI12345/CN=Apple Distribution: Prenom Essai (ESSAI12345)/OU=ESSAI12345/O=Prenom Essai/C=FR" \
  -addext "keyUsage=critical,digitalSignature" -addext "extendedKeyUsage=critical,codeSigning" 2>/dev/null
# « -legacy » d'abord, comme le demande docs/ios-publier.md ; l'openssl d'Apple ne connaît pas cette option.
openssl pkcs12 -export -legacy -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -out "$WORK/dist.p12" -passout env:IOS_DIST_CERT_PASSWORD 2>/dev/null ||
  openssl pkcs12 -export -inkey "$WORK/key.pem" -in "$WORK/cert.pem" -out "$WORK/dist.p12" -passout env:IOS_DIST_CERT_PASSWORD
openssl x509 -in "$WORK/cert.pem" -outform der -out "$WORK/cert.der"

# make_profile <identifiant de l'appli> : un profil App Store signé par le faux certificat, en base 64.
make_profile() {
  python3 - "$WORK/cert.der" "$1" >"$WORK/profile.plist" <<'PY'
import datetime, plistlib, sys
now = datetime.datetime(*datetime.datetime.now(datetime.timezone.utc).timetuple()[:6])
plistlib.dump({
    "Name": "Essai", "UUID": "00000000-0000-0000-0000-000000000000", "TeamIdentifier": ["ESSAI12345"],
    "ExpirationDate": now + datetime.timedelta(days=60), "DeveloperCertificates": [open(sys.argv[1], "rb").read()],
    "Entitlements": {"application-identifier": f"ESSAI12345.{sys.argv[2]}", "get-task-allow": False},
}, sys.stdout.buffer)
PY
  openssl smime -sign -nodetach -binary -outform der -signer "$WORK/cert.pem" -inkey "$WORK/key.pem" -in "$WORK/profile.plist" 2>/dev/null | base64 | tr -d '\n'
}
IOS_DIST_CERT_P12_BASE64="$(base64 <"$WORK/dist.p12" | tr -d '\n')"
IOS_PROFILES_BASE64="$(make_profile "$ID")"
export IOS_DIST_CERT_P12_BASE64 IOS_PROFILES_BASE64

python3 scripts/ci/ios_signing.py "$WORK/signing" >"$WORK/log.txt" || { cat "$WORK/log.txt"; exit 1; }
# Le journal est public : le nom du titulaire ne doit apparaître que dans la demande de masquage.
if grep -v '^::add-mask::' "$WORK/log.txt" | grep -q "Prenom"; then echo "::error::le nom du titulaire est affiché"; exit 1; fi
grep -qx '::add-mask::Prenom Essai' "$WORK/log.txt" || { echo "::error::le nom du titulaire n'est pas masqué"; exit 1; }
grep -v '^::add-mask::' "$WORK/log.txt"
grep -q "\"$ID\"" "$WORK/signing/profiles.json"

# Ce qui doit être refusé.
if IOS_DIST_CERT_PASSWORD=faux python3 scripts/ci/ios_signing.py "$WORK/refus" >/dev/null 2>&1; then echo "::error::mauvais mot de passe accepté"; exit 1; fi
if IOS_TEAM_ID=AUTRE12345 python3 scripts/ci/ios_signing.py "$WORK/refus" >/dev/null 2>&1; then echo "::error::autre équipe acceptée"; exit 1; fi
if IOS_PROFILES_BASE64="$(make_profile '*')" python3 scripts/ci/ios_signing.py "$WORK/refus" >/dev/null 2>&1; then echo "::error::profil trop large accepté"; exit 1; fi
echo "Certificat et profil : vérifiés, et les mauvais sont refusés"

if [ "$(uname)" = Darwin ]; then
  bash scripts/ci/ios-keychain.sh install
  security find-identity -p codesigning "$WORK/signing.keychain-db" | grep -q "Apple Distribution" || { echo "::error::certificat absent du trousseau"; exit 1; }
  cp -R ios "$WORK/ios"
  gem list -i xcodeproj >/dev/null || gem install xcodeproj --no-document
  TEAM_ID="$IOS_TEAM_ID" PROFILES_JSON="$(cat "$WORK/signing/profiles.json")" ruby scripts/ci/ios-manual-signing.rb "$WORK/ios/App/App.xcodeproj"
  grep -q 'PROVISIONING_PROFILE_SPECIFIER = Essai' "$WORK/ios/App/App.xcodeproj/project.pbxproj"
  plutil -lint "$WORK/ios/App/App.xcodeproj/project.pbxproj"
  xcrun altool --help 2>&1 | grep -E -- '--(api-key-subject|api-key|apiKey|api-issuer|upload-app|upload-package)' | sort -u | head -20
  xcrun altool --help 2>&1 | grep -q -- '--api-key-subject' || { echo "::error::altool ne connaît pas --api-key-subject"; exit 1; }
  security list-keychains -d user -s "$HOME/Library/Keychains/login.keychain-db"
  bash scripts/ci/ios-keychain.sh remove
fi
rm -rf "$WORK"
echo "Essai à blanc réussi"
