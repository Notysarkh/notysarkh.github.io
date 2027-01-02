# 4. Décisions de l'utilisateur (à respecter)

## Produit

- **Distribution** : appli **gratuite, sans publicité**, diffusée publiquement en français et en anglais. La langue est celle du téléphone si l'appli la propose, sinon l'anglais.
- **Bouton « Offrir un café »** : sur le site seulement, pas dans l'appli Play. Des dons dans l'appli Play passeraient par Play Billing (15 %).
- **Synchronisation** : manuelle, par fichier (sauvegarde ou « Mon foyer »). Les jetons et les clés ne sont jamais transférés.
- **Mon foyer (13/12)** : option A, synchro par fichier (Accueil > Partager), les suppressions passent d'un téléphone à l'autre. 2 personnes au départ, extensible ; « À qui » facultatif par objet ; meubles et rangement partagés. Dexie Cloud (option C) gardé pour plus tard si la synchro manuelle gêne.
- **Partager ma collection (13/12)** : lien en lecture seule (option B), mais **par fichier** car la collection est trop grosse pour un lien. Tous les univers, tous les objets, rien de caché, envies jointes en idées cadeaux.
- **Jeux de société (13/12)** : 5e univers à part, saisie à la main ou recherche Wikidata. Pas de BoardGameGeek (jeton obligatoire depuis fin 2025). **Revu le 23/12** : l'utilisateur choisit GameUPC (code-barres) + BoardGameGeek (titres, détails), par le relais Cloudflare qui garde les clés. GameUPC branché en version de test avec sa clé de démonstration publique, à la demande de l'utilisateur, en attendant la vraie clé ; coupé ou en panne, l'appli passe à Wikidata, puis Open Products Facts, puis titre ou photo. BoardGameGeek : jeton en attente. MyLudo et Wikiludo : pas d'accès ouvert trouvé.
- **Lecture sans clé (13/12)** : l'utilisateur veut que l'appli lise les photos SANS clé Claude (trop compliqué pour les testeurs). Taper les codes catalogue a été refusé (trop obscur). PaddleOCR (web) est trop lent sur son téléphone Android 10 (96 s par rangée) : essai Capacitor + ML Kit (1,9 s par rangée) validé, puis appli Play passée à Capacitor (2.0, 19/12). PaddleOCR retiré du code à sa demande (13/12). Sur le site, où le téléphone ne peut pas lire : 7 lectures offertes par appareil (mode démo).
- **Clés** : facultatives, l'appli marche sans aucune (« sans clé d'abord »).
- **Pays et monnaie** : au choix (FR/US/UK, €/$/£). Une seule monnaie par collection, sans conversion.
- **Prix** :
  - Discogs pour la musique, état VG, sinon G+, sinon G ;
  - prix des jeux et des films seulement à la main, car les API payantes ont été refusées ;
  - la complétion par console est hors sujet : ne plus la proposer.
- **Interface** :
  - couleurs, police et icône : voir « Identité visuelle » plus bas (l'ancien style « Doux », bleu nuit et doré, est abandonné) ;
  - icônes dessinées (Phosphor depuis le 26/12/2026), pas d'émojis ;
  - apparence Auto / Clair / Sombre ;
  - Collection en liste ou en pochettes ;
  - accueil sans défilement ; réglages en rubriques dépliables ;
  - écrans compacts (18/12) : aucun texte d'explication en plus de l'aide « ? ». On garde les états, compteurs, erreurs, avertissements et accords ;
  - dates en JJ/MM/AAAA, sauf collection aux États-Unis (19/12) ;
  - une fonction qui demande une clé reste visible et propose de la saisir (13/12).
- **Téléphone de l'utilisateur** : Pixel 10a, avec environ 412 × 850 px utiles.

## Scanner et rangement

- **Validation** : rien n'est ajouté sans « Valider » (l'ajout direct a été refusé).
- **Rangement après ajout** : option B, un bouton « Ranger » par objet dans « Ajoutés à l'instant ».
- **Jeux au code inconnu** : option B, un bouton « Lire la boîte » sur la caméra du scanner, pas de lecture automatique.
- **Mes envies** : une liste de propositions avant l'ajout, comme le scan manuel.
- **Thème** (28/12/2026) : c'est une valeur de la fiche, pas du rangement. Il est calculé à la lecture (`useThemes`, `placementOf`) d'après la console, les genres, le type ou le thème choisi ; `cd.themeId` ne garde que le thème du dernier rangement appliqué.
- **Rangement par thème** : l'insertion d'un nouvel objet part des places déjà appliquées, sans tout recalculer.
- **Tome lu sur une photo ou dans une liste** (29/12/2026) : il compte dans l'identité du livre. Deux tomes d'une série ne se confondent jamais, et un tome lu mais introuvable donne une fiche « à vérifier ».
- **Scanner une étagère** (meubles rangés « sur place » ; nom unique depuis le 29/12/2026) :
  - on choisit le meuble dans l'écran même : un meuble existant, ou un nouveau créé sur place ;
  - on choisit un niveau, puis on photographie la rangée de tranches ou on scanne les codes-barres, de gauche à droite (les deux se mélangent) ;
  - rien ne change avant « Valider » : un bilan montre les doutes de lecture, les nouveaux, ceux qui viennent d'ailleurs et ceux qui n'ont pas été vus (`services/shelfCheck.ts`) ;
  - un objet pas vu garde sa place, sauf si on le retire dans le bilan (avant : « Tout rescanner » le passait sans place) ;
  - un objet absent de la collection n'y entre qu'à la validation ; une tranche introuvable en ligne est décochée ;
  - un code pas encore identifié reste dans la file du Scanner, avec sa place gardée ;
  - une photo montre un seul univers, proposé d'après ce qui domine sur le niveau ;
  - un scan interrompu se reprend, même appli fermée ; un niveau validé peut être annulé pendant un jour (les places seulement : un objet ajouté reste dans la collection).
- **Classement musique** :
  - les personnes sont triées par nom de famille ;
  - les collaborations vont au premier artiste ;
  - les compilations perso vont à la fin du thème ;
  - 16 thèmes au maximum.
- **Classement jeux** :
  - console puis titre ;
  - à l'écran (Collection, fiche), la console remplace le thème (choix du 28/12/2026) ; le moteur de rangement garde ses thèmes, et un thème différent se choisit dans Classement ;
  - les jeux Super Nintendo vont avec les autres ;
  - les jeux sans boîte (`noBox`) sont rangés à part.

## Google Play

