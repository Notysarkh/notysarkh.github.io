# 5. En cours et en attente

## Décidé le 13/12 : « Partager ma collection » (cadeaux)

- Option B retenue, mais **par fichier** (pas dans le lien) : la collection fait environ 2 500 objets, trop pour un lien.
- Envoi : écran Envies, carte « Partager ma collection ». Réception : page autonome `#/partage`, base à part `mediamwa-partages`.
- Réponses de l'utilisateur : proches sans l'appli et utilisateurs Mediamwa ; seulement « ne pas offrir ce que j'ai » ; vérification en magasin et à la maison ; tous les univers ; rien à cacher ; envies jointes en idées cadeaux.
- Lien de secours pour les petits partages : écarté pour l'instant.
- À vérifier sur un vrai téléphone : envoi par WhatsApp, ouverture du fichier sur Android et sur iPhone, scan réel.

## Études envoyées, sans réponse de l'utilisateur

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
- **Lecture sans clé (essai, 13/12)** : Réglages > Diagnostic > « Lecture sans clé (essai) ». OCR local PaddleOCR PP-OCRv5 (≈ 25 Mo au premier usage). Banc synthétique : 10/10 tranches. À mesurer sur 20 vrais CD et 10 vrais jeux (lignes lues, temps) avant de le brancher dans « Par photo », « Lire la couverture » et la Brocante quand il n'y a pas de clé.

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
