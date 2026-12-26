# Mediamwa (anciennement « Trieur à CD »)

Application web installable (PWA) pour **scanner, identifier, classer et ranger** une collection, dans **5 univers** : 🎵 Musique, 📚 Livres et BD, 🎬 Films, 🎮 Jeux vidéo, 🎲 Jeux de société.

Tout fonctionne **dans le navigateur** : pas de serveur, pas de compte, données stockées sur l'appareil.

**Adresse de l'appli : https://notysarkh.github.io/**

**Nouveautés** : voir [CHANGELOG.md](CHANGELOG.md).

## Ce que fait l'appli

- **Scanner** : code-barres (caméra, douchette ou code tapé), recherche par titre (tolérante aux fautes de frappe), ou photo d'une couverture ou d'une rangée de tranches. Rien n'entre dans la collection sans validation.
- **Identifier** : MusicBrainz et Discogs (musique), BnF et Open Library (livres), BnF et TMDB (films), BnF et RAWG (jeux vidéo), Wikidata (jeux de société, films, jeux vidéo).
- **Classer** : thèmes par univers (genre → artiste → albums, genre → auteur, console → titre, type de jeu…), règles modifiables.
- **Ranger** : en 3 étapes guidées (meubles, ordre, ranger), avec plan imprimable, étiquettes, « Où est… ? » et rangement sur place.
- **Au quotidien** : « Ce soir ? » (3 idées tirées de la collection), historique de ce qui a été lu, vu, écouté ou joué, statistiques, avis extérieurs, valeur des disques (Discogs).
- **Mode Brocante** : « tu l'as déjà ? » en scannant en magasin, liste d'envies, manques dans les séries, achats.
- **Partager** : la collection en fichier pour les proches (idées cadeaux, scan en magasin sans l'appli), et **Mon foyer** pour avoir la même collection sur plusieurs téléphones.
- **Import / export** : sauvegarde complète, tableur CSV, import de listes (.xlsx, .xls, .ods, CSV, lien Google Sheets), Discogs, MyLudo et BoardGameGeek.
- Français et anglais, mode sombre, fonctionne hors ligne pour la consultation.

## Avec ou sans clé

- **Sans aucune clé**, l'appli marche : scan des codes-barres, recherche par titre, classement, rangement, Brocante, partage.
- **Clés facultatives** (gratuites sauf Claude), saisies dans Réglages > Clés des services, gardées sur l'appareil et jamais dans les sauvegardes : jeton Discogs, TMDB, RAWG, OMDb, Google Books, et clé Claude (Anthropic, payante) pour lire les photos.
- Une fonction qui demande une clé reste **visible** : en la touchant, l'appli propose de saisir la clé sur place.
- **Lire les photos sans clé** : pas encore possible sur l'appli web. Un premier essai sur le téléphone (PaddleOCR) a été retiré le 13/12/2026 car beaucoup trop lent. Une appli Android d'essai avec **ML Kit** (Google, sur l'appareil) lit une rangée de 12 tranches en moins de 2 secondes : c'est la piste retenue (voir ci-dessous).

## Android

- **Appli Google Play** (dossier `android/`) : une TWA, c'est-à-dire le site affiché en plein écran dans une appli. **Test fermé en cours** ; le test ouvert et la production demandent d'abord l'accès « production » de Google (12 testeurs pendant 14 jours).
- **Essai Capacitor + ML Kit** : une appli d'essai séparée (paquet « .essai », brouillon, pas publiée) qui lit le texte des photos directement sur le téléphone, sans clé. Concluante sur un vrai téléphone ; le passage de l'appli Play à Capacitor reste à décider.
- Sur Android comme sur iPhone, on peut aussi simplement installer le site (voir ci-dessous).

## Installer l'appli sur le téléphone

- **Android (Chrome)** : ouvre l'adresse ci-dessus, menu ⋮ → *Installer l'application* (ou *Ajouter à l'écran d'accueil*).
- **iPhone (Safari)** : ouvre l'adresse, bouton *Partager* (carré avec une flèche) → *Sur l'écran d'accueil*.

L'appli s'ouvre alors en plein écran comme une vraie application et fonctionne hors ligne pour la consultation (il faut internet pour identifier les CD).

À savoir :
- les données restent sur chaque appareil : le téléphone et le PC ont chacun leur collection. Pour partager la même collection entre plusieurs téléphones : Accueil → *Partager* → *Mon foyer*. Pour passer de l'un à l'autre une fois : Réglages → *Exporter*, puis *Importer* ;
- les clés et le jeton Discogs se saisissent sur chaque appareil (ils ne sont jamais transférés) ;
- l'adresse en ligne et la version de développement (localhost) sont deux « appareils » différents : leurs données ne se mélangent pas.

## Mettre à jour l'appli en ligne

Chaque modification envoyée sur GitHub (branche `main`) est testée puis publiée automatiquement en 2 minutes environ (onglet *Actions* du dépôt https://github.com/Notysarkh/notysarkh.github.io). L'appli installée se met à jour toute seule à la prochaine ouverture.

## Où en est le projet

Résumé à jour, décisions et questions ouvertes : [docs/contexte/README.md](docs/contexte/README.md).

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

## Historique détaillé

Les sections suivantes décrivent les fonctions dans l'ordre où elles ont été construites (d'abord pour les CD, puis pour chaque univers). Depuis le 13/12/2026, les nouveautés sont dans [CHANGELOG.md](CHANGELOG.md).

## Classement (étape 2)

Onglet **Classement** : l'appli propose un plan **thème → artiste (A → Z) → albums (du plus ancien au plus récent)**, recalculé en direct. Rien ne change dans ta collection tant que tu n'as pas appuyé sur **Appliquer ce classement**.

- **Un artiste = un seul thème** : chacun de ses CD « vote » d'après ses genres et styles, et l'artiste va dans le thème majoritaire. Les artistes partagés (moins de 60 % des voix) sont listés « à cheval » pour que tu vérifies.
- **Forcer un artiste** : liste déroulante à droite de son nom (« Auto » = choix de l'appli).
- **Catégories spéciales** : Compilations multi-artistes (par titre), BO de films (par titre de film), Classique (par compositeur, champ « Compositeur » des fiches), Enfants, Musique française (option).
- **Compléter ma collection** : récupère les fiches d'artistes MusicBrainz (genres, pays) et, avec un jeton Discogs, les styles des CD qui n'en ont pas. Environ 1 seconde par élément, en arrière-plan.
- **Thèmes et règles** : renommer, changer la couleur, réordonner (ordre des meubles), ajouter ou retirer des mots-clés, fusionner, scinder (choisir des styles pour créer un nouveau thème), nombre max de thèmes, minimum de CD par thème, thème parent.

## Rangement (étape 3)

Onglet **Rangement** : l'appli répartit la collection dans tes meubles en suivant l'ordre du classement, et dessine chaque meuble avec ses rangées colorées par thème (premier → dernier artiste, nombre de CD, remplissage). Touche une rangée pour voir ses CD de gauche à droite. **Appliquer ce rangement** enregistre l'emplacement de chaque CD (visible dans sa fiche : « Billy · niveau 3 · derrière · 12e CD en partant de la gauche »).

- **Ordre de remplissage** : meuble par meuble (ordre de « Mes meubles »), de haut en bas, de gauche à droite, rangée de devant puis de derrière.
- **Marge de croissance** (15 % par défaut) : chaque rangée n'est remplie qu'à 87 % environ, pour pouvoir insérer un futur CD à sa place sans tout décaler.
- **Artistes non coupés** : un artiste qui ne tient pas en entier passe à la rangée suivante, sauf si cela laisserait plus d'un tiers de la rangée vide (il est alors coupé, et c'est signalé).
- **Conseils** : surcharge (avec la marge qui permettrait de tout ranger), rangées vides en fin de meuble, artistes coupés.
- **Mes meubles** : niveaux, cases par niveau, largeur / hauteur / profondeur utiles, double rangée, deux couches, cases réservées à autre chose (décocher), ordre de remplissage, et modèles prêts à l'emploi (meuble CD, Billy 80 et 40, Kallax 4×4 / 2×4 / 1×4, étagère générique).

## Sorties et usage au quotidien (étape 4)

- **Ranger toute une pile** (après un scan d'inventaire de toute la collection) : applique le rangement, puis onglet **Scanner → 📦 Ranger mes CD**. Rescanne chaque CD de la pile : l'appli affiche en grand son emplacement (meuble, niveau, devant/derrière, n°), ses voisins, et le compte comme rangé (compteur « 312 / 700 rangés »). « Ordre de la rangée » donne la liste complète pour remettre chaque étagère dans l'ordre. Pas besoin de faire des lots pendant le scan.
- **Où est ce CD ?** Onglet Collection : tape quelques lettres de l'artiste ou du titre. Chaque CD affiche son emplacement (📍 « Billy · niv. 2 · devant · n° 12 »). Sa fiche montre un petit dessin du meuble avec la rangée en surbrillance.
- **Plan imprimable** (Rangement → 🖨️) : meuble par meuble, rangée par rangée, la liste numérotée des CD. « Imprimer » ouvre la fenêtre d'impression : choisis « Enregistrer au format PDF » pour un fichier.
- **Étiquettes intercalaires** (Rangement → 🏷️) : « Rock — A à G »… une par thème et par rangée, par lettre ou par thème. Deux formats : étiquettes 63,5 × 33,9 mm (24 par page A4) ou intercalaires 12 × 14 cm (2 par page) à coller sur du carton.
- **Nouveau CD** : une fois le rangement appliqué, un CD ajouté s'affiche dans « Nouveaux CD à ranger » (onglet Rangement, et dans sa fiche) avec sa place exacte (« juste après X, juste avant Y »). « C'est rangé » l'enregistre : seuls ses voisins de droite glissent d'une place, aucune autre rangée ne bouge.
- **Tableur (CSV)** (Réglages) : export de toute la collection avec thème et emplacement (séparateur « ; », accents et codes-barres préservés pour Excel). Import : une ligne avec un id connu met ce CD à jour (cellules vides = inchangé), une ligne sans id ajoute un CD. Thème, emplacement et confiance ne sont pas relus.
- **Sauvegarde complète (JSON)** : toujours dans Réglages, pour passer du téléphone au PC.

## Version 1.1

- **Étape A ✅** : indicateur « sans code-barres » (coché automatiquement quand il n'y a pas de code), statut « à ranger / rangé le … » visible partout (filtres dans la Collection), thème choisi sur la fiche d'un CD (il s'applique à tout l'artiste ; un choix fait dans l'écran Classement reste prioritaire), et « Compilation perso » (CD gravé, mix) : un nom, un thème choisi, rangée à la fin de ce thème par ordre alphabétique.
- **Étape B ✅** : fiche « Où le ranger » en 3 blocs : emplacement (avec dessin du meuble), liste théorique (le plan : 2 CD avant / 2 après, réglable dans Réglages, badges « Rangé ✓ » / « À ranger »), liste réelle (voisins déjà posés, « Place-le entre X et Y », « Identique au plan ✓ », début / fin de rangée avec le voisin le plus proche, place à laisser pour les CD encore à venir, rangée vide → « place-le à gauche / au centre / à droite »). Gros bouton « Rangé ✓ » (le scan ne compte plus automatiquement), « Annuler », progression totale / par meuble / par rangée. Dans le Scanner (mode « Ranger mes CD », caméra en pause pendant la fiche) et dans la fiche de chaque CD.
- **Étape C ✅** : écran « CD sans code-barres » (Rangement → 💿, ou depuis le Scanner) : filtre par thème, recherche tolérante aux fautes et aux accents (« brasens copain » trouve Brassens), méthode de la « pile triée » : 1. la liste dans l'ordre exact du rangement (grands numéros, thème coloré, emplacement) pour trier la pile, 2. rangement un par un avec la fiche « Où le ranger », « Rangé ✓ » passe au suivant tout seul. Liste imprimable à cocher (PDF).
- **Transfert PC → téléphone** : la sauvegarde contient le rangement appliqué. Si aucun rangement n'a encore été appliqué sur l'appareil qui importe, il reprend automatiquement les meubles, les thèmes et les emplacements du fichier (sinon, cocher « remplacer aussi… »).
- **Thème changé après le rangement** (CD gravé, artiste forcé sur sa fiche) : le ou les CD concernés passent « à ranger » et leur fiche propose la nouvelle place, sans rien décaler ailleurs.
- **Étape D ✅** : « 🔍 Où est ce CD ? » (Collection ou Rangement) : recherche instantanée tolérante aux fautes et aux accents (ou par code-barres), puis la fiche avec l'emplacement et les voisins théoriques et réels (« Il est rangé entre X et Y »). La recherche de la Collection devient elle aussi tolérante.

## Version 1.2 (corrections d'après l'analyse de la collection réelle)

- **Un artiste = un seul groupe**, même si ses CD ont des noms affichés différents (collaborations « Bobby McFerrin & Chick Corea » rangées avec le premier artiste crédité) : regroupement par nom de tri.
- **Noms de tri « Nom, Prénom »** : « Compléter ma collection » commence par vérifier sur MusicBrainz les artistes mal triés (« Joan Baez » → « Baez, Joan »). Les noms de scène que MusicBrainz trie tels quels (« Fatboy Slim ») ne sont pas touchés. La liste des noms corrigés s'affiche ; un nom qui ne convient pas se corrige dans le champ « Nom de tri » d'une fiche (il s'applique alors à tous les CD de l'artiste).
- **16 thèmes au maximum** (au lieu de 12) : avec « Musique française » en plus, Metal, Soul et Hip-hop restent séparés.
- **Folk / Country rangé avec les Musiques du monde** (ses mots-clés et ses artistes forcés y passent).
- **Albums d'un artiste** : année de première sortie, du plus ancien au plus récent (à défaut, année de l'édition), puis titre par ordre alphabétique en cas d'égalité ; sans année, à la fin.
- **Thème « Musique française »** activé (chanson, rock et pop français : langue des textes, style « chanson », sinon pays France).
- **« BO films & jeux vidéo »** : reconnaît aussi les musiques de jeux vidéo et d'anime. Noms japonais affichés en lettres latines quand MusicBrainz les connaît (l'original est gardé).
- **Étiquettes parasites** de MusicBrainz (« No Isrc », « Fix Pseudo-Releases », prix, années…) ignorées et retirées.
- **Épaisseur « double épais »** : 22 mm (mesurée).
- **Réappliquer le rangement sans tout déplacer** : un CD déjà rangé qui reste dans la même rangée et dans le bon ordre garde son statut « rangé » ; seuls les autres repassent « à ranger ». L'écran Rangement l'annonce avant d'appliquer.
- Mise à jour automatique des données existantes à l'ouverture (rien à faire).

## Version 2 : Mediamwa

Une seule appli, quatre **univers** au départ (cinq depuis le 13/12/2026 avec 🎲 Jeux de société) choisis sur l'écran d'accueil : 🎵 Musique, 📚 Livres / BD, 🎬 Films, 🎮 Jeux vidéo. Chaque univers a sa collection, son scanner, son classement et son rangement ; les réglages et la sauvegarde sont communs. Au démarrage, l'appli rouvre le dernier univers utilisé ; le bandeau en haut de l'écran ramène à l'accueil.

| Étape | Contenu | État |
|---|---|---|
| A | Accueil et univers, nom « Mediamwa », tes CD dans l'univers CD sans rien changer | ✅ fait |
| B | Livres / BD : ISBN, genre → auteur → date ; BD par série et tome, mangas et comics à part | ✅ fait |
| C | DVD / Blu-ray (mélangés) : genre → titre, clé TMDB gratuite | ✅ fait |
| D | Jeux vidéo : console → titre (PS1, PS2, PS3, PSP, NDS, Switch, Super Nintendo), clé RAWG gratuite | ✅ fait |
| E | Rangement par univers (Billy partagé livres / films, rangements des jeux), contrôle de la hauteur | ✅ fait |

### Étape B : Livres / BD

- **Scan de l'ISBN** (code-barres 978 / 979 au dos du livre). Un ISBN scanné depuis l'univers CD part automatiquement dans « Livres / BD ».
- **Identification** : catalogue de la **BnF** (gratuit, sans compte : tout ce qui est publié en France, BD, mangas et comics compris ; recherche par ISBN à 13 puis à 10 chiffres pour les notices anciennes), sinon **Open Library** (fiche alors « à vérifier »). Google Books n'est pas utilisé : sans clé personnelle, son quota gratuit est épuisé.
- **Fiche livre** : type (livre, BD, manga, comics), auteur(s) et nom de tri « Nom, Prénom », série et tome, éditeur, collection, année, pages, hauteur (cm) et épaisseur (mm, estimée d'après le nombre de pages).
- **Classement des livres** (règles séparées de celles des CD, onglet Classement dans l'univers Livres / BD) : Romans, Polars / Thrillers, SF / Fantasy, Jeunesse, Histoire, Pratique, Beaux livres, Divers → auteur (nom de famille) → date ; BD, Mangas, Comics → série (A → Z) → tome, les albums isolés au nom de leur auteur. Un genre choisi pour un auteur (ou une série) vaut pour tous ses livres.
- **Livre sans ISBN** (« + Livre sans ISBN ») : recherche par titre et auteur dans le catalogue de la BnF (même les livres anciens), ou saisie à la main.
- **Hypothèses à vérifier sur tes livres** : le genre est deviné (type BnF « Bandes dessinées », langue d'origine japonaise, sens de lecture japonais, éditeurs de mangas / comics, collection « Policier » ou « Science-fiction », cadre de classement BnF 803 = roman, 809 = jeunesse, 640 = pratique, 9xx = histoire, mots nets du résumé) ; épaisseurs estimées : poche ≈ 0,055 mm / page + 1 mm, grand format ≈ 0,07 mm / page + 3 mm, manga ≈ 0,065 mm / page + 1 mm, album de BD ≈ 10 mm.
- **Pas encore** : rangement des livres dans les meubles, « Où est ce livre ? » et « pile triée » des livres sans ISBN → étape E.

### Nouveautés du 05/12/2026

- **Esthétique (Pixel 10a)** : accueil sans défilement (tuiles plus compactes, 4 raccourcis sur une ligne : Brocante, Envies, Manques, Réglages) ; Réglages en rubriques dépliables (Clés des services, Avis et prix, Sauvegarde et export, Scan et rangement, Diagnostic, Effacer), avec un champ unique par clé (`ApiKeyField`) ; textes raccourcis, surtout au Scanner (titre + modes sur une ligne, boutons « Par titre / Par photo », une seule astuce de clé), en Brocante, à l’écran Photo et dans la file.
- **Mode Brocante (étape 4) : manques** (« 🧩 Mes manques » sur l’accueil, en Brocante et dans « Mes envies ») : numéros manquants des séries de livres / BD (tomes), des sagas de films et des séries TV (saisons, coffrets compris), entre 1 et le plus grand numéro possédé, ou jusqu’au nombre total indiqué pour la série. En Brocante, « 🧩 Complète ta série « X » : tome 8 » (ou « tu as déjà ce numéro »), même si le nom de série diffère un peu (« Une aventure d’Astérix » / « Astérix »). Nombres totaux gardés dans la sauvegarde.
- **Mode Brocante (étape 3) : liste d’envies** (« ⭐ Mes envies » sur l’accueil et en Brocante) : titre, auteur / artiste / réalisateur ou console, prix max et note ; l’objet est cherché dans les bases pour retenir son vrai titre et son image. En Brocante, un objet de la liste s’affiche « ⭐ Dans ta liste d’envies · prix max … » (même code-barres, même album MusicBrainz, ou même œuvre ; un jeu sur la console voulue) ; « ⭐ À mes envies » ajoute un objet vu (trop cher aujourd’hui) ; une envie achetée quitte la liste (« Trouvées récemment »). Gardée dans la sauvegarde JSON et fusionnée à l’import ; une envie retirée ne réapparaît pas.
- **Mode Brocante (étape 2) : « 🛒 Je l’achète »** : prix payé et lieu (retenu pour les achats suivants), puis ajout direct à la collection (fiche complétée en ligne, code-barres scanné, prix Discogs déjà lu ; objet non identifié : « à vérifier » dans l’univers choisi ; 2e exemplaire possible). Récapitulatif de la session : nombre d’achats, dépensé, et valeur Discogs des disques achetés comparée au prix payé. Sur toutes les fiches : « Prix payé », « Acheté le », « Où » ; colonnes CSV correspondantes.
- **Mode Brocante (étape 1)** : bouton « 🛍️ Mode Brocante » sur l’accueil. On scanne un objet de n’importe quel univers (un ISBN est un livre ; sinon musique, films et jeux sont cherchés en même temps), ou on le cherche par titre / photo en choisissant l’univers. Verdict en grand : ✅ « tu l’as déjà » (même code-barres, vérifié même sans réseau), 🟡 « tu as déjà cette œuvre » (même album MusicBrainz, ou même titre + même artiste / auteur / réalisateur ; un jeu sur une autre console ; « HD », « GOTY »… ignorés), 🆕 « tu ne l’as pas ». Prix Discogs automatique pour la musique, ta valeur pour ton exemplaire, et liens vers les ventes réelles (eBay objets vendus, par titre et par code-barres, Leboncoin, Vinted, Discogs). Rien n’est ajouté à la collection ; la liste reste tant que l’appli est ouverte. Étapes suivantes prévues : « Je l’achète », liste d’envies, manques.
- **Tris de la collection** (4 univers) : « prix » (ma valeur, sinon prix conseillé ou le plus bas de Discogs ; le plus cher d’abord) et « avis extérieurs » (Metacritic, sinon IMDb ×10, sinon Rotten Tomatoes, sinon MusicBrainz) ; les objets sans valeur restent à la fin.
- **Reconnaissance par photo dans tous les univers** (Scanner → « 📸 Par photo ») : couverture, pochette ou jaquette, ou rangée vue par la tranche. Claude Haiku 5.5 lit les titres et, selon l’univers, l’auteur et le tome (livres), l’artiste et le support (musique), le support et la saison (films), la console (jeux). Chaque objet est ensuite cherché dans les bases de l’univers (BnF / Open Library, MusicBrainz / Discogs, TMDB / BnF, RAWG / BnF), avec un 2e essai plus large ; tu vérifies, tu peux choisir un autre résultat ou corriger le support / la console, puis tu ajoutes. Un code-barres inconnu dans la file peut se compléter par « 📷 Lire la couverture / pochette / jaquette ». Erreurs d’Anthropic expliquées en clair (clé refusée, crédit épuisé…).

### Nouveautés du 17/11/2026 (suite)

- **Valeur de la musique (Discogs, phase 1)** : Réglages → « Valeur de ta musique » → « Mettre à jour les prix ». Pour chaque disque relié à son édition Discogs : prix le plus bas en vente (en euros) et nombre en vente, sans clé. Avec le jeton : édition retrouvée par le code-barres, et **prix conseillé état VG+** (demande d’avoir rempli ses paramètres de vendeur Discogs). « Ma valeur » (fiche, tous univers) passe avant l’estimation. Valeur affichée sur la fiche et dans la collection (« ≈ 12 € »), valeur totale de la liste, colonnes CSV. Jeux, films, livres : pas de source gratuite (phase 2 éventuelle : eBay via un petit serveur, ou PriceCharting payant).
- **Caméra arrière principale** : au premier usage, l’appli repère la caméra arrière principale (pas l’ultra grand-angle, le téléobjectif ni la caméra avant) d’après le nom des caméras, la retient sur l’appareil et l’ouvre directement ensuite.
- **Numéro de version** (bas des Réglages) : version_majeure.AAMMJJ.hhmm, heure de Paris au moment de la mise en ligne (ex. 1.261117.2150) ; la version majeure vient de `package.json` (1).
- **Caméra occupée** (« Could not start video source ») : avant d’ouvrir la caméra, l’appli referme tout ce qu’elle tenait encore ouvert ; si la caméra est occupée, elle réessaie puis passe à des réglages plus simples ; message clair et bouton « Réessayer » sinon (`src/lib/camera.ts`).
- **Ma photo sur une fiche** : bouton « 📷 Ma photo » sous l’image de la fiche ; elle remplace l’image trouvée automatiquement (« Remettre l’image trouvée » pour revenir).
- **Coffrets de séries** : « Créer un coffret » propose « 🎬 Films (saga) » ou « 📺 Série TV (saisons) ». Série : recherche TMDB de la série puis saisons à cocher (sans clé TMDB : nombre de saisons, toutes cochées au départ). La fiche d’un coffret de série a des cases « Saisons dans le coffret » ; il se range à la place de sa première saison, avec les saisons achetées à part. La BnF donne parfois les saisons dans le titre (« l’intégrale des saisons 1 à 3 »).
- **Avis extérieurs** : « Récupérer toutes les notes » met à jour toutes les notes d’un univers (date de la dernière mise à jour affichée) ; un objet ajouté à la main reçoit ses notes tout de suite.
- **Scanner** : gros bouton « 🔎 Recherche par titre » en haut, pour tous les univers (films : « ou coffret » ; jeux : « 📸 Par photo »).

### Nouveautés du 17/11/2026

- **Support choisi dans la file du scanner** (films, musique) : un film au code-barres inconnu n’est plus forcément un DVD ; le support se choisit aussi pour un résultat trouvé.
- **Ma note** : note personnelle sur 100 (curseur sur la fiche), affichée dans la collection à la place du pourcentage d’identification (verte à partir de 80) ; tri « ma note » ; colonne CSV « Ma note ».
- **Coffret de films depuis la recherche** : Ajouter → « 📦 Créer un coffret » (et « Choisir les films depuis la recherche » sur la fiche d’un coffret) : nom du coffret → films de la saga proposés cochés (clé TMDB) + recherche par titre → une seule fiche (liste, saga, genre, année, affiche).
- **Avis extérieurs** : Metacritic des jeux (via RAWG, sans nouvelle clé) ; Metacritic + IMDb + Rotten Tomatoes des films (via OMDb, clé gratuite) ; note MusicBrainz de la musique (affichée à partir de 3 votes). Reçus au scan ; Réglages → « Avis extérieurs » complète la collection existante. Une erreur réseau ou une clé non activée ne marque pas l’objet comme vérifié.
- **Jeux par photo** (Scanner → « 📸 Jeux par photo ») : photo d’une jaquette ou d’une rangée de tranches ; Claude Haiku 5.5 lit titres et consoles, l’appli cherche chaque jeu (RAWG + BnF), tu coches puis ajoutes. Doublons (déjà dans la collection, ou sur une photo précédente) décochés. Un code-barres inconnu peut aussi se compléter par « 📷 Lire la jaquette ». Clé API Anthropic personnelle (payante), restée sur l’appareil ; les photos sont envoyées à Anthropic. Non testé avec une vraie clé ; taux de réussite à mesurer sur de vraies rangées.

### Musique (16/11/2026)

- L’univers « CD » s’appelle **« Musique »** (un objet = un « disque »). Supports : CD, vinyle 33 tours, vinyle 45 tours, cassette, MiniDisc, SA-CD, DVD-Audio, Blu-ray Pure Audio. Le support est lu dans MusicBrainz (« 12" Vinyl », « Cassette »…) et Discogs. CD et SA-CD : épaisseur selon le boîtier (standard, digipak…) ; autres supports : dimensions par défaut (HYPOTHÈSES, `src/lib/musicFormats.ts`), multipliées par le nombre de disques pour les vinyles et cassettes. Colonne « Support musique » dans le CSV.

### Étape C : Films (DVD, Blu-ray…)

- **Supports** (16/11/2026) : DVD, Blu-ray, Blu-ray 4K, HD DVD, clé USB, LaserDisc, VHS, Betamax, reconnus aussi dans les notices BnF (« vidéocassette », « vidéodisque »…). Dimensions par défaut : HYPOTHÈSES (voir `src/lib/videoFormats.ts`) ; pour les cassettes et les LaserDisc, l’épaisseur est multipliée par leur nombre. L’univers s’appelle désormais « Films ».
- **Coffrets** (16/11/2026) : une seule fiche par coffret (case « Coffret » + liste des films, une ligne par film), rangée comme un seul objet. La liste est lue dans la note de contenu de la BnF (champ 327, ex. Harry Potter années 1-5) ; sinon, avec une clé TMDB, d’après la saga du même nom (à vérifier) ; sinon à la main. Un titre avec « intégrale », « coffret », « trilogie », « années 1-5 », « 5 films »… sur plusieurs disques est reconnu comme coffret (une seule saison de série, non). Chercher un film du coffret trouve le coffret. Colonnes « Coffret » et « Contenu du coffret » dans le CSV.
- **Sagas** : le champ « Saga ou série TV » + « N° » garde les films d’une saga ensemble, dans l’ordre, tous supports mélangés ; un coffret sans numéro passe en tête de sa saga. Avec une clé TMDB, la saga et le numéro d’un film scanné sont remplis automatiquement (non testé sans clé).

- **Scan du code-barres** dans l'univers 🎬 : catalogue de la **BnF** (dépôt légal des vidéos éditées en France) → titre, réalisateur, éditeur, DVD ou Blu-ray (« BD vidéo »), nombre de disques, genre. Mesuré sur 193 DVD / Blu-ray de grands éditeurs : 81 % ont un genre, 87 % un réalisateur.
- **TMDB (facultatif, clé gratuite dans les Réglages)** : affiche, année de sortie du film, genres manquants, réalisateur, et recherche par titre (films étrangers). La clé reste sur l'appareil, jamais dans le code ni les sauvegardes. Non testé sans la clé de l'utilisateur.
- **Classement** (règles propres aux films) : Action / Aventure, Comédie, Drame, Policier / Thriller, SF / Fantastique, Horreur, Animation, Jeunesse / Famille, Documentaires, Séries TV, Musique / Concerts, Divers → titre (A → Z), DVD et Blu-ray mélangés ; les saisons d'une série TV restent ensemble (champs « Série TV » et « Saison » de la fiche).
- **Film non reconnu** : « + Film par son titre » (TMDB si clé, et catalogue de la BnF).
- **Hypothèses** : boîtier DVD 14 mm × 19 cm, Blu-ray 11 mm × 17 cm, coffrets plus épais selon le nombre de disques ; « diffusé à la télévision » sur 2 disques ou plus = série TV.
- **Pas encore** : rangement des films dans les meubles (Billy, étage 1 aujourd'hui) → étape E.

### Étape D : Jeux vidéo

- **Scan du code-barres** dans l'univers 🎮 : catalogue de la **BnF** (dépôt légal des jeux vidéo) → titre, console, éditeur, année, genre. Mesuré sur 150 notices par console (PS1, PS2, PS3, PSP, Nintendo DS, Switch, Super Nintendo) : 93 à 99 % ont un code-barres, la console est écrite dans 95 à 99 % des cas. La BnF garde le code tel qu'il a été saisi (13, 12 ou 11 chiffres) : l'appli essaie toutes les écritures.
- **Console des jeux que tu scannes** (écran Scanner) : sert quand la notice ne l'indique pas (pré-notices des jeux récents, ex. *Mario Kart 8 Deluxe*). Sinon, l'appli la demande pour chaque jeu dans la file.
- **RAWG (facultatif, clé gratuite dans les Réglages)** : image du jeu, année de sortie d'origine, genres, et recherche par titre (jeux importés). La clé reste sur l'appareil, jamais dans le code ni les sauvegardes. Non testé sans la clé de l'utilisateur.
- **Classement** (règles propres aux jeux) : un thème par console, dans l'ordre PS1, PS2, PS3, PSP, Nintendo DS, Switch, Super Nintendo, puis « Autres consoles » ; dans chaque console, les jeux par titre (A → Z). Aucun regroupement automatique : les jeux Super Nintendo gardent leur place.
- **Jeu non reconnu** : « + Jeu par son titre » (titre + console ; catalogue de la BnF, et RAWG si clé).
- **Hypothèses** : épaisseur et hauteur des boîtes par console (PS1 10 mm × 13 cm, double 24 mm ; PS2 14 mm × 19 cm ; PS3 14 mm × 17 cm ; PSP 15 mm × 18 cm ; DS 14 mm × 14 cm ; Switch 11 mm × 17 cm ; boîte carton Super Nintendo 35 mm × 19 cm) ; un « (PlayStation) » sans numéro à la BnF = PS1.
- **Consoles** (16/11/2026) : 67 consoles, regroupées par fabricant dans les listes (Sony, Nintendo, Microsoft, Sega, NEC, SNK, Bandai, Atari, Commodore, autres, ordinateurs) et rangées par date de sortie : en plus des précédentes, Game Boy Color, Virtual Boy, SG-1000, Master System, Game Gear, Mega-CD, 32X, Saturn, Dreamcast, PC Engine, SuperGrafx, PC Engine CD, PC-FX, Neo Geo AES / CD / Pocket / Pocket Color, WonderSwan (Color), Playdia, Atari 2600 / 7800 / ST, Lynx, Jaguar, Commodore 64, Amiga, Amiga CD32, Intellivision, Odyssey 2 / Videopac, ColecoVision, Vectrex, 3DO, FM Towns Marty, CD-i, Casio Loopy, Apple Pippin, Nokia N-Gage, ZX Spectrum, Amstrad CPC, MSX. Sur un appareil qui a déjà ses thèmes, les nouvelles consoles rejoignent « Autres consoles » (une seule fois) ; un jeu dont la console n’a aucun thème y va aussi. Dimensions des boîtes de ces consoles : HYPOTHÈSES grossières, à corriger sur la fiche.
- **Pas encore** : rangement des jeux dans leurs meubles → étape E.

### Étape E : rangement de chaque univers

- **Mes meubles** (accessible depuis chaque univers) : chaque meuble a un univers (CD, livres, films, jeux), et chaque niveau (ou case) peut en avoir un autre, ou être réservé à autre chose. Un meuble ajouté depuis un univers lui est attribué.
- **Meubles ajoutés une seule fois** (identifiants fixes, pour que téléphone et PC restent d'accord) : Billy livres 1 et 2 (80 cm), Billy livres (demie, 40 cm), « Rangement jeux » (copie du meuble CD : hauteur utile 13,5 cm, à corriger). Le niveau 1 de la Billy passe aux DVD / Blu-ray s'il était réservé à autre chose. Rien d'autre ne change : les CD gardent exactement leurs places.
- **Rangement, plan imprimable, étiquettes, « Où est… ? », mode « Ranger » du scanner, pile triée des objets sans code-barres** : disponibles dans les quatre univers, chacun avec ses meubles et sa date de rangement appliqué.
- **Contrôle de la hauteur** : chaque objet est comparé à la hauteur utile de son étagère (CD sans hauteur connue : 12,5 cm) ; les objets trop hauts sont listés dans l'onglet Rangement (simple avertissement, la répartition ne change pas).
- **Position des objets** (par meuble, dans « Mes meubles ») : « Debout » (par défaut) ou « Couchés, tranche vers le haut » (tiroirs, bacs). Couchés, c'est la **largeur** du boîtier qui est comparée à la hauteur utile ; la place dans les rangées ne change pas. Largeurs supposées (à mesurer) : boîtier CD / PS1 14,2 cm, DVD et jeux PS2, PS3, Wii, Xbox 13,5 cm, Blu-ray 12,8 cm, DS / 3DS / Game Boy 12,5 cm, Super Nintendo 13 cm, Switch / PSP / Vita 10,5 cm ; livres : largeur inconnue, pas de contrôle.
- **Sans boîte (en vrac)** : case sur la fiche (jeux, CD, films). L'objet garde son thème mais ne prend pas de place dans les meubles ; l'onglet Rangement le liste dans « Rangés à part », et sa fiche « Où le ranger » le dit (bouton « Rangé ✓ » disponible). Cocher la case sur un objet déjà placé le retire de sa rangée. Colonne « Sans boîte » dans l'export CSV.
- **Sauvegarde** : elle garde les dates de rangement de chaque univers ; un appareil qui n'a pas encore rangé un univers reprend celui du fichier. Une ancienne sauvegarde reçoit les meubles de l'étape E.
- **Pas encore vérifié** : la profondeur des boîtiers DVD / jeux dans les meubles (seule celle des CD l'est).
- **Export CSV** : tous les univers (colonne « Univers », plus série, tome, console, support vidéo, hauteur…) ; l'import remet chaque ligne dans son univers.
- **Code-barres introuvable** (réédition, import) : recherche par titre directement dans la file du scanner (titre + console pour les jeux, titre + auteur pour les livres, titre pour les films, artiste + titre pour les CD) ; le résultat choisi garde le code-barres scanné.
- **Mes consoles** : à la première ouverture de l'univers Jeux vidéo, chacun choisit ses consoles et leur ordre (un thème par console, les autres dans « Autres consoles ») ; modifiable ensuite depuis Thèmes et règles. Un appareil qui a déjà des jeux garde ses consoles sans rien demander.

## Commandes utiles

| Commande | Rôle |
|---|---|
| `npm run dev` | Lance l'appli en local (PC) |
| `npm run dev:phone` | Lance l'appli en https, accessible depuis le téléphone |
| `npm test` | Lance les tests automatiques |
| `npm run build` | Prépare la version à mettre en ligne (dossier `dist`) |

## Organisation du code

```
src/
  db/          base de données locale (types de données + tables)
  classification/  thèmes par défaut et moteur de classement (sans écran, testé à part)
  layout/      meubles, répartition, insertion d'un nouveau CD, étiquettes (sans écran, testés à part)
  lib/         petits outils : codes-barres, noms de tri, formats/épaisseurs, comparaison de textes
  services/    MusicBrainz, Discogs, BnF (livres, films, jeux), Open Library, TMDB, RAWG, identification + confiance,
               file de scan, collection, sauvegarde, réglages
  components/  éléments d'écran réutilisables (lecteur de code-barres, pochette, formulaire CD…)
  views/       les écrans : Collection, Scanner, À vérifier, Ajouter, Fiche CD, Classement, Thèmes, Rangement, Meubles, Plan imprimable, Étiquettes, Brocante, Envies, Ce soir ?, Historique, Statistiques, Partager, Collection partagée, Réglages
```

## Hypothèses à connaître

- **Indice de confiance** (fichier `src/services/identify.ts`) : MusicBrainz 65, plus 20 si un seul album porte ce code (moins 20 s'il y en a plusieurs), plus 10 si Discogs confirme, moins 15 s'il contredit, moins 10 si le genre est inconnu. Seuil « identifié » : 80. Le barème est à ajuster à l'usage.
- **Épaisseurs** : standard 10,4 mm, slim 5,2 mm, double épais 24 mm, digipak 7 mm, carton 4 mm, coffret 30 mm. Les quatre dernières valeurs sont des estimations, modifiables dans les Réglages.
- **Année** : on garde l'année de **première sortie de l'album** (ex. *Rubber Soul* 1965, même pour un CD de 1987) pour le tri chronologique. L'année de l'édition est conservée à part.
- **User-Agent MusicBrainz** : un navigateur ne permet pas de le modifier. C'est celui du navigateur qui part, ce que MusicBrainz accepte (seuls les User-Agent vides ou génériques sont bridés). La limite d'1 requête par seconde est respectée.
- **Thèmes par défaut** (fichier `src/classification/themes.ts`) : 15 thèmes : Rock, Metal / Hard rock, Pop, Musique française, Électro, Hip-hop / Rap, Soul / Funk / R&B, Jazz / Blues, Folk / Country, Musiques du monde, Classique, BO de films, Enfants, Compilations, Divers. Au plus 12 thèmes et au moins 5 CD par thème : au-delà, les plus petits rejoignent leur thème parent (ex. Metal → Rock). La correspondance genres → thèmes est une liste de mots-clés à ajuster.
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
