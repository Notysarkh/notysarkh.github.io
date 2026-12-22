<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { RouterLink, RouterView, useRoute, useRouter, type RouteLocationNormalized } from 'vue-router'
import { db } from './db/database'
import type { Cd } from './db/types'
import { useLiveQuery } from './composables/useLiveQuery'
import { mediaInfo, mediaOf } from './lib/media'
import { currentMedia, settings } from './services/settings'
import { activeWishes } from './services/wishlist'
import Icon from './components/Icon.vue'
import HelpDialog from './components/HelpDialog.vue'
import HubHelpDialog from './components/HubHelpDialog.vue'
import UndoToast from './components/UndoToast.vue'
import SaveErrorToast from './components/SaveErrorToast.vue'
import ShareRetry from './components/ShareRetry.vue'
import DemoLayer from './components/DemoLayer.vue'
import { enrichJob } from './services/enrichJob'
import { gapsJob } from './services/gapsOnline'
import { clearHomeSearch } from './services/homeSearch'
import { completion } from './services/classification'
import { isItemScreen, screenKey, stepsBackTo } from './services/screenState'
import { t } from './i18n'

// Cadre général : le bandeau de l'univers en haut, l'écran courant, la barre de navigation en bas.

const route = useRoute()
const router = useRouter()
/** « Compléter mes fiches » en cours, vu d'un autre écran que les Réglages : une ligne discrète en haut. */
const enrichLine = computed(() => {
  if (!enrichJob.running || route.name === 'completer-fiches') return ''
  const lanes = [
    completion.running ? { done: completion.done, total: completion.total } : enrichJob.info.progress,
    enrichJob.prices.progress,
  ]
  const done = lanes.reduce((n, p) => n + (p?.done ?? 0), 0)
  const total = lanes.reduce((n, p) => n + (p?.total ?? 0), 0)
  return total ? t('Infos manquantes : {done} / {total}', { done, total }) : t('Infos manquantes : en cours…')
})
/** « Chercher en ligne » de Mes manques en cours, vu d'un autre écran : la même ligne discrète (21/12/2026). */
const gapsLine = computed(() => {
  if (!gapsJob.running || route.name === 'manques') return ''
  const lanes = [gapsJob.wikidata, gapsJob.music]
  const done = lanes.reduce((n, p) => n + (p?.done ?? 0), 0)
  const total = lanes.reduce((n, p) => n + (p?.total ?? 0), 0)
  return total ? t('Mes manques : {done} / {total}', { done, total }) : t('Mes manques : en cours…')
})
const media = computed(() => mediaInfo(currentMedia()))
/** Écrans sans bandeau d'univers ni barre du bas : l'accueil, le mode Brocante (tous univers) et la collection partagée. */
/** Écrans de la Brocante (barre du bas commune). */
// Partager a quitté la Brocante pour l'onglet « Plus » (revue UX du 13/12/2026).
const HUB = ['brocante', 'envies', 'manques']
/** Envies ou À compléter ouverts depuis un raccourci de l'accueil : on reste dans la navigation principale
 *  (revue UX du 19/12/2026), au lieu de basculer sur la barre de la Brocante. */
const hubFromHome = ref(false)
const onHub = computed(() => HUB.includes(String(route.name)) && !hubFromHome.value)
const onHome = computed(() => route.name === 'accueil' || route.name === 'partage' || HUB.includes(String(route.name)))

// Bouton « Retour » de la Brocante : ramène à l'écran d'où on est entré dans la Brocante (Collection, Scanner…),
// pas d'un onglet de la Brocante à l'autre. Un aller-retour vers une fiche ouverte depuis la Brocante ne compte pas.
const isHub = (r: RouteLocationNormalized) => HUB.includes(String(r.name))
const hubBack = ref('/')
let excursion = ''
let leavingByBack = false
const stopHubWatch = router.afterEach((to, from) => {
  if (to.name === 'brocante' || !isHub(to)) hubFromHome.value = false
  else if (!isHub(from)) hubFromHome.value = from.name === 'accueil'
  if (isHub(from) && !isHub(to)) excursion = leavingByBack ? '' : to.fullPath
  if (isHub(to) && !isHub(from) && from.matched.length && from.fullPath !== excursion) hubBack.value = from.fullPath
  leavingByBack = false
})
onBeforeUnmount(stopHubWatch)
function leaveHub(e: MouseEvent) {
  leavingByBack = true
  backInstead(e, hubBack.value, () => true)
}
/** Onglet Collection depuis une fiche ouverte dans la Collection : retour à la liste telle qu'on l'avait laissée. */
function toCollection(e: MouseEvent) {
  if (isItemScreen(route.path)) backInstead(e, '/collection', isItemScreen)
}
/** Remonte l'historique jusqu'à l'écran `path` s'il est derrière nous ; sinon, le lien s'ouvre normalement. */
function backInstead(e: MouseEvent, path: string, skip: (path: string) => boolean) {
  const steps = stepsBackTo(path, skip)
  if (!steps) return
  e.preventDefault()
  router.go(steps)
}
/** Envies en cours (pastille de l'onglet Envies). */
const wishCount = computed(() => activeWishes(settings.wishlist).length)
/** Écran qui ne concerne pas l'univers en cours (ex. Consoles hors Jeux vidéo). */
const notYet = computed(() => !!route.meta.onlyFor && !route.meta.onlyFor.includes(currentMedia()))

