# Relais du mode démo (lectures de photos offertes)

Ce petit serveur (Cloudflare Worker) permet aux utilisateurs **sans clé Anthropic** d'essayer la lecture de photos :
**7 lectures offertes par appareil**, payées par la clé de Mediamwa.

- Il sert aussi à trouver un jeu de société par son code-barres (GameUPC, voir plus bas).
- Pour les photos, il ne sait faire qu'une chose : lire une photo d'objets (ou une page de liste scannée) avec les consignes de l'appli (`src/prompts.json`, copie figée
  de `src/services/vision.ts`, vérifiée par les tests). Il refuse toute autre demande.
- Verrous : 7 lectures par appareil, 20 par réseau et par jour, 300 par jour au total, Turnstile (anti-robot), et le
  **plafond de dépense mensuel** de l'espace de travail Anthropic (5 $) qui borne le pire cas.
- Il ne garde aucune photo. Il garde seulement des compteurs (adresse IP hachée, effacée le lendemain).
- Réglages modifiables dans `wrangler.toml` (`DEVICE_CAP`, `IP_DAILY_CAP`, `DAILY_CAP`).

## Mise en route (à faire par Florian, environ 30 minutes)

Ne colle **jamais** une clé dans le chat ou dans un fichier du dépôt : seulement dans les pages indiquées.

### 1. Anthropic (Console)

1. [platform.claude.com](https://platform.claude.com) → **Workspaces** → créer l'espace « Mediamwa démo ».
2. **Spend limits** → *Workspace limits* → choisir « Mediamwa démo » → **Monthly spend limit : 5 $**.
3. **API keys** → créer une clé **dans l'espace « Mediamwa démo »**. Garde-la ouverte pour l'étape 4.

### 2. Cloudflare (compte gratuit)

1. Créer un compte sur [dash.cloudflare.com](https://dash.cloudflare.com).
2. **Workers & Pages** : à la première visite, Cloudflare demande de choisir un sous-domaine `….workers.dev`.
3. **Turnstile** → *Add widget* : nom « Mediamwa », domaine `notysarkh.github.io`, mode *Managed*.
   Note la **Site key** (publique) et la **Secret key** (secrète).
4. **Mon profil → API Tokens → Create Token** → modèle *Edit Cloudflare Workers*. Copie le jeton.
5. Note l'**Account ID** (colonne de droite de la page d'accueil du compte).

### 3. GitHub

1. Dépôt → **Settings → Secrets and variables → Actions → New repository secret** :
   - `CLOUDFLARE_API_TOKEN` : le jeton de l'étape 2.4 ;
   - `CLOUDFLARE_ACCOUNT_ID` : l'Account ID.
2. Onglet **Actions → Relais démo → Run workflow**. À la fin, l'adresse du relais apparaît dans le journal
   (`https://mediamwa-demo.<ton-sous-domaine>.workers.dev`).

### 4. Secrets du relais (Cloudflare)

**Workers & Pages → mediamwa-demo → Settings → Variables and Secrets → Add** (type *Secret*) :

- `ANTHROPIC_API_KEY` : la clé de l'étape 1.3 ;
- `TURNSTILE_SECRET` : la Secret key Turnstile ;
- `IP_SALT` : une longue phrase au hasard (sert à rendre les adresses IP illisibles).

Vérification : `https://mediamwa-demo.<ton-sous-domaine>.workers.dev/sante` doit afficher `{"ok":true}`.

### 5. Brancher l'appli

Donne à Claude **l'adresse du relais** et la **Site key Turnstile** (les deux sont publiques). Il les met dans
`src/services/demo.ts` et publie : le mode démo apparaît alors dans l'appli. Tant qu'elles sont vides, rien ne change.

### 6. Google Play

Console Play → **Contenu de l'appli → Sécurité des données** : déclarer que des **photos** sont envoyées
(lectures offertes), **non conservées**, pour la fonctionnalité de l'appli, avec l'accord de l'utilisateur.

## Jeux de société : GameUPC

`GET /jeu-de-societe/<code-barres>` interroge [GameUPC](https://gameupc.com). Avec `?titre=…`, il cherche ce titre quand
le code ne suffit pas.

- **Clé** : chez Cloudflare, **Variables and Secrets**, type *Secret*, nom `GAMEUPC_KEY`. Dès qu'elle existe, le relais passe
  à leur base de production. Sans elle, ou si elle est refusée, il utilise leur base de test.
- **Vérifier la clé** : ouvrir `…workers.dev/jeu-de-societe/etat` dans un navigateur.
- **Ce que GameUPC demande** (mail du 28/12/2026) : renvoyer le jeu choisi à la main quand un code n'est pas validé
  (`POST /jeu-de-societe/<code>/<numéro BoardGameGeek>`), les réveiller à l'ouverture de la caméra (`/jeu-de-societe/reveil`),
  rester sous 30 demandes par minute, et ne jamais envoyer des milliers de codes d'un coup (leur demander un export).
- **Codes d'essai** : 111111111117 (validé), 222222222224 (à choisir), 333333333331 (inconnu).
- **Couper GameUPC** : `GAMEUPC_URL = ""`. L'appli passe toute seule à Wikidata, puis à Open Products Facts.
- Plafonds par jour : `GAMEUPC_IP_DAILY` (par réseau) et `GAMEUPC_DAILY` (au total).

## Essai en local (développeurs)

`worker/.dev.vars` (jamais versionné) avec des valeurs de test :

```
ANTHROPIC_API_KEY=local-test-placeholder
TURNSTILE_SECRET=1x0000000000000000000000000000000AA
IP_SALT=local-test-placeholder
ANTHROPIC_BASE_URL=http://127.0.0.1:8788
```

`npm install && npx wrangler dev`, avec un faux service Anthropic sur le port 8788. Côté appli :
`VITE_DEMO_RELAY_URL=http://127.0.0.1:8787 VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA npm run dev`.
