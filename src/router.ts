import { createRouter, createWebHashHistory } from 'vue-router'
import { settings } from './services/settings'
import type { MediaKind } from './lib/media'
import { restoreScreen, trackScreens } from './services/screenState'
import { recoverFromStaleChunk, reloadIfUpdatePending, setNavigationTarget, takeReloadTarget } from './services/updates'

// Les écrans de l'appli. Le « # » dans l'adresse (ex. …/#/scan) permet à l'appli
// de fonctionner sur un hébergement simple comme GitHub Pages.
//
// meta.onlyFor : les seuls univers où l'écran a un sens (« Mes consoles » : jeux vidéo) ;
// dans un autre univers, App.vue le dit et ramène à l'accueil.

declare module 'vue-router' {
  interface RouteMeta {
    onlyFor?: MediaKind[]
  }
}

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'accueil', component: () => import('./views/HomeView.vue') },
    { path: '/collection', name: 'collection', component: () => import('./views/CollectionView.vue') },
    { path: '/a-verifier', name: 'a-verifier', component: () => import('./views/ReviewView.vue') },
    { path: '/scan', name: 'scan', component: () => import('./views/ScanView.vue') },
    { path: '/ajouter', name: 'ajouter', component: () => import('./views/AddView.vue') },
    { path: '/cd/:id', name: 'cd', component: () => import('./views/CdDetailView.vue'), props: true },
    // Un film ou une saison d'un coffret.
    { path: '/cd/:id/titre/:cle', name: 'titre', component: () => import('./views/TitleView.vue'), props: true },
    // Une saga ou une série : ses titres seuls, en coffret et manquants ; puis un titre manquant.
    { path: '/serie/:cle', name: 'serie', component: () => import('./views/SeriesView.vue'), props: true },
    { path: '/serie/:cle/manque/:titre', name: 'manque', component: () => import('./views/MissingTitleView.vue'), props: true },
    { path: '/classement', name: 'classement', component: () => import('./views/ClassificationView.vue') },
    { path: '/classement/themes', name: 'themes', component: () => import('./views/ThemesView.vue') },
    { path: '/rangement', name: 'rangement', component: () => import('./views/LayoutView.vue') },
    { path: '/rangement/ranger', name: 'ranger', component: () => import('./views/ShelveView.vue') },
    { path: '/rangement/meubles', name: 'meubles', component: () => import('./views/FurnitureView.vue') },
    { path: '/rangement/sur-place', name: 'sur-place', component: () => import('./views/ShelveFreeView.vue') },
    // Ancien écran « Où est ce disque ? » (retiré le 05/12/2026 : la recherche de la Collection le remplace).
    { path: '/ou-est', redirect: '/collection' },
    { path: '/sans-code', name: 'sans-code', component: () => import('./views/NoBarcodeView.vue') },
    // Ancienne liste à cocher des objets sans code-barres : c'est maintenant une option du plan imprimable.
    { path: '/imprimer/sans-code', redirect: { path: '/imprimer/plan', query: { sansCode: '1' } } },
    { path: '/imprimer/plan', name: 'imprimer-plan', component: () => import('./views/PrintPlanView.vue') },
    { path: '/imprimer/etiquettes', name: 'etiquettes', component: () => import('./views/LabelsView.vue') },
    { path: '/reglages', name: 'reglages', component: () => import('./views/SettingsView.vue') },
    { path: '/a-propos', name: 'a-propos', component: () => import('./views/AboutView.vue') },
    { path: '/brocante', name: 'brocante', component: () => import('./views/BrocanteView.vue') },
    { path: '/envies', name: 'envies', component: () => import('./views/WishlistView.vue') },
    // Partager (onglet de la barre Brocante) : ma collection pour les cadeaux, mes listes pour les échanges.
    { path: '/partager', name: 'partager', component: () => import('./views/ShareView.vue') },
    // Collection reçue d'un proche (fichier « Partager ma collection ») : page autonome, sans l'appli ni compte.
    { path: '/partage', name: 'partage', component: () => import('./views/SharedCollectionView.vue') },
    // Passage à l'appli Android native (2.0) : page du site qui envoie la collection, et accueil de l'appli qui la reçoit.
    { path: '/transfert', name: 'transfert', component: () => import('./views/TransferOutView.vue') },
    { path: '/bienvenue-appli', name: 'bienvenue-appli', component: () => import('./views/TransferInView.vue') },
    // Adresse inconnue (page d'une version plus récente, lien ancien…) : écran d'accueil plutôt qu'une page vide.
    { path: '/:inconnue(.*)*', redirect: '/' },
    { path: '/statistiques', name: 'statistiques', component: () => import('./views/StatsView.vue') },
    { path: '/ventes', name: 'ventes', component: () => import('./views/SalesView.vue') },
    { path: '/importer', name: 'importer', component: () => import('./views/ImportListView.vue') },
    { path: '/jellyfin', name: 'jellyfin', component: () => import('./views/JellyfinView.vue') },
    { path: '/imprimer/listes', name: 'imprimer-listes', component: () => import('./views/PrintListsView.vue') },
    { path: '/a-coter', name: 'a-coter', component: () => import('./views/RateView.vue') },
    { path: '/pochettes', name: 'pochettes', component: () => import('./views/CoversView.vue') },
    { path: '/ce-soir', name: 'ce-soir', component: () => import('./views/TonightView.vue') },
    { path: '/sante', name: 'sante', component: () => import('./views/HealthView.vue') },
    { path: '/prets', name: 'prets', component: () => import('./views/LoansView.vue') },
    { path: '/completer-fiches', name: 'completer-fiches', component: () => import('./views/EnrichView.vue') },
    { path: '/codes-barres', name: 'codes-barres', component: () => import('./views/CodesView.vue') },
    { path: '/historique', name: 'historique', component: () => import('./views/HistoryView.vue') },
    { path: '/a-completer', name: 'manques', component: () => import('./views/GapsView.vue') },
    { path: '/manques', redirect: '/a-completer' },
    { path: '/photo', name: 'photo', component: () => import('./views/PhotoView.vue') },
    { path: '/jeux/photo', redirect: '/photo' },
    { path: '/consoles', name: 'consoles', component: () => import('./views/ConsolesView.vue'), meta: { onlyFor: ['jeu'] } },
  ],
  // Haut de l'écran, sauf arrivée sur une section précise des Réglages (?ouvrir=cles) : sous le bandeau collant.
  // Bouton Retour : l'écran est rendu là où on l'avait laissé (services/screenState.ts).
  scrollBehavior: (to, _from, saved) => {
    if (saved) return void restoreScreen(saved.top)
    return typeof to.query.ouvrir === 'string' ? { el: `[data-section="${to.query.ouvrir}"]`, top: 64 } : { top: 0 }
  },
})

