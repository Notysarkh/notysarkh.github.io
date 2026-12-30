# MediaMwa (anciennement « Trieur à CD », puis « Mediamwa »)

Application web installable (PWA) pour **scanner, identifier, classer et ranger** une collection, dans **5 univers** : 🎵 Musique, 📚 Livres et BD, 🎬 Films, 🎮 Jeux vidéo, 🎲 Jeux de société.

Tout fonctionne **dans le navigateur** : pas de compte, données stockées sur l'appareil.

**Adresse de l'appli : https://notysarkh.github.io/**

**Nouveautés** : voir [CHANGELOG.md](CHANGELOG.md).

## Ce que fait l'appli

- **Scanner** : code-barres (caméra, douchette ou code tapé), recherche par titre (tolérante aux fautes de frappe), ou photo d'une couverture ou d'une rangée de tranches. Rien n'entre dans la collection sans validation.
- **Identifier** : MusicBrainz et Discogs (musique), BnF, Google Books et Open Library (livres), BnF, TMDB et Wikidata (films), BnF, RAWG et Wikidata (jeux vidéo), GameUPC et Wikidata (jeux de société).
- **Classer** : thèmes par univers (genre → artiste → albums, genre → auteur, console → titre, type de jeu…), règles modifiables.
- **Ranger** : l'appli propose une place à chaque objet dans tes meubles, ou note ce qui y est déjà (« Scanner une étagère », par photo ou codes-barres). Plan et étiquettes à imprimer.
- **Au quotidien** : « Ce soir ? » (3 idées tirées de la collection), historique, « Ma pile » (à lire, à voir), prêts, étiquettes perso, statistiques, avis extérieurs, valeur des disques (Discogs).
- **Compléter** : « À remplir » cherche en ligne ce qui manque aux fiches, « Mes manques » trouve les tomes, albums et jeux absents, et annonce les nouveautés de tes séries.
- **Mode Brocante** : « tu l'as déjà ? » en scannant en magasin, liste d'envies avec liens d'achat (sans commission), achats et ventes.
- **Partager** : la collection en fichier pour les proches (idées cadeaux, scan en magasin sans l'appli), et **Mon foyer** pour avoir la même collection sur plusieurs téléphones.
- **Import / export** : sauvegarde complète (automatique dans les applis Android et iPhone), tableur CSV, import de listes (.xlsx, .xls, .ods, CSV, PDF, lien Google Sheets), Discogs, MyLudo, BoardGameGeek, Goodreads, Babelio, Letterboxd et CLZ.
- Français et anglais, mode sombre, fonctionne hors ligne pour la consultation.

## Avec ou sans clé

- **Sans aucune clé**, l'appli marche : scan des codes-barres, recherche par titre, classement, rangement, Brocante, partage.
- **Clés facultatives** (gratuites sauf Claude), saisies dans Réglages > Clés des services, gardées sur l'appareil et jamais dans les sauvegardes : jeton Discogs, TMDB, RAWG, OMDb, Google Books, et clé Claude (Anthropic, payante) pour lire les photos.
- Une fonction qui demande une clé reste **visible** : en la touchant, l'appli propose de saisir la clé sur place.
- **Lire les photos sans clé** : dans les applis Android et iPhone, le téléphone lit lui-même les photos (ML Kit de Google, Vision d'Apple), gratuitement et sans rien envoyer. Partout, 7 lectures par Claude sont offertes par appareil, après accord ; elles passent par un petit relais ([worker/](worker/README.md)).

## Android, iPhone et iPad

- **Android** (dossier `android/`) : une vraie appli Capacitor depuis la 2.0 (décembre 2026 ; avant, le site affiché dans une appli). **Test fermé en cours** sur Google Play ; la production demande 12 testeurs pendant 14 jours. Pas à pas : [docs/android-publier.md](docs/android-publier.md).
- **iPhone et iPad** (dossier `ios/`) : une seule appli Capacitor, prête mais **pas encore publiée**. Un ami la publiera avec son compte Apple. Pas à pas : [docs/ios-publier.md](docs/ios-publier.md).
- Sur tous les téléphones, on peut aussi simplement installer le site (voir ci-dessous).

## Installer l'appli sur le téléphone

- **Android (Chrome)** : ouvre l'adresse ci-dessus, menu ⋮ → *Installer l'application* (ou *Ajouter à l'écran d'accueil*).
- **iPhone (Safari)** : ouvre l'adresse, bouton *Partager* (carré avec une flèche) → *Sur l'écran d'accueil*.

L'appli s'ouvre alors en plein écran comme une vraie application et fonctionne hors ligne pour la consultation (il faut internet pour identifier les objets).

À savoir :
- les données restent sur chaque appareil : le téléphone et le PC ont chacun leur collection. Pour partager la même collection entre plusieurs téléphones : Accueil → *Partager* → *Mon foyer*. Pour passer de l'un à l'autre une fois : Réglages → *Exporter*, puis *Importer* ;
- l'appli Google Play et le site installé sont aussi deux collections séparées, même sur un seul téléphone ;
- les clés et le jeton Discogs se saisissent sur chaque appareil (ils ne sont jamais transférés) ;
- l'adresse en ligne et la version de développement (localhost) sont deux « appareils » différents : leurs données ne se mélangent pas.

## Mettre à jour l'appli en ligne

Chaque modification envoyée sur GitHub (branche `main`) est testée puis publiée automatiquement en 2 minutes environ (onglet *Actions* du dépôt https://github.com/Notysarkh/notysarkh.github.io). Le site installé se met à jour tout seul à la prochaine ouverture. Les applis Android et iPhone, elles, attendent une nouvelle version dans leur magasin.

## Où en est le projet

Résumé à jour, décisions et questions ouvertes : [docs/contexte/README.md](docs/contexte/README.md).
Comment les premières fonctions ont été construites (octobre au 5 décembre 2026) : [docs/historique.md](docs/historique.md).

## Lancer l'appli sur le PC

Ouvre un terminal dans ce dossier, puis :

```bash
npm install
```

```bash
npm run dev
```

Ouvre ensuite http://localhost:5173 dans ton navigateur. Sur PC, il n'y a pas de caméra : tape les codes-barres dans le champ prévu (une douchette USB fonctionne aussi, elle « tape » le code).

## Tester sur le téléphone (même Wi-Fi que le PC)

Le téléphone n'autorise la caméra que sur une adresse sécurisée (https). Pour les tests, on lance une version https avec un certificat « maison » :

```bash
npm run dev:phone
```

1. Le terminal affiche une ligne `Network: https://192.168.x.x:5173/` : ouvre cette adresse sur le téléphone.
2. Le navigateur prévient que la connexion « n'est pas privée » (normal, le certificat est fait maison) : *Paramètres avancés → Continuer*.
3. Si Windows demande d'autoriser Node.js sur le réseau, accepte pour les **réseaux privés**.
4. Onglet **Scanner** → *Démarrer la caméra* → autorise la caméra.

Limite de ce mode de test : à cause du certificat « maison », le téléphone refusera d'**installer** l'appli et de la faire marcher **hors ligne**. Pour ces deux fonctions, utilise l'adresse en ligne ci-dessus. Le mode hors ligne a été vérifié sur PC, avec `npm run build` puis `npm run preview`.

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run dev` | Lance l'appli en local (PC) |
| `npm run dev:phone` | Lance l'appli en https, accessible depuis le téléphone |
| `npm test` | Lance les tests automatiques |
| `npm run e2e` | Rejoue les gestes essentiels à l'écran (après `npm run build`) |
| `npm run format`, `npm run lint` | Met le code en forme, puis le contrôle |
| `npm run build` | Prépare la version à mettre en ligne (dossier `dist`) |

## Organisation du code

La carte du code, dossier par dossier : [docs/contexte/02-architecture.md](docs/contexte/02-architecture.md).

## Hypothèses à connaître

- **Indice de confiance** (fichier `src/services/identify.ts`) : MusicBrainz 65, plus 20 si un seul album porte ce code (moins 20 s'il y en a plusieurs), plus 10 si Discogs confirme, moins 15 s'il contredit, moins 10 si le genre est inconnu. Seuil « identifié » : 80. Le barème est à ajuster à l'usage.
- **Épaisseurs** : standard 10,4 mm, slim 5,2 mm, double épais 22 mm, digipak 7 mm, carton 4 mm, coffret 30 mm. Les quatre dernières valeurs sont des estimations, modifiables dans les Réglages.
- **Année** : on garde l'année de **première sortie de l'album** (ex. *Rubber Soul* 1965, même pour un CD de 1987) pour le tri chronologique. L'année de l'édition est conservée à part.
- **User-Agent MusicBrainz** : un navigateur ne permet pas de le modifier. C'est celui du navigateur qui part, ce que MusicBrainz accepte (seuls les User-Agent vides ou génériques sont bridés). La limite d'1 requête par seconde est respectée.
- **Thèmes par défaut** (fichier `src/classification/themes.ts`) : 15 thèmes : Rock, Metal / Hard rock, Pop, Musique française, Électro, Hip-hop / Rap, Soul / Funk / R&B, Jazz / Blues, Folk / Country, Musiques du monde, Classique, BO de films, Enfants, Compilations, Divers. Au plus 16 thèmes et au moins 5 CD par thème : au-delà, les plus petits rejoignent leur thème parent (ex. Metal → Rock). La correspondance genres → thèmes est une liste de mots-clés à ajuster.
- **Thèmes créés par toi** (ajout ou scission) : jamais regroupés automatiquement, même s'ils sont petits. Ils peuvent donc faire dépasser le nombre maximum de thèmes.
- **Poids des votes** : grand genre 1, style 1,5, album marqué « Soundtrack » 3 (vers BO).
- **Musique française** : un artiste y va si la majorité de ses CD sont chantés en français (langue MusicBrainz). Si la langue est inconnue, on regarde son pays (France). Daft Punk, chanté en anglais, reste donc en Électro. Ne s'applique pas au classique, aux BO, aux disques pour enfants ni aux compilations.
- **Classique** : MusicBrainz crédite en général le compositeur en premier. Le tri utilise le champ « Compositeur » s'il est rempli, sinon le nom de tri de l'artiste.
- **Tes meubles** (fichier `src/layout/furniture.ts`) : meuble CD rempli en premier, 11 niveaux de 41 cm utiles (≈ 39 CD standard par niveau ; tu en comptes 38), 15 cm de profondeur, hauteur utile estimée à 13,5 cm. Billy ensuite : **80 cm de large supposés (76 cm utiles), 26 cm de profondeur utile, 6 tablettes en double rangée** : à corriger dans « Mes meubles » si besoin, et à décocher pour les tablettes réservées aux livres.
- **Double rangée dans le Billy** : il faut 28,4 cm de profondeur pour deux boîtiers ; avec 26 cm, la rangée de devant dépasse d'environ 2,4 cm (signalé, pas bloquant).
- **Boîtiers** : 14,2 cm de profondeur et 12,5 cm de hauteur (standard). Les coffrets plus grands ne sont pas pris en compte en hauteur.
- **Plan et étiquettes** utilisent les emplacements enregistrés (dernier rangement appliqué + CD insérés depuis), pas le calcul en cours.
- **Format des étiquettes** : planche type Avery L7159 (3 × 8) supposée ; imprime d'abord une page sur papier ordinaire pour vérifier l'alignement. Intercalaires de 14 cm de haut : ils dépassent d'environ 1,5 cm au-dessus des boîtiers (12,5 cm).
- **Rangée pleine** à l'insertion : l'appli le signale et conseille de pousser le dernier CD de la rangée au début de la suivante ; après beaucoup d'ajouts, mieux vaut réappliquer le rangement complet.
- **Synchro entre appareils** : manuelle, par fichier. « Mon foyer » (Partager) fusionne dans les deux sens : la fiche la plus récente l'emporte, et les ventes et suppressions passent aussi. Une sauvegarde importée depuis les Réglages transmet aussi les suppressions.
