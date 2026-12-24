# Essais de l'appli iPhone dans le simulateur

Joués par GitHub (`.github/workflows/ios.yml`), sur un Mac prêté : rien de tout ça n'est dans l'appli publiée.

- `sonde.ts` : glissée dans une copie de l'appli, elle vérifie de l'intérieur ce que les tests habituels ne voient pas
  (lecture d'un code-barres et d'une photo par l'iPhone, accès à chaque base de données, stockage, vérification anti-robot).
- `captures.ts` : remplit une collection fictive et prépare les écrans de la fiche App Store.
- `simulateur.sh` : lance le simulateur, les deux essais ci-dessus, et `ios/App/AppUITests` (parcours avec les fenêtres d'iOS).
- `construire.mjs` : fabrique les deux scripts à partir du code de l'appli.

Pas possible dans un simulateur : la caméra, l'appli WhatsApp, une vraie sauvegarde iCloud.
