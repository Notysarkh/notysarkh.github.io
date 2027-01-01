# 2. Carte du code

```
src/
  main.ts, App.vue, router.ts (mode hash), styles.css, version.ts
  db/          database.ts (Dexie : base « trieur-cd », tables cds, settings…), types.ts (Cd, Furniture, ScanItem…)
  services/    toute la logique métier (voir ci-dessous) ; les *.test.ts sont à côté
  lib/         outils purs : barcode, camera, fuzzy, media, platforms, region, throttle, icons…
  classification/  engine.ts (moteur de thèmes), themes.ts (thèmes par défaut)
  layout/      meubles, répartition (packer.ts), place d'un nouvel objet (insertion.ts), étiquettes ; sans écran
  components/  composants réutilisables ; cdform/ = champs de fiche par univers
  views/       un fichier par écran
  i18n/        t(), plural(), en.ts (dictionnaire : clé = texte français)
  composables/ useLiveQuery (lecture réactive de Dexie ; toute la collection : services/allItems.ts, lue une seule fois pour tous les écrans), useMedia (univers courant)
android/       appli Android (Capacitor) ; keystore et paquets hors git
ios/           appli iPhone (Capacitor, Swift Package Manager) ; modules maison dans App/App/*.swift, essais dans essais/
worker/        relais Cloudflare : lectures offertes (Claude) et GameUPC ; publié par deploy-worker.yml
e2e/           tests à l'écran (Playwright)
public/        .well-known/assetlinks.json, confidentialite.html, maquettes/ (temporaire, hors git)
docs/google-play/  fiche Play FR/EN, captures, bannières
docs/app-store/    fiche App Store FR/EN, captures
scripts/       i18n-leftovers.mjs (textes français restants)
```

## Services clés