- **Compte** : PERSONNEL, d'où un test fermé avec 12 testeurs pendant 14 jours avant la production. Viser 15 à 20 testeurs.
- **Adresse** : https://notysarkh.github.io/, à la racine, pour que `assetlinks.json` y soit lu.
- **Catégorie** : Productivité, public 13 ans et plus.

## Sauvegarde auto (2.0, lot B, 19/12/2026)

- **Choix A + C** : dans l'appli Android, un fichier choisi une fois avec « Enregistrer dans » (Google Drive en général) est réécrit tout seul (`services/autoBackup.ts`, `BackupFilePlugin.java`) ; plus une copie dans l'appli que la sauvegarde Google du téléphone emporte (`res/xml/data_extraction_rules.xml`), proposée par « Bienvenue » sur un nouveau téléphone.
- L'appli Google Drive ne synchronise pas les dossiers du téléphone : d'où le fichier écrit directement dans Drive. Pas de connexion Google dans l'appli.
- Collection qui a perdu plus de la moitié de ses objets (sauvegarde de 10 objets ou plus) : rien n'est écrit sans accord (`backupHeld`, bandeau sur l'accueil et dans Santé ; 29/12/2026, seuil choisi par Claude).
- Jamais une collection vide par-dessus une sauvegarde. Au plus une écriture par heure, toujours une en quittant l'appli. Sur iPhone, aussi 30 s après la dernière modification (26/12/2026) : l'appli quittée est figée trop vite pour être sûr de finir.
- Pochettes gardées en vignettes dans une base à part (`mediamwa-pochettes`, `services/coverCache.ts`), hors sauvegarde. Tout ce qui manque se télécharge en Wi-Fi ; sur le réseau mobile, seulement ce qui a été affiché (24/12/2026).
- Batterie (24/12/2026) : dans l'appli Android, l'écran peut s'éteindre pendant une longue recherche (la notification la fait continuer) ; la caméra du scanner s'éteint après 2 minutes sans code lu ni geste ; la sauvegarde auto ne relit rien si rien n'a changé.
- Écran « Santé » (`#/sante`). Le site (Chrome, iPhone) garde le rappel : un navigateur ne sait pas écrire un fichier tout seul.

## Façon de travailler

- **Navigateurs** : tests dans Chromium seulement ; WebKit et Firefox sur demande.
- **Bilan** : un bilan à chaque étape, avec les hypothèses signalées.
- **Licences** : TMDB, les notes MusicBrainz et BoardGameGeek sont réservés à un usage non commercial. Il faut s'en souvenir avant toute idée qui rapporterait de l'argent.

## Recherches quand l'appli est réduite (22/12/2026)

