<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useAllItems } from '../services/allItems'
import { useUniverseOrder } from '../services/universeOrder'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaInfo, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { searchAll } from '../services/globalSearch'
import { clearHomeSearch, homeQuery } from '../services/homeSearch'
import { shortLocation } from '../services/layout'
import CoverImage from '../components/CoverImage.vue'
import { saveSetting, settings } from '../services/settings'
import { activeWishes } from '../services/wishlist'
import { householdStatus, syncAge } from '../services/household'
import Icon from '../components/Icon.vue'
import AppLogo from '../components/AppLogo.vue'
import InstallHint from '../components/InstallHint.vue'
import LoanReminder from '../components/LoanReminder.vue'
import { isAppleMobile, isInstalled } from '../services/install'
import { importBackup } from '../services/backup'
import type { IconName } from '../lib/icons'
import { isOne, plural, shown, t } from '../i18n'

// Accueil de Mediamwa, premier onglet de la barre du bas (revue UX du 13/12/2026, option B) :
// on y choisit l'univers, et on y trouve tout ce qui n'a pas son onglet (Ce soir, Envies, Historique,
// À compléter, Partager, Statistiques). Les Réglages sont en haut à droite.

const router = useRouter()
/** Nombre d'objets, -1 tant que la base n'est pas lue (pour ne pas montrer la bienvenue à tort). */
const itemCount = useLiveQuery(() => db.cds.count(), -1)
/** Premier lancement : carte de bienvenue, tant que la collection est vide et qu'elle n'a pas été fermée. */
const showWelcome = computed(() => !settings.welcomeDone && itemCount.value === 0)
function closeWelcome() {
  void saveSetting('welcomeDone', 1)
}

// iPhone / iPad (audit iOS du 18/12/2026) : l'appli installée ne voit pas ce qui a été scanné dans Safari.
// L'invitation à installer passe en haut de l'accueil (sur iPhone, les données de Safari risquent d'être effacées),
// et l'appli installée, encore vide, propose d'importer le fichier exporté depuis Safari.
const apple = isAppleMobile()
const offerRestore = apple && isInstalled()
const restoreError = ref('')
async function restore(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  restoreError.value = ''
  try {
    await importBackup(file, true, true)
  } catch (e) {
    restoreError.value = e instanceof Error ? t(e.message) : t('Import impossible.')
  }
}
const all = useAllItems()
/** Les tuiles, de l'univers le plus rempli au moins rempli. */
const universes = useUniverseOrder()

/** Nombre d'envies en cours (bouton « Mes envies »). */
const wishCount = computed(() => activeWishes(settings.wishlist).length)

/** Nombre d'objets par univers (la progression du rangement n'est plus affichée sur l'accueil). */
const stats = computed(() => {
  const s = new Map<MediaKind, { total: number }>()
  for (const m of MEDIA) s.set(m.id, { total: 0 })
  for (const item of all.value) s.get(mediaOf(item))!.total++
  return s
})

/** Nom lu par les lecteurs d'écran : la tuile n'affiche que le nombre, on redonne l'unité (« Films, 6 films »). */
function tileName(m: MediaInfo): string {
  const n = stats.value.get(m.id)!.total
  return n ? `${m.label}, ${n} ${isOne(n) ? m.one : m.many}` : m.label
}

/** Petit texte à droite de « Partager » : où en est la synchro du foyer (rien si le foyer n'a jamais servi). */
const home = computed(() => householdStatus(all.value, settings))
const shareNote = computed(() => {
  if (!home.value.lastSync) return ''
  if (home.value.pending) return plural(home.value.pending, '{n} changement à envoyer', '{n} changements à envoyer')
  return t('synchro {when}', { when: syncAge(home.value.lastSync) })
})

