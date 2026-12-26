# 2. Carte du code

```
src/
  main.ts, App.vue, router.ts (mode hash), styles.css, version.ts
  db/          database.ts (Dexie : base « trieur-cd », tables cds, settings…), types.ts (Cd, Furniture, ScanItem…)
  services/    toute la logique métier (voir ci-dessous) ; les *.test.ts sont à côté
  lib/         outils purs : barcode, camera, fuzzy, media, platforms, region, throttle, icons…
  classification/  engine.ts (moteur de thèmes), themes.ts (thèmes par défaut)
  components/  composants réutilisables ; cdform/ = champs de fiche par univers
  views/       un fichier par écran
  i18n/        t(), plural(), en.ts (dictionnaire : clé = texte français)
  composables/ useLiveQuery (lecture réactive de Dexie ; toute la collection : services/allItems.ts, lue une seule fois pour tous les écrans), useMedia (univers courant)
android/       appli Android (Capacitor) ; keystore et paquets hors git
ios/           appli iPhone (Capacitor, Swift Package Manager) ; modules maison dans App/App/*.swift, essais dans essais/
public/        .well-known/assetlinks.json, confidentialite.html, maquettes/ (temporaire, hors git)
docs/google-play/  fiche Play FR/EN, captures, bannières
docs/app-store/    fiche App Store FR/EN, captures
scripts/       i18n-leftovers.mjs (textes français restants)
```

## Services clés

| Sujet | Fichiers |
|---|---|
| Scanner, file d'attente | `scanQueue.ts` (addFromScan, validateReady, useSearchResult, setScanHint), `identify.ts`, `recentAdds.ts`, `pendingPhoto.ts` |
| Sources | `musicbrainz.ts`, `discogs.ts`, `books.ts` (BnF, lecture du leader UNIMARC), `googleBooks.ts`, `films.ts`, `tmdb.ts`, `omdb.ts`, `games.ts`, `rawg.ts`, `wikidata.ts`, `products.ts` (Open Products Facts) |
| Photos (Claude) | `vision.ts` (seul appel Claude), `photoItems.ts` (lecture → recherche → résultats) |
| Rythme des demandes | `lib/throttle.ts` : une file par base (délai entre deux départs, `maxInFlight` = réponses attendues en même temps, priorité haute pour ce que l'utilisateur regarde). `lib/scanFilter.ts` : quel code de la caméra est retenu. `bnfByEan` (`books.ts`) : seul chemin pour un code-barres à la BnF |
| Collection | `collection.ts`, `settings.ts` (loadSettings, saveSetting), `backup.ts` (JSON), `csvExport.ts`, `listImport.ts`, `pdfList.ts` (PDF avec du texte, lu sur l'appareil par pdf.js : `lib/pdf.ts`, `lib/pdfTable.ts` ; scan ou tableau mal lu : pages en images lues par Claude, bouton de `PdfClaude.vue`), `discogsImport.ts`, `discogsSend.ts` |
| Rangement | `layout.ts` (computeLayout, applyLayout), `shelving.ts`, `freeShelving.ts` (sur place), `classification.ts` |
| Profiter | `tonight.ts` (« Ce soir ? »), `history.ts`, `stats.ts`, `valueHistory.ts` |
| Brocante et achats | `brocante.ts`, `brocanteStore.ts`, `wishlist.ts`, `gaps.ts` (À compléter), `sales.ts`, `shareLists.ts` |
| Partager | `sharedCollection.ts` (fichier pour les proches, base à part `mediamwa-partages`), `household.ts` (Mon foyer : fusion + suppressions `deletedItems`) |
| Jeux de société | `lib/boardGames.ts`, `boardSearch.ts`, `wikidata.ts` |
| Compléter les fiches | `enrichJob.ts` (travail de fond, Wake Lock, reprise), `covers.ts`, `prices.ts`, `scores.ts` |
| Appli | `updates.ts` (mise à jour différée au changement d'écran), `install.ts`, `appearance.ts`, `support.ts` (bouton café, site seulement), `backupReminder.ts`, `languageDefaults.ts` |

## Écrans (routes)

- **Barre du bas** : Collection `/collection`, Scanner `/scan`, Rangement `/rangement`, Brocante `/brocante`, Réglages `/reglages`. L'accueil `/` sert à choisir l'univers.
- **Autres écrans** :
  - fiche `/cd/:id`, ajout `/ajouter` ;
  - `/photo`, `/a-verifier`, `/classement`, `/rangement/ranger`, `/rangement/meubles`, `/rangement/sur-place` ;
  - `/envies`, `/partager` (onglet de la barre Brocante), `/partage` (collection reçue d'un proche, page autonome), `/a-completer`, `/ventes`, `/importer`, `/statistiques`, `/a-coter`, `/pochettes`, `/ce-soir`, `/historique`, `/consoles` ;
  - impressions `/imprimer/*`, `/a-propos`.

## Points de vigilance

- **Partage des données** : l'appli Play (TWA) partage le stockage de Chrome pour notysarkh.github.io. Le téléphone et le PC ont des collections séparées, et on passe de l'un à l'autre par Exporter / Importer, ou « Mon foyer ».
- **Synchro du foyer** : la fiche la plus récente (`updatedAt`) l'emporte. Toute modification d'une fiche (place comprise) doit donc mettre `updatedAt` à jour, sinon elle ne passe pas à l'autre téléphone.
- **Démarrage** : `index.html` contient un filet de sécurité (écran « ne démarre pas » au bout de 10 s, ou tout de suite si `start()` échoue dans `main.ts`). Il est écrit en JavaScript simple, hors de Vue et de la traduction.
- **Ancienne adresse** : `/trieur-cd/` redirige vers la nouvelle. Un service worker « kill-switch » y supprime seulement les caches dont le nom contient `/trieur-cd/`.
- **Discogs** :
  - il refuse toute demande sans jeton ;
  - sa réponse 429 arrive sans en-tête CORS ;
  - la question préalable (OPTIONS) compte dans sa limite.

  La file d'attente est donc gérée par `lib/throttle.ts` : lectures avec `?token=`, envois comptés double, pause d'une minute en cas de saturation.
- **BnF** : le leader UNIMARC indique, en position 6, le type de notice (`a` texte imprimé, `j` musique, `g` vidéo) et, en position 7, le niveau (`s` = périodique, écarté).
- **Jeux** : sans code-barres reconnu, il ne reste que la recherche par titre ou « Lire la boîte ». Aucune base gratuite appelable depuis le navigateur ne relie un EAN de jeu à son titre (UPCitemdb refuse le CORS).
