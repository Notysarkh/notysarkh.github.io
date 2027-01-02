# Publier l'appli Android (2.0, Capacitor)

Depuis la 2.0, l'appli Google Play est une vraie appli Android (Capacitor), et non plus le site dans Chrome (TWA).
Même nom de paquet (`io.github.notysarkh.mediamwa`) et même clé d'envoi : c'est une **mise à jour** de la même appli.

## Ce que fait GitHub (tout seul)

À chaque envoi sur `main`, l'action « Appli Android » (`.github/workflows/android.yml`) fabrique deux fichiers,
gardés 14 jours dans l'onglet **Actions** du dépôt (jamais dans le dépôt) :

- `mediamwa-<version>-non-signe.aab` : le fichier pour Google Play, **pas encore signé** ;
- `mediamwa-essai-<version>.apk` : l'appli d'essai (« MediaMwa essai »), qui s'installe à côté de l'appli Play.

L'action « Signer l'appli Android » (`.github/workflows/android-signer.yml`) signe le premier. Elle ne part que **quand tu la lances**, et n'envoie rien à Google.

## Mettre la clé dans GitHub (une seule fois)

La clé d'envoi sert seulement à envoyer l'appli : Google garde la clé de distribution. Si elle fuit ou se perd, on en demande une autre dans la
console Play (« Demander la réinitialisation de la clé d'importation »). Garde quand même ta copie : un secret GitHub ne se relit pas.

1. Dépôt → [Settings → Environments](https://github.com/Notysarkh/notysarkh.github.io/settings/environments) → **New environment** → `google-play` →
   Deployment branches and tags : **Selected branches and tags** → ajouter `main`. Les autres branches ne peuvent alors pas lire la clé.
2. Au même endroit, **Add environment secret** :

   | Secret                      | Contenu                                                                       |
   | --------------------------- | ----------------------------------------------------------------------------- |
   | `ANDROID_KEYSTORE_BASE64`   | le fichier `android.keystore`, en texte (commande ci-dessous)                 |
   | `ANDROID_KEYSTORE_PASSWORD` | son mot de passe                                                              |
   | `ANDROID_KEY_PASSWORD`      | seulement si la clé `android` a un mot de passe différent de celui du fichier |

   Dans PowerShell, pour copier le fichier en texte (remplacer le chemin), puis coller dans GitHub :

   ```
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("CHEMIN\android.keystore")) | Set-Clipboard
   ```

La clé et son mot de passe ne se collent jamais dans une discussion, un mail ou un fichier du dépôt.

## À chaque version (même depuis le téléphone)

1. [Actions → Signer l'appli Android](https://github.com/Notysarkh/notysarkh.github.io/actions/workflows/android-signer.yml) → **Run workflow**
   (branche `main`). Sans numéro, c'est la dernière construction réussie de « Appli Android » qui est signée.
2. [Releases](https://github.com/Notysarkh/notysarkh.github.io/releases) → le brouillon « Appli Android …, signée » → télécharge le `.aab`.
   Sur le téléphone, l'appli GitHub affiche à tort un brouillon vide : ouvre l'adresse dans Chrome, connecté à GitHub.
   **Ne touche pas à « Publish release »** : en brouillon, toi seul le vois. Le brouillon d'avant s'efface à chaque signature.
3. Console Play → **Tests → Test interne** → Créer une version → envoie le .aab → installe-la sur ton téléphone.
4. Si tout va bien : **Test fermé** → Promouvoir la version (pas besoin de renvoyer le fichier).

L'action vérifie que la clé est bien celle que Google Play connaît, puis relit le fichier signé. À chaque PR, `scripts/ci/android-signing-dry-run.sh`
essaie la signature avec de fausses clés. Essayé avec la vraie clé les 27 et 28/12/2026. L'envoi à la console Play depuis un téléphone reste à confirmer.

## Secours : signer sur le PC

Télécharge `appli-play-aab-non-signe` (Actions → « Appli Android » → Artifacts), décompresse-le, puis dans ce dossier :

```
jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore CHEMIN\android.keystore mediamwa-<version>-non-signe.aab android
```

`jarsigner` est dans le Java installé par Bubblewrap (`%USERPROFILE%\.bubblewrap\jdk\…\bin\`), ou dans Android Studio (`jbr\bin\`).
Le fichier est signé sur place.

## À vérifier dans la console Play (une seule fois)

- **Sécurité des données** : réponses à jour dans [FICHE-PLAY.md](google-play/FICHE-PLAY.md), partie 5. L'appli utilise la **caméra** (scan, photos). La lecture sans clé se fait **sur le
  téléphone** (ML Kit) : rien n'est envoyé pour ça.
- **Services de premier plan** (Contenu de l'application, avant le premier envoi qui contient la notification de
  recherche) : Google demande de déclarer le type « Synchronisation des données » (`dataSync`).
  - Cas d'usage : **Transfert réseau : importation ou téléchargement**.
  - Description à coller : « L'utilisateur lance lui-même une recherche en ligne pour compléter les fiches de sa
    collection (image, genre, année, prix). La recherche peut durer plusieurs dizaines de minutes ; une notification
    montre l'avancement et permet de l'arrêter. »
  - Conséquence si c'est interrompu : « La recherche s'arrête et les fiches restent incomplètes jusqu'à la
    prochaine ouverture de l'appli. »
  - **Vidéo obligatoire** (lien, par exemple YouTube non répertorié) : ouvrir À remplir, toucher « Tout
    compléter », réduire l'appli, montrer la notification qui avance, toucher « Arrêter ».
- Le numéro de version (versionCode) augmente tout seul à chaque construction (minutes depuis le 1/1/2026).

## Passage des testeurs (ancienne appli → 2.0)

La nouvelle appli a son propre stockage : au premier lancement, elle est vide. Sur l'accueil, « J'ai une sauvegarde »,
puis **« Elle est restée dans Chrome (ancienne appli) »**. Chrome s'ouvre sur `notysarkh.github.io/#/transfert`, on touche
« Envoyer vers l'appli », on choisit « MediaMwa », on vérifie, on valide. Rien ne passe par un serveur.
Les clés (Claude, Discogs…) ne voyagent jamais : l'appli dit lesquelles retaper.
Secours : une sauvegarde faite avant (Réglages > Sauvegarde et export), puis « J'ai un fichier de sauvegarde ».
