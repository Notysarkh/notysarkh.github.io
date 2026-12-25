# Fiche App Store (FR + EN)

Tout ce qui se colle dans App Store Connect, dans l'ordre des écrans. Rien n'a été envoyé à Apple.
Les longueurs sont vérifiées par `node docs/app-store/verifier-textes.mjs`.

| Fichier                                  | Sert à                                                              |
| ---------------------------------------- | ------------------------------------------------------------------- |
| `captures-fr/`, `captures-en/`           | 8 captures par langue, 1320 × 2868 (iPhone 6,9 pouces, obligatoire) |
| `captures-ipad-fr/`, `captures-ipad-en/` | 8 captures par langue, 2064 × 2752 (iPad 13 pouces, obligatoire)    |
| `icone-1024.png`                         | copie de l'icône. Elle est déjà dans l'appli, rien à déposer        |
| `../ios-publier.md`                      | le pas à pas complet                                                |

## 1. Créer l'appli

| Champ                         | Valeur                         |
| ----------------------------- | ------------------------------ |
| Plateforme                    | iOS                            |
| Nom                           | `Mediamwa`                     |
| Langue principale             | Français                       |
| Identifiant (Bundle ID)       | `io.github.notysarkh.mediamwa` |
| SKU (interne, jamais affiché) | `mediamwa`                     |
| Accès utilisateur             | Accès complet                  |

## 2. Informations sur l'app

| Champ                        | Français                                           | English (U.K.)                                             |
| ---------------------------- | -------------------------------------------------- | ---------------------------------------------------------- |
| Nom (30 max)                 | `Mediamwa`                                         | `Mediamwa`                                                 |
| Sous-titre (30 max)          | `Scanne et range ta collection`                    | `Scan & shelve your collection`                            |
| Politique de confidentialité | `https://notysarkh.github.io/confidentialite.html` | `https://notysarkh.github.io/confidentialite.html#english` |

- **Catégorie principale** : Style de vie (Lifestyle). **Secondaire** : Utilitaires (Utilities).
- **Droits relatifs au contenu** : « Oui, l'app affiche du contenu de tiers et j'ai les droits nécessaires » (voir les notes pour le contrôle, partie 6).
- **Contrat de licence** : celui d'Apple (standard).
- **Prix** : gratuit. **Pays** : tous, ou seulement ceux de l'Union européenne pour commencer.

## 3. Textes de la version

### Français

**Texte promotionnel** (170 max, modifiable sans nouvelle version)

<!-- fr:promo:170 -->

```
Photographie une rangée de tranches : ton appareil lit tous les titres d'un coup. Et en brocante, un scan te dit si tu l'as déjà.
```

**Mots-clés** (100 octets max, un accent compte double)

<!-- fr:motscles:100 -->

```
disque,vinyle,livre,manga,dvd,bluray,jeux,rangement,biblio,code-barres,brocante,tome,inventaire
```

**Description** (4 000 max)

<!-- fr:description:4000 -->

