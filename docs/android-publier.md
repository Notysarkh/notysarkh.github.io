# Publier l'appli Android (2.0, Capacitor)

Depuis la 2.0, l'appli Google Play est une vraie appli Android (Capacitor), et non plus le site dans Chrome (TWA).
Même nom de paquet (`io.github.notysarkh.mediamwa`) et même clé d'envoi : c'est une **mise à jour** de la même appli.

## Ce que fait GitHub (tout seul)

À chaque envoi sur `main`, l'action « Appli Android » (`.github/workflows/android.yml`) fabrique deux fichiers,
gardés 14 jours dans l'onglet **Actions** du dépôt (jamais dans le dépôt) :

- `mediamwa-<version>-non-signe.aab` : le fichier pour Google Play, **pas encore signé** ;
- `mediamwa-essai-<version>.apk` : l'appli d'essai (« Mediamwa essai »), qui s'installe à côté de l'appli Play.

Le keystore ne va **jamais** sur GitHub : c'est toi qui signes, sur ton PC.

## Ce que tu fais (environ 5 minutes)

0. **Avant le premier `git pull` de la 2.0** : copie `android/android.keystore` en lieu sûr (il est hors git, il
   reste en place, mais une copie ne coûte rien).
1. GitHub → **Actions** → « Appli Android » → la dernière construction verte → **Artifacts** →
   `appli-play-aab-non-signe` → décompresse le .zip.
2. Ouvre un terminal dans ce dossier et signe (remplace `CHEMIN\android.keystore` par ton keystore) :

   ```
   jarsigner -sigalg SHA256withRSA -digestalg SHA-256 -keystore CHEMIN\android.keystore mediamwa-<version>-non-signe.aab android
   ```

   - Le mot de passe du keystore est demandé : **tape-le toi-même**.
   - `jarsigner` est dans le Java installé par Bubblewrap (`%USERPROFILE%\.bubblewrap\jdk\…\bin\`), ou dans
     Android Studio (`jbr\bin\`).
   - Le fichier est signé sur place ; renomme-le `mediamwa-<version>.aab` pour t'y retrouver.
3. Console Play → **Tests → Test interne** → Créer une version → envoie le .aab → installe-la sur ton téléphone.
4. Si tout va bien : **Test fermé** → Promouvoir la version (pas besoin de renvoyer le fichier).

## À vérifier dans la console Play (une seule fois)

- **Sécurité des données** : l'appli utilise la **caméra** (scan, photos). La lecture sans clé se fait **sur le
  téléphone** (ML Kit) : rien n'est envoyé pour ça.
- **Services de premier plan** (Contenu de l'application, avant le premier envoi qui contient la notification de
  recherche) : Google demande de déclarer le type « Synchronisation des données » (`dataSync`).
  - Cas d'usage : **Transfert réseau : importation ou téléchargement**.
  - Description à coller : « L'utilisateur lance lui-même une recherche en ligne pour compléter les fiches de sa
    collection (image, genre, année, prix). La recherche peut durer plusieurs dizaines de minutes ; une notification
    montre l'avancement et permet de l'arrêter. »
  - Conséquence si c'est interrompu : « La recherche s'arrête et les fiches restent incomplètes jusqu'à la
    prochaine ouverture de l'appli. »
  - **Vidéo obligatoire** (lien, par exemple YouTube non répertorié) : ouvrir Infos manquantes, toucher « Tout
    compléter », réduire l'appli, montrer la notification qui avance, toucher « Arrêter ».
- Le numéro de version (versionCode) augmente tout seul à chaque construction (minutes depuis le 1/1/2026).

## Passage des testeurs (ancienne appli → 2.0)

La nouvelle appli a son propre stockage : au premier lancement, elle est vide et propose
**« Récupérer ma collection »**. Chrome s'ouvre sur `notysarkh.github.io/#/transfert`, on touche
« Envoyer vers l'appli », on choisit « Mediamwa », on vérifie, on valide. Rien ne passe par un serveur.
Les clés (Claude, Discogs…) ne voyagent jamais : l'appli dit lesquelles retaper.
Secours : une sauvegarde faite avant (Réglages > Sauvegarde et export), puis « J'ai un fichier de sauvegarde ».
