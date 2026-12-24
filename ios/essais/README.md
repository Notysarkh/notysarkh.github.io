# Essais de l'appli iPhone dans le simulateur

Joués par GitHub (`.github/workflows/ios.yml`), sur un Mac prêté : rien de tout ça n'est dans l'appli publiée.

- `sonde.ts` : glissée dans une copie de l'appli, elle vérifie de l'intérieur ce que les tests habituels ne voient pas
  (lecture d'un code-barres et d'une photo par l'iPhone, accès à chaque base de données, stockage, vérification anti-robot).
- `captures.ts` : remplit une collection fictive et prépare les écrans de la fiche App Store.
- `simulateur.sh sonde | parcours | captures fr|en` : démarre un iPhone 17 Pro Max simulé et joue l'essai demandé. « parcours » vérifie la
  sauvegarde en quittant l'appli, puis joue `ios/App/AppUITests` au doigt (reprise de la sauvegarde, fenêtre Fichiers d'iOS).
- `construire.mjs` : fabrique les deux scripts à partir du code de l'appli.

Le premier démarrage d'un simulateur chez GitHub prend 4 à 5 minutes : c'est normal.

## Refaire les captures de la fiche App Store

1. Mettre l'étiquette « captures » sur la PR et pousser un changement (ou lancer « Appli iPhone » à la main).
2. Les images arrivent dans le journal des essais « captures fr » et « captures en » :
   `node ios/essais/recuperer-images.mjs <journal.txt> <dossier>`.
3. `node docs/app-store/composer.cjs <dossier>` ajoute les cadres et les légendes.

## Impossible dans un simulateur

La caméra, WhatsApp, une vraie sauvegarde iCloud. L'anti-robot de Cloudflare y demande toujours de cocher la case. Liste à dérouler sur un vrai
iPhone : [docs/ios-publier.md](../../docs/ios-publier.md), partie 3.
