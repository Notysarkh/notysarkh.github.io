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

## Où en est le projet (13 décembre 2026)

- **Appli en ligne et stable** : 4 univers, 358 tests automatiques, interface en français et en anglais.
- **Google Play** : le compte développeur personnel est validé, et l'appli est en test fermé (il faut 12 testeurs pendant 14 jours avant la production).
- **Dernières nouveautés** (12/12) :
  - « Lire la boîte » pour les jeux dont le code-barres est inconnu ;
  - « Ajoutés à l'instant » avec un bouton « Ranger » dans le Scanner ;
  - Mes envies avec une liste de propositions ;
  - total en haut du scan par photo ;
  - tri respecté pendant une recherche.
- **En attente de l'utilisateur** : 2 études sans réponse complète (partage de la collection pour les anniversaires ; liens sponsorisés et NAS — les jeux de société sont faits). Voir [05-en-cours.md](05-en-cours.md).