interface Shortcut {
  to: string
  icon: IconName
  label: string
  /** Pastille à droite (envies en cours, objets prêtés). */
  count?: number
}
/** Objets prêtés en ce moment. */
const lentCount = computed(() => all.value.filter((cd) => cd.loan).length)
const shortcuts = computed<Shortcut[]>(() => [
  { to: '/ce-soir', icon: 'moon', label: t('Ce soir ?') },
  { to: '/historique', icon: 'history', label: t('Historique') },
  { to: '/a-completer', icon: 'puzzle', label: t('Mes manques') },
  { to: '/envies', icon: 'star', label: t('Envies'), count: wishCount.value },
  { to: '/partager', icon: 'share', label: t('Partager') },
  { to: '/prets', icon: 'lend', label: t('Prêtés'), count: lentCount.value },
  { to: '/statistiques', icon: 'chart', label: t('Statistiques') },
  { to: '/completer-fiches', icon: 'wrench', label: t('Infos manquantes') },
])

// --- « Chercher dans tout » (2.0, lot C, option A) : tous les univers d'un coup, résultats à la place des tuiles. ---
const route = useRoute()
const searchBox = ref<HTMLInputElement>()
const groups = computed(() => searchAll(all.value, homeQuery.value))
const searching = computed(() => homeQuery.value.trim().length > 0)
/** Raccourci « Chercher » de l'icône de l'appli (#/?chercher=1) : le champ prend la main. */
function focusIfAsked() {
  if (route.query.chercher) void nextTick(() => searchBox.value?.focus())
}
onMounted(focusIfAsked)
/** Bouton ✕ du champ : retour aux tuiles, le champ garde la main pour une autre recherche. */
function clearSearch() {
  clearHomeSearch()
  searchBox.value?.focus()
}
/** Sous-titre d'un résultat : console ou artiste, puis place. */
function resultLine(cd: Cd): string {
  const who = cd.media === 'jeu' ? platformLabel(cd.platform) : shown(cd.artist)
  const where = cd.shelvedAt ? shortLocation(cd) : cd.loan ? t('prêté à {name}', { name: cd.loan.to }) : ''
  return [who, cd.year, where].filter(Boolean).join(' · ')
}
/** « Voir les N » : la liste complète de l'univers, avec la même recherche. */
async function seeAll(media: MediaKind) {
  await saveSetting('lastMedia', media)
  await router.push({ path: '/collection', query: { q: homeQuery.value } })
}

async function open(media: MediaKind) {
  await saveSetting('lastMedia', media)
  await router.push('/collection')
}
</script>

