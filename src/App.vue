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
import UndoToast from './components/UndoToast.vue'
import { enrichJob } from './services/enrichJob'
import { completion } from './services/classification'
import { t } from './i18n'

// Cadre général : le bandeau de l'univers en haut, l'écran courant, la barre de navigation en bas.

const route = useRoute()
/** « Compléter mes fiches » en cours, vu d'un autre écran que les Réglages : une ligne discrète en haut. */
const enrichLine = computed(() => {
  if (!enrichJob.running || route.name === 'reglages') return ''
  const lanes = [
    completion.running ? { done: completion.done, total: completion.total } : enrichJob.info.progress,
    enrichJob.prices.progress,
  ]
  const done = lanes.reduce((n, p) => n + (p?.done ?? 0), 0)
  const total = lanes.reduce((n, p) => n + (p?.total ?? 0), 0)
  return total ? t('Compléter mes fiches : {done} / {total}', { done, total }) : t('Compléter mes fiches : en cours…')
})
const media = computed(() => mediaInfo(currentMedia()))
/** Écrans sans bandeau d'univers ni barre du bas : l'accueil, le mode Brocante (tous univers) et la collection partagée. */
/** Écrans de la Brocante (barre du bas commune). */
// Partager a quitté la Brocante pour l'onglet « Plus » (revue UX du 13/12/2026).
const HUB = ['brocante', 'envies', 'manques']
const onHub = computed(() => HUB.includes(String(route.name)))
const onHome = computed(() => route.name === 'accueil' || route.name === 'partage' || onHub.value)

// Bouton « Retour » de la Brocante : ramène à l'écran d'où on est entré dans la Brocante (Collection, Scanner…),
// pas d'un onglet de la Brocante à l'autre. Un aller-retour vers une fiche ouverte depuis la Brocante ne compte pas.
const isHub = (r: RouteLocationNormalized) => HUB.includes(String(r.name))
const hubBack = ref('/')
let excursion = ''
let leavingByBack = false
const stopHubWatch = useRouter().afterEach((to, from) => {
  if (isHub(from) && !isHub(to)) excursion = leavingByBack ? '' : to.fullPath
  if (isHub(to) && !isHub(from) && from.matched.length && from.fullPath !== excursion) hubBack.value = from.fullPath
  leavingByBack = false
})
onBeforeUnmount(stopHubWatch)
const markBack = () => (leavingByBack = true)
/** Envies en cours (pastille de l'onglet Envies). */
const wishCount = computed(() => activeWishes(settings.wishlist).length)
/** Écran pas encore disponible dans cet univers (il arrive à son étape de la v2). */
const notYet = computed(() => !!route.meta.onlyFor && !route.meta.onlyFor.includes(currentMedia()))
/** Étape de la v2 qui apporte cet écran à l'univers en cours (le rangement arrive à l'étape E). */
const stepForScreen = computed(() => media.value.comingInStep ?? 'E')

const reviewList = useLiveQuery(() => db.cds.where('status').equals('a_verifier').toArray(), [] as Cd[])
const toReview = computed(() => reviewList.value.filter((c) => mediaOf(c) === currentMedia()).length)
const inQueue = useLiveQuery(() => db.scans.count(), 0)
/** Tuto de l'univers (bouton « ? » en haut à droite). */
const help = ref<InstanceType<typeof HelpDialog>>()
/** Écrans ouverts depuis l'accueil (raccourcis, Réglages) : l'onglet Accueil reste allumé quand on y est. */
const FROM_HOME = ['accueil', 'reglages', 'ce-soir', 'historique', 'statistiques', 'partager', 'a-propos']
const onHomeTab = computed(() => FROM_HOME.includes(String(route.name)))
/** Barre du bas principale : partout, accueil compris (revue UX du 13/12/2026), sauf Brocante et collection reçue. */
const mainBar = computed(() => !onHub.value && route.name !== 'partage')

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

  <RouterLink v-if="enrichLine" :to="{ name: 'reglages', query: { ouvrir: 'completer' } }" class="enrich-line"
    ><Icon name="search" /> {{ enrichLine }}</RouterLink
  >

  <!-- Bandeau : l'univers (retour à l'accueil pour en changer), le nom de l'appli au centre, le tuto à droite. -->
  <header v-if="!onHome" class="universe-bar">
    <!-- L'univers en cours ; on en change depuis l'onglet Accueil (ce lien y mène aussi). -->
    <RouterLink to="/" class="universe">
      <span class="universe-name"><Icon :name="media.icon" /> {{ media.label }}</span>
      <span class="sr-only">{{ t('changer d’univers') }}</span>
    </RouterLink>
    <span class="universe-brand">Mediamwa</span>
    <button type="button" class="help-btn" :aria-label="t('Comment marche Mediamwa')" @click="help?.open()">
      <Icon name="help" />
    </button>
  </header>
  <HelpDialog v-if="!onHome" ref="help" />
  <UndoToast />

  <main v-if="notYet" class="page stack">
    <h1><Icon :name="media.icon" /> {{ media.label }}</h1>
    <div class="card stack">
      <p>
        {{
          t('Pas encore disponible pour les {many} (étape {step} de la version 2).', {
            many: media.many,
            step: stepForScreen,
          })
        }}
      </p>
      <RouterLink to="/" class="btn">{{ t('← Choisir un autre univers') }}</RouterLink>
    </div>
  </main>
  <RouterView v-else />

  <nav v-if="mainBar" class="tabbar" :aria-label="t('Navigation principale')">
    <RouterLink to="/" class="tab" :class="{ active: onHomeTab }">
      <span class="icon"><Icon name="home" /></span>
      <span>{{ t('Accueil') }}</span>
    </RouterLink>
    <RouterLink to="/collection" class="tab" exact-active-class="active">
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
    <RouterLink :to="hubBack" class="tab" @click="markBack">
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
      <span>{{ t('À compléter') }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.universe-bar {
  position: sticky;
  top: 0;
  z-index: 9;
  background: var(--bg);
}
/* Trois colonnes : l'univers à gauche, « Mediamwa » bien au centre, le bouton du tuto à droite. */
.universe-bar {
  display: grid;
  /* La colonne de l'univers ne descend jamais sous la largeur de son nom : « Mediamwa » se décale un peu plutôt
     que de couper « Livres & BD » en deux. Sur grand écran, le bandeau s'aligne sur la colonne de la page. */
  grid-template-columns: minmax(max-content, 1fr) auto minmax(44px, 1fr);
  align-items: center;
  gap: 8px;
  padding: 4px max(8px, env(safe-area-inset-right), calc((100% - var(--page-width)) / 2)) 4px
    max(8px, env(safe-area-inset-left), calc((100% - var(--page-width)) / 2));
}
/* Téléphone plié (très étroit) : pas la place pour le nom de l'appli, l'univers passe avant. */
@media (max-width: 340px) {
  .universe-bar {
    grid-template-columns: 1fr auto;
  }
  .universe-brand {
    display: none;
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
.universe-brand {
  color: var(--muted);
  font-weight: 800;
  font-size: 0.85rem;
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
  font-size: 0.7rem;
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