| Sujet | Fichiers |
|---|---|
| Scanner, file d'attente | `scanQueue.ts` (addFromScan, validateReady, useSearchResult, setScanHint), `identify.ts`, `recentAdds.ts`, `pendingPhoto.ts`, `undo.ts` (« Annuler ») |
| Sources | `musicbrainz.ts`, `discogs.ts`, `books.ts` (BnF, lecture du leader UNIMARC), `googleBooks.ts`, `films.ts`, `tmdb.ts`, `omdb.ts`, `games.ts`, `rawg.ts`, `wikidata.ts`, `gameUpc.ts`, `products.ts` (Open Products Facts) |
| Photos | `photoReader.ts` (téléphone ou Claude), `vision.ts` (seul appel Claude), `mlkitOcr.ts` et `phoneOcr.ts` (lecture par le téléphone), `lib/ocrItems.ts` et `lib/bookOcr.ts` (lignes lues → titres), `sonySerials.ts` (codes PlayStation), `demo.ts` (lectures offertes), `photoItems.ts` (lecture → recherche → résultats) |
| Rythme des demandes | `lib/throttle.ts` : une file par base (délai entre deux départs, `maxInFlight` = réponses attendues en même temps, priorité haute pour ce que l'utilisateur regarde). `lib/scanFilter.ts` : quel code de la caméra est retenu. `bnfByEan` (`books.ts`) : seul chemin pour un code-barres à la BnF |
| Collection | `allItems.ts` (la collection partagée par les écrans), `collection.ts`, `itemEdit.ts` (enregistrer une fiche modifiée : n'écrit que les champs changés), `bulk.ts`, `tags.ts`, `globalSearch.ts`, `settings.ts` (loadSettings, saveSetting), `backup.ts` (JSON), `autoBackup.ts` (applis seulement), `csvExport.ts`, `listImport.ts`, `pdfList.ts` (PDF avec du texte, lu sur l'appareil par pdf.js : `lib/pdf.ts`, `lib/pdfTable.ts` ; scan ou tableau mal lu : pages en images lues par Claude, bouton de `PdfClaude.vue`), `discogsImport.ts`, `discogsSend.ts` |
| Rangement | `layout.ts` (computeLayout, applyLayout, insertionsFor : à préparer une fois pour toute une liste), `shelving.ts`, `freeShelving.ts` (sur place), `classification.ts` |
| Profiter | `tonight.ts` (« Ce soir ? »), `history.ts`, `pile.ts`, `loans.ts`, `stats.ts`, `valueHistory.ts` |
| Brocante et achats | `brocante.ts`, `brocanteStore.ts`, `wishlist.ts`, `editions.ts` (« Acheter »), `lib/shops.ts` (liens des boutiques), `sales.ts`, `shareLists.ts` |
| Écouter, regarder, lire en ligne | `lib/streaming.ts` (services et adresses), `streaming.ts` (page exacte par MusicBrainz ou Wikidata, abonnements par TMDB), `StreamSheet.vue` |
| Mes manques | `gaps.ts` (numéros absents), `gapsOnline.ts` et `lib/gapsOnline.ts` (recherche en ligne), `autoGaps.ts` et `additions.ts` (toute seule après des ajouts), `releases.ts` (nouveautés des séries), `sagas.ts` (films des sagas, saisons des séries TV), `lib/seriesKind.ts` (film ou série TV, roman ou BD) |
| Partager | `sharedCollection.ts` (fichier pour les proches, base à part `mediamwa-partages`), `household.ts` (Mon foyer : fusion + suppressions `deletedItems`) |
| Jeux de société | `lib/boardGames.ts`, `boardSearch.ts`, `wikidata.ts` |
| À remplir | `missingInfo.ts` (ce qui manque), `enrichJob.ts` (travail de fond, reprise), `missingSearch.ts`, `completeItem.ts` (« Compléter en ligne »), `addBarcode.ts`, `durations.ts`, `covers.ts`, `prices.ts`, `scores.ts` |
| Applis Android et iPhone | `native.ts` (retour, raccourcis, fichiers reçus), `backgroundWork.ts` et `longWork.ts` (recherches appli réduite), `coverCache.ts` (pochettes gardées), `transfer.ts` (ancienne appli → 2.0), `foldable.ts` (pliant) |
| Appli | `screenState.ts` (bouton Retour), `updates.ts` (mise à jour différée au changement d'écran), `install.ts`, `appearance.ts`, `support.ts` (bouton café, site seulement), `backupReminder.ts`, `languageDefaults.ts` |

## Écrans (routes)

- **Barre du bas** : Accueil `/`, Collection `/collection`, Scanner `/scan`, Rangement `/rangement`, Brocante `/brocante`. L'accueil sert à choisir l'univers ; les Réglages `/reglages` y sont en haut à droite.
- **Barre de la Brocante** : Retour, Brocante, Envies `/envies`, Mes manques `/a-completer`.
- **Raccourcis de l'accueil** : Ce soir ? `/ce-soir`, Historique `/historique`, Mes manques, Envies, Partager `/partager` (synchro Discogs comprise), Prêtés `/prets`, Statistiques `/statistiques`, À remplir `/completer-fiches`.
- **Autres écrans** :
  - fiche `/cd/:id`, ajout `/ajouter` ;
  - `/photo`, `/a-verifier`, `/classement`, `/classement/themes`, `/rangement/ranger`, `/rangement/meubles`, `/rangement/sur-place`, `/ou-est`, `/sans-code` ;
  - `/partage` (collection reçue d'un proche, page autonome), `/ventes`, `/importer`, `/a-coter`, `/pochettes`, `/codes-barres` (scanner un par un les codes manquants), `/sante`, `/consoles` ;
  - `/transfert` (site) et `/bienvenue-appli` (appli) : passage de l'ancienne appli à la 2.0 ;
  - impressions `/imprimer/*`, `/a-propos`.

## Points de vigilance

- **Partage des données** : chaque appareil a sa collection, et sur un même téléphone l'appli (Android, iPhone) et le site ont chacun la leur. On passe de l'un à l'autre par Exporter / Importer, ou « Mon foyer ». (Avant la 2.0, l'appli Play partageait le stockage de Chrome.)
- **Recherche longue et fiche modifiée en même temps** : une recherche en ligne relit la fiche juste avant d'écrire, et n'écrit que ce qu'elle a trouvé. Un écran qui enregistre passe par `saveItem` (`itemEdit.ts`). Écrire toute une fiche lue plus tôt efface ce qui a changé entre-temps.
- **Synchro du foyer** : la fiche la plus récente (`updatedAt`) l'emporte. Toute modification d'une fiche (place comprise) doit donc mettre `updatedAt` à jour, sinon elle ne passe pas à l'autre téléphone.
- **Démarrage** : `index.html` contient un filet de sécurité (écran « ne démarre pas » au bout de 10 s, ou tout de suite si `start()` échoue dans `main.ts`). Il est écrit en JavaScript simple, hors de Vue et de la traduction.
- **Ancienne adresse** : `/trieur-cd/` redirige vers la nouvelle. Un service worker « kill-switch » y supprime seulement les caches dont le nom contient `/trieur-cd/`.
- **Discogs** :
  - il refuse toute demande sans jeton ;
  - sa réponse 429 arrive sans en-tête CORS ;
  - la question préalable (OPTIONS) compte dans sa limite.

  La file d'attente est donc gérée par `lib/throttle.ts` : lectures avec `?token=`, envois comptés double, pause d'une minute en cas de saturation.
- **BnF** : le leader UNIMARC indique, en position 6, le type de notice (`a` texte imprimé, `j` musique, `g` vidéo) et, en position 7, le niveau (`s` = périodique, écarté).
- **Jeux vidéo** : sans code-barres reconnu (BnF, Open Products Facts), il ne reste que la recherche par titre ou « Lire la boîte ». UPCitemdb refuse les appels depuis un navigateur. Les jeux de société passent par GameUPC.
