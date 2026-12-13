# 3. Méthode de travail

## Le cycle habituel d'une demande

1. **Comprendre.**
   - Si c'est une nouveauté importante : proposer A/B/C avec une recommandation, et attendre le choix.
   - Si c'est un bug : le reproduire.
2. **Coder**, en écrivant les tests Vitest à côté (`*.test.ts`).
3. **Traduire** les nouveaux textes (voir plus bas).
4. **Vérifier** : `npx prettier --write src`, puis `npm run lint`, puis `npx vue-tsc -b`, puis `npx vitest run`.
5. **Tester à l'écran** avec Playwright dans Chromium, au format téléphone (390 × 844) : relever les erreurs de console et faire des captures.
6. **Faire le commit** avec un message en français et explicite, puis `git push` et `gh run watch <id> --exit-status`.
7. **Faire le bilan à l'utilisateur** : ce qui marche, ce qui a été testé, ce qui reste.

## Traduction (obligatoire)

- Tout texte affiché s'écrit `t('Texte en français')`. L'anglais va dans `src/i18n/en.ts`, la clé étant le texte français.
- `src/i18n/i18n.test.ts` échoue s'il manque une clé. Pour lister celles qui manquent, ajoute temporairement un `console.log` des clés manquantes dans ce test, lance-le, puis remets le fichier tel quel avec `git checkout src/i18n/i18n.test.ts`.
- Pour ajouter les traductions d'un coup : écris un JSON `{ "texte fr": "english" }`, puis lance `node docs/contexte/outils/en-add.cjs fichier.json` à la racine du dépôt.
- Le rapport de diagnostic reste en français, exprès.

## Tests à l'écran (Playwright)

- **Playwright** est disponible dans `C:/Users/flori/.claude/skills/gstack/node_modules/playwright` (outil gstack déjà installé).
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

## Mise en ligne

- `.github/workflows/deploy.yml` lance `npm ci`, puis `lint`, `test`, `build` (qui comprend `vue-tsc`), puis publie sur GitHub Pages.
- **Numéro de version** : majeure.AAMMJJ.hhmm (heure de Paris, calculée par `vite.config.ts`). Il s'affiche dans les Réglages.
- **Mise à jour sur les appareils** : l'appli installée se met à jour au prochain changement d'écran (`updates.ts`), au plus une fois par minute.

## Android (Google Play, TWA)

- **Paquet** : `io.github.notysarkh.mediamwa`, targetSdk 36, construit avec bubblewrap dans `android/`.
- **Clé d'envoi** : `android/android.keystore`, alias `android`. Elle est hors git, et l'utilisateur en garde une copie.
- **`public/.well-known/assetlinks.json`** contient 3 empreintes : la clé d'import 34:B4:27…, DE:8A:3F…, et la vraie clé de signature Play C4:7E:12:27…, lue dans l'APK distribué.
- **Pièges sous Windows** :
  - lancer bubblewrap avec `cmd /c "set NoDefaultCurrentDirectoryInExePath=& npx --yes @bubblewrap/cli@1.28.1 build"` ;
  - après un `bubblewrap update`, remettre `-Xmx768m` dans `android/gradle.properties` et le fond `#1D2740` dans `mipmap-anydpi-v26/ic_launcher.xml`.
- **Démarrage** : l'appli Play démarre sur `/?source=play`, ce qui masque le bouton café. Les règles de Play interdisent un lien de paiement externe.
- **Fiche Play** (textes, captures, formulaires) : [docs/google-play/FICHE-PLAY.md](../google-play/FICHE-PLAY.md).