<template>
  <main class="page stack home">
    <header class="row top">
      <div class="grow">
        <h1 class="brand"><AppLogo class="logo" />Mediamwa</h1>
      </div>
      <RouterLink to="/reglages" class="gear" :aria-label="t('Réglages')"><Icon name="settings" /></RouterLink>
    </header>

    <div class="home-search-row">
      <input
        ref="searchBox"
        v-model="homeQuery"
        class="home-search"
        type="search"
        enterkeyhint="search"
        :placeholder="t('Chercher dans tout')"
        :aria-label="t('Chercher dans tout')"
      />
      <button v-if="searching" type="button" class="clear-search" :aria-label="t('Effacer la recherche')" @click="clearSearch">
        <Icon name="close" />
      </button>
    </div>
    <section v-if="searching" class="results" :aria-label="t('Résultats')">
      <p v-if="!groups.length" class="muted">{{ t('Rien trouvé.') }}</p>
      <div v-for="g in groups" :key="g.media" class="group">
        <h2 class="group-title result-title" :style="{ '--uni': `var(--uni-${g.media})` }">
          <Icon :name="mediaInfo(g.media).icon" /> {{ mediaInfo(g.media).label }} · {{ g.total }}
        </h2>
        <ul class="cd-list">
          <li v-for="cd in g.items" :key="cd.id">
            <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="cd-row">
              <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" />
              <div class="grow min0">
                <div class="title">{{ cd.title }}</div>
                <div class="artist">{{ resultLine(cd) }}</div>
              </div>
            </RouterLink>
          </li>
        </ul>
        <button v-if="g.total > g.items.length" type="button" class="btn btn-small see-all" @click="seeAll(g.media)">
          {{ t('Voir les {n}', { n: g.total }) }}
        </button>
      </div>
    </section>
    <section v-if="showWelcome && !searching" class="welcome" :aria-label="t('Bienvenue')">
      <strong class="welcome-title">{{ t('Bienvenue !') }}</strong>
      <p>{{ t('Sans compte ni serveur : ta collection reste sur cet appareil.') }}</p>
      <ol>
        <li>{{ t('Choisis un univers ci-dessous.') }}</li>
        <li>{{ t('Scanne tes objets : code-barres, titre ou photo.') }}</li>
        <li>{{ t('Décris tes meubles : l’appli dit où va chacun.') }}</li>
      </ol>
      <div class="row welcome-actions">
        <label v-if="offerRestore" class="btn btn-small">
          <Icon name="file-up" /> {{ t('Importer ma collection') }}
          <input type="file" hidden @change="restore" />
        </label>
        <button type="button" class="btn btn-small welcome-ok" @click="closeWelcome">{{ t('C’est parti') }}</button>
      </div>
      <p v-if="restoreError" role="alert">{{ restoreError }}</p>
    </section>
    <template v-if="!searching">
      <InstallHint v-if="apple" :item-count="itemCount" />
      <LoanReminder :all="all" />

      <div class="tiles">
        <button
          v-for="m in universes"
          :key="m.id"
          class="tile"
          :class="{ current: settings.lastMedia === m.id, soon: m.comingInStep }"
          :aria-label="tileName(m)"
          @click="open(m.id)"
        >
          <!-- 20/12/2026 : le nombre seul, à côté de l'icône, pour que le nom tienne en 2 lignes dans toutes les langues. -->
          <span class="tile-top">
            <span class="tile-icon" :style="{ '--uni': `var(--uni-${m.id})` }"><Icon :name="m.icon" /></span>
            <span v-if="stats.get(m.id)!.total" class="tile-count">{{ stats.get(m.id)!.total }}</span>
          </span>
          <span class="tile-label">{{ m.label }}</span>
          <span v-if="!stats.get(m.id)!.total && m.comingInStep" class="tile-soon">{{
            t('Bientôt (étape {step})', { step: m.comingInStep })
          }}</span>
        </button>
      </div>

      <h2 class="group-title">{{ t('Raccourcis') }}</h2>
      <!-- 8 raccourcis en 4 lignes de 2 (demande du 13/12/2026, Prêtés et « Compléter mes fiches » ajoutés le 19/12, Historique et Envies échangés le 20/12), sans sous-texte. -->
      <nav class="shortcuts" :aria-label="t('Raccourcis')">
        <RouterLink v-for="r in shortcuts" :key="r.to" :to="r.to" class="entry">
          <Icon :name="r.icon" class="entry-icon" />
          <span class="text">
            <strong>{{ r.label }}</strong>
            <small v-if="r.to === '/partager' && shareNote" class="note" :class="{ due: home.pending }">{{ shareNote }}</small>
          </span>
          <span v-if="r.count" class="count">{{ r.count }}</span>
        </RouterLink>
      </nav>
      <InstallHint v-if="!apple" :item-count="itemCount" />
    </template>
  </main>
</template>