- **Appli Android seulement** : pendant toute recherche en série (« À remplir », « Mes manques », pochettes manquantes, imports, envoi à Discogs, et au moins 5 scans ou objets d'une photo), une notification permanente (service de premier plan `dataSync`, `BackgroundWorkService.java`, piloté par `services/backgroundWork.ts`) garde l'appli active. La recherche tourne toujours dans la page. Un nouveau travail long s'inscrit avec `beginLongWork` (`services/longWork.ts`).
- Limite d'Android 15 et plus : 6 h par 24 h, remise à zéro à chaque retour dans l'appli. Appli fermée (balayée) : la recherche s'arrête et reprend à la prochaine ouverture.
- **« À remplir »** (26/12/2026) : nouveau nom d'« Infos manquantes ». La recherche part aussi toute seule à chaque ouverture (`startEnrichAtOpening`), hors réseau mobile, pour ce qui n'a jamais été cherché. Sans notification Android, car personne ne l'a demandée : elle avance quand l'appli est à l'écran. Depuis le 02/01/2027, « Tout compléter » reste affiché pendant ce temps : un appui la fait continuer appli réduite, avec sa notification.
- **« Mes manques » après des ajouts** (26/12/2026, `services/autoGaps.ts`) : la recherche en ligne part toute seule 30 s après le dernier ajout, pas à chaque ouverture ni après une modification. Tout ce qui passe par `addCd` compte (scan, photo, titre, saisie, imports, envie ou Brocante achetée) ; une sauvegarde restaurée, la synchro du foyer ou une suppression annulée ne comptent pas. Elle ne demande que les séries, artistes et jeux des objets ajoutés, sauf ceux qui ne sont plus suivis. Mêmes règles qu'« À remplir » (pas sur le réseau mobile, pas de notification), et toujours après lui ou un import, jamais en même temps. Pas faite : elle attend la prochaine occasion.
- **Recherche planifiée la nuit** : pas faite, à rediscuter seulement si ça ne suffit pas.
- Le premier envoi sur le Play Store demande une déclaration et une vidéo : voir `docs/android-publier.md`.

## Identité visuelle (26/12/2026)

- **Choix de l'utilisateur** : l'icône de la proposition B (« Tranches ») et tout le reste de la proposition A (« Vitrine »). Remplace l'identité crème, bleu nuit et doré du 17/12. **L'icône « Tranches » est remplacée le 28/12/2026 par « Le gardien »** (un M avec deux yeux) : plus de livres sur une étagère, du relief, reconnaissable sur l'écran d'accueil.
- **Collection** (26/12/2026) : musique et livres montrent l'artiste ou l'auteur en gras, puis le titre, en liste (« titre · support · année ») comme en vue Pochettes. Les autres univers gardent le titre en premier.
- **Principe** : fond neutre, cartes à plat sans ombre ; la couleur vient des pochettes et des univers. Le vermillon (`--accent`) est réservé au bouton Scanner et au logo ; un bouton avec du texte blanc prend `--accent-strong`.
- **Couleurs d'univers** : `--uni-*` pour un texte ou un dessin (lisible), `--tint-*` pour un aplat (teintes vives).
- **Police** : Instrument Sans (OFL), livrée avec l'appli. **Icônes** : Phosphor (MIT) ; la liste est dans `scripts/build-icons.mjs`, puis `npm run icons:ui`.
- **Icône de l'appli** : un seul dessin, dans `scripts/build-app-icons.mjs` ; `npm run icons` refait le site, Android, iPhone et les fiches des magasins.
  - Rond d'Android : le gardien, un peu plus petit. Icône à thème : `ic_launcher_monochrome.xml`.
  - iPhone : `ios/App/App/AppIcon.icon` (format Icon Composer), d'où le téléphone tire clair, sombre, transparent et teinté.
  - Logo dans l'appli et à l'ouverture : `logo.svg`, sans fond (demande du 26/12/2026).
- **Accueil** : la tuile de l'univers en cours a un contour ; les pochettes sont tirées au sort à chaque retour (`lib/pickCovers.ts`).
- **Collection** : l'univers était le titre de l'écran ; remplacé le 29/12/2026 par le bandeau commun (voir plus bas).

## Explicite et réversible (26/12/2026)

- **Règle de l'utilisateur** : si le bouton touché reste à l'écran et défait l'action, un 2e appui suffit et aucun message « Annuler » ne s'affiche (étoile des envies, « Lu ce soir », étiquettes, « Où j'en suis »). Le 2e appui remet tout comme avant : prix max d'une envie, « À lire »…
- **« Annuler » (8 s, `offerUndo`)** : seulement quand ce qu'on touche disparaît ou perd une info (supprimer, écarter, « Rendu », « C'est bon », retirer de la file, photo remplacée, vente annulée).
- **Question avant d'agir** : seulement pour ce qui touche beaucoup d'objets et ne s'annule pas ensuite (fusionner deux thèmes, remettre « rangés » à zéro, tout effacer).
- **Envies** : la même étoile partout où l'on ajoute d'un appui (Mes manques, Brocante), vide ou pleine.

## Livres anciens, sans ISBN (27/12/2026)

- **Choix de l'utilisateur** : mieux choisir l'édition, sans nouvelle base (le Sudoc reste à essayer depuis l'appli ; ne pas le proposer sans preuve qu'il apporte quelque chose).
- **Lecture par Claude** : pour un livre, le champ `format` rend l'année et l'éditeur imprimés (« annee=1769 ; editeur=Durand »), comme les infos de boîte des jeux de société. Le relais garde donc la même forme de réponse, et les anciennes versions de l'appli ignorent ce champ.
- **Recherche** : si l'année est lue, la BnF est interrogée une 2e fois avec elle ; ces notices passent devant, l'éditeur lu en premier. Titre recopié lettre à lettre (V pour U, s long lu f) : 2e essai avec l'écriture d'aujourd'hui, seulement si rien n'est trouvé (`lib/oldBooks.ts`).
- **Titres longs** (retour du 27/12, Pontas 1741 : l'édition de 1847 passait devant) : le début du titre est comparé sans les mots de liaison (« de cas » = « des cas »), l'année est cherchée avec le titre sans sous-titre, et, à année égale, une notice sans libraire passe avant celle d'un autre libraire.
- **« Édition à vérifier »** : autre année que celle lue, ou, avant 1900, autre libraire. Sans année lue, l'appli ne peut pas le savoir et ne signale rien.
- **Lecture sans clé** : pas adaptée aux pages de titre anciennes (elle prend les plus grosses lettres pour le titre).

## Écouter, regarder, lire en ligne (27/12/2026)

- **Choix de l'utilisateur** : un volet avec ses services (option A), ouvert par un bouton sur la pochette, en face de l'appareil photo.
- **Rien n'est promis** : page de l'album si MusicBrainz la connaît, film « dans un abonnement, selon JustWatch » (clé TMDB, source à citer), sinon recherche. Un numéro Netflix sur Wikidata ne prouve pas que le film est visible en France : il ne sert que si JustWatch l'annonce.
- **Livres** : recherche seulement, aucune source ne relie un livre papier à son édition numérique. **Jeux** : pas de bouton.
- **L'appli du service d'abord** (demande du 28/12) : dans l'appli Android, `OpenServicePlugin.java` donne l'adresse à l'appli, sinon l'ouvre avec le titre copié, sinon ouvre le site. Sur le site, un lien `intent://` nomme l'appli pour Prime Video et Kindle ; les autres passent par les liens habituels du téléphone. Kindle ouvre la bibliothèque, plus la boutique.
- **Sans adresse de recherche connue** (Kindle, Canal+, Disney+, HBO Max) : l'accueil du service s'ouvre et le titre est copié.
- **Étape 2, « Chez moi »** (pilote Jellyfin, choix de l'utilisateur du 28/12/2026) : dans le même volet, `HomePlay.vue` commande un lecteur Jellyfin déjà ouvert (télé, navigateur). Applis seulement : un site en https ne peut pas joindre une machine de la maison en http. Connexion par la « Connexion rapide » de Jellyfin (un code), jamais de mot de passe tapé ici ; le jeton (`jellyfin` dans `settings`) reste sur l'appareil, hors sauvegarde et foyer. Android autorise le http partout (il ne sait pas le limiter aux adresses privées) : c'est `serverUrl` (`lib/jellyfin.ts`) qui exige https hors de la maison. Au moindre doute sur l'objet, « Pas trouvé ». Un coffret propose ses films (sa liste de titres, sinon la collection Jellyfin de la saga, sinon les titres qui commencent par son nom) ; une série, ses saisons et épisodes, à partir du premier pas encore vu de la saison de la fiche (demande du 01/01/2027). Depuis le 02/01/2027, chaque film d'un coffret et chaque épisode se lance depuis sa ligne (`PlayRow.vue`, applis seulement) : fiche, page du titre, page de la saga. Le volet reçoit alors un objet de passage (`services/titleItem.ts`), jamais enregistré. Un épisode absent de Jellyfin est annoncé, et aucun autre ne part à sa place. Pas fait : reprise au même endroit, volume, réveil de la télé, Kodi en direct (l'extension « Jellyfin for Kodi » en fait un lecteur). iPhone jamais essayé.

## Bibliothèques numériques (28/12/2026)

- **Choix de l'utilisateur** : option B, « En numérique » sur la fiche, imports de listes, puis Steam en direct, puis Jellyfin quand son NAS sera prêt (import pas commencé ; la commande de lecture existe, voir « Chez moi »). Relier les comptes Amazon, Kobo, etc. est écarté : pas d'accès officiel.
- **Modèle** : une fiche par œuvre, et par console pour un jeu. `Cd.digital = { stores, only? }` (`lib/digital.ts`). `only` = pas d'objet : ni place, ni prêt, ni valeur, ni code-barres manquant. `noBox` est alors vrai aussi, pour que les anciennes versions de l'appli (synchro du foyer) laissent la fiche hors des meubles.
- **Ajout à la main** (demande du 28/12, le format était demandé pour un album numérique) : « Objet / Numérique / Les deux » en haut du formulaire. Sans objet, les champs support, boîtier, état et taille disparaissent. Pas proposé quand un code-barres a été scanné.
- **Seulement ce qui est à soi** (acheté ou en fichier), jamais un abonnement.
- **Imports** : Kindle (`Digital Items.csv` des données Amazon, sans auteur ni tri entre livres et autres achats), Calibre, Playnite, GOG Galaxy. Colonnes prises dans la documentation, pas sur de vrais fichiers. Chaque ligne se décoche ; une œuvre déjà possédée en objet gagne le service au lieu d'être ajoutée.
- **Steam** (`services/steam.ts`) : API officielle, clé et profil de l'utilisateur, gardés sur l'appareil. Applis seulement (un navigateur ne peut pas lire Steam depuis le site). Seul « jamais joué » est repris du temps de jeu.
- **Vente** d'un objet aussi possédé en numérique : la fiche reste, en « Numérique seul ».

## Plusieurs résultats d'une recherche (28/12/2026)

- **Demande de l'utilisateur** : « Par titre » obligeait à refaire la recherche pour chaque album d'un même artiste.
- **« Par titre »** (`SearchResults.vue`, `addPicked.ts`) : une case par résultat, comme « Lire une photo ». Toucher la ligne ouvre toujours la fiche d'un seul objet. Support et « Objet / Numérique / Les deux » valent pour toute la sélection. Pas de cases quand on cherche un seul objet (fiche à corriger, code-barres scanné).
- **Édition** : la fiche créée est celle de l'album, sans édition précise, comme pour un ajout seul par titre. Seul un code-barres donne l'édition.
- **Retour** depuis la fiche enregistrée rend la recherche et ses résultats.

## Mwa, la mascotte (29/12/2026)

- **Choix de l'utilisateur** : option B, « réactive » : la mascotte montre un regard là où un message existe déjà. Pas de bulles ni de texte en plus. La mascotte toujours présente sur l'accueil n'a pas été retenue. Le nom « Mwa » vient de lui (il l'a proposé, pas encore confirmé).
- **Dessin** (`components/Mwa.vue`) : le gardien du logo, seuls les yeux changent. Jamais de clin d'œil (un M à un œil évoque Monsters, Inc.), jamais sans yeux (contour de MEGOGO).
- **Une seule Mwa à l'écran** (demande de l'utilisateur, 30/12/2026) : celle du bandeau, ou du titre de l'accueil (`MwaPlay.vue`). Elle prend le regard de ce qui se passe (`services/mood.ts`) ; plus aucune Mwa à côté d'un texte, sur la caméra ou au-dessus des aides. Un écran déclare son état avec `useMood` ; un événement bref appelle `react`.
  - **États**, tant qu'ils durent : recherche ou lecture en cours (aussi une recherche en arrière-plan, sur tous les écrans), rien trouvé, écran vide, bienvenue.
  - **Réactions**, 4 secondes : code lu ou objet ajouté (contente), déjà à toi ou déjà dans la file (étonnée), code illisible ou introuvable (perplexe).
  - Pas de réaction à une sauvegarde ratée, une perte de données ou une suppression.
