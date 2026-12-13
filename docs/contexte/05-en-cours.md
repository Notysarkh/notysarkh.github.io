# 5. En cours et en attente

## Études envoyées, sans réponse de l'utilisateur

### A. Partager sa collection pour éviter les doublons de cadeaux (10/12)

Trois options ont été proposées :

- **A. Liste texte ou PDF** de « ce que j'ai déjà » : environ 1 jour.
- **B. Lien « Ma collection »** en lecture seule, avec recherche et scan en magasin, où la liste voyage dans le lien : 3 à 4 jours. **C'est la recommandation.**
- **C. Page en ligne toujours à jour avec « Je l'offre »** : il faut un serveur, 1 à 2 semaines.

Questions posées :

1. Qui reçoit le partage : des proches sans l'appli, ou d'autres utilisateurs de Mediamwa ?
2. Le besoin est-il seulement de ne pas offrir ce qu'il a déjà, ou aussi d'éviter que deux personnes offrent le même cadeau (seulement possible avec C) ?
3. Le proche vérifie-t-il en magasin (scan) ou à la maison ?
4. Combien d'objets partager, et dans quels univers ? (Un lien suffit jusqu'à environ 300 objets.)
5. Faut-il pouvoir cacher certains objets ?
6. Faut-il joindre les envies comme « idées cadeaux » ?

### B. Liens sponsorisés, NAS, jeux de société (10/12)

**13/12 : jeux de société choisis en premier**, en univers à part (5e univers `societe`), sans BoardGameGeek (son API exige un jeton depuis fin 2025). Fiche à la main ou « Lire la boîte » (Claude), joueurs / durée / âge / extension / pièces manquantes / état, filtre « Joueurs » dans « Ce soir ? », import de l'export de collection BGG. Liens sponsorisés et NAS : toujours en attente (recommandé : liens « Chercher chez… » sans commission ; NAS = simple sauvegarde vers un dossier synchronisé).

1. Les liens sponsorisés servent-ils à gagner de l'argent, ou à rendre service ? Des liens « Chercher chez… » sans commission éviteraient les problèmes de licence (TMDB non commercial).
2. Si c'est pour gagner de l'argent : en son nom ou via une société ? Accepte-t-il de demander un accord à TMDB ?
3. Quels marchands : neuf, occasion, boutiques de jeux ?
4. Pour le NAS, quel usage : sauvegarde automatique, partage dans le foyer, lien vers les fichiers numériques, import ?
5. Quel NAS ? Est-il joignable en https depuis internet ?
6. Le NAS, c'est pour lui seul ou pour tous les utilisateurs ?
7. Les jeux de société : demande de testeurs ou usage personnel ? Combien de jeux ?
8. Quelles informations comptent : joueurs, durée, âge, extensions, pièces manquantes, état ?
9. Accepte-t-il de créer un compte BoardGameGeek ? Pour le jeton : un serveur relais gratuit, ou un jeton par utilisateur ?

## À vérifier sur le vrai téléphone

- « Lire la boîte » avec une vraie boîte de jeu et la vraie clé Claude. Testé seulement avec une fausse caméra et une réponse simulée.
- Barre d'adresse absente dans l'appli Play, après la correction de l'empreinte C4:7E du 08/12 : forcer l'arrêt de l'appli ou la réinstaller.
- Scanner natif plus rapide (100 ms, mise au point continue) sur le Pixel.
- Taux de reconnaissance des jeux par photo : l'objectif de l'ami testeur est de 90 % sur plus de 1000 jeux.
- Jamais testés avec une vraie clé : OMDb, TMDB (saga des coffrets). TalkBack non testé.

## Google Play

- Test fermé en cours. Le passage en production exige 12 testeurs pendant 14 jours consécutifs.
- Les retours des testeurs arrivent dans un tableur « Bugs and Suggestions » envoyé par l'utilisateur.

## Petites limites connues (laissées de côté exprès)

- Le rechargement automatique après une mise en ligne peut tomber pendant une saisie. Le risque est faible.
- Les dimensions des boîtiers rétro et des supports rares (VHS, LaserDisc…) sont des hypothèses.
- Profondeur des DVD non vérifiée. La hauteur utile du « Rangement jeux » est à mesurer.
- Les codes de jeux inconnus ne sont devinés que par ISBN, pas autrement.
- 4 alertes npm audit modérées, seulement dans les outils de construction (workbox-build). Rien n'est livré aux utilisateurs.
- TypeScript 7 (version majeure) n'est pas encore adopté.