```
Mediamwa range toute ta collection : disques, livres, BD, films, jeux vidéo et jeux de société. Sans compte, sans publicité, et tes données restent sur ton iPhone ou ton iPad.

SCANNE, C'EST IDENTIFIÉ
• Vise le code-barres : artiste ou auteur, titre, année et pochette sont retrouvés dans de grandes bases publiques (MusicBrainz, BnF, Open Library, Wikidata…).
• Pas de code-barres ? Photographie la couverture, ou toute une rangée de tranches : chaque titre est lu et reconnu d'un coup.
• La lecture peut se faire directement sur l'appareil, sans rien envoyer, ou avec l'intelligence artificielle Claude, si tu l'acceptes.
• Ou cherche simplement par titre.

CINQ UNIVERS
• Musique : CD, vinyles, cassettes…
• Livres et BD : romans, BD, mangas, comics, avec le suivi des séries et des tomes.
• Films : DVD, Blu-ray, 4K, coffrets et séries.
• Jeux vidéo : rangés par console, avec l'état et ta progression.
• Jeux de société : joueurs, durée, âge, extensions, pièces manquantes.

CHAQUE OBJET A SA PLACE
• Décris tes meubles et leurs étagères : l'appli calcule où ranger chaque objet, case par case.
• Classement par thèmes (rock, jazz, polar, manga…) avec des règles que tu modifies.
• Imprime le plan de rangement et des étiquettes intercalaires avec AirPrint.

EN BROCANTE
• Un scan suffit pour savoir si tu as déjà le disque, le livre ou le jeu.
• Ta liste d'envies, avec un prix maximum.

NE RIEN RATER
• Mes manques : les tomes qui manquent à tes séries.
• Nouveautés : les prochains tomes et saisons de tes séries, vérifiés tout seuls.
• Infos manquantes : complète tes fiches en quelques touches.
• Prêts : qui a quoi, depuis quand, avec un message de relance tout prêt.
• Ma pile : à lire, en cours, lu ; à voir, vu.
• « Ce soir ? » : une idée de disque, de film ou de jeu pour la soirée.

À TOI
• Tes étiquettes perso (Dédicacé, Édition limitée, Coup de cœur…), ta note, le prix payé, la date et le lieu d'achat.
• Recherche dans toute la collection, même avec des fautes de frappe, et actions sur plusieurs objets à la fois.
• Statistiques, historique, valeur de la collection.
• Import depuis Goodreads, Babelio, Letterboxd, MyLudo ou un tableur ; export CSV.
• Mode clair ou sombre, consultation hors connexion.

PARTAGE ET FOYER
• Envoie ta collection à tes proches pour les cadeaux : ils voient ce que tu as déjà et tes envies, sans installer l'appli.
• Mon foyer : la même collection sur plusieurs téléphones et tablettes.
• Sauvegarde automatique dans un fichier que tu choisis, par exemple dans iCloud Drive.

TES DONNÉES RESTENT CHEZ TOI
Ta collection est enregistrée uniquement sur ton appareil. Pas de compte, pas de statistiques d'usage, pas de publicité. Pour reconnaître un objet, l'appli n'envoie que son code-barres ou son titre. Une photo ne part que si tu choisis la lecture par Claude et que tu donnes ton accord.

Certaines sources facultatives (Discogs, TMDB, OMDb, RAWG, Claude) peuvent utiliser ta propre clé d'accès, à saisir dans les Réglages.
```

**Nouveautés de la version** : ce champ n'existe pas pour la toute première version.

### English (U.K.), et English (U.S.) si tu l'ajoutes

**Promotional text**

<!-- en:promo:170 -->

```
Snap a row of spines and your device reads every title in one go. And out bargain hunting, one scan tells you whether you already own it.
```

**Keywords**

<!-- en:motscles:100 -->

```
record,vinyl,book,comic,manga,dvd,bluray,movie,game,shelf,library,barcode,scanner,catalogue,loan
```

**Description**

<!-- en:description:4000 -->

```
Mediamwa organises your whole collection: records, books, comics, movies, video games and board games. No account, no ads, and your data stays on your iPhone or iPad.

SCAN IT, IT'S IDENTIFIED
• Point the camera at the barcode: artist or author, title, year and cover are found in large public databases (MusicBrainz, BnF, Open Library, Wikidata…).
• No barcode? Snap the cover, or a whole row of spines: every title is read and recognised in one go.
• Photos can be read right on your device, with nothing sent, or by Claude, an artificial intelligence, if you agree to it.
• Or simply search by title.

FIVE UNIVERSES
• Music: CDs, vinyl, cassettes…
• Books & Comics: novels, comics, manga, with series and volumes kept in order.
• Movies: DVD, Blu-ray, 4K, box sets and TV series.
• Video games: shelved by console, with condition and progress.
• Board games: players, playing time, age, expansions, missing pieces.

A PLACE FOR EVERYTHING
• Describe your furniture and shelves: the app works out where each item goes, slot by slot.
• Sorting by theme (rock, jazz, crime, manga…) with rules you can edit.
• Print the shelving plan and divider labels with AirPrint.

OUT BARGAIN HUNTING
• One scan tells you whether you already own that record, book or game.
• Your wishlist, with a maximum price.

NEVER MISS A THING
• My gaps: the volumes missing from your series.
• New releases: upcoming volumes and seasons of your series, checked automatically.
• Missing info: complete your items in a few taps.
• Loans: who has what and since when, with a ready-made nudge message.
• My pile: to read, reading, read; to watch, watched.
• "Tonight?": an idea for an album, movie or game for the evening.

MAKE IT YOURS
• Your own tags (Signed, Limited edition, Favourite…), your rating, price paid, purchase date and place.
• Search across the whole collection, typos and all, and act on several items at once.
• Statistics, history, collection value.
• Import from Goodreads, Babelio, Letterboxd, MyLudo or a spreadsheet; CSV export.
• Light or dark mode, browsing works offline.

SHARE AND HOUSEHOLD
• Send your collection to family and friends for gift ideas: they see what you already own and your wishlist, without installing the app.
• My household: the same collection on several phones and tablets.
• Automatic backup to a file you choose, in iCloud Drive for instance.

YOUR DATA STAYS WITH YOU
Your collection is stored only on your device. No account, no usage analytics, no ads. To recognise an item, the app only sends its barcode or title. A photo only leaves your device if you choose reading by Claude and give your consent.

Some optional sources (Discogs, TMDB, OMDb, RAWG, Claude) can use your own access key, entered in Settings.
```