- **Caméra allumée** (revue UX du 29/12) : la réponse au scan est sur l'image (`ScanAnswer.vue`), avec une icône ✓ ou attention. En Brocante, un seul regard pour « pas à toi ».
- **Son au scan** (`lib/voice.ts`) : Bip (par défaut), Mwa ou Aucun, et la vibration à part. La voix est fabriquée par l'appli : aucun fichier, donc aucune licence. Trois sons différents, pour scanner sans regarder.
- **En français**, ne pas faire de « Mwa » le sujet d'une phrase (« Mwa a trouvé » se lit « moi a trouvé »).
- **Yeux vivants** (demande du 29/12, `lib/gaze.ts`) : les yeux ouverts clignent toutes les 2,5 à 6,5 s et suivent le doigt ; pendant une recherche ils vont d'un côté à l'autre. Le logo de l'accueil aussi. Une minuterie, pas d'animation sans fin (batterie) ; rien ne bouge avec « moins d'animations ».
- **Pitreries** (demande du 29/12, `lib/antics.ts`, `components/MwaPlay.vue`) : toucher Mwa, sur l'accueil ou dans le bandeau, lance une petite animation, chaque fois la suivante : chatouille, salto, tournis. Aucune fonction cachée. Avec « moins d'animations », elle sourit sans bouger.
  - **Un son chacune** (demande du 30/12) : chatouille = « ajouté », salto = « déjà là », tournis = « illisible ». C'est toujours la voix de Mwa, même si le scan est réglé sur « Bip » ; rien si le son est sur « Aucun » (choix de Claude, à confirmer).
