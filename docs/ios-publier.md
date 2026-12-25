# Publier l'appli iPhone et iPad

L'appli iPhone et iPad (une seule appli) est la même que l'appli Android : le code de Mediamwa, dans une appli Capacitor (`ios/`). Elle est publiée sur le
compte développeur Apple d'un ami (« le titulaire »). Ce guide sépare ce que fait chacun, sans échanger de mot de passe.

**Jamais dans ce dépôt, qui est public** : le nom du titulaire, son numéro d'équipe, ses certificats, ses clés.

|                       | Le titulaire du compte        | L'auteur de Mediamwa                         |
| --------------------- | ----------------------------- | -------------------------------------------- |
| Une fois              | crée l'appli, invite l'auteur | remplit la fiche, les textes et les captures |
| À chaque version      | rien                          | lance l'envoi sur GitHub, teste (TestFlight) |
| Pour la mise en vente | donne son accord              | envoie au contrôle d'Apple, puis publie      |

## 1. Le titulaire, une seule fois (environ 30 minutes)

1. Vérifier sur [developer.apple.com/account](https://developer.apple.com/account) que l'abonnement est actif, et accepter les contrats en attente.
2. [Certificates, Identifiers & Profiles → Identifiers](https://developer.apple.com/account/resources/identifiers/list) → **+** → App IDs → App :
   - Description `Mediamwa`, Bundle ID **explicit** : `io.github.notysarkh.mediamwa` ;
   - aucune « capability » à cocher.
3. [App Store Connect → Apps](https://appstoreconnect.apple.com/apps) → **+** → Nouvelle app : valeurs dans
   [FICHE-APP-STORE.md](app-store/FICHE-APP-STORE.md), partie 1.
   Si le nom « Mediamwa » est déjà pris, essayer `Mediamwa : ma collection`.
4. [Utilisateurs et accès](https://appstoreconnect.apple.com/access/users) → **+** → l'adresse de l'auteur, rôle **Gestionnaire d'app**, accès limité à **Mediamwa**.
   Laisser décochés l'accès aux certificats et les rapports : ils annuleraient cette limite. Laisser coché « Générer des clés API individuelles ».
   L'auteur se connecte avec son propre compte Apple. Il ne voit ni les autres applis, ni les certificats.
5. Mediamwa → Informations sur l'app → **Règlement sur les services numériques** : déclarer son statut (professionnel ou non).

## 2. Signer et envoyer une version

GitHub prête un Mac, construit l'appli, la signe et l'envoie à TestFlight (`.github/workflows/ios-testflight.yml`). Le titulaire prête un certificat
et un profil : le profil ne marche **que pour Mediamwa**. Il ne donne ni son mot de passe, ni une clé de son équipe, ni l'accès à son portail développeur.

### Le titulaire prépare la signature (une fois par an)

1. **Certificat**, un nouveau rien que pour Mediamwa. Sur un ordinateur avec OpenSSL :

   ```
   openssl genrsa -out mediamwa.key 2048
   openssl req -new -key mediamwa.key -out mediamwa.csr -subj "/emailAddress=ADRESSE_DU_COMPTE_APPLE/CN=Mediamwa CI/C=PAYS"
   ```

   [Certificates](https://developer.apple.com/account/resources/certificates/list) → **+** → Apple Distribution → déposer `mediamwa.csr`, télécharger `distribution.cer`. Puis :

   ```
   openssl x509 -inform der -in distribution.cer -out mediamwa.pem
   openssl pkcs12 -export -legacy -inkey mediamwa.key -in mediamwa.pem -out mediamwa.p12
   ```

   Choisir un mot de passe. `-legacy` est pour OpenSSL 3 et plus : sans lui, le Mac peut refuser le fichier.

2. **Profil** : [Profiles](https://developer.apple.com/account/resources/profiles/list) → **+** → Distribution → App Store Connect → `io.github.notysarkh.mediamwa` → ce certificat →
   nom `Mediamwa` (sans nom de personne) → télécharger le `.mobileprovision`.
3. Transmettre à l'auteur, par un moyen sûr : le numéro d'équipe, `mediamwa.p12`, son mot de passe (à part) et le profil. Ne pas envoyer `mediamwa.key`.

Le certificat et le profil durent un an. Pour tout arrêter : révoquer ce certificat et retirer l'auteur. Le reste du compte n'en dépend pas.

### L'auteur range les clés dans GitHub (une fois)

1. [App Store Connect](https://appstoreconnect.apple.com) → son nom, en haut à droite → **Modifier le profil** → **Clé API individuelle** → Générer, puis télécharger le `.p8`
   (une seule fois possible). Rubrique absente : le titulaire doit cocher « Générer des clés API individuelles » pour lui.
2. Dépôt → [Settings → Environments](https://github.com/Notysarkh/notysarkh.github.io/settings/environments) → **New environment** → `testflight` → Deployment branches and tags :
   **Selected branches and tags** → ajouter `main`. Les autres branches ne peuvent alors pas lire les clés.
3. Au même endroit, **Add environment secret**, six fois :

   | Secret                     | Contenu                                           |
   | -------------------------- | ------------------------------------------------- |
   | `IOS_TEAM_ID`              | le numéro d'équipe (10 caractères)                |
   | `IOS_DIST_CERT_P12_BASE64` | le fichier `.p12`, en texte (commande ci-dessous) |
   | `IOS_DIST_CERT_PASSWORD`   | le mot de passe du `.p12`                         |
   | `IOS_PROFILES_BASE64`      | le `.mobileprovision`, en texte (même commande)   |
   | `IOS_ASC_KEY_ID`           | l'identifiant de la clé individuelle              |
   | `IOS_ASC_KEY_P8`           | tout le texte du `.p8`, ouvert avec le Bloc-notes |

   Dans PowerShell, pour copier un fichier en texte (remplacer le chemin), puis coller dans GitHub :

   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("C:\chemin\mediamwa.p12")) | Set-Clipboard
   ```

4. Effacer ces fichiers de l'ordinateur, ou les mettre dans un gestionnaire de mots de passe.

Ces clés ne se collent jamais dans une discussion, un mail ou un fichier du dépôt.

### À chaque version

[Actions → iOS TestFlight](https://github.com/Notysarkh/notysarkh.github.io/actions/workflows/ios-testflight.yml) → **Run workflow** (branche `main`). GitHub vérifie d'abord les clés sur
Linux. Si elles sont bonnes, il construit et envoie. Le numéro de construction augmente tout seul.

Le dépôt est public, donc ses journaux aussi : le nom du titulaire y est remplacé par `***`.

**Jamais essayé avec un vrai compte.** À chaque PR iPhone, `scripts/ci/ios-signing-dry-run.sh` essaie la préparation avec un faux certificat. Restent à voir : la vraie signature et
l'envoi. En cas d'échec :

| Message                                     | Cause probable                                                                                             |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| `missing secret`                            | un secret manque dans l'environnement `testflight`                                                         |
| `was not made for this certificate`         | le titulaire refait le profil avec le bon certificat                                                       |
| `no app record`                             | l'appli n'est pas créée dans App Store Connect, ou l'auteur n'y a pas accès                                |
| `altool` refuse la clé, demande un `issuer` | secours : mot de passe d'app du compte Apple de l'auteur, `altool --upload-app -u … -p @env:…` (à ajouter) |

### Secours : depuis le Mac du titulaire

Il faut **Xcode 27.1 ou plus récent** (donc macOS 26.6 ou plus récent) et Node.js 24. Avec un Xcode plus ancien, l'appli marche mais ne remplit
pas l'écran de l'iPhone Duo, le pliant ([Apple](https://developer.apple.com/documentation/technologyoverviews/preparing-your-app-for-iphone-duo)).

```
git clone https://github.com/Notysarkh/notysarkh.github.io.git mediamwa
cd mediamwa
npm ci
npm run ios:prepare
echo "DEVELOPMENT_TEAM = SON_NUMERO_D_EQUIPE" > ios/equipe.xcconfig
open ios/App/App.xcodeproj
```

Le numéro d'équipe (10 caractères) est sur [developer.apple.com/account](https://developer.apple.com/account), « Membership details ». Le fichier `equipe.xcconfig` reste sur le Mac.

Dans Xcode :

1. Réglages → Accounts : ajouter son compte Apple (une seule fois).
2. En haut, choisir **Any iOS Device (arm64)**.
3. Product → **Archive**.
4. Dans la fenêtre qui s'ouvre : **Distribute App → App Store Connect → Distribute**.

Pour les versions suivantes : `git pull`, `npm ci`, `npm run ios:prepare`, puis Archive. Le numéro de version avance tout seul.

## 3. TestFlight d'abord

1. La version apparaît dans App Store Connect → Mediamwa → **TestFlight**, en général en moins d'une heure.
2. **Test interne** : créer un groupe, y mettre l'auteur. Pas de contrôle d'Apple. Installer l'appli **TestFlight** sur l'iPhone.
3. Dérouler la liste ci-dessous.
4. **Test externe** (facultatif, amis) : Apple contrôle la première version, puis un lien public suffit.

### À vérifier sur un vrai iPhone

Le simulateur n'a pas de caméra : ces points n'ont **jamais** été essayés sur un appareil.

- [ ] Scanner un code-barres (livre, disque), de près et en faible lumière
- [ ] Mode rafale, lampe, son
- [ ] Photo d'une rangée de tranches, lue par le **Téléphone**
- [ ] La même, lue par **Claude** : l'accord est demandé, puis la lecture offerte marche
- [ ] Réglages → Sauvegarde : choisir un fichier dans **iCloud Drive**, ajouter un objet, quitter l'appli, vérifier la date du fichier
- [ ] Envoyer sa collection par WhatsApp ou Messages, puis l'ouvrir avec Mediamwa depuis un autre téléphone
- [ ] Imprimer une étiquette (ou l'enregistrer en PDF)
- [ ] Appui long sur l'icône : Scanner, Brocante, Chercher
- [ ] Lancer « Infos manquantes », verrouiller l'iPhone, revenir : la recherche reprend
- [ ] Mode sombre, et grande taille de texte
- [ ] Si quelqu'un a un iPad : scanner debout et couché, réduire l'appli à une fenêtre pendant un scan, imprimer, partager une collection
- [ ] Si quelqu'un a un iPhone Duo : ouvrir et fermer le téléphone pendant un scan, la caméra doit se rallumer toute seule

Différence avec Android : iOS **met en pause** une appli réduite après quelques secondes. Une longue recherche garde l'écran allumé, et reprend quand on revient.

## 4. Mise en vente

1. Remplir la fiche : tout est dans [FICHE-APP-STORE.md](app-store/FICHE-APP-STORE.md) (textes, captures, âge, confidentialité, notes pour le contrôle).
2. Choisir la version testée, **Publier manuellement**, puis **Ajouter au contrôle**.
3. En cas de refus : ne pas renvoyer la même version. Copier le message d'Apple dans une discussion avec Claude, et répondre dans App Store Connect.
4. Accepté : le titulaire donne son accord, puis **Publier**.

## 5. Avant de commencer : un accord écrit

Apple demande que l'appli soit envoyée par la personne qui en a les droits. Un message écrit suffit pour des amis. Modèle, à relire par vous deux
(ce n'est pas un document juridique vérifié) :

> Moi, [auteur], auteur de Mediamwa, j'autorise [titulaire] à publier l'appli Mediamwa sur l'App Store avec son compte développeur Apple,
> gratuitement, sans exclusivité, et à utiliser son nom, son icône et ses captures pour cela.
> Je reste propriétaire de l'appli et de son code. Je suis responsable de son contenu, de sa politique de confidentialité et des réponses aux utilisateurs.
> [Titulaire] peut retirer l'appli quand il ou elle le souhaite, en me prévenant [30] jours avant, sauf urgence ou demande d'Apple.
> Si je crée mon propre compte développeur, [titulaire] accepte de me transférer l'appli.
> Aucun de nous ne paie l'autre. Date, noms, accord des deux.

Garder cet échange hors de ce dépôt.

## 6. Changer de compte plus tard

App Store Connect sait **transférer** une appli : elle garde ses utilisateurs, ses notes et son identifiant. Il faut qu'au moins une version soit
sortie sur l'App Store, qu'aucune ne soit en cours de contrôle, et que les deux comptes aient accepté les derniers contrats
([conditions](https://developer.apple.com/help/app-store-connect/transfer-an-app/app-transfer-criteria/)).

## 7. Pour qui touche au code

- `npm run ios:prepare` : site → `ios/App/App/public`, version → `ios/version.xcconfig`. À lancer avant toute construction.
- `.github/workflows/ios-ipad.yml` : l'appli dans un iPad simulé, debout, couché et en petite fenêtre.
- `.github/workflows/ios-testflight.yml` : l'envoi à TestFlight, à la main. Ses outils sont dans `scripts/ci/`.
- `.github/workflows/ios.yml` : construit et essaie l'appli à chaque PR qui touche à l'iPhone, sans signature.
- Modules maison : `ios/App/App/*.swift`, un par besoin, derrière les mêmes noms que sur Android quand c'est possible.
- Essais et captures : [ios/essais/README.md](../ios/essais/README.md).
