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

## Où en est le projet (26 décembre 2026)

- **Appli en ligne et stable** : 5 univers, interface en français et en anglais, plus de 1 000 tests automatiques et une soixantaine de tests à l'écran, joués sur chaque PR.
- **Android** : vraie appli Capacitor depuis la 2.0 (19/12), en test fermé sur Google Play. Le 12e testeur est arrivé le 26/12 : la demande d'accès à la production est possible à partir du 09/01/2027 environ. **Prochaine version : 03/01/2027.**
- **iPhone et iPad** : appli et fiche App Store prêtes (24 et 25/12), rien envoyé à Apple. Un ami la publiera avec son compte.
- **Identité** : « Vitrine » depuis le 26/12, icône « Le gardien » depuis le 28/12. Captures et bannières des magasins à refaire avec elle pour la version du 03/01.
- **Ce qui a changé, jour par jour** : [CHANGELOG.md](../../CHANGELOG.md). **Ce qui attend** : [05-en-cours.md](05-en-cours.md).
