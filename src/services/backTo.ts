import type { RouteLocationNormalizedLoaded } from 'vue-router'
import { t } from '../i18n'
import { currentMedia, settings } from './settings'
import { previousPath, stepsBackTo } from './screenState'

// La flèche de retour du bandeau (revue UX du 29/12/2026, point 13) : un seul endroit, le même geste partout.
// Avant, chaque écran secondaire avait son lien « ← Retour… » sous le bandeau, qui prenait une ligne de plus.

export interface BackTarget {
  to: string
  label: string
}

/** Écrans d'où l'on vient d'habitude, le plus courant d'abord. */
function parentsOf(route: RouteLocationNormalizedLoaded): BackTarget[] {
  const shelving = { to: '/rangement', label: t('Rangement') }
  const settingsScreen = { to: '/reglages', label: t('Réglages') }
  const collection = { to: '/collection', label: t('Collection') }
  const scan = { to: '/scan', label: t('Scanner') }
  const toFill = { to: '/completer-fiches', label: t('À remplir') }
  const stats = { to: '/statistiques', label: t('Statistiques') }
  const home = { to: '/', label: t('Accueil') }
  const before = previousPath()
  /** Écran ouvert d'un peu partout : retour à celui d'où l'on vient. */
  const cameFrom = (otherwise: BackTarget): BackTarget[] => (before ? [{ to: before, label: t('écran précédent') }] : [otherwise])
  switch (route.name) {
    case 'ranger':
    case 'etiquettes':
    case 'classement':
      return [shelving]
    case 'sans-code':
      return [shelving, { to: '/rangement/ranger', label: t('Ranger') }]
    case 'meubles':
      return [shelving, { to: '/rangement/sur-place', label: t('Scanner une étagère') }]
    case 'imprimer-plan':
      return route.query.sansCode === '1' ? [{ to: '/sans-code', label: t('Sans code-barres') }] : [shelving]
    case 'sur-place':
      return route.query.niveau
        ? [{ to: '/rangement/sur-place', label: t('Scanner une étagère') }]
        : [shelving, scan, { to: '/rangement/meubles', label: t('Mes meubles') }]
    case 'themes':
      return [{ to: '/classement', label: t('Ordre') }]
    case 'consoles':
      // Premier passage : il faut d'abord choisir ses consoles.
      return settings.platformsSetupDone && currentMedia() === 'jeu' ? [shelving, { to: '/classement/themes', label: t('Thèmes') }] : []
    case 'a-verifier':
      return [collection]
    case 'photo':
      return [scan]
    case 'importer':
      return [scan, settingsScreen, collection, home, { to: '/partager', label: t('Partager') }]
    case 'jellyfin':
      return [{ to: '/importer', label: t('Importer') }, settingsScreen, { ...settingsScreen, to: '/reglages?ouvrir=jellyfin' }]
    case 'pochettes':
      return [toFill, settingsScreen]
    case 'a-coter':
      return [{ ...stats, to: `/statistiques?univers=${currentMedia()}` }, stats, toFill]
    case 'codes-barres':
      return [toFill]
    case 'ventes':
      return [stats]
    case 'statistiques':
      return route.query.univers ? [collection] : cameFrom(home)
    case 'a-propos':
    case 'sante':
      return [settingsScreen]
    case 'imprimer-listes':
      return [{ to: '/partager', label: t('Partager') }]
    case 'cd':
      return cameFrom(collection)
    case 'serie':
      return cameFrom(collection)
    case 'manque':
      // L'adresse telle qu'on l'a quittée (« ?fiche= » compris) : réécrite, elle ne serait pas reconnue et la flèche
      // ouvrirait une page de plus au lieu de reculer.
      return [{ to: before?.startsWith('/serie/') ? before : `/serie/${encodeURIComponent(String(route.params.cle))}`, label: t('Série') }]
    case 'titre':
      // Ouvert depuis la page de la saga : on y revient ; sinon, au coffret.
      return before?.startsWith('/serie/')
        ? [{ to: before, label: t('écran précédent') }]
        : [{ to: `/cd/${String(route.params.id)}`, label: t('Fiche') }]
    case 'ajouter':
      return cameFrom(scan)
    case 'reglages':
    case 'ce-soir':
    case 'prets':
    case 'historique':
    case 'partager':
    case 'completer-fiches':
      return cameFrom(home)
    default:
      return []
  }
}

/** Où mène la flèche de cet écran : celui d'où l'on vient s'il est dans la liste, sinon le premier. */
export function backTarget(route: RouteLocationNormalizedLoaded): BackTarget | undefined {
  const parents = parentsOf(route)
  return parents.find((p) => stepsBackTo(p.to)) ?? parents[0]
}
