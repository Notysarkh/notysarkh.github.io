import type { IconName } from '../lib/icons'
import { t } from '../i18n'

// L'aide courte de chaque écran (bouton « ? » du bandeau) : ce qui ne se devine pas, en 2 à 5 points d'une ou deux phrases.
// C'est le seul endroit où l'appli explique : un écran qui change met son aide à jour ici. Le mode d'emploi général
// (components/HelpDialog.vue) s'ouvre par le bouton du bas.

export interface ScreenHelp {
  icon: IconName
  title: string
  steps: { icon: IconName; title: string; text: string }[]
}

const HELP: Record<string, () => ScreenHelp> = {
  scan: () => ({
    icon: 'scan',
    title: t('Scanner : mode d’emploi'),
    steps: [
      {
        icon: 'scan',
        title: t('Viser, puis valider'),
        text: t('Les objets lus attendent dans la file. Rien n’entre dans ta collection avant « Ajouter ».'),
      },
      { icon: 'barcode', title: t('Rafale'), text: t('Allumée, la caméra enchaîne les codes. Éteinte, elle s’arrête après chacun.') },
      {
        icon: 'camera',
        title: t('Sans code-barres'),
        text: t('« Lire une photo » reconnaît un objet ou toute une rangée. « Par titre » cherche ce que tu tapes.'),
      },
      {
        icon: 'layers',
        title: t('Plusieurs à la fois'),
        text: t('« Scanner une étagère » note aussi la place des objets. « Importer une liste » lit un fichier.'),
      },
    ],
  }),
  photo: () => ({
    icon: 'camera',
    title: t('Photo : mode d’emploi'),
    steps: [
      {
        icon: 'image',
        title: t('Une bonne photo'),
        text: t('Un objet, une pile ou une rangée de tranches. Droit, de près, sans reflet. 2160p aide pour les petits titres.'),
      },
      {
        icon: 'phone',
        title: t('Qui lit ?'),
        text: t('Le téléphone : gratuit, dans l’appli Android ou iPhone. Claude : plus précis, avec ta clé ou les lectures offertes.'),
      },
      {
        icon: 'check',
        title: t('Avant d’ajouter'),
        text: t('Décoche ce que tu ne veux pas, et corrige un résultat avec la liste sous son titre.'),
      },
    ],
  }),
  ajouter: () => ({
    icon: 'search',
    title: t('Par titre : mode d’emploi'),
    steps: [
      {
        icon: 'search',
        title: t('Chercher'),
        text: t('Les fautes de frappe sont tolérées. Coche plusieurs résultats pour les ajouter ensemble.'),
      },
      {
        icon: 'pencil',
        title: t('Pas trouvé ?'),
        text: t('« Saisir à la main » crée la fiche. Pour un film, « Créer un coffret » réunit plusieurs titres.'),
      },
      { icon: 'camera', title: t('Ta photo'), text: t('Elle s’ajoute sur la fiche, avec l’appareil photo posé sur l’image.') },
    ],
  }),
  importer: () => ({
    icon: 'file-up',
    title: t('Importer : mode d’emploi'),
    steps: [
      {
        icon: 'file-up',
        title: t('D’où vient ta liste'),
        text: t('Tableur, PDF, lien Google Sheets, ou export d’une autre appli : Goodreads, Babelio, Letterboxd, CLZ, MyLudo, Kindle…'),
      },
      { icon: 'list', title: t('Les colonnes'), text: t('L’appli les devine. Vérifie-les avec l’aperçu avant d’importer.') },
      {
        icon: 'euro',
        title: t('Les prix'),
        text: t('Ils sont repris tels quels, sans conversion. La monnaie se choisit dans Réglages, « Localisation ».'),
      },
      {
        icon: 'cloud',
        title: t('Steam et numérique'),
        text: t('Steam se lit dans l’appli Android ou iPhone. « En numérique » note des livres, films, albums ou jeux sans objet.'),
      },
    ],
  }),
  jellyfin: () => ({
    icon: 'home',
    title: t('Jellyfin : mode d’emploi'),
    steps: [
      {
        icon: 'check',
        title: t('Dans les deux'),
        text: t('La marque « Jellyfin » sert dans Ce soir, au filtre « Chez moi ». Un doute se règle dans « À vérifier ».'),
      },
      {
        icon: 'cloud',
        title: t('Seulement sur Jellyfin'),
        text: t('Coche ce que tu veux dans ta collection : une fiche sans objet, hors de tes meubles.'),
      },
      {
        icon: 'box',
        title: t('Seulement dans ta collection'),
        text: t('Ce qui reste à copier sur ton serveur. « Retirer la marque » si un film n’y est plus.'),
      },
      {
        icon: 'eye',
        title: t('Vus'),
        text: t('Ce que tu as vu sur Jellyfin. Décoche ce que tu ne veux pas noter. Rien n’est changé sur ton serveur.'),
      },
      {
        icon: 'home',
        title: t('Sur tes fiches'),
        text: t('Texte, acteurs et image de ton serveur quand il en manque. Un bouton y note un film « Vu », si tu le veux.'),
      },
    ],
  }),
  collection: () => ({
    icon: 'collection',
    title: t('Collection : mode d’emploi'),
    steps: [
      {
        icon: 'sliders',
        title: t('Retrouver'),
        text: t('La recherche accepte les fautes de frappe. Le bouton à côté ouvre les filtres et le tri.'),
      },
      {
        icon: 'tick',
        title: t('Plusieurs à la fois'),
        text: t('« Sélectionner », à côté de la recherche, ou un appui long : rangé, à qui, échanger, prêter, étiquette ou supprimer.'),
      },
      {
        icon: 'chart',
        title: t('En haut'),
        text: t('Le graphique ouvre les statistiques de l’univers. La pastille colorée change d’univers.'),
      },
    ],
  }),
  'a-verifier': () => ({
    icon: 'warning',
    title: t('À vérifier : mode d’emploi'),
    steps: [
      {
        icon: 'search',
        title: t('Pourquoi elles sont là'),
        text: t('L’appli n’est pas sûre d’avoir trouvé la bonne fiche. La raison est écrite sous le titre.'),
      },
      { icon: 'check', title: t('C’est bon, ou pas'), text: t('« C’est bon » la valide. Sinon, ouvre-la et cherche la bonne.') },
    ],
  }),
  cd: () => ({
    icon: 'collection',
    title: t('Fiche : mode d’emploi'),
    steps: [
      {
        icon: 'camera',
        title: t('Sur l’image'),
        text: t('L’appareil photo met ta propre photo. L’autre bouton ouvre l’œuvre dans tes services (Qobuz, Netflix, Kindle…).'),
      },
      {
        icon: 'check',
        title: t('Où j’en suis'),
        text: t('« À lire », « À voir » ou ton avancée dans un jeu. Le bouton « … ce soir » remplit ton historique.'),
      },
      { icon: 'box', title: t('Sa place'), text: t('L’étagère et ses voisins, pour le ranger ou le retrouver.') },
      {
        icon: 'search',
        title: t('Compléter en ligne'),
        text: t('Remplit une fiche sans image ou saisie à la main. Tu choisis le bon résultat.'),
      },
      { icon: 'tag', title: t('Plus bas'), text: t('Version numérique, étiquettes, prêt, échange et vente.') },
    ],
  }),
  titre: () => ({
    icon: 'film',
    title: t('Un titre du coffret : mode d’emploi'),
    steps: [
      { icon: 'check', title: t('Où j’en suis'), text: t('« À voir » ou « Vu » se note titre par titre. Le coffret garde le sien.') },
      {
        icon: 'tv',
        title: t('Épisode par épisode'),
        text: t('Une saison montre ses épisodes, chacun avec sa coche. Tous cochés, elle passe « Vu » toute seule.'),
      },
      { icon: 'box', title: t('Le coffret'), text: t('« Dans le coffret » ramène à sa fiche : place, prêt et valeur y restent.') },
      { icon: 'arrow-right', title: t('D’un titre à l’autre'), text: t('Les deux boutons du bas ouvrent le précédent et le suivant.') },
    ],
  }),
  serie: () => ({
    icon: 'layers',
    title: t('Saga ou série : mode d’emploi'),
    steps: [
      { icon: 'check', title: t('Ce que tu as'), text: t('Seul ou en coffret, chaque titre s’ouvre. La coche note « Vu » ou « Lu ».') },
      { icon: 'star', title: t('Ce qui manque'), text: t('L’étoile l’ajoute à tes envies, un second appui le retire.') },
      { icon: 'globe', title: t('D’où ça vient'), text: t('Les titres manquants viennent de TMDB, de TVmaze ou de la BnF.') },
    ],
  }),
  manque: () => ({
    icon: 'star',
    title: t('Un titre qui manque : mode d’emploi'),
    steps: [
      { icon: 'star', title: t('Mes envies'), text: t('L’étoile l’ajoute à tes envies, un second appui le retire.') },
      { icon: 'globe', title: t('D’où ça vient'), text: t('Les titres manquants viennent de TMDB, de TVmaze ou de la BnF.') },
    ],
  }),
  rangement: () => ({
    icon: 'box',
    title: t('Rangement : mode d’emploi'),
    steps: [
      {
        icon: 'layers',
        title: t('Meuble à ranger'),
        text: t('L’appli propose une place à chaque objet, thème par thème. Tu les poses ensuite, en les scannant.'),
      },
      {
        icon: 'camera',
        title: t('Meuble déjà rangé'),
        text: t('Touche « Scanner une étagère » : l’appli note ce qui y est, sans rien déplacer.'),
      },
      { icon: 'new', title: t('Un nouvel objet'), text: t('Sa place s’affiche en haut. « Rangé » le note, le reste ne bouge pas.') },
      {
        icon: 'repeat',
        title: t('Tout réorganiser'),
        text: t('Refait toutes les places, après un changement de meuble ou d’ordre. Des objets déjà rangés peuvent être à déplacer.'),
      },
    ],
  }),
  ranger: () => ({
    icon: 'scan',
    title: t('Ranger : mode d’emploi'),
    steps: [
      {
        icon: 'scan',
        title: t('Un objet à la fois'),
        text: t('Scanne-le : l’appli montre son étagère et ses voisins. Pose-le, puis touche « Rangé ».'),
      },
      {
        icon: 'barcode',
        title: t('Sans code-barres'),
        text: t('« Ranger ceux sans code-barres » te les donne dans l’ordre des étagères.'),
      },
    ],
  }),
  'sans-code': () => ({
    icon: 'barcode',
    title: t('Sans code : mode d’emploi'),
    steps: [
      { icon: 'list', title: t('1. Trier la pile'), text: t('Mets ces objets dans l’ordre de la liste, qui est celui des étagères.') },
      { icon: 'box', title: t('2. Ranger'), text: t('Ils défilent un par un, avec leur place. « Rangé » passe au suivant.') },
    ],
  }),
  meubles: () => ({
    icon: 'layers',
    title: t('Meubles : mode d’emploi'),
    steps: [
      {
        icon: 'box',
        title: t('À ranger, ou déjà rangé'),
        text: t('À ranger : l’appli propose les places. Déjà rangé : elle note ce qui y est, sans rien déplacer.'),
      },
      { icon: 'ruler', title: t('Les dimensions'), text: t('Mesure l’intérieur d’une case. L’appli en déduit combien d’objets tiennent.') },
      { icon: 'repeat', title: t('L’ordre des meubles'), text: t('↑ et ↓ choisissent lequel se remplit en premier.') },
      {
        icon: 'ban',
        title: t('Une case occupée'),
        text: t('Dans « Contenu de chaque case », choisis « Autre chose » : l’appli n’y range rien.'),
      },
    ],
  }),
  classement: () => ({
    icon: 'palette',
    title: t('Ordre : mode d’emploi'),
    steps: [
      {
        icon: 'list',
        title: t('L’ordre sur tes étagères'),
        text: t('Les thèmes se suivent de haut en bas. Ouvre-en un pour voir ses objets dans l’ordre.'),
      },
      {
        icon: 'pencil',
        title: t('Changer un thème'),
        text: t('Le menu à droite d’un nom déplace tous ses objets. « Auto » laisse l’appli choisir.'),
      },
      { icon: 'box', title: t('Et sur les étagères ?'), text: t('Rien ne bouge avant « Tout réorganiser », dans Rangement.') },
    ],
  }),
  themes: () => ({
    icon: 'palette',
    title: t('Thèmes : mode d’emploi'),
    steps: [
      {
        icon: 'repeat',
        title: t('Ordre et noms'),
        text: t('↑ et ↓ changent l’ordre sur les étagères. La couleur et le nom se modifient.'),
      },
      {
        icon: 'sliders',
        title: t('« Modifier »'),
        text: t('Règle l’ordre dans le thème et les genres qu’il reçoit. Tu peux aussi le scinder ou le fusionner.'),
      },
      {
        icon: 'layers',
        title: t('Regroupements'),
        text: t('Un thème trop petit rejoint son thème parent. Tu choisis à partir de combien d’objets.'),
      },
    ],
  }),
  consoles: () => ({
    icon: 'game',
    title: t('Consoles : mode d’emploi'),
    steps: [
      {
        icon: 'plus',
        title: t('Tes consoles'),
        text: t('Touche celles que tu as. Elles servent à ranger tes jeux et à chercher tes manques.'),
      },
      { icon: 'grip', title: t('Leur ordre'), text: t('Fais glisser une console : c’est l’ordre des jeux sur les étagères.') },
    ],
  }),
  'sur-place': () => ({
    icon: 'layers',
    title: t('Scanner une étagère : mode d’emploi'),
    steps: [
      {
        icon: 'camera',
        title: t('Photo ou codes-barres'),
        text: t('Photographie la rangée de tranches, ou scanne les codes-barres de gauche à droite. Tu peux mélanger les deux.'),
      },
      {
        icon: 'check',
        title: t('Le bilan'),
        text: t(
          'Avant tout changement, tu vois les nouveaux, ceux qui viennent d’ailleurs et ceux qui n’ont pas été vus. Rien ne bouge avant « Valider ce niveau ».',
        ),
      },
      {
        icon: 'undo',
        title: t('Pas vu ?'),
        text: t('Un objet pas vu garde sa place, sauf si tu le retires. Un niveau validé peut être annulé pendant un jour.'),
      },
    ],
  }),
  'imprimer-plan': () => ({
    icon: 'printer',
    title: t('Plan : mode d’emploi'),
    steps: [
      { icon: 'printer', title: t('Papier ou PDF'), text: t('Tes meubles, rangée par rangée. Pour un PDF, choisis-le comme imprimante.') },
      {
        icon: 'barcode',
        title: t('Liste à cocher'),
        text: t('Coche « sans code-barres » pour n’imprimer que ceux-là, dans l’ordre où les ranger.'),
      },
    ],
  }),
  etiquettes: () => ({
    icon: 'printer',
    title: t('Étiquettes : mode d’emploi'),
    steps: [
      { icon: 'tag', title: t('Découpage'), text: t('Une étiquette par rangée, par lettre ou par thème.') },
      { icon: 'printer', title: t('À l’impression'), text: t('Garde l’échelle à 100 %, sinon les étiquettes tombent à côté.') },
    ],
  }),
  brocante: () => ({
    icon: 'bag',
    title: t('Brocante : mode d’emploi'),
    steps: [
      {
        icon: 'scan',
        title: t('Scanne avant d’acheter'),
        text: t('L’appli dit tout de suite si tu l’as déjà, dans tous les univers. Sans réseau aussi.'),
      },
      {
        icon: 'search',
        title: t('Pas de code-barres ?'),
        text: t('Cherche par titre, ou photographie une pochette ou toute une rangée de tranches.'),
      },
      {
        icon: 'star',
        title: t('Les bonnes surprises'),
        text: t('L’appli te prévient quand l’objet est dans tes envies, ou quand il complète une de tes séries.'),
      },
      {
        icon: 'euro',
        title: t('Le bon prix'),
        text: t(
          '« Chercher chez… » ouvre les sites de vente. Un disque montre sa cote avec ton jeton Discogs. « Acheter un lot » compare le prix à la valeur.',
        ),
      },
      {
        icon: 'cart',
        title: t('Je l’achète'),
        text: t('Note le prix payé, et la fiche est créée. Sans cet appui, rien n’entre dans ta collection.'),
      },
    ],
  }),
  envies: () => ({
    icon: 'star',
    title: t('Mes envies : mode d’emploi'),
    steps: [
      {
        icon: 'plus',
        title: t('Ajoute ce que tu cherches'),
        text: t('Par code-barres, photo, titre ou auteur. Touche un résultat pour le voir en grand, coche pour en ajouter plusieurs.'),
      },
      { icon: 'euro', title: t('Ton prix max'), text: t('En brocante, l’appli te le rappelle quand tu scannes une envie.') },
      { icon: 'cart', title: t('Acheter'), text: t('Le chariot ouvre les sites de vente, pour l’édition que tu choisis.') },
      { icon: 'gift', title: t('Idées cadeaux'), text: t('Tes envies partent avec ta collection quand tu la partages.') },
    ],
  }),
  manques: () => ({
    icon: 'puzzle',
    title: t('Mes manques : mode d’emploi'),
    steps: [
      {
        icon: 'puzzle',
        title: t('Les trous de tes séries'),
        text: t(
          'Les tomes, films ou saisons qui manquent. Il faut la série et le numéro sur tes fiches. Indique le total pour voir aussi la fin.',
        ),
      },
      {
        icon: 'globe',
        title: t('Chercher en ligne'),
        text: t(
          'Trouve aussi les jeux de tes séries, les films de tes sagas (clé TMDB), les saisons des séries TV et les albums des artistes dont tu as au moins 2 disques. Après des ajouts, la recherche part toute seule en Wi-Fi.',
        ),
      },
      { icon: 'new', title: t('Nouveautés'), text: t('Les sorties de tes séries, vérifiées à l’ouverture de l’appli.') },
      {
        icon: 'star',
        title: t('☆ et ✕'),
        text: t(
          '☆ met un titre dans tes envies, ✕ l’écarte. La ✕ en haut d’une carte arrête de suivre la série, qui reste en bas de l’écran.',
        ),
      },
    ],
  }),
  statistiques: () => ({
    icon: 'chart',
    title: t('Statistiques : mode d’emploi'),
    steps: [
      {
        icon: 'collection',
        title: t('Un univers, ou tous'),
        text: t('Choisis en haut. Les thèmes n’apparaissent que pour un seul univers.'),
      },
      {
        icon: 'euro',
        title: t('La valeur'),
        text: t('Elle additionne les prix connus. « Estimer les autres » fait défiler les objets sans prix.'),
      },
      { icon: 'chart', title: t('La courbe'), text: t('Un relevé par mois, mis à jour quand tu ouvres cet écran.') },
    ],
  }),
  'a-coter': () => ({
    icon: 'euro',
    title: t('À coter : mode d’emploi'),
    steps: [
      { icon: 'search', title: t('Trouver un prix'), text: t('Les liens ouvrent des ventes de cet objet. Tape la valeur que tu retiens.') },
      { icon: 'chevron-right', title: t('Passer'), text: t('L’objet reviendra la prochaine fois.') },
    ],
  }),
  ventes: () => ({
    icon: 'euro',
    title: t('Mes ventes : mode d’emploi'),
    steps: [
      { icon: 'euro', title: t('Noter une vente'), text: t('Sur une fiche : « À qui, prêt, échange, vente », puis « Je l’ai vendu ».') },
      { icon: 'undo', title: t('Annuler'), text: t('L’objet revient dans ta collection.') },
    ],
  }),
  prets: () => ({
    icon: 'lend',
    title: t('Prêtés : mode d’emploi'),
    steps: [
      {
        icon: 'lend',
        title: t('Noter un prêt'),
        text: t('Ouvre la fiche de l’objet et touche « Prêter ». Il apparaît ici, par personne.'),
      },
      { icon: 'share', title: t('Relancer'), text: t('Un message est préparé. Tu choisis le contact et tu l’envoies toi-même.') },
      { icon: 'check', title: t('Rendu'), text: t('L’objet quitte la liste. Son rangement n’a pas changé.') },
    ],
  }),
  partager: () => ({
    icon: 'share',
    title: t('Partager : mode d’emploi'),
    steps: [
      {
        icon: 'gift',
        title: t('Pour les cadeaux'),
        text: t(
          'Tes proches reçoivent un fichier et un lien. Ils voient ta collection et tes envies, sans prix et sans rien pouvoir changer.',
        ),
      },
      {
        icon: 'home',
        title: t('Mon foyer'),
        text: t(
          'La même collection sur plusieurs téléphones. Envoie ton fichier, reçois celui des autres : la fiche modifiée en dernier l’emporte, et les suppressions suivent.',
        ),
      },
      {
        icon: 'disc',
        title: t('Discogs'),
        text: t('Avec ton jeton gratuit : récupère les disques de ton compte, ou envoie ceux qui y manquent. Rien n’est retiré.'),
      },
      { icon: 'repeat', title: t('Pour les échanges'), text: t('Tes envies et tes objets à échanger ou à vendre, en texte ou en PDF.') },
    ],
  }),
  'imprimer-listes': () => ({
    icon: 'printer',
    title: t('Mes listes : mode d’emploi'),
    steps: [
      { icon: 'star', title: t('Je cherche'), text: t('Ce sont tes envies.') },
      {
        icon: 'repeat',
        title: t('J’échange ou je vends'),
        text: t('Les objets marqués « à échanger ». Coche « À échanger / à vendre » sur une fiche.'),
      },
    ],
  }),
  reglages: () => ({
    icon: 'settings',
    title: t('Réglages : mode d’emploi'),
    steps: [
      {
        icon: 'key',
        title: t('Clés des services'),
        text: t('Toutes facultatives. Elles restent sur ton appareil et ajoutent des images, des avis et des prix.'),
      },
      {
        icon: 'home',
        title: t('Lire chez moi (Jellyfin)'),
        text: t(
          'Relie l’appli à ton serveur Jellyfin : une fiche lance alors son film ou son album sur ta télé. Sur Android, films et livres s’ouvrent aussi dans une appli du téléphone.',
        ),
      },
      { icon: 'scan', title: t('Scan et photos'), text: t('Le son de chaque code lu, et qui lit tes photos : le téléphone ou Claude.') },
      {
        icon: 'save',
        title: t('Sauvegarde et export'),
        text: t('Ta collection n’est que sur cet appareil : garde une copie ailleurs. Les clés n’y sont pas.'),
      },
      {
        icon: 'upload',
        title: t('Restaurer une sauvegarde'),
        text: t('Elle s’ajoute à ta collection, sans l’effacer. Un objet présent des deux côtés garde sa version la plus récente.'),
      },
    ],
  }),
  sante: () => ({
    icon: 'health',
    title: t('Santé : mode d’emploi'),
    steps: [
      {
        icon: 'save',
        title: t('La dernière sauvegarde'),
        text: t('Si elle est ancienne, touche « Sauvegarder maintenant ». C’est elle qui rend ta collection sur un autre téléphone.'),
      },
      { icon: 'image', title: t('Pochettes gardées'), text: t('Celles déjà sur l’appareil, visibles même sans connexion.') },
    ],
  }),
  'completer-fiches': () => ({
    icon: 'wrench',
    title: t('À remplir : mode d’emploi'),
    steps: [
      {
        icon: 'search',
        title: t('Recherche en ligne'),
        text: t(
          'Images, genres, années, avis, durées, prix. Elle part seule à l’ouverture de l’appli en Wi-Fi, et continue si tu changes d’écran.',
        ),
      },
      { icon: 'chevron-down', title: t('La liste'), text: t('Touche une ligne pour voir les fiches où cette info manque.') },
      { icon: 'barcode', title: t('Livres anciens'), text: t('Le code-barres n’est pas demandé pour un livre d’avant 1970.') },
    ],
  }),
  'codes-barres': () => ({
    icon: 'barcode',
    title: t('Codes-barres : mode d’emploi'),
    steps: [
      {
        icon: 'scan',
        title: t('Un objet après l’autre'),
        text: t('Prends l’objet affiché et vise son code. La fiche se complète, puis la suivante arrive.'),
      },
      {
        icon: 'close',
        title: t('Pas de code'),
        text: t('L’objet n’en a pas : il ne sera plus demandé. « Passer » le garde pour plus tard.'),
      },
    ],
  }),
  pochettes: () => ({
    icon: 'image',
    title: t('Pochettes : mode d’emploi'),
    steps: [
      { icon: 'search', title: t('La recherche'), text: t('Reste sur cet écran : le quitter l’arrête. Ce qui est trouvé est gardé.') },
      { icon: 'camera', title: t('Rien trouvé ?'), text: t('Ouvre la fiche et prends ta propre photo.') },
    ],
  }),
  'ce-soir': () => ({
    icon: 'moon',
    title: t('Ce soir : mode d’emploi'),
    steps: [
      {
        icon: 'dice',
        title: t('Trois idées'),
        text: t('Tirées de ta collection, sans les objets prêtés. « Autre chose » en propose trois autres.'),
      },
      {
        icon: 'tv',
        title: t('À continuer'),
        text: t('Ta série et le film commencé, au bon endroit. La coche passe à l’épisode suivant.'),
      },
      {
        icon: 'sliders',
        title: t('Filtres'),
        text: t('Envie, genre, temps, joueurs ou note, pour resserrer le choix. « Chez moi » : ce qui est sur ton serveur Jellyfin.'),
      },
      { icon: 'history', title: t('Mon historique'), text: t('Ce que tu as lu, vu, écouté ou joué, année par année.') },
    ],
  }),
  historique: () => ({
    icon: 'history',
    title: t('Historique : mode d’emploi'),
    steps: [
      {
        icon: 'check',
        title: t('Le remplir'),
        text: t('Sur une fiche, touche « Lu / Vu / Écouté / Joué ce soir ». « Une fois passée » note une date plus ancienne.'),
      },
    ],
  }),
}

/** Écran avec sa propre aide courte. */
export const hasScreenHelp = (name: unknown): boolean => String(name) in HELP
export const screenHelp = (name: string): ScreenHelp | undefined => HELP[name]?.()
