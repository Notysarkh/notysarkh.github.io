# 3. Méthode de travail

## Le cycle habituel d'une demande

1. **Comprendre.**
   - Si c'est une nouveauté importante : proposer A/B/C avec une recommandation, et attendre le choix.
   - Si c'est un bug : le reproduire.
2. **Coder**, en écrivant les tests Vitest à côté (`*.test.ts`).
3. **Traduire** les nouveaux textes (voir plus bas).
4. **Vérifier** : `npm run format`, puis `npm run lint`, puis `npx vue-tsc -b`, puis `npx vitest run`.
5. **Lancer les tests à l'écran** : `npm run build`, puis `npm run e2e` (dossier `e2e/`). Pour un nouvel écran, regarder aussi avec Playwright dans Chromium, au format téléphone (390 × 844) : relever les erreurs de console et faire des captures.
6. **Faire le commit** avec un message en français et explicite, puis `git push` et `gh run watch <id> --exit-status`.
7. **Faire le bilan à l'utilisateur** : ce qui marche, ce qui a été testé, ce qui reste.

## Traduction (obligatoire)

- Tout texte affiché s'écrit `t('Texte en français')`. L'anglais va dans `src/i18n/en.ts`, la clé étant le texte français.
- `src/i18n/i18n.test.ts` échoue s'il manque une clé. Pour lister celles qui manquent, ajoute temporairement un `console.log` des clés manquantes dans ce test, lance-le, puis remets le fichier tel quel avec `git checkout src/i18n/i18n.test.ts`.
- Pour ajouter les traductions d'un coup : écris un JSON `{ "texte fr": "english" }`, puis lance `node docs/contexte/outils/en-add.cjs fichier.json` à la racine du dépôt.
- Le rapport de diagnostic reste en français, exprès.

## Tests à l'écran (Playwright)

