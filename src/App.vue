<script setup lang="ts">
import { computed, onBeforeUnmount, provide, ref } from 'vue'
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
import { enrichProgress, gapsProgress } from './services/jobLines'
import { clearHomeSearch } from './services/homeSearch'
import { backTarget } from './services/backTo'
import { hasScreenHelp } from './services/screenHelp'
import BackLink from './components/BackLink.vue'
import { isItemScreen, screenKey, stepsBackTo } from './services/screenState'
import { t } from './i18n'

// Cadre général : le bandeau de l'univers en haut, l'écran courant, la barre de navigation en bas.

const route = useRoute()
const router = useRouter()
/** « À remplir » en cours, vu d'un autre écran que les Réglages : une ligne discrète en haut. */
const enrichLine = computed(() => (route.name === 'completer-fiches' ? '' : enrichProgress.value?.text))
/** « Chercher en ligne » de Mes manques en cours, vu d'un autre écran : la même ligne discrète (21/12/2026). */
const gapsLine = computed(() => (route.name === 'manques' ? '' : gapsProgress.value?.text))
/** Fiche ouverte : elle peut venir d'un autre univers que celui en cours (Prêtés, Ce soir, recherche de l'accueil…). */
const openItem = useLiveQuery(
  () => (route.name === 'cd' ? db.cds.get(String(route.params.id)) : undefined),
  undefined as Cd | undefined,
  () => (route.name === 'cd' ? route.params.id : undefined),
)
const media = computed(() => mediaInfo(openItem.value ? mediaOf(openItem.value) : currentMedia()))
/** Écrans sans bandeau d'univers ni barre du bas : l'accueil, le mode Brocante (tous univers) et la collection partagée. */
/** Écrans de la Brocante (barre du bas commune). */
// Partager a quitté la Brocante pour l'onglet « Plus » (revue UX du 13/12/2026).
const HUB = ['brocante', 'envies', 'manques']
/** Envies ou Mes manques ouverts depuis un raccourci de l'accueil : on reste dans la navigation principale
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
// La Collection porte elle-même l'univers et le « ? » sur la ligne de son titre (identité Vitrine, 26/12/2026).
provide('openHelp', () => help.value?.open())
/** Aide propre à l'écran de la Brocante affiché (Brocante, Envies, Mes manques). */
const hubHelp = ref<InstanceType<typeof HubHelpDialog>>()
/** Écrans avec leur propre aide courte : ceux de la Brocante, Statistiques, Prêtés, Réglages… */
const ownHelp = computed(() => HUB.includes(String(route.name)) || hasScreenHelp(route.name))
/** Flèche de retour des écrans secondaires ; `screenKey` : à relire à chaque étape de l'historique. */
const back = computed(() => (screenKey.value ? backTarget(route) : undefined))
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
  'codes-barres',
  'sante',
]
/** Statistiques ouvertes depuis la Collection (filtrées sur l'univers) : c'est l'onglet Collection qui reste allumé. */
const statsFromCollection = computed(() => route.name === 'statistiques' && !!route.query.univers)
/** Une fiche, ou sa correction : elle fait partie de la Collection, d'où qu'on l'ait ouverte. */
const onItem = computed(() => route.name === 'cd' || (route.name === 'ajouter' && !!route.query.cd))
const onCollection = computed(() => route.name === 'collection' || statsFromCollection.value || onItem.value)
const onHomeTab = computed(() => (FROM_HOME.includes(String(route.name)) && !statsFromCollection.value) || hubFromHome.value)
/** Écrans qui couvrent tous les univers : le bandeau dit « Accueil » au lieu de l'univers en cours (revue UX du 19/12/2026). */
const allUniverses = computed(() => (onHomeTab.value && route.name !== 'accueil') || route.name === 'sur-place')
/** Barre du bas principale : partout, accueil compris (revue UX du 13/12/2026), sauf Brocante, collection reçue et transfert. */
const NO_BAR = ['partage', 'transfert', 'bienvenue-appli']
const mainBar = computed(() => !onHub.value && !NO_BAR.includes(String(route.name)))