trackScreens(router)

// Fenêtre ouverte (aide « ? ») pendant un changement d'écran, par exemple avec le bouton Retour d'Android :
// on ferme la fenêtre et on reste sur l'écran, comme dans une appli native. Les boutons de la fenêtre qui
// mènent ailleurs la ferment d'abord, ils ne sont donc pas bloqués.
router.beforeEach(() => {
  const open = typeof document === 'undefined' ? null : document.querySelector<HTMLDialogElement>('dialog[open]')
  if (!open) return
  open.close()
  return false
})

// Au démarrage, l'appli s'ouvre sur l'Accueil (demande du 21/12/2026 ; avant : la Collection du dernier univers).
// Les réglages sont déjà chargés (main.ts).
let firstNavigation = true
router.beforeEach((to) => {
  // Anciens modes du Scanner, devenus des écrans : « Ranger ma pile » (Rangement) et « À vérifier » (Collection).
  if (to.name === 'scan' && to.query.mode === 'ranger') return '/rangement/ranger'
  if (to.name === 'scan' && to.query.mode === 'verifier') return '/a-verifier'
  const first = firstNavigation
  firstNavigation = false
  // Rechargement pour une mise à jour : on rouvre l'écran qui était demandé (accueil compris), pas l'écran de départ.
  const reloaded = first ? takeReloadTarget() : undefined
  if (reloaded && reloaded !== to.fullPath) return reloaded
  // Premier passage dans l'univers Jeux vidéo : on choisit d'abord ses consoles.
  // Écrans qui couvrent tous les univers, ou qui n'ont pas besoin des consoles : pas de détour par « Mes consoles ».
  const free = [
    'accueil',
    'cd',
    'titre',
    'serie',
    'manque',
    'sante',
    'prets',
    'completer-fiches',
    'codes-barres',
    'pochettes',
    'a-coter',
    'ventes',
    'importer',
    'jellyfin',
    'statistiques',
    'consoles',
    'reglages',
    'brocante',
    'envies',
    'manques',
    'a-propos',
    'ce-soir',
    'sur-place',
    'historique',
    'partage',
    'partager',
    'transfert',
    'bienvenue-appli',
  ]
  if (settings.lastMedia === 'jeu' && !settings.platformsSetupDone && !free.includes(String(to.name))) {
    return { name: 'consoles', query: { suite: to.fullPath } }
  }
})

// Nouvelle version arrivée pendant que l'écran était ouvert : chargée maintenant, en ouvrant l'écran demandé
// (rien n'est en cours de saisie puisqu'on quitte l'écran).
router.beforeEach((to) => {
  setNavigationTarget(to.fullPath)
  if (reloadIfUpdatePending(to.fullPath)) return false
})
router.afterEach(() => setNavigationTarget(undefined))

// Écran introuvable parce qu'une nouvelle version vient d'être mise en ligne : on recharge sur cet écran
// (sinon l'appli paraît figée jusqu'à ce qu'on la ferme).
router.onError((err, to) => {
  recoverFromStaleChunk(err, to.fullPath)
})