const reviewList = useLiveQuery(() => db.cds.where('status').equals('a_verifier').toArray(), [] as Cd[])
const toReview = computed(() => reviewList.value.filter((c) => mediaOf(c) === currentMedia()).length)
const inQueue = useLiveQuery(() => db.scans.count(), 0)
/** Tuto de l'univers (bouton « ? » en haut à droite). */
const help = ref<InstanceType<typeof HelpDialog>>()
/** Aide propre à l'écran de la Brocante affiché (Brocante, Envies, À compléter). */
const hubHelp = ref<InstanceType<typeof HubHelpDialog>>()
const hubScreen = computed(() => String(route.name) as 'brocante' | 'envies' | 'manques')
/** Écrans ouverts depuis l'accueil (raccourcis, Réglages) : l'onglet Accueil reste allumé quand on y est. */
const FROM_HOME = [
  'accueil',
  'reglages',
  'ce-soir',
  'prets',
  'historique',
  'statistiques',
  'partager',
  'a-propos',
  'completer-fiches',
  'sante',
]
/** Statistiques ouvertes depuis la Collection (filtrées sur l'univers) : c'est l'onglet Collection qui reste allumé. */
const statsFromCollection = computed(() => route.name === 'statistiques' && !!route.query.univers)
const onHomeTab = computed(() => (FROM_HOME.includes(String(route.name)) && !statsFromCollection.value) || hubFromHome.value)
/** Écrans qui couvrent tous les univers : le bandeau dit « Accueil » au lieu de l'univers en cours (revue UX du 19/12/2026). */
const allUniverses = computed(() => onHomeTab.value && route.name !== 'accueil')
/** Barre du bas principale : partout, accueil compris (revue UX du 13/12/2026), sauf Brocante, collection reçue et transfert. */
const NO_BAR = ['partage', 'transfert', 'bienvenue-appli']
const mainBar = computed(() => !onHub.value && !NO_BAR.includes(String(route.name)))

// Bandeau « hors connexion »
const online = ref(navigator.onLine)
const updateOnline = () => (online.value = navigator.onLine)
window.addEventListener('online', updateOnline)
window.addEventListener('offline', updateOnline)
onBeforeUnmount(() => {
  window.removeEventListener('online', updateOnline)
  window.removeEventListener('offline', updateOnline)
})
</script>

