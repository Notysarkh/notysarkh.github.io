# 1. Le projet

## L'appli en bref

MediaMwa sert à :

1. **scanner** ses objets : code-barres à la caméra, recherche par titre, ou photo lue par le téléphone ou par Claude ;
2. les **identifier** automatiquement : titre, artiste ou auteur, année, genre, pochette, prix (musique) ;
3. les **classer** par thèmes, avec des règles modifiables ;
4. les **ranger** dans ses vrais meubles, en indiquant l'emplacement précis (meuble, niveau, position) ;
5. **en profiter** : « Ce soir ? », historique, mode Brocante, envies, ventes, prêts, statistiques.

Une seule appli regroupe 5 **univers**, choisis à l'accueil. L'identifiant interne est entre parenthèses :

| Univers | Identification par code-barres | Recherche par titre | Classement par défaut |
|---|---|---|---|
| Musique (`cd`) | MusicBrainz, Discogs (avec jeton) | MusicBrainz, Discogs | thème → artiste (nom de famille) → albums |
| Livres / BD (`livre`) | BnF (ISBN), Google Books, Open Library | BnF, Google Books, Open Library | genre → auteur → date ; BD, mangas et comics : série → tome |
| Films (`video`) | BnF (EAN), Open Products Facts | TMDB (avec clé), sinon Wikidata | genre → titre ; saisons et sagas ensemble |
| Jeux vidéo (`jeu`) | BnF (EAN, toutes les écritures), Open Products Facts | RAWG (avec clé), sinon Wikidata | console → titre |
| Jeux de société (`societe`) | GameUPC (par le relais) et Wikidata, puis Open Products Facts | Wikidata (FR + EN) ; BoardGameGeek en attente de son jeton | type de jeu → titre |

- **Lecture de photos**, au choix (Réglages) : par le **téléphone**, gratuite et sans rien envoyer (ML Kit dans l'appli Android, Vision dans l'appli iPhone), ou par **Claude** Haiku 5.5, avec la clé Anthropic de l'utilisateur ou l'une des 7 lectures offertes par appareil (relais Cloudflare, dossier `worker/`). Elle sert pour « Par photo » (plusieurs objets d'un coup), « Lire la couverture », « Lire la boîte » et la Brocante. Coût avec sa propre clé : environ 0,07 centime par photo.
- **Prix** : Discogs pour la musique (prix conseillé en état VG, sinon G+, sinon G ; jeton nécessaire). Pour les autres univers, « Ma valeur » est saisie à la main. Les API de prix payantes ont été refusées.
- **Avis** : Metacritic via RAWG, IMDb et Rotten Tomatoes via OMDb (clé), notes MusicBrainz.
- **Toutes les clés sont facultatives** : l'appli marche sans aucune clé.

## Les vrais meubles de l'utilisateur

- **Meuble CD** (prioritaire) : 43 × 15 × 157 cm, 11 niveaux de 38 CD, 41 cm de largeur intérieure.
- **Billy** (80 × 26 cm, la demie fait 40 cm) : livres et films. Les niveaux 1, 3, 5 et 6 de la Billy « CD » sont réservés à d'autres usages. Les DVD sont à l'étage 1.
- **Tiroirs jeux** (`rangement-jeux`) : 3 tiroirs, 2 rangées côte à côte de 32 cm, jeux couchés.
- Le **rangement sur place** (écran « Scanner une étagère ») est un réglage par meuble : on scanne ce qui s'y trouve, de gauche à droite, et l'appli ne calcule rien.

## Historique des versions

| Date | Version | Contenu |
|---|---|---|
| 23/10/2026 | v1.0 | Scan + MusicBrainz/Discogs, classement, meubles, plan PDF, étiquettes, CSV |
| 14/11 | v1.1, v1.2 | Assistant de rangement, CD sans code-barres, recherche tolérante, tri par nom de famille |
| 14/11 → 15/11 | v2 A–E | 4 univers, nom « Mediamwa », livres, films, jeux, rangement par univers |
| 16–17/11 | | 67 consoles, supports (vinyle, VHS…), coffrets, notes /100, avis, lecture de photos, prix Discogs |
| 05/12 | | Mode Brocante (achat, envies, « À compléter »), version internationale FR/US/UK + anglais, page Confidentialité |
| 06/12 | Blocs 1–3 | Nettoyage (ESLint, Prettier, knip), interface « Doux » + Lucide + mode sombre, préparation Google Play, adresse déplacée à la racine |
| 06/12 | | État des jeux, import de listes, prêts, ventes, listes à partager, courbe de valeur, rappel de sauvegarde, Statistiques |
| 07–08/12 | | Clés Play dans assetlinks, import et synchro Discogs dans les deux sens, tutos « ? », langue par défaut |
| 09/12 | | Pochettes manquantes, compatibilité iPhone, « Ce soir ? », rangement sur place, « Compléter mes fiches » en fond |
| 10/12 | | « Une fois passée » (historique ancien), écran Mon historique, envie « Ce que j'aime » |
| 12/12 | | Corrections (tri, envies, total photo), « Ajoutés à l'instant » + Ranger, « Lire la boîte » |
| 13/12 | PR 1–17 | Compteur de dépense photos, Partager (collection pour les proches, Mon foyer), jeux de société, recherche tolérante partout, nouvel accueil, écran d'erreur au démarrage ; essai PaddleOCR puis appli d'essai ML Kit (PR 13) |
| 15/12 | | Scanner à 3 portes, choix du lecteur de photos, mode démo (lectures offertes) |
| 18–19/12 | **2.0** | Appli Android native (Capacitor + ML Kit), sauvegarde automatique, écran Santé, recherche dans tout, sélection multiple |
| 19–23/12 | **2.1** | Ma pile, Prêtés, étiquettes perso, « Mes manques » en ligne, « À remplir », nouveautés des séries, « Chercher chez… », recherches appli réduite, jeux de société par GameUPC (PR 70–97) |
| 24/12 | PR 98–99 | Vitesse, pochettes et batterie |
| 24–25/12 | PR 100–101 | Appli iPhone et iPad, iPhone pliant, fiche App Store, envoi à TestFlight |
| 26/12 | PR 102–119 | Identité « Vitrine » et icône « Tranches », imports .xls, .ods, PDF et Google Sheets, « Acheter » dans Mes envies, codes-barres manquants, « Explicite et réversible » |

Le détail est dans `git log`. Les messages de commit, en français, sont longs et explicites.