/** Rangement et les écrans qu'il ouvre : son onglet reste allumé. */
const onShelving = computed(() => /^\/(rangement|classement|sans-code|imprimer\/(plan|etiquettes))/.test(route.path))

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

  <!-- Bandeau : l'univers à gauche (retour à l'accueil pour en changer), le tuto à droite.
       Écran secondaire : la flèche de retour prend la gauche, l'univers se met à droite. -->
  <header
    v-if="!onHome && route.name !== 'collection' && !NO_BAR.includes(String(route.name))"
    class="universe-bar"
    :class="{ 'over-cover': route.name === 'cd', 'has-back': back }"
  >
    <!-- L'univers en cours ; on en change depuis l'onglet Accueil (ce lien y mène aussi). -->
    <BackLink v-if="back" :to="back.to" class="back"
      ><Icon name="arrow-left" /><span class="sr-only">{{ t('Retour :') }}</span> {{ back.label }}</BackLink
    >
    <RouterLink v-if="!back || !allUniverses" to="/" class="universe" @click="clearHomeSearch">
      <span v-if="allUniverses" class="universe-name"><Icon name="home" /> {{ t('Accueil') }}</span>
      <template v-else>
        <span class="universe-name" :style="{ color: route.name === 'cd' ? undefined : `var(--uni-${media.id})` }"
          ><Icon :name="media.icon" /> <span class="universe-text">{{ media.label }}</span></span
        >
        <span class="sr-only">{{ t('changer d’univers') }}</span>
      </template>
    </RouterLink>
    <button
      type="button"
      class="help-btn"
      :aria-label="ownHelp ? t('Aide de cet écran') : t('Comment marche MediaMwa')"
      @click="ownHelp ? hubHelp?.open() : help?.open()"
    >
      <Icon name="help" />
    </button>
  </header>
  <HelpDialog v-if="!onHome" ref="help" :universe="media.id" />
  <!-- Brocante, Envies, Mes manques : pas d'univers (ils les couvrent tous), mais le même bouton « ? » à droite. -->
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
  <HubHelpDialog v-if="ownHelp" ref="hubHelp" :screen="String(route.name)" @guide="help?.open()" />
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
      <span class="icon"><Icon name="home" :filled="onHomeTab" /></span>
      <span>{{ t('Accueil') }}</span>
    </RouterLink>
    <RouterLink to="/collection" class="tab" :class="{ active: onCollection }" @click.capture="toCollection">
      <span class="icon"><Icon name="collection" :filled="onCollection" /></span>
      <span>{{ t('Collection') }}</span>
      <span v-if="toReview" class="count" :title="t('{n} à vérifier', { n: toReview })">{{ toReview }}</span>
    </RouterLink>
    <RouterLink to="/scan" class="tab tab-scan" active-class="active">
      <span class="icon"><Icon name="scan" /></span>
      <span>{{ t('Scanner') }}</span>
      <span v-if="inQueue" class="count" :title="t('{n} dans la file', { n: inQueue })">{{ inQueue }}</span>
    </RouterLink>
    <!-- Rangement réunit le classement (thèmes) et la répartition dans les meubles. -->
    <RouterLink to="/rangement" class="tab" :class="{ active: onShelving }">
      <span class="icon"><Icon name="box" :filled="onShelving" /></span>
      <span>{{ t('Rangement') }}</span>
    </RouterLink>
    <!-- Brocante en 5e onglet, après Rangement (demande du 13/12/2026). -->
    <RouterLink to="/brocante" class="tab">
      <span class="icon"><Icon name="bag" /></span>
      <span>{{ t('Brocante') }}</span>
    </RouterLink>
  </nav>

  <!-- Brocante, Envies, Mes manques, Partager : même barre du bas, avec le retour à l'écran d'avant la Brocante. -->
  <nav v-if="onHub" class="tabbar" :aria-label="t('Navigation Brocante')">
    <RouterLink :to="hubBack" class="tab" @click.capture="leaveHub">
      <span class="icon"><Icon name="arrow-left" /></span>
      <span>{{ t('Retour') }}</span>
    </RouterLink>
    <RouterLink to="/brocante" class="tab" active-class="active">
      <span class="icon"><Icon name="bag" :filled="route.name === 'brocante'" /></span>
      <span>{{ t('Brocante') }}</span>
    </RouterLink>
    <RouterLink to="/envies" class="tab" active-class="active">
      <span class="icon"><Icon name="star" :filled="route.name === 'envies'" /></span>
      <span>{{ t('Envies') }}</span>
      <span v-if="wishCount" class="count">{{ wishCount }}</span>
    </RouterLink>
    <RouterLink to="/a-completer" class="tab" active-class="active">
      <span class="icon"><Icon name="puzzle" :filled="route.name === 'manques'" /></span>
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
/* Fiche : le bandeau se pose sur la couleur de la pochette et défile avec elle. */
.universe-bar.over-cover {
  position: relative;
  background: none;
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
.universe-bar.has-back {
  grid-template-columns: auto 1fr auto;
}
.back {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 8px;
  color: var(--text);
  font-size: 0.95rem;
  font-weight: 700;
  text-decoration: none;
  white-space: nowrap;
}
.has-back .help-btn {
  grid-column: 3;
}
.has-back .universe {
  justify-self: end;
  min-width: 0;
}
/* Téléphone étroit : l'icône de l'univers suffit à côté de la flèche. */
@media (max-width: 380px) {
  .has-back .universe-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
  }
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
/* Univers en cours (icône et nom). */
.universe-name {
  display: inline-flex;
  white-space: nowrap;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  color: var(--text);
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
  background: var(--bg);
  border-top: 1px solid var(--line);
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
  /* Texte agrandi : les noms grandissent tant qu'ils tiennent côte à côte. */
  font-size: min(0.75rem, 3.7vw);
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
  /* Pastille sur le coin de l'icône, pas sur le nom. */
  .tab > span:not(.icon, .count) {
    order: 2;
  }
  .count {
    position: relative;
    order: 1;
    top: -9px;
    left: auto;
    margin-left: -26px;
  }
}
/* iPhone Duo : les onglets, l'un sous l'autre, en bas de la bande du côté (l'heure et la caméra sont en haut). */
:root[data-rail] .tabbar {
  bottom: max(8px, env(safe-area-inset-bottom));
  width: calc(var(--rail-left) + var(--rail-right));
  grid-auto-flow: row;
  grid-auto-rows: 54px;
  padding: 0;
  background: none;
  border: 0;
}
:root[data-rail='right'] .tabbar {
  left: auto;
}
:root[data-rail='left'] .tabbar {
  right: auto;
}
:root[data-rail] .tab {
  flex-direction: column;
  gap: 2px;
  height: auto;
  font-size: 0.65rem;
}
:root[data-rail] .count {
  top: 0;
  left: calc(50% + 8px);
  right: auto;
}
/* Onglet actif : icône pleine. Scanner : toujours sur sa pastille vermillon, c'est le geste principal. */
.tab .icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 30px;
  border-radius: 999px;
  font-size: 1.35rem;
}
.tab.active {
  color: var(--text);
  font-weight: 700;
}
.tab-scan {
  color: var(--text);
}
.tab-scan .icon {
  /* Même hauteur que les autres icônes : la pastille reste dans la barre, sur la même ligne. */
  width: 46px;
  border-radius: 10px;
  background: var(--accent);
  color: #fff;
}
.tab-scan.active .icon {
  box-shadow: 0 0 0 3px var(--accent-soft);
}
.count {
  position: absolute;
  top: 4px;
  left: calc(50% + 12px);
  min-width: 20px;
  padding: 0 5px;
  border-radius: 10px;
  background: var(--primary);
  color: var(--primary-text);
  font-size: 0.7rem;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}
</style>