<template>
  <div v-if="!online" class="offline">
    {{ t('Hors connexion : les identifications reprendront avec le réseau.') }}
  </div>

  <RouterLink v-if="enrichLine" to="/completer-fiches" class="enrich-line"><Icon name="search" /> {{ enrichLine }}</RouterLink>
  <RouterLink v-if="gapsLine" to="/a-completer" class="enrich-line"><Icon name="globe" /> {{ gapsLine }}</RouterLink>

  <!-- Bandeau : l'univers à gauche (retour à l'accueil pour en changer), le tuto à droite. -->
  <header v-if="!onHome && !NO_BAR.includes(String(route.name))" class="universe-bar">
    <!-- L'univers en cours ; on en change depuis l'onglet Accueil (ce lien y mène aussi). -->
    <RouterLink to="/" class="universe" @click="clearHomeSearch">
      <span v-if="allUniverses" class="universe-name"><Icon name="home" /> {{ t('Accueil') }}</span>
      <template v-else>
        <span class="universe-name" :style="{ color: `var(--uni-${media.id})` }"><Icon :name="media.icon" /> {{ media.label }}</span>
        <span class="sr-only">{{ t('changer d’univers') }}</span>
      </template>
    </RouterLink>
    <button type="button" class="help-btn" :aria-label="t('Comment marche Mediamwa')" @click="help?.open()">
      <Icon name="help" />
    </button>
  </header>
  <HelpDialog v-if="!onHome" ref="help" />
  <!-- Brocante, Envies, À compléter : pas d'univers (ils les couvrent tous), mais le même bouton « ? » à droite. -->
  <header v-if="HUB.includes(String(route.name))" class="universe-bar">
    <RouterLink v-if="hubFromHome" to="/" class="universe" @click="clearHomeSearch"
      ><span class="universe-name"><Icon name="home" /> {{ t('Accueil') }}</span></RouterLink
    >
    <span v-else class="universe"
      ><span class="universe-name"><Icon name="bag" /> {{ t('Brocante') }}</span></span
    >
    <button type="button" class="help-btn" :aria-label="t('Aide de cet écran')" @click="hubHelp?.open()">
      <Icon name="help" />
    </button>
  </header>
  <HubHelpDialog v-if="HUB.includes(String(route.name))" ref="hubHelp" :screen="hubScreen" />
  <UndoToast />
  <SaveErrorToast />
  <ShareRetry />
  <DemoLayer />

  <main v-if="notYet" class="page stack">
    <h1><Icon :name="media.icon" /> {{ media.label }}</h1>
    <div class="card stack">
      <p>
        {{ t('Cet écran ne sert pas pour les {many}.', { many: media.many }) }}
      </p>
      <RouterLink to="/" class="btn">{{ t('← Choisir un autre univers') }}</RouterLink>
    </div>
  </main>
  <!-- Un écran neuf à chaque étape de l'historique ; le bouton Retour rend sa mémoire (services/screenState.ts). -->
  <RouterView v-else v-slot="{ Component }"><component :is="Component" v-if="Component" :key="screenKey" /></RouterView>

  <nav v-if="mainBar" class="tabbar" :aria-label="t('Navigation principale')">
    <RouterLink to="/" class="tab" :class="{ active: onHomeTab }" @click="clearHomeSearch">
      <span class="icon"><Icon name="home" /></span>
      <span>{{ t('Accueil') }}</span>
    </RouterLink>
    <RouterLink
      to="/collection"
      class="tab"
      exact-active-class="active"
      :class="{ active: statsFromCollection }"
      @click.capture="toCollection"
    >
      <span class="icon"><Icon name="collection" /></span>
      <span>{{ t('Collection') }}</span>
      <span v-if="toReview" class="count" :title="t('{n} à vérifier', { n: toReview })">{{ toReview }}</span>
    </RouterLink>
    <RouterLink to="/scan" class="tab tab-scan" active-class="active">
      <span class="icon"><Icon name="scan" /></span>
      <span>{{ t('Scanner') }}</span>
      <span v-if="inQueue" class="count" :title="t('{n} dans la file', { n: inQueue })">{{ inQueue }}</span>
    </RouterLink>
    <!-- Rangement réunit le classement (thèmes) et la répartition dans les meubles. -->
    <RouterLink to="/rangement" class="tab" active-class="active" :class="{ active: route.path.startsWith('/classement') }">
      <span class="icon"><Icon name="box" /></span>
      <span>{{ t('Rangement') }}</span>
    </RouterLink>
    <!-- Brocante en 5e onglet, après Rangement (demande du 13/12/2026). -->
    <RouterLink to="/brocante" class="tab">
      <span class="icon"><Icon name="bag" /></span>
      <span>{{ t('Brocante') }}</span>
    </RouterLink>
  </nav>

  <!-- Brocante, Envies, À compléter, Partager : même barre du bas, avec le retour à l'écran d'avant la Brocante. -->
  <nav v-if="onHub" class="tabbar" :aria-label="t('Navigation Brocante')">
    <RouterLink :to="hubBack" class="tab" @click.capture="leaveHub">
      <span class="icon"><Icon name="arrow-left" /></span>
      <span>{{ t('Retour') }}</span>
    </RouterLink>
    <RouterLink to="/brocante" class="tab" active-class="active">
      <span class="icon"><Icon name="bag" /></span>
      <span>{{ t('Brocante') }}</span>
    </RouterLink>
    <RouterLink to="/envies" class="tab" active-class="active">
      <span class="icon"><Icon name="star" /></span>
      <span>{{ t('Envies') }}</span>
      <span v-if="wishCount" class="count">{{ wishCount }}</span>
    </RouterLink>
    <RouterLink to="/a-completer" class="tab" active-class="active">
      <span class="icon"><Icon name="puzzle" /></span>
      <span>{{ t('Mes manques') }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.universe-bar {
  position: sticky;
  top: var(--inset-top);
  z-index: 9;
  background: var(--bg);
}
/* Deux colonnes : l'univers à gauche, le bouton du tuto à droite (le nom de l'appli au centre ne servait à rien,
   revue UX du 13/12/2026). Sur grand écran, le bandeau s'aligne sur la colonne de la page. */
.universe-bar {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 8px;
  padding: 4px max(8px, env(safe-area-inset-right), calc((100% - var(--page-width)) / 2)) 4px
    max(8px, env(safe-area-inset-left), calc((100% - var(--page-width)) / 2));
}
.universe {
  justify-self: start;
  display: flex;
  align-items: center;
  min-height: 44px;
  padding-left: 8px;
  color: var(--text);
  text-decoration: none;
  font-size: 0.95rem;
}
.help-btn {
  justify-self: end;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: 1.35rem;
  cursor: pointer;
}
@media (hover: hover) {
  .tab:hover {
    color: var(--text);
  }
}
.help-btn:hover,
.help-btn:focus-visible {
  background: var(--surface-2);
  color: var(--text);
}
/* Univers en cours (icône et nom) : en doré. */
.universe-name {
  display: inline-flex;
  white-space: nowrap;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  color: var(--accent-text);
}
.chevron {
  width: 1em;
  height: 1em;
  color: var(--muted);
}
@media print {
  .universe-bar {
    display: none;
  }
}
.enrich-line {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: var(--info-bg, var(--surface-2));
  color: var(--text);
  padding: 6px 16px;
  font-size: 0.8125rem;
  text-decoration: none;
}
.offline {
  background: var(--warn-bg);
  color: var(--warn);
  padding: 8px 16px;
  font-size: 0.875rem;
  text-align: center;
}
.tabbar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  /* Autant de colonnes égales que d'onglets : la barre est toujours centrée. */
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  background: var(--surface);
  box-shadow: 0 -2px 12px rgba(0, 0, 0, 0.06);
  padding-bottom: env(safe-area-inset-bottom);
  /* Sur grand écran, les onglets restent groupés sous la colonne de la page au lieu de s'étaler d'un bord à l'autre. */
  padding-left: max(env(safe-area-inset-left), calc((100% - 960px) / 2));
  padding-right: max(env(safe-area-inset-right), calc((100% - 960px) / 2));
  z-index: 10;
}
.tab {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: var(--nav-height);
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--muted);
  text-decoration: none;
  white-space: nowrap;
}
/* Téléphone plié : cinq onglets dans 280 pixels, le nom de l'onglet un peu plus petit pour tenir sur une ligne. */
@media (max-width: 340px) {
  .tab {
    font-size: 0.62rem;
    letter-spacing: -0.01em;
  }
  .tab .icon {
    width: 44px;
  }
}
/* Téléphone tenu en largeur : peu de hauteur, la barre du bas se fait plus basse (icône à côté du nom). */
@media (orientation: landscape) and (max-height: 500px) {
  .tab {
    flex-direction: row;
    gap: 6px;
  }
  .tab .icon {
    width: 40px;
  }
  /* Le bandeau du haut défile avec la page au lieu de rester collé en haut. */
  .universe-bar {
    position: static;
  }
  .count {
    top: 2px;
    left: auto;
    right: calc(50% - 4px);
  }
}
/* L'icône est posée sur une pastille, dorée quand l'onglet est actif. */
.tab .icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 30px;
  border-radius: 999px;
  font-size: 1.15rem;
  transition: background-color 0.2s;
}
.tab.active {
  color: var(--text);
  font-weight: 700;
}
.tab.active .icon {
  background: var(--accent-soft);
}
:root[data-theme='dark'] .tab.active .icon {
  background: var(--accent);
  color: var(--on-accent);
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme='light']) .tab.active .icon {
    background: var(--accent);
    color: var(--on-accent);
  }
}
.count {
  position: absolute;
  top: 4px;
  left: calc(50% + 12px);
  min-width: 20px;
  padding: 0 5px;
  border-radius: 10px;
  /* Même rouge foncé en clair et en sombre : le chiffre blanc reste lisible. */
  background: #b3261e;
  color: #fff;
  font-size: 0.7rem;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}
</style>