### Pour les deux langues

| Champ                      | Valeur                                                                  |
| -------------------------- | ----------------------------------------------------------------------- |
| URL d'assistance           | `https://github.com/Notysarkh/notysarkh.github.io/issues`               |
| URL marketing (facultatif) | laisser vide                                                            |
| Copyright                  | `2026 Mediamwa` (ou le nom de l'auteur, s'il accepte qu'il soit public) |
| Version                    | `2.0.0` (celle de l'appli envoyée)                                      |

## 4. Classification par âge

Réponse à toutes les questions : **Non / Aucun**. Résultat attendu : **4+**. Les seules qui se discutent :

| Question                                   | Réponse | Pourquoi                                                             |
| ------------------------------------------ | ------- | -------------------------------------------------------------------- |
| Accès au Web sans restriction              | Non     | Les liens s'ouvrent dans Safari. L'appli n'a pas de navigateur libre |
| Contenu généré par les utilisateurs        | Non     | Une collection s'envoie à un proche par fichier. Rien n'est publié   |
| Messagerie, réseau social                  | Non     | Aucun échange dans l'appli                                           |
| Publicité                                  | Non     |                                                                      |
| Contrôles parentaux, vérification de l'âge | Non     |                                                                      |

Attention : l'appli peut afficher la jaquette d'un film ou d'un jeu pour adultes **si l'utilisateur la scanne**. Si le contrôle le relève,
répondre « Thèmes adultes ou suggestifs : peu fréquents » (la classification monte alors).

## 5. Confidentialité de l'app

« Collectez-vous des données ? » : **Oui**. Mêmes réponses que dans le fichier de l'appli (`ios/App/App/PrivacyInfo.xcprivacy`) :

| Type de donnée            | Quand                                                               | Usage                   | Liée à l'identité | Suivi |
| ------------------------- | ------------------------------------------------------------------- | ----------------------- | ----------------- | ----- |
| Photos ou vidéos          | lecture par Claude, après accord (Anthropic garde jusqu'à 30 jours) | Fonctionnalité de l'app | Non               | Non   |
| Historique de recherche   | code-barres ou titre envoyé aux bases publiques                     | Fonctionnalité de l'app | Non               | Non   |
| Identifiant de l'appareil | numéro au hasard qui compte les lectures offertes                   | Fonctionnalité de l'app | Non               | Non   |

C'est volontairement prudent : mieux vaut déclarer un peu trop que se faire refuser.

## 6. Notes pour le contrôle (App Review)

Identifiants de connexion : **aucun** (pas de compte). Le contact (nom, téléphone, e-mail) est rempli par le titulaire du compte.

<!-- en:notes:4000 -->

```
Mediamwa catalogues a personal collection of physical media (records, books, comics, movies, video games, board games) and works out where each item goes on the user's own shelves. No account, no ads, no in-app purchase, no external payment.

HOW TO TEST (about 3 minutes)
1. On the welcome screen, tap "Commencer ma collection" / "Start my collection".
2. Tap "Scanner", allow the camera and scan the barcode of any book or CD. If you have none at hand, type 9782070612758 (a book). Tap "Valider" / "Confirm" to add it.
3. Tap "By photo", choose "Phone" ("iPad" on an iPad; on-device reading with Apple's Vision framework, nothing is sent), then photograph a row of book spines.
4. Tap "Shelving" to describe a piece of furniture, then open an item: "Where to shelve it" gives the exact slot.
5. Settings > Backup: pick a file location; the app then keeps that file up to date by itself.

WHAT IS NATIVE
- Text recognition with the Vision framework, on device (whole shelves of spines, any orientation)
- Automatic backup to a file chosen in Files / iCloud Drive (security-scoped bookmark)
- Opens collection files received from other apps
- Home Screen quick actions, AirPrint, share sheet
- Everything is stored on the device and works offline; no web page is loaded: the interface is bundled in the app.

THIRD-PARTY AI (guideline 5.1.2)
Reading a photo with Claude (Anthropic) is optional. Before the first photo is sent, the app says what is sent and to whom, and asks for permission. Consent can be withdrawn in Settings > Privacy and sources. The on-device reader needs no consent and sends nothing.
Users may enter their own Anthropic key. This is not a purchase or an unlock: the app sells nothing, links to no payment page, and every feature is available without a key thanks to the on-device reader.

THIRD-PARTY CONTENT (guideline 5.2)
Item data and cover pictures come from public databases through their official APIs: MusicBrainz and Cover Art Archive, BnF, Open Library, Wikidata, Google Books, GameUPC, Open Products Facts; and, with the user's own key, Discogs, TMDB, RAWG, OMDb. Covers only identify items the user owns or looks up. Credits, logos and required notices are in Settings > Privacy and sources. The app is free and non-commercial.

All titles, names and covers in the screenshots are fictional.
```

## 7. Réponses toutes prêtes

| Question d'Apple                                | Réponse                                                                                                                                    |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Chiffrement (export)                            | Rien à répondre : l'appli déclare déjà qu'elle n'utilise que le chiffrement standard (HTTPS)                                               |
| Identifiant publicitaire (IDFA)                 | Non                                                                                                                                        |
| Statut de professionnel (DSA, Union européenne) | À déclarer par le titulaire du compte. Appli gratuite, sans pub ni vente : « non professionnel » semble juste, mais c'est à lui de décider |
| Publication                                     | « Publier manuellement » : rien ne part sans un dernier clic                                                                               |
| Achats intégrés, abonnements                    | Aucun                                                                                                                                      |

## 8. Les 8 captures

1 Accueil · 2 Photo d'une rangée de tranches · 3 Livres en pochettes · 4 Où ranger un disque · 5 Brocante « tu l'as déjà » ·
6 Mes manques et nouveautés · 7 Prêtés · 8 Partager.

Elles viennent de l'appli iPhone, dans un simulateur d'iPhone 17 Pro Max, avec une collection **fictive**. La lecture de la photo (capture 2) est
vraiment faite par l'iPhone ; la réponse de MusicBrainz est imitée, puisque les albums sont inventés.
Pour les refaire : étiquette « captures » sur une PR, puis `node docs/app-store/composer.cjs` (voir `ios/essais/README.md`).

### iPad

Les mêmes 8 écrans, tablette debout : `captures-ipad-fr` et `captures-ipad-en` (2064 × 2752). À déposer dans la partie « iPad 13 pouces ».
Obligatoires, car l'appli marche sur iPad. Les iPad plus petits reprennent ces images.

### iPhone Duo (le pliant)

Les mêmes 8 écrans, téléphone ouvert : `captures-duo-fr` et `captures-duo-en` (2007 × 2853). À déposer dans la partie « iPhone Duo » des captures.
Apple les exigera à partir d'avril 2027 pour une appli construite avec Xcode 27.1 ou plus récent, ce qui est notre cas
([tailles demandées](https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications/)).
Pour les refaire : étiquette « captures-duo » sur une PR.
