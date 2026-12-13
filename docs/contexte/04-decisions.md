# 4. Décisions de l'utilisateur (à respecter)

## Produit

- **Distribution** : appli **gratuite, sans publicité**, diffusée publiquement en français et en anglais. La langue est celle du téléphone si l'appli la propose, sinon l'anglais.
- **Bouton « Offrir un café »** : sur le site seulement, pas dans l'appli Play. Des dons dans l'appli Play passeraient par Play Billing (15 %).
- **Synchronisation** : manuelle, par fichier de sauvegarde JSON. Les jetons et les clés ne sont jamais transférés.
- **Clés** : facultatives, l'appli marche sans aucune (« sans clé d'abord »).
- **Pays et monnaie** : au choix (FR/US/UK, €/$/£). Une seule monnaie par collection, sans conversion.
- **Prix** :
  - Discogs pour la musique, état VG, sinon G+, sinon G ;
  - prix des jeux et des films seulement à la main, car les API payantes ont été refusées ;
  - la complétion par console est hors sujet : ne plus la proposer.
- **Interface** :
  - style « Doux » : bleu nuit + doré, fond crème en clair, cartes arrondies sans contour ;
  - icônes Lucide, pas d'émojis ;
  - apparence Auto / Clair / Sombre ;
  - Collection en liste ou en pochettes ;
  - accueil sans défilement ; textes courts, surtout sur les écrans de scan ; réglages en rubriques dépliables.
- **Téléphone de l'utilisateur** : Pixel 10a, avec environ 412 × 850 px utiles.

## Scanner et rangement

- **Validation** : rien n'est ajouté sans « Valider » (l'ajout direct a été refusé).
- **Rangement après ajout** : option B, un bouton « Ranger » par objet dans « Ajoutés à l'instant ».
- **Jeux au code inconnu** : option B, un bouton « Lire la boîte » sur la caméra du scanner, pas de lecture automatique.
- **Mes envies** : une liste de propositions avant l'ajout, comme le scan manuel.
- **Rangement par thème** : l'insertion d'un nouvel objet part des places déjà appliquées, sans tout recalculer.
- **Rangement sur place** :
  - on choisit un niveau, puis on scanne de gauche à droite ;
  - re-scanner un niveau, c'est toujours recommencer ;
  - les objets qui ne sont pas re-scannés deviennent « sans place » ;
  - les univers peuvent être mélangés ;
  - un niveau peut être annulé.
- **Classement musique** :
  - les personnes sont triées par nom de famille ;
  - les collaborations vont au premier artiste ;
  - les compilations perso vont à la fin du thème ;
  - 16 thèmes au maximum.
- **Classement jeux** :
  - console puis titre ;
  - les jeux Super Nintendo vont avec les autres ;
  - les jeux sans boîte (`noBox`) sont rangés à part.

## Google Play

- **Compte** : PERSONNEL, d'où un test fermé avec 12 testeurs pendant 14 jours avant la production. Viser 15 à 20 testeurs.
- **Adresse** : https://notysarkh.github.io/, à la racine, pour que `assetlinks.json` y soit lu.
- **Catégorie** : Productivité, public 13 ans et plus.

## Façon de travailler

- **Navigateurs** : tests dans Chromium seulement ; WebKit et Firefox sur demande.
- **Bilan** : un bilan à chaque étape, avec les hypothèses signalées.
- **Licences** : TMDB, les notes MusicBrainz et BoardGameGeek sont réservés à un usage non commercial. Il faut s'en souvenir avant toute idée qui rapporterait de l'argent.
