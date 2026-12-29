# 5. En cours et en attente

## Version du 3 janvier 2027 (Google Play)

- [ ] Fusionner la revue du 26/12 (code et documentation), puis lancer « Signer l'appli Android » et envoyer le .aab dans la console Play ([android-publier.md](../android-publier.md)).
- [ ] Avant la première signature par GitHub : créer l'environnement `google-play` et ses secrets ([android-publier.md](../android-publier.md)). Jamais essayé avec la vraie clé.
- [ ] Refaire les captures et les bannières des magasins avec la nouvelle identité : pas avant le 03/01 (choix de l'utilisateur).
- [ ] Recopier dans la console Play le texte corrigé de la fiche (sauvegarde automatique) : [FICHE-PLAY.md](../google-play/FICHE-PLAY.md).
- [ ] À partir du 09/01/2027 environ : demander l'accès à la production (12 testeurs pendant 14 jours d'affilée ; le 12e est arrivé le 26/12).
- Les retours des testeurs arrivent dans un tableur « Bugs and Suggestions » envoyé par l'utilisateur.

## App Store

- Tout est prêt (`ios/`, `docs/app-store/`) ; il reste les étapes du titulaire du compte, puis la liste « À vérifier sur un vrai iPhone » : [ios-publier.md](../ios-publier.md).
- L'essai sur iPhone simulé (`ios/essais/simulateur.sh`) cherche parfois la copie de secours trop tôt, quand le Mac de GitHub est lent : à corriger au prochain changement iPhone. Ce n'est pas un défaut de l'appli.

## À vérifier sur un vrai téléphone

- **Mwa** : la voix « Pop » sur une étagère entière (Réglages, « Son à chaque code lu ») ; ses yeux qui bougent, fluidité et batterie ; ses pitreries quand on la touche sur l'accueil.
- « Lire la boîte » avec une vraie boîte de jeu et la vraie clé Claude. Testé seulement avec une fausse caméra et une réponse simulée.
- **Mon foyer** et **Partager ma collection** : jamais testés entre deux vrais téléphones (envoi par WhatsApp, fusion, suppressions, scan en magasin).
- Liens « Acheter » vers les boutiques.
- Vitesse et batterie après la revue du 24/12 : mesurées sur PC ralenti et téléphone simulé seulement.
- Taux de reconnaissance des jeux par photo : l'objectif de l'ami testeur est de 90 % sur plus de 1000 jeux.
- Jamais testés avec une vraie clé : OMDb, TMDB (saga des coffrets). TalkBack non testé.
- **Écran blanc du 13/12 (après 1.261213.2033)** : cause non trouvée, réparé par « Réparer » (vidage du service worker et des caches). Piste principale : stockage plein. Depuis, l'écran d'erreur s'affiche tout de suite et montre l'espace de stockage : demander une capture si ça revient.

## Attend quelqu'un d'autre

- **BoardGameGeek** (titres et détails des jeux de société) : jeton à demander par l'utilisateur. **GameUPC** : clé accordée le 28/12, à saisir par l'utilisateur chez Cloudflare (`GAMEUPC_KEY`) ; d'ici là, base de test. Vérification : `/jeu-de-societe/etat` sur le relais (voir `worker/README.md`).

## Après la version (proposé, pas décidé)

- Découper les plus gros écrans et fichiers. Aucun bug derrière, mais des modifications plus sûres ensuite.
- Mises à jour majeures : Capacitor 9, TypeScript 7.

## Tranché, pour mémoire

- **Partager ma collection** (13/12) : par fichier (.txt, Chrome refuse de partager un .json), page autonome `#/partage`, base à part `mediamwa-partages`. Lien de secours pour les petits partages : écarté.
- **Boutiques** (19 et 26/12) : « Chercher chez… » et « Acheter » rendent service, **sans commission**. Adresses dans `src/lib/shops.ts`. Écartés : les prix (accord eBay, Amazon et Fnac réservés aux affiliés). Liens sponsorisés : place prévue (`PARTNERS`), rien d'allumé ; les conditions sont écrites à côté.
- **« Acheter »** (26/12) : choix de l'édition (`services/editions.ts` : BnF, MusicBrainz, Open Library hors de France), groupe « En magasin » pour la musique. Le code est gardé dans `Wish.barcode`, qui ne restreint pas l'envie en Brocante.
- **NAS** : abandonné pour la sauvegarde (19/12). Pour la lecture, voir « Écouter, regarder, lire en ligne » dans [04-decisions.md](04-decisions.md).
- **Scanner à 3 portes** (15/12) : code-barres, « Lire une photo », « Par titre ». Le lecteur « téléphone » n'existe que dans les applis (`registerPhoneReader`).

## Petites limites connues (laissées de côté exprès)

- Le rechargement automatique après une mise en ligne peut tomber pendant une saisie. Le risque est faible.
- Les dimensions des boîtiers rétro et des supports rares (VHS, LaserDisc…) sont des hypothèses.
- Profondeur des DVD non vérifiée. La hauteur utile du « Rangement jeux » est à mesurer.
- 4 alertes npm audit modérées, seulement dans les outils de construction (workbox-build). Rien n'est livré aux utilisateurs (vérifié le 13/12 : 0 alerte avec `npm audit --omit=dev`).
- Les clés API sont gardées en clair dans le stockage du navigateur (IndexedDB, table `settings`), comme toute appli sans serveur. Elles ne sortent jamais dans les sauvegardes, le fichier du foyer ou le fichier pour les proches. Aucun `v-html` dans le code (pas de porte d'entrée évidente pour voler une clé).
- Le fichier « Mon foyer » contient toute la collection (prix, places, notes, prêts) : à n'envoyer qu'aux gens du foyer.
- TypeScript 7 (version majeure) n'est pas encore adopté.