- **Voix « Pop »** (choix de l'utilisateur, 29/12) : un petit bruit de lèvres, très court, au niveau du bip. Elle remplace la première, jugée « assez agaçante » (6 à 12 dB de plus que le bip). Écartées : « Hum » (fredonné) et « Two notes » (xylophone). Le bip reste le son par défaut.
- **Plus tard** : vibration dans l'appli iPhone.

## Le nom s'écrit MediaMwa (29/12/2026)

- **Choix de l'utilisateur** : « MediaMwa » au lieu de « Mediamwa », pour se lire « Media + Mwa » et faire le lien avec la mascotte.
- **Ne change pas** : l'identifiant `io.github.notysarkh.mediamwa`, les noms de fichiers, les adresses et les clés de stockage, tous en minuscules ; les noms déjà donnés chez Cloudflare et Anthropic (« Mediamwa démo ») ; les noms de certificat et de profil Apple.
- **À faire à la main** : le nom dans la console Play et, le moment venu, dans App Store Connect. Les captures des magasins montrent l'ancien nom jusqu'à celles du 03/01.

## Revue UX du 29/12/2026, points 9 à 15

- **Choix de l'utilisateur** : les faire tout de suite, avec les points 1 à 8.
- **Retour** : une flèche dans le bandeau (`services/backTo.ts`), avec le nom de l'écran où elle mène (depuis le bandeau commun, ce nom n'est plus que lu par les lecteurs d'écran). Un nouvel écran secondaire s'ajoute dans ce fichier, sans lien « ← Retour » dans la page. Si plusieurs écrans y mènent, elle revient à celui d’où l’on vient.
- **Aide** : chaque écran a la sienne dans `services/screenHelp.ts` (depuis le 30/12/2026 ; avant, seulement ceux qui couvrent tous les univers). Courte : 2 à 5 points, seulement ce qui ne se devine pas, avec le nom exact des boutons (`screenHelp.test.ts` le vérifie dans les deux langues). Le mode d'emploi général (`HelpDialog.vue`) s'ouvre par le bouton du bas ; il présente Mwa, « le gardien de ta collection » (mots de l'utilisateur, 30/12/2026).
- **Livres d'avant 1970** : pas de code-barres demandé (`tooOldForCode`). L'année de l'édition compte d'abord. Limite proposée par Claude, à confirmer ; on peut toujours saisir un code avec « Modifier ».
- **Vermillon** : Scanner, logo et petites touches ; jamais un bouton répété dans une liste.

## Un seul bandeau pour tous les écrans (29/12/2026)

- **Choix de l'utilisateur** : option A (univers en pastille à droite), le titre écrit comme « MediaMwa » sur l'accueil, et Mwa à gauche de chaque titre. Écartées : l'univers sous le titre (B), une rangée de pastilles sur chaque écran (C).
- **Dans l'ordre** (`components/ScreenBar.vue`) : Mwa, titre, retour (à droite du titre, demande du 30/12/2026 : Mwa et le titre ne bougent plus d'un écran à l'autre), univers, aide. L'accueil garde le sien, à la même hauteur. Aucun `<h1>` dans un écran : son titre s'ajoute dans `services/screenTitle.ts`, court pour garder la même taille partout.
- **Univers** : son icône et sa couleur, avec son nom à partir de 600 px de large (il ne tient pas à côté d'un grand titre sur un téléphone). Un appui ouvre la liste des univers ; le même écran repart à neuf. Pas de pastille sur un écran qui couvre tous les univers sans filtre ; elle se lit sans se changer là où une saisie est en cours (fiche, « Par titre », photo, consoles).
- **La même pastille partout** (demande du 30/12/2026, `components/UniversePill.vue`) : les écrans qui couvrent tous les univers et qu'on peut filtrer (Statistiques, À remplir, Mes manques, Mes envies, Ce soir, Historique) l'ont aussi, avec « Tous » ; ils appellent `useUniverseFilter` (`services/universeFilter.ts`), et leur choix ne change pas l'univers en cours. Dans un formulaire (Importer, Ajouter une envie, Brocante), elle est à sa place dans la page, avec le nom de l'univers. Plus de rangée de pastilles.
- **Lignes d'état** (`components/StatusLines.vue`) : la ligne bleue d'une recherche en cours (demande du 30/12/2026) et « Hors connexion » sont au-dessus des onglets, pour ne plus pousser le bandeau. Leur hauteur est comprise dans `--nav-height` ; la hauteur des onglets seuls est `--tab-height`.
- **Rangement** : les étapes 1 et 2 ouvrent « Mes meubles » et « Classement », leurs deux boutons ont disparu ; la carte « Rangement » s'appelle « Places ».
- **Rangement remis au clair** (choix du 30/12/2026, option A de la revue ; ensuite l'option B, le meuble dessiné au centre) :
  - un seul bouton noir, celui de la situation : « Proposer les places », « Ranger en scannant » ou « Scanner une étagère » ;
  - les 3 étapes ne s'affichent qu'au premier passage ;
  - « Tout réorganiser » (ancien « Calculer les places ») est secondaire, et prévient si des objets déjà rangés doivent bouger ;
  - un seul mot, « Ordre », pour l'ancien « Classement » ; un meuble est « à ranger » ou « déjà rangé » (ancien « sur place »).
- **Mwa** : toujours à la même place et de la même taille, accueil compris (demande du 30/12/2026). 52 px dans un bandeau de 56 (choix du 30/12/2026 ; écartées : 44 px, et 60 px avec un bandeau plus haut). Tous les titres ont la même taille : un titre fait environ 12 lettres au plus, et les boutons propres à un écran vont dans la page, à côté de la recherche ou des filtres (`.screen-tool`). Seule exception : Statistiques dans le bandeau de Collection (demande du 30/12/2026), dont le titre est court et sans flèche de retour. Elle est aussi sur les fiches, et reste dans les écrans vides ou en recherche, où son regard dit quelque chose.

## Couleurs de l'écran Scanner (29/12/2026)

- **Choix de l'utilisateur** : option A, un seul bouton noir (« Scanner un code-barres ») ; « Lire une photo », « Par titre » et « Importer une liste » sont gris. Écartées : la couleur de l'univers (le rouge des films évoque « Arrêter ») et le vermillon (deux à l'écran).
- **Champ du code-barres** : fond de page et contour (`.code-field`), pour ne plus ressembler à un bouton. Repris dans Brocante, avec l'alignement à gauche.
- **Lignes retirées** : « Photos lues par » et « Son ». Ces réglages sont dans Réglages, « Scan et photos ».

## « Par titre » simplifié (29/12/2026)

- **Demande de l'utilisateur** : le parcours lui semblait compliqué, et commencer par une étape facultative (la photo) était étrange.
- **Écran** (`AddView.vue`, cinq univers) : le titre d'abord, sans cartes ni étapes numérotées. « Saisir à la main » (et « Créer un coffret » pour les films) reste sous la recherche, puis sous ses résultats.
- **Photo** : elle ne sert que d'image. Elle s'ajoute sur la fiche trouvée ou saisie, avec le même bouton que sur une fiche de la collection.
- **Console** : celle du Scanner est reprise. Si elle ne donne rien, un bouton relance la recherche sur toutes les consoles.
- **Jeux de société** : le champ « Éditeur » est retiré d'ici, la recherche ne s'en servait pas ; il reste sur la fiche.

## Photos en 2160p, lampe, import par code-barres (29/12/2026)

- **Demande de l'utilisateur** : bouton lampe et choix 1080p / 2160p sur la caméra des photos ; 2160p désactivé avec les lectures d'essai. 1080p par défaut.
- Tailles lues : Claude 1568 px, 2576 en 2160p (le plus que Haiku 5.5 regarde) ; téléphone 3072 px, 3840 en 2160p (`photoSize`, `services/photoReader.ts`).
- Import de liste : films, jeux vidéo et jeux de société par le code-barres d'abord, si le titre trouvé ressemble à celui de la liste (`services/listLookup.ts`).

## Caméra des codes-barres (29/12/2026)

- **Demande de l'utilisateur** : retirer « Place le code-barres dans le cadre » et poser la lampe et l'arrêt sur l'image, comme pour les photos. Vaut pour tous les écrans qui utilisent `BarcodeScanner.vue`.
- Les deux caméras partagent le même style (`.cam-tools`, `.cam-tool` dans `styles.css`). Boutons en haut, réponse au scan en bas.
- **Mode rafale** : jugé mal placé sous les boutons par l'utilisateur ; c'est un bouton sur l'image, au Scanner seulement, blanc quand il est actif. Place choisie par Claude.

## Barre de gestes du téléphone (30/12/2026)

- **Bug signalé par l'utilisateur** : bande blanche sous les onglets en mode sombre, sur le site installé (Android). Chrome la peint avec le `theme_color` du manifeste, une seule couleur pour le clair et le sombre.
- **Règle de l'utilisateur** : mode Clair = bande claire, mode Sombre = bande sombre, quel que soit le mode du téléphone.
- **Correctif** : un manifeste par mode (`manifest-clair`, `manifest-sombre`, fabriqués par `vite.config.ts`), même `id` ; la page désigne celui du mode choisi. En Auto, le manifeste principal n'a pas de `theme_color` : la barre suit le téléphone. La barre d'état suit toujours la balise `theme-color` de la page.
- **Limite** : après un changement de mode, Chrome met la barre à jour plus tard (il relit le manifeste une fois par jour environ). La page ne peut pas aller plus vite.
- L'appli Google Play n'est pas concernée : la page y est dessinée jusqu'en bas de l'écran.

## Synchro Discogs dans « Partager » (30/12/2026)

- **Demande de l'utilisateur** : « Synchroniser avec Discogs » était caché dans Réglages, puis Importer. Il est déplacé dans « Partager », dans les deux sens (récupérer et envoyer). Il n'est plus dans « Importer ».
- **Choix de Claude** : le bloc est toujours visible, même sans disque ni jeton (quelqu'un qui débute peut récupérer sa collection Discogs). Le fichier exporté de Discogs se lit toujours dans « Importer », comme les autres listes.
- `/partager?ouvrir=discogs` ouvre l'écran avec le bloc déplié (liens des Réglages et de l'aide générale).

## Fonctions ressorties des sous-menus (30/12/2026)

- **Choix de l'utilisateur** : les 7 points de la revue, pour la version du 3 janvier (écartés : 4 points seulement, ou rien avant la sortie).
- **Fiche** : le bloc « À qui, prêt, échange, vente » (ancien « Prêter ou vendre ») contient aussi la case « À échanger / à vendre ».
- **Collection** : bouton « Sélectionner » à côté de la recherche ; l'appui long marche toujours.
- **Importer** : Steam visible dans tous les univers.
- **Sauvegarde** : deuxième bloc des Réglages, avec l'état de la sauvegarde en icône (faite, à faire, bloquée ; la date est dans la rubrique, demande du 30/12/2026) ; le rappel s'affiche aussi sur l'Accueil.
- **À coter** : couvre un univers ou tous (pastille du bandeau), donc « Estimer les autres » est toujours proposé dans Statistiques.
- **Rangement** : « Mes consoles » en bas de l'écran, univers Jeux vidéo.
- **Statistiques** : « Ventes et prêts » juste sous les chiffres-clés.

## Guider les nouveaux utilisateurs (31/12/2026)

- **Choix de l'utilisateur** : option B, en deux étapes : enlever les obstacles, puis une carte « Premiers pas » sur l'accueil. Écartées : les obstacles seuls (A), une visite guidée à bulles (C).
- **Premier lancement** : l'accueil, toujours. « Récupère ta collection » ne s'ouvre tout seul que si la sauvegarde du téléphone contient des objets ; sinon, il est derrière « J'ai une sauvegarde ».
- **Mauvais univers** : un code introuvable propose les autres univers (`searchInUniverse`), sauf un ISBN ou un objet déjà placé sur une étagère. Une Collection vide montre les univers qui ont des objets.
- **Consoles** : « Plus tard » n'en suppose aucune (`myPlatforms()` est vide) ; tous les jeux vont dans « Autres consoles » jusqu'au choix, dans Rangement, « Mes consoles ».
- **Carte « Premiers pas »** (`FirstSteps.vue`, `services/firstSteps.ts`) : 4 étapes qui se cochent seules (ajouter un objet, choisir un meuble, vérifier un objet en brocante, sauvegarder). Pas pour qui a déjà une collection, ni après la reprise d'une sauvegarde. Finie, elle se voit une fois à 4 / 4 puis part ; le mode d'emploi général la remontre.

## Année des films (01/01/2027, retour d'un testeur)

- `year` = sortie du film, `releaseYear` = édition (DVD). Avant, sans clé TMDB, `year` recevait l'année du DVD lue à la BnF.
- Ordre des sources : TMDB (clé) ; film lié à la notice BnF (champ 500) ; Wikidata (même titre, même réalisateur, jamais après le DVD) ; copyright de la jaquette (champ 306). Rien de sûr : la case reste vide, jamais l'année du DVD à la place.
- Coffrets et séries gardent l'année de l'édition : aucune base libre ne date chaque saison.
- Films déjà dans la collection : `needsFilmYear` ne vise que les fiches BnF sans TMDB dont les deux années sont égales. « À remplir » les corrige une fois (`infoSearched.filmYear`).

## Sagas et séries (revue du 01/01/2027)

- Saison d'une notice BnF : lue dans `200 $h`, `$i` ou `$e` (chiffre, ordinal, chiffre romain). Plusieurs saisons = coffret avec `seasons`. « Volume 2 » d'un film n'est pas une saison.
- Recherche TMDB d'une fiche : une série par son nom (jamais un film), un film par son titre (jamais par le nom de sa saga).
- « Déjà dans ta collection » : un livre par sa série, son numéro et son auteur ; un film de saga aussi s'il est dans un coffret.
- Même série : une seule règle, `sameSeries` (`lib/releases.ts`), aussi en Brocante.
- **Choix de l'utilisateur** : tout faire avant la prochaine version Android (affichage, ordre et Mes manques ensemble).
- Collection, tri par titre (et par auteur pour les livres) : une série de 2 objets ou plus reste entière, dans l'ordre des numéros, à la place de son nom (livres par auteur : chez son auteur le plus fréquent), comme sur l'étagère.
- Saga de films dans Mes manques (`services/sagas.ts`) : liste TMDB gardée dans `gapsOnline.lists` (clé = celle de la série). Un film est reconnu par son identifiant, son titre ou son année ; le numéro ne sert que s'il suit l'ordre de sortie (« Star Wars 4 » est sorti en premier). Une envie de film de saga n'a donc pas de numéro, mais un `tmdbId`. Sans clé, les numéros restent. Un film seul, n° 1 de sa saga, n'ouvre pas de carte.
- Ce qui vient de TMDB dans `gapsOnline` est oublié à 5 mois (`forgetOldSagas`) et redemandé à la recherche suivante.
- Coffret de films sans liste en ligne : numéros écrits dans les titres de ses films, sinon les premiers de la saga (hypothèse).
- Deux séries du même nom (`lib/seriesKind.ts`) : séparées seulement si c'est sûr (film identifié et série TV ; romans et BD sans auteur commun). La première arrivée garde sa clé, donc ses réglages.

## Acteurs et synopsis des films (01/01/2027)

- **Choix de l'utilisateur** : option B, acteurs, durée et synopsis replié. Écartées : les acteurs seuls (A), la fiche complète avec scénario, musique, pays et les autres univers (C).
- `services/filmDetails.ts` : cherchés à l'ouverture de la fiche et par « À remplir », jamais pendant le scan (pas de ralentissement). Cases vides seulement ; une fiche cherchée ne l'est plus, sauf si la clé TMDB arrive ensuite.
- Sans clé : notice BnF, puis Wikidata (acteurs triés par notoriété, il ne dit pas qui a le premier rôle). Pas de synopsis libre fiable : ceux de Wikipédia racontent la fin.
- **Limite de TMDB** : 6 mois de conservation au plus (conditions de l'API, texte fourni par l'utilisateur le 01/01/2027). `lib/tmdbAge.ts` date acteurs, synopsis et durée venus de TMDB ; `keepTmdbFresh`, à l'ouverture, les redemande à 5 mois et les efface à 6 sans réponse. Une valeur corrigée à la main n'est pas touchée. Pas encore couverts : année, genres, réalisateur et affiche.
- Le fichier « Partager ma collection » ne contient ni acteurs ni synopsis. Sauvegarde, foyer et export CSV, oui.

## Films et saisons d'un coffret (02/01/2027)

- **Choix de l'utilisateur** : option C, une page de la saga qui réunit titres seuls, en coffret et manquants, en deux étapes. Étape 1 (faite) : chaque film ou saison d'un coffret a sa page, ouverte depuis la fiche. Étape 2 (faite) : la page de la saga, ouverte par son nom (fiche, page d'un titre, Mes manques), sans bouton de plus sur l'accueil ni dans la Collection. Écartés : tout déplier dans la fiche (A), les liens seuls (B), une vraie fiche par film (comptes, rangement et valeur faussés).
- Un coffret reste un seul objet. `lib/boxTitles.ts` lit ses titres dans `contents` ou `seasons` : rien à ressaisir.
- « Vu » par titre : `titleStatus` sur la fiche (sauvegarde et foyer compris). Rien de noté : comme le coffret. Cocher un titre ne change jamais le coffret.
- Infos trouvées : base à part `mediamwa-titres` (`services/titleDb.ts`), hors sauvegarde, redemandées à 5 mois et effacées à 6 (TMDB). Cherchées à l'ouverture de la fiche ; les épisodes TMDB, à l'ouverture de la saison.
- Sans clé : Wikidata pour les films, TVmaze pour les épisodes (résumés en anglais). Deux films du même nom : aucun n'est pris au hasard.

## Page d'une saga ou d'une série (02/01/2027)

- `/serie/<clé>` (`services/seriesPage.ts`) : une ligne par titre, seul, en coffret ou manquant. Les manques sont comptés comme dans Mes manques (titres écartés et total indiqué compris). `?fiche=` départage deux séries du même nom.
- Un titre manquant s'ouvre (`/serie/<clé>/manque/<titre>`) dès qu'on en sait quelque chose ; ce n'est jamais une fiche, et rien n'entre dans la collection.
- `services/seriesInfo.ts` cherche à l'ouverture de la page, dans la base `mediamwa-titres` : films (TMDB, clé), saisons (TMDB ou TVmaze), tomes manquants (BnF, sans clé).
- Tomes à la BnF : sous un même nom se cachent plusieurs numérotations (mangas et livres d'images « One Piece », romans et BD « Largo Winch »). Seules comptent celles (champ 461 `$0`) où un tome de la collection se retrouve au même numéro. Au moindre doute, « Tome 4 » reste seul. Pas d'année : c'est souvent celle d'une réédition.
- Résumé d'un livre (champ 330) : sur sa fiche, dans la même base à part, donc ni modifiable ni sauvegardé. La BnF n'en a pas pour tous (121 notices sur 320 mesurées le 02/01/2027).

## Paysage bloqué sur téléphone (02/01/2027)

- **Demande de l'utilisateur** : plus de paysage sur téléphone, gardé sur tablette et iPad.
- Téléphone = petit côté de moins de 600 (dp sur Android, pixels CSS sur le site). Un pliant est bloqué fermé, libre ouvert.
- **Appli Android** : `MainActivity.java`, revu à chaque changement d'écran.
- **Site installé (Android)** : Chrome refuse `screen.orientation.lock()` hors plein écran. L'orientation vient donc d'un manifeste `telephone`, désigné par `index.html` ; Chrome ne le relit qu'une fois par jour environ. Ne pas supprimer ces fichiers : les applis installées les relisent. Site dans un onglet, et Safari : blocage impossible, la mise en page basse reste.
- **Photo téléphone couché** : écran bloqué, la caméra donne une image de côté. `lib/upright.ts` lit le capteur de mouvement pendant que la caméra est ouverte et redresse la photo. Les codes-barres se lisent dans les deux sens.
- **Appli iPhone** : pas encore bloquée. iOS demande une permission pour le capteur, et l'iPhone Duo ouvert doit garder le paysage : à faire avec un essai sur un vrai iPhone.

## Lecture chez soi : mini lecteur, notification, réglages (02/01/2027)

- **Demande de l'utilisateur**, après son premier essai réussi sur sa télé : un mini lecteur sous les raccourcis de l'accueil, une notification, puis le volume, les langues et les sous-titres.
- Ils suivent la dernière lecture lancée depuis MediaMwa (`launched` dans les réglages, propre à l'appareil), pas ce que lisent les autres appareils de la maison (`services/nowPlaying.ts`). Rien de lancé : le serveur n'est pas interrogé.
- **Notification sans service de premier plan** (`PlayerNotice.java`) : la télé lit seule, l'appli n'a pas à rester en marche. Donc ni nouvelle permission, ni déclaration Google Play. Un bouton réveille l'appli et parle lui-même à Jellyfin. L'état se relit après un bouton, à la fin prévue du film, et toutes les 5 minutes environ, sans réveiller le téléphone : un arrêt fait avec la télécommande peut donc s'y voir en retard.
- **Image du film en fond** de la notification (demande du 02/01/2027, après essai) : l'image large de Jellyfin, sinon l'affiche. Android garde l'en-tête et les marges, l'image ne peut pas aller jusqu'aux bords. Le lecteur multimédia du système irait plus loin, mais il disparaît quand Android ferme l'appli, sauf avec un service déclaré à Google Play. Sans image : la notification simple.
- Limites : pas de notification sur iPhone ; les boutons de volume du téléphone ne règlent pas la télé ; volume, langue et sous-titres n'apparaissent que si le lecteur annonce les accepter (`SupportedCommands`).
- Jellyfin ne confirme un changement de langue ou de sous-titres qu'après une dizaine de secondes : l'écran garde le choix demandé 15 secondes (`PlayerTuning.vue`).

## Comparer la collection et Jellyfin (02/01/2027)

- **Choix de l'utilisateur** (option B, « Comparer et suivre ») : 1. comparer ; 2. « Vu » repris de Jellyfin, dans un seul sens ; 3. reprise et épisode suivant. Étape 1 : `views/JellyfinView.vue`, `lib/jellyfinCompare.ts`, `services/jellyfinAdd.ts` ; étapes 2 et 3 : section suivante.
- Être sur le serveur se note comme les autres services, « En numérique : Jellyfin » : rien de nouveau dans la base, la sauvegarde ou la synchro du foyer. L'adresse et le jeton restent sur l'appareil.
- **Au moindre doute, une question** : même titre mais une autre année ou un autre artiste. Un numéro TMDB ou MusicBrainz différent n'en pose pas : c'est une autre œuvre. Un coffret ou une série n'est « des deux côtés » que si tous ses films ou saisons y sont.
- **Ajouter depuis Jellyfin** : rien n'est coché d'avance. Du serveur, la fiche ne garde que le titre, l'année, l'artiste et les numéros ; l'affiche, les genres et les acteurs viennent des sources habituelles, car Jellyfin ne dit pas d'où il tient les siens. Ses affiches sont montrées, jamais gardées.
- Un univers absent du serveur n'est pas comparé. Les livres ne le sont pas.

## Suivre ses séries et ses films (02/01/2027)

- **Choix de l'utilisateur** : coches sur la page de la saison seulement (pas de carte sur l'accueil) ; cocher un épisode propose les précédents, sans les cocher d'office ; tous cochés, la saison passe « Vu » toute seule et redevient « En cours » si on en décoche un ; la suite en premier dans Ce soir. « Dans la même veine » : tous les univers, seulement ce qui est possédé, et un autre univers seulement pour la même saga. Mini lecteur : deux boutons (10 s en arrière, 30 en avant), pas de barre à glisser. Mix musical écarté.
- **Épisodes** (`services/episodes.ts`) : `episodesSeen` sur la fiche (sauvegarde et foyer compris), seulement pour une saison commencée. Une saison « Vu » n'a pas de liste. Le coffret ne change jamais. Une saison finie fait proposer la suivante, même sur une autre fiche.
- **« Vu » de Jellyfin** (`services/jellyfinSeen.ts`), dans un seul sens : il ajoute, n'efface jamais et n'écrit rien sur le serveur. Première liste à valider, puis case « Les noter tout seul ». Ce qui a été repris ou écarté est retenu avec sa date (`jellyfinSeen`, propre à l'appareil) : décoché ici, un film ne revient que s'il est regardé de nouveau. Un seul téléphone du foyer devrait les reprendre.
- Une saison n'est « vue » que si la liste des épisodes de MediaMwa, quand elle est connue, est complète : le serveur n'en a parfois qu'une partie.
- **Reprise** : la position est toujours envoyée, 0 compris. Sans elle, l'appli Android TV reprend seule et le navigateur repart du début.
- **Avancer, reculer** : plusieurs appuis font un seul saut, 0,6 s après le dernier. Le serveur fait avancer lui-même la position entre deux nouvelles du lecteur : ne rien y ajouter.

## Jellyfin : textes, livres, « Vu » envoyé (02/01/2027)

- **Textes et affiche du serveur** (`services/homeDetails.ts`) : seulement quand il en manque, avec la mention « Jellyfin », et **jamais écrits** (fiche, sauvegarde, foyer). Le serveur ne dit pas d'où ils viennent, et ceux de TMDB ne peuvent pas être gardés plus de 6 mois. Serveur muet : rien ne s'affiche, et on attend 2 minutes avant de le redemander.
- **Livres et BD** (`lib/jellyfinBooks.ts`) : un vrai serveur 12.4 ne donne pas de tome à « Koro T07.cbz », et prend le dossier pour série. On lit donc le nom du fichier. Ordre : ISBN, série et tome, titre avec l'auteur. Le nom du fichier l'emporte sur le dossier (« XIII Mystery » rangé dans « XIII »). Nom proche ou titre d'un seul mot sans auteur : une question.
- **« Vu » envoyé** : par un bouton, film par film, jamais tout seul ; pas les saisons ni les épisodes. Date inconnue ici : « Vu » sans date là-bas. `DELETE /UserPlayedItems` efface aussi la position, que « Annuler » réécrit.

## Ouvrir un média du serveur dans une appli du téléphone (02/01/2027)

- **Choix de l'utilisateur** : Android d'abord, films, épisodes et livres, reprise avec VLC, dans la version du 03/01. La musique (un album n'y serait qu'un titre à la fois) et l'iPhone viendront ensuite. MediaMwa ne lit toujours rien elle-même.
- **Film** (`services/openMedia.ts`, `OpenMediaPlugin.java`) : l'appli vidéo reçoit l'adresse **sans le jeton** ; un vrai serveur 12.4 la sert telle quelle. Elle est essayée d'abord, sans se présenter, pour dire clairement un refus. L'appli est choisie par Android, avec son « Toujours ».
- **Retour** : VLC, MX Player, Just Player et mpv disent où ils se sont arrêtés (lu dans leur code ou leur documentation). MediaMwa le redit au serveur comme un lecteur ordinaire (`/Sessions/Playing`, puis `/Stopped`) : c'est Jellyfin qui note « vu » en fin de film. Zéro ou rien n'est pas transmis, pour ne pas effacer l'endroit où reprendre. Exception : VLC répond zéro quand un film va jusqu'au bout ; il est dit fini si au moins la moitié du temps restant s'est écoulée.
- **VLC 3.7.1** préfère l'endroit qu'il a retenu pour une adresse déjà lue, même si la télé est allée plus loin (vu sur l'émulateur) : l'adresse finit par un nombre neuf à chaque lecture, que Jellyfin ignore.
- **Livre** : téléchargé par MediaMwa (le jeton reste dans l'en-tête), gardé dans le cache, un seul à la fois, puis confié par FileProvider. Le type d'une BD change d'une liseuse à l'autre : plusieurs sont essayés.
