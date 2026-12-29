# MediaMwa : consignes pour Claude Code

MediaMwa (anciens noms « Trieur à CD », puis « Mediamwa » jusqu’au 29/12/2026) est une appli web installable (PWA) qui sert à scanner, identifier, classer et ranger une collection : musique, livres et BD, films, jeux vidéo, jeux de société.
Tout tourne dans le navigateur. Il n'y a ni serveur ni compte : les données restent sur l'appareil.

- En ligne : https://notysarkh.github.io/. Chaque push sur `main` est publié en environ 2 minutes par `.github/workflows/deploy.yml`.
- Android : appli Google Play (Capacitor), dans `android/`. Le test fermé est en cours.
- iPhone et iPad : une seule appli Capacitor, dans `ios/`, à publier par un ami sur son compte Apple (`docs/ios-publier.md`). Rien de ce compte (nom, équipe, certificats, clés) ne va dans le dépôt.
- **Contexte complet** (historique, décisions, questions ouvertes, méthode) : [docs/contexte/README.md](docs/contexte/README.md). Lis-le avant une grosse tâche.

## Parler avec l'utilisateur

- Il n'est pas développeur. Il écrit en français et tutoie. Réponds en français simple, sans jargon.
- Il suit souvent les échanges depuis son téléphone (Remote Control). Les messages doivent donc être courts et se lire seuls.
- À la fin de chaque tâche, fais un bilan : **ce qui marche / ce qui a été testé / ce qui reste**. Signale clairement les hypothèses et ce qui n'a pas été vérifié.
- Pose les questions dans le message final, numérotées, chacune compréhensible sans contexte.
- Avant une grosse nouveauté, propose 2 ou 3 options (A/B/C) avec une recommandation, puis attends son choix.
- Écris le code en anglais. Les commentaires et les messages de commit sont en français.

## Règles qui ne se discutent pas

- **Clés API et mots de passe** : jamais dans le code, les sauvegardes ou les commits. Claude ne tape jamais les vraies clés ni les vrais mots de passe de l'utilisateur. En test, sur localhost et avec un profil de navigateur neuf, utiliser une fausse valeur (`local-test-placeholder`).
- **Keystore Android, `.apk`, `.aab`** : jamais dans le dépôt (déjà dans `.gitignore`), un journal ou une discussion. Seule exception, décidée le 27/12/2026 : la clé d'envoi et son mot de passe sont dans les secrets de l'environnement GitHub `google-play`, lus seulement par `android-signer.yml`. L'utilisateur les y met lui-même. Le `.aab` signé reste dans un brouillon de release, jamais dans un « artifact » (public).
- **Tests** : ne jamais effacer toute la table `settings`, seulement les clés créées par le test. Les données de test sont marquées et supprimées ensuite.
- **`public/maquettes/`** est temporaire et exclu de git. Tout fichier copié dedans (par exemple `seed-play.html`) est supprimé après usage.
- **Pas d'API de prix payantes** : Keepa et PriceCharting ont été refusés. Pas de faux User-Agent. Pas de contournement des protections d'un site.
- **Rien n'est ajouté à la collection sans validation** : l'utilisateur a refusé l'« ajout direct au scan sans Valider ».
- **Comptes, paiements, achats, console Google Play** : c'est l'utilisateur qui les fait. Les téléchargements demandent son accord.
- **Commits** : seulement quand l'utilisateur le demande, ou dans le flux habituel « je corrige, je vérifie, je publie » qu'il a validé pour ses demandes. Chaque message se termine par la ligne `Co-Authored-By` donnée par la session.
- **Le dépôt GitHub est PUBLIC** : aucune donnée personnelle (e-mail, nom complet, collection réelle) dans les fichiers versionnés.

## Avant chaque publication

Lance, dans cet ordre :

```
npm run format
npm run lint
npx vue-tsc -b
npx vitest run
npm run build && npm run e2e
```

- `vue-tsc` vérifie aussi les types des fichiers de test, et la CI échoue sinon.
- Ensuite : `git push`, puis `gh run watch <id> --exit-status` pour suivre la mise en ligne.
- Un nouveau test protège une donnée, un geste courant ou un bug déjà vu, et il devient rouge quand on casse ce qu'il protège ([docs/contexte/03-methode.md](docs/contexte/03-methode.md)).
- Vérifie à l'écran ce qui se voit : serveur de dev `trieur-cd` (port 5173, `.claude/launch.json`), ou Playwright (voir [docs/contexte/03-methode.md](docs/contexte/03-methode.md)).
- Navigateur : **Chromium seulement**. WebKit et Firefox uniquement si l'utilisateur le demande.

## Conventions du code

- **Stack** : Vue 3 + TypeScript, Vite, Dexie (IndexedDB, base `trieur-cd`), Vitest, vite-plugin-pwa, icônes Phosphor (`components/Icon.vue` ; liste dans `scripts/build-icons.mjs`, puis `npm run icons:ui`).
- **Traduction** : chaque texte affiché passe par `t('Texte français')`, avec son anglais dans `src/i18n/en.ts`. Sinon, `i18n.test.ts` échoue. Les pluriels utilisent `plural()`.
- **Prettier** casse les gestionnaires Vue en ligne qui contiennent deux instructions : utilise toujours une fonction.
- **Toute la collection dans un écran** : `useAllItems()` (`services/allItems.ts`), lue une fois et partagée. Pas de `db.cds.toArray()` par écran, et ne jamais trier ou modifier cette liste sur place.
- Un objet tiré de `settings` (réactif Vue) doit être copié en JSON avant `db.cds.add`, sinon on obtient une DataCloneError.
- **Claude (lecture de photos)** : un seul point d'appel, `src/services/vision.ts`. Il utilise `claude-haiku-5-5`, le modèle le moins cher, avec un effort `low` et une sortie structurée. La clé est celle de l'utilisateur, sur son appareil.
- **Synchro du foyer** : toute modification d'une fiche (place comprise) met `updatedAt` à jour, sinon elle ne passe pas à l'autre téléphone. Une suppression passe par `deleteCd` (elle est retenue dans `deletedItems`).
- **Retour et changement d'écran** (`services/screenState.ts`) : le bouton Retour rend un écran tel qu'on l'avait laissé, un onglet ou une tuile l'ouvre à neuf. Dans un écran, chaque filtre, tri ou recherche s'écrit `kept('nom', ref(...))` ; la flèche de retour du bandeau se règle dans `services/backTo.ts`, le titre de l'écran dans `services/screenTitle.ts` (pas de `<h1>` dans l'écran).
- Le routeur est en mode hash (`/#/scan`). Les écrans sont dans `src/views`, la logique dans `src/services`, les outils purs dans `src/lib`.