<style scoped>
.home {
  max-width: 640px;
  margin: 0 auto;
  gap: 14px;
}
.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  font-size: 1.8rem;
}
.logo {
  width: 1.45em;
  height: 1.05em;
  flex: none;
}
/* Univers : 2 grandes tuiles (les deux plus remplis) puis 3 petites sur une ligne, sans case vide. */
.tiles {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}
.tile {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  min-height: 132px;
  padding: 16px;
  text-align: left;
  background: var(--surface);
  border: 0;
  border-radius: 22px;
  box-shadow: var(--shadow);
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.tile:nth-child(-n + 2) {
  grid-column: span 3;
}
.tile:nth-child(n + 3) {
  grid-column: span 2;
  min-height: 116px;
  padding: 12px;
  border-radius: 18px;
}
.tile:nth-child(n + 3) .tile-icon {
  width: 38px;
  height: 38px;
  font-size: 1.1rem;
}
.tile:nth-child(n + 3) .tile-label {
  font-size: 0.92rem;
  line-height: 1.15;
}
.tile:active {
  transform: scale(0.98);
}
/* Univers en cours : contour doré, la tuile garde sa couleur. */
.tile.current {
  box-shadow:
    inset 0 0 0 3px var(--accent),
    var(--shadow);
}
.tile-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-bottom: 6px;
  border-radius: 14px;
  /* Chaque univers a sa couleur (identité 2026) : pastille teintée, icône de la couleur. */
  background: color-mix(in srgb, var(--uni) 16%, transparent);
  color: var(--uni);
  font-size: 1.3rem;
}
.tile-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  margin-bottom: 6px;
}
.tile-top .tile-icon {
  margin-bottom: 0;
}
.tile-label {
  font-weight: 700;
  font-size: 1.05rem;
  /* 2 lignes au plus, quelle que soit la langue. */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.tile-count {
  font-weight: 700;
  font-size: 1.05rem;
  color: var(--muted);
}
.tile-soon {
  font-size: 0.82rem;
  color: var(--muted);
}
.tile.soon .tile-icon {
  opacity: 0.6;
}
/* « Chercher dans tout » : toujours sous le titre. */
.home-search-row {
  position: relative;
}
.home-search {
  width: 100%;
  padding-right: 44px;
}
/* Croix native du champ masquée : la nôtre est plus grande et marche partout (Android, iPhone). */
.home-search::-webkit-search-cancel-button {
  display: none;
}
.clear-search {
  position: absolute;
  top: 50%;
  right: 4px;
  transform: translateY(-50%);
  width: 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 0;
  background: none;
  color: inherit;
  cursor: pointer;
}
.results {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.result-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 4px;
}
.result-title :deep(svg) {
  color: var(--uni);
}
.min0 {
  min-width: 0;
}
.see-all {
  align-self: flex-start;
}
/* Premier lancement : la carte de bienvenue, sombre pour se détacher des tuiles. */
.welcome {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 16px 18px;
  border-radius: 22px;
  background: var(--primary);
  color: var(--primary-text);
}
.welcome-title {
  font-size: 1.1rem;
}
.welcome p,
.welcome ol {
  margin: 0;
  font-size: 0.9rem;
}
.welcome ol {
  padding-left: 20px;
  line-height: 1.6;
}
.welcome-actions {
  justify-content: flex-end;
}
/* Réglages : en haut à droite de l'accueil (ils ont quitté la barre du bas). */
.top {
  align-items: flex-start;
  flex-wrap: nowrap;
}
.gear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  color: var(--muted);
  font-size: 1.35rem;
}
.gear:hover,
.gear:focus-visible {
  background: var(--surface-2);
  color: var(--text);
}
.group-title {
  margin: 6px 4px -4px;
  font-size: 0.75rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--muted);
}
.shortcuts {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.entry {
  position: relative;
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 64px;
  padding: 10px 14px;
  border-radius: 18px;
  background: var(--surface);
  box-shadow: var(--shadow);
  color: var(--text);
  text-decoration: none;
}
.entry:active {
  transform: scale(0.98);
}
.entry-icon {
  font-size: 1.3rem;
  flex-shrink: 0;
  color: var(--accent-text);
}
.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.text small {
  color: var(--muted);
  font-size: 0.8125rem;
}
.count {
  margin-left: auto;
  background: var(--danger, #c62828);
  color: #fff;
  border-radius: 999px;
  font-size: 0.75rem;
  font-weight: 700;
  padding: 1px 8px;
}
.text small.note {
  font-weight: 600;
  color: var(--ok, #2e7d32);
}
.text small.note.due {
  color: var(--warn);
}
/* Grand écran (iPad, PC) : toute la colonne de la page. Les 5 univers sur une ligne, les raccourcis par 4.
   Un téléphone, même tenu en largeur ou déplié, n'atteint pas cette taille. */
@media (min-width: 1000px) and (min-height: 600px) {
  .home {
    max-width: var(--page-width);
    gap: 18px;
  }
  .tiles {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    gap: 14px;
  }
  .tile:nth-child(n) {
    grid-column: auto;
    min-height: 150px;
    padding: 18px;
    border-radius: 22px;
  }
  .tile:nth-child(n) .tile-icon {
    width: 48px;
    height: 48px;
    font-size: 1.4rem;
  }
  .tile:nth-child(n) .tile-label {
    font-size: 1.05rem;
  }
  .shortcuts {
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 14px;
  }
  .entry {
    min-height: 76px;
  }
}
</style>