- **Playwright** est installé avec le projet (`@playwright/test`, après `npm ci`).
- **Serveur de dev** : `preview_start` avec le nom `trieur-cd` (http://localhost:5173), ou `npm run dev`.
- **Collection fictive** :
  1. copie `docs/contexte/outils/seed-play.html` dans `public/maquettes/` ;
  2. ouvre `http://localhost:5173/maquettes/seed-play.html?lang=fr&media=cd&view=liste` ;
  3. attends que `#s` affiche `ok` ;
  4. **supprime la copie ensuite**.
- **Changer un réglage** dans la page : `import('/src/services/settings.ts').then(s => s.saveSetting('cle', valeur))`, **puis recharger** la page.
- **Fausse caméra** : lance Chromium avec `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream` et la permission `camera`.
- **Simuler Claude** : `page.route('https://api.anthropic.com/**', …)` renvoie un message dont le bloc texte est le JSON `{ items: [{ title, creator, format, volume, confidence }] }`. Exemple complet : [outils/e2e-exemple.cjs](outils/e2e-exemple.cjs).
- **Clé Anthropic en test** : la valeur fictive `local-test-placeholder`, jamais une vraie clé.
- Les captures et scripts jetables vont dans le scratchpad de la session, pas dans le dépôt.

### Tests à l'écran automatiques (`e2e/`)

- `e2e/` rejoue les gestes essentiels sur l'appli construite, un fichier par sujet : `accueil`, `brocante`, `ce-soir`, `codes` (codes-barres manquants), `collection`, `envies`, `fiche`, `import`, `manques`, `manques-auto`, `pliant`, `reponse-scan`, `reversible`, `scanner`, `tablette`, `vignettes`.
- Base vide à chaque test, internet coupé (`e2e/app.ts`) : les réponses des sites sont simulées. Un fichier de test se nomme `*.e2e.ts`, pour que Vitest ne le prenne pas.
- Si la version de `@playwright/test` ne trouve pas son navigateur : `npx playwright install chromium`.

### Quand écrire un test

- Un nouveau test protège **une donnée**, **un geste courant** ou **un bug déjà vu**. Sinon, il ne s'ajoute pas : le nombre de tests n'est pas un objectif.
- Pour vérifier qu'il sert : casser exprès la ligne qu'il protège. S'il ne devient pas rouge, le corriger.
- Il n'attend jamais pour de vrai : `useFastClock()` (`src/test-clock.ts`) simule l'horloge. Un délai se vérifie avec elle, jamais avec un chronomètre.
- Tests à l'écran : 4 à la fois, chacun avec son navigateur ; aucun ne compte sur un autre.

### Tests qui protègent la collection

- `backupMerge.test.ts`, `autoBackupWrite.test.ts` et `db/upgrade.test.ts` (29/12/2026) : contenu du fichier, fusion, sauvegarde automatique, ouverture d'une vieille base.
- **Nouveau réglage** : le premier échoue tant que le réglage n'est ni dans `buildBackup`, ni dans la liste `NOT_SAVED` du test. C'est voulu : il faut choisir.
- **Nouvelle version de la base** : ajouter un cas dans `upgrade.test.ts`.

## Contrôles sur chaque PR

- `.github/workflows/verifier.yml` lance, avant la fusion, deux contrôles : « Style, tests, types » et « Tests à l'écran ». Rien n'est publié.
- Un test à l'écran rouge dépose ses captures dans l'archive `echecs-ecran` du contrôle.

## Mise en ligne

- `.github/workflows/deploy.yml` lance `npm ci`, puis `lint`, `test`, `build` (qui comprend `vue-tsc`), puis publie sur GitHub Pages.
- **Numéro de version** : majeure.AAMMJJ.hhmm (heure de Paris, calculée par `vite.config.ts`). Il s'affiche dans les Réglages.
- **Mise à jour sur les appareils** : l'appli installée se met à jour au prochain changement d'écran (`updates.ts`), au plus une fois par minute.

## iPhone (App Store, 24/12/2026)

- **Compte** : l'appli est publiée par un ami, sur son compte développeur Apple. Son nom, son équipe, ses certificats et ses clés ne vont **jamais** dans ce dépôt public.
- **Pas à pas** : [docs/ios-publier.md](../ios-publier.md). **Fiche** : [docs/app-store/FICHE-APP-STORE.md](../app-store/FICHE-APP-STORE.md).
- **Construction** : `npm run ios:prepare`, puis Xcode. GitHub Actions (`ios.yml`) construit et essaie l'appli sur un Mac à chaque PR qui y touche ; étiquette « captures » pour refaire les captures.
- **iPad** : même appli, depuis le 25/12/2026. Essai par `ios-ipad.yml` (étiquette « captures-ipad » pour ses captures). Grand écran : `@media` à 1000 px de large (accueil) et 740 px (fiche), avec une hauteur minimale pour ne jamais toucher un téléphone.
- **iPhone Duo (pliant)** : Xcode 27.1 au minimum. `src/services/foldable.ts` range les onglets sur le côté et garde la ligne lue quand on plie ; essai dans un iPhone Duo simulé par `ios-pliant.yml` (étiquette « captures-duo » pour ses captures).
- **Android ou iPhone ?** `isIosApp()` (`lib/device.ts`) ; « dans une appli ou sur le site ? » : `Capacitor.isNativePlatform()`.
- **Ce qui change sur iPhone** : photos lues par Vision (Apple) au lieu de ML Kit ; sauvegarde auto dans Fichiers ou iCloud Drive ; accord demandé avant d'envoyer une photo à Claude, même avec sa propre clé (règle d'Apple) ; une appli réduite est mise en pause par iOS, donc une longue recherche garde l'écran allumé.
- Les textes affichés dans l'appli iPhone ne parlent pas d'Android (règle d'Apple 2.3.10).

## Android (Google Play, Capacitor depuis la 2.0)

- **Paquet** : `io.github.notysarkh.mediamwa`, targetSdk 36. Appli Capacitor dans `android/` (avant la 2.0 : TWA
  construite avec bubblewrap, visible dans l'historique git).
- **Construction** : GitHub Actions (`.github/workflows/android.yml`) fabrique un .aab **non signé** et un APK d'essai
  (paquet `.essai`, clé de test jetable du secret `ESSAI_DEBUG_KEYSTORE`). L'utilisateur le signe en lançant
  « Signer l'appli Android » (`android-signer.yml`), même depuis son téléphone : [docs/android-publier.md](../android-publier.md).
- **Clé d'envoi** : `android/android.keystore` sur le PC de l'utilisateur, alias `android`. Elle est hors git. Copie dans les secrets de l'environnement GitHub `google-play` (décidé le 27/12/2026).
- **`public/.well-known/assetlinks.json`** contient 3 empreintes : la clé d'import 34:B4:27…, DE:8A:3F…, et la vraie clé de signature Play C4:7E:12:27…, lue dans l'APK distribué. (Ne sert plus à l'appli native ; gardé tant que d'anciens téléphones ont la TWA.)
- **Adresse dans l'appli** : `server.hostname` = `notysarkh.github.io` (capacitor.config.ts) : les liens « Ma collection » restent bons et le relais des lectures offertes reconnaît l'appli.
- **Fichiers reçus** (« Partager > MediaMwa ») : module maison `IncomingFilePlugin.java`, puis `services/native.ts`.
- **Transfert depuis l'ancienne appli** : `#/bienvenue-appli` (appli) ouvre Chrome sur `#/transfert` (site).
- **Pas de service worker dans l'appli** (`vite build --mode native`) : chaque correctif passe par un nouveau .aab.
- **Fiche Play** (textes, captures, formulaires) : [docs/google-play/FICHE-PLAY.md](../google-play/FICHE-PLAY.md).
