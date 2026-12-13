# Dossier de contexte : Mediamwa

Ce dossier reprend tout ce qu'une nouvelle session Claude Code doit savoir pour continuer le projet sans repartir de zéro. Il remplace la très longue discussion d'origine (octobre à décembre 2026).

Le fichier [`CLAUDE.md`](../../CLAUDE.md), à la racine, est lu automatiquement au début de chaque session. Il contient les règles. Ce dossier-ci contient le détail.

| Fichier | Contenu |
|---|---|
| [01-projet.md](01-projet.md) | Ce que fait l'appli, ses univers et ses sources de données, et l'historique des versions |
| [02-architecture.md](02-architecture.md) | La carte du code : où se trouve quoi |
| [03-methode.md](03-methode.md) | Comment vérifier, tester à l'écran, traduire, publier ; Android |
| [04-decisions.md](04-decisions.md) | Les choix faits par l'utilisateur, à respecter |
| [05-en-cours.md](05-en-cours.md) | Les questions sans réponse, les tests restants et les pistes |
| [outils/](outils/) | Les scripts de test réutilisables (collection fictive, exemple Playwright, ajout de traductions) |

## Pour démarrer une nouvelle session

1. Ouvre le dossier du projet dans Claude Code. `CLAUDE.md` est chargé tout seul.
2. Premier message conseillé :
   > Lis docs/contexte/ (README puis 05-en-cours.md) et dis-moi en 5 lignes où on en est.
3. Quand une décision importante est prise, demande à Claude de mettre à jour `04-decisions.md` ou `05-en-cours.md`. Ce dossier reste ainsi la mémoire du projet.

## Où en est le projet (13 décembre 2026, soir)

- **Appli en ligne et stable** : 5 univers (jeux de société ajoutés le 13/12), 397 tests automatiques, interface en français et en anglais.
- **Google Play** : le compte développeur personnel est validé, et l'appli est en test fermé (il faut 12 testeurs pendant 14 jours avant la production).
- **Nouveautés du 13/12** (PR 1 à 17) :
  - compteur de dépense des lectures de photos (Réglages) ;
  - onglet « Partager » dans la barre Brocante : « Partager ma collection » (fichier .txt pour les proches, page `#/partage`), « Mon foyer » (même collection sur plusieurs téléphones), listes d'échange ;
  - 5e univers « Jeux de société » (`societe`), recherche par titre sur Wikidata ;
  - recherche tolérante aux fautes de frappe partout (sauf la vérification « déjà à moi » de la Brocante, exacte) ;
  - accueil sans barres de rangement, nouvelle disposition ;
  - écran « Mediamwa ne démarre pas » (« Réparer » / « Recharger ») au lieu d'un écran blanc.
- **En cours** : appli Android d'essai Capacitor + ML Kit (PR 13, brouillon, paquet `.essai`) : lecture de texte sur l'appareil, sans clé, bien plus rapide que PaddleOCR. Voir [05-en-cours.md](05-en-cours.md).
