import type { IconName } from '../lib/icons'
import { t } from '../i18n'

// L'aide courte des écrans qui ne sont pas propres à un univers (revue UX du 29/12/2026, point 10).
// Avant, leur « ? » ouvrait le tuto du dernier univers utilisé. Brocante, Envies et Mes manques : HubHelpDialog.vue.

export interface ScreenHelp {
  icon: IconName
  title: string
  steps: { icon: IconName; title: string; text: string }[]
}

const HELP: Record<string, () => ScreenHelp> = {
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
  prets: () => ({
    icon: 'lend',
    title: t('Prêtés : mode d’emploi'),
    steps: [
      {
        icon: 'lend',
        title: t('Noter un prêt'),
        text: t('Ouvre la fiche de l’objet et touche « Prêter ». Il apparaît ici, par personne.'),
      },
      {
        icon: 'share',
        title: t('Relancer'),
        text: t('Un message est préparé. Tu choisis le contact et tu l’envoies toi-même.'),
      },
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
        text: t('Tes proches reçoivent un fichier et un lien. Ils voient ta collection et tes envies, sans rien pouvoir changer.'),
      },
      {
        icon: 'home',
        title: t('Mon foyer'),
        text: t('La même collection sur plusieurs téléphones : envoie ton fichier, reçois celui des autres.'),
      },
      {
        icon: 'repeat',
        title: t('Pour les échanges'),
        text: t('Tes envies et tes objets à échanger ou à vendre, en texte ou en PDF.'),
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
        icon: 'save',
        title: t('Sauvegarde et export'),
        text: t('Ta collection n’est que sur cet appareil : garde une copie ailleurs. Les clés n’y sont pas.'),
      },
    ],
  }),
  'completer-fiches': () => ({
    icon: 'wrench',
    title: t('À remplir : mode d’emploi'),
    steps: [
      {
        icon: 'search',
        title: t('Le bouton cherche en ligne'),
        text: t('Images, genres, années, avis, durées, prix. Tu peux changer d’écran pendant la recherche.'),
      },
      { icon: 'chevron-down', title: t('La liste'), text: t('Touche une ligne pour voir les fiches où cette info manque.') },
      {
        icon: 'barcode',
        title: t('Livres anciens'),
        text: t('Le code-barres n’est pas demandé pour un livre d’avant 1970.'),
      },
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
      {
        icon: 'new',
        title: t('Un nouvel objet'),
        text: t('Sa place s’affiche en haut. « Rangé » le note, le reste ne bouge pas.'),
      },
      {
        icon: 'repeat',
        title: t('Tout réorganiser'),
        text: t('Refait toutes les places, après un changement de meuble ou d’ordre. Des objets déjà rangés peuvent être à déplacer.'),
      },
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
          'Avant tout changement, tu vois les nouveaux, ceux qui viennent d’ailleurs et ceux qui n’ont pas été vus. Rien ne bouge avant « Valider ».',
        ),
      },
      {
        icon: 'undo',
        title: t('Pas vu ?'),
        text: t('Un objet pas vu garde sa place, sauf si tu le retires. Un niveau validé peut être annulé pendant un jour.'),
      },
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
  'ce-soir': () => ({
    icon: 'moon',
    title: t('Ce soir : mode d’emploi'),
    steps: [
      {
        icon: 'dice',
        title: t('Trois idées'),
        text: t('Tirées de ta collection. « Autre chose » en propose trois autres.'),
      },
      { icon: 'sliders', title: t('Filtres'), text: t('Envie, genre, temps, joueurs ou note, pour resserrer le choix.') },
      { icon: 'history', title: t('Mon historique'), text: t('Ce que tu as lu, vu, écouté ou joué, année par année.') },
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
      {
        icon: 'image',
        title: t('Pochettes gardées'),
        text: t('Celles déjà sur l’appareil, visibles même sans connexion.'),
      },
    ],
  }),
}

/** Écran avec sa propre aide courte. */
export const hasScreenHelp = (name: unknown): boolean => String(name) in HELP
export const screenHelp = (name: string): ScreenHelp | undefined => HELP[name]?.()
