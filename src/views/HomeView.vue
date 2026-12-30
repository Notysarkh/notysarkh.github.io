<script lang="ts">
/** Pochettes montrées à la dernière visite de l'accueil (gardé d'une visite à l'autre). */
let lastCovers: ReadonlySet<string> = new Set()
/** Fiches dont aucune image ne répond (jusqu'à la fermeture de l'appli). */
const knownMissing = new Set<string>()
</script>

<script setup lang="ts">
import { useMood } from '../services/mood'
import BackupHeld from '../components/BackupHeld.vue'
import BackupReminder from '../components/BackupReminder.vue'
import MwaPlay from '../components/MwaPlay.vue'
import { digitalBadge } from '../lib/digital'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useAllItems } from '../services/allItems'
import { useUniverseOrder } from '../services/universeOrder'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaInfo, type MediaKind } from '../lib/media'
import { pickRandom } from '../lib/pickCovers'
import { platformLabel } from '../lib/platforms'
import { searchAll } from '../services/globalSearch'
import { clearHomeSearch, homeQuery } from '../services/homeSearch'
import { mayHaveCover } from '../services/coverCache'
import { shortLocation } from '../services/layout'
import CoverImage from '../components/CoverImage.vue'
import { currentMedia, saveSetting, settings } from '../services/settings'
import { activeWishes } from '../services/wishlist'
import { householdStatus, syncAge } from '../services/household'
import Icon from '../components/Icon.vue'
import InstallHint from '../components/InstallHint.vue'
import LoanReminder from '../components/LoanReminder.vue'
import { isAppleMobile, isInstalled } from '../services/install'
import { importBackup } from '../services/backup'
import type { IconName } from '../lib/icons'
import { isOne, plural, shown, t } from '../i18n'

// Accueil de MediaMwa, premier onglet de la barre du bas (revue UX du 13/12/2026, option B) :
// on y choisit l'univers, et on y trouve tout ce qui n'a pas son onglet (Ce soir, Envies, Historique,
// Mes manques, Partager, Statistiques). Les Réglages sont en haut à droite.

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

/** Univers aux boîtes carrées ; les autres sont plus hautes que larges. (Les tuiles se dessinent dans n'importe quel ordre.) */
const SQUARE: MediaKind[] = ['cd', 'societe']

// Pochettes des tuiles : tirées au sort, et renouvelées à chaque retour sur l'accueil (demande du 26/12/2026).
// L'écran est recréé à chaque retour : une graine par visite, et on évite les pochettes de la visite d'avant.
const seed = Math.floor(Math.random() * 2 ** 31)
const seenBefore = lastCovers
onBeforeUnmount(() => {
  lastCovers = new Set([...stats.value.values()].flatMap((s) => s.covers.map((cd) => cd.id)))
})
/** Nombre d'objets, et fiches qui ont une pochette, par univers. */
const counted = computed(() => {
  const s = new Map<MediaKind, { total: number; pictured: Cd[] }>()
  for (const m of MEDIA) s.set(m.id, { total: 0, pictured: [] })
  for (const item of all.value) {
    const u = s.get(mediaOf(item))!
    u.total++
    if (item.coverPhoto || mayHaveCover(item.coverUrls)) u.pictured.push(item)
  }
  return s
})
// Une adresse de pochette peut ne plus répondre : la fiche laisse alors sa place à une autre (demande du 26/12/2026).
const missingAtStart = new Set(knownMissing)
const missing = ref(new Set(knownMissing))
const loaded = ref(new Set<string>())
function onMissing(id: string) {
  missing.value.add(id)
  // Hors connexion, l'image n'y est pour rien : on la réessaiera à la prochaine visite.
  if (navigator.onLine) knownMissing.add(id)
}
/** Sans réseau, tout peut échouer : au-delà, on s'en tient aux images déjà affichées. */
const MAX_TRIES = 12
const missedBefore = (list: Cd[]) => list.filter((cd) => missingAtStart.has(cd.id)).length
/** Nombre d'objets et pochettes à montrer, par univers. */
const stats = computed(() => {
  const s = new Map<MediaKind, { total: number; covers: Cd[] }>()
  for (const [media, { total, pictured }] of counted.value) {
    let list = pictured.filter((cd) => !missing.value.has(cd.id))
    if (pictured.length - list.length - missedBefore(pictured) >= MAX_TRIES) list = list.filter((cd) => loaded.value.has(cd.id))
    s.set(media, { total, covers: pickRandom(list, 2, seed, seenBefore) })
  }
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
  { to: '/completer-fiches', icon: 'missing', label: t('À remplir') },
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
  return [who, cd.year, where, digitalBadge(cd)].filter(Boolean).join(' · ')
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
useMood(() => (searching.value ? !groups.value.length && 'puzzled' : showWelcome.value && 'happy'))
</script>

<template>
  <main class="page stack home">
    <header class="row top">
      <div class="grow">
        <h1 class="brand"><MwaPlay />MediaMwa</h1>
      </div>
      <RouterLink to="/reglages" class="gear" :aria-label="t('Réglages')"><Icon name="settings" /></RouterLink>
    </header>

    <div class="home-search-row">
      <Icon name="search" class="search-icon" />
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
      <p v-if="!groups.length" class="muted">
        <span>{{ t('Rien trouvé.') }}</span>
      </p>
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
      <p>{{ t('Sans compte : ta collection reste sur cet appareil.') }}</p>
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
      <BackupHeld />
      <BackupReminder />
      <InstallHint v-if="apple" :item-count="itemCount" />
      <LoanReminder :all="all" />

      <div class="tiles">
        <button
          v-for="m in universes"
          :key="m.id"
          class="tile"
          :class="{ current: currentMedia() === m.id }"
          :aria-current="currentMedia() === m.id ? 'true' : undefined"
          :style="{ '--uni': `var(--uni-${m.id})`, '--vivid': `var(--tint-${m.id})` }"
          :aria-label="tileName(m)"
          @click="open(m.id)"
        >
          <span class="tile-label">{{ m.label }}</span>
          <span v-if="stats.get(m.id)!.total" class="tile-count">{{ stats.get(m.id)!.total }}</span>
          <!-- Des pochettes de l'univers, au hasard ; sans pochette, son icône en grand. -->
          <span class="tile-art" :class="{ tall: !SQUARE.includes(m.id) }" aria-hidden="true">
            <CoverImage
              v-for="cd in stats.get(m.id)!.covers"
              :key="cd.id"
              :urls="cd.coverUrls"
              :photo="cd.coverPhoto"
              :label="cd.title"
              class="art"
              :class="{ waiting: !loaded.has(cd.id) }"
              @loaded="loaded.add(cd.id)"
              @missing="onMissing(cd.id)"
            />
            <Icon v-if="!stats.get(m.id)!.covers.length" :name="m.icon" filled class="art-icon" />
          </span>
        </button>
      </div>

      <!-- 8 raccourcis en 2 lignes de 4 (identité Vitrine, 26/12/2026 ; avant : 4 lignes de 2, demande du 13/12/2026, Prêtés et « À remplir » ajoutés le 19/12, Historique et Envies échangés le 20/12), sans sous-texte. -->
      <nav class="shortcuts" :aria-label="t('Raccourcis')">
        <RouterLink v-for="r in shortcuts" :key="r.to" :to="r.to" class="entry">
          <span class="entry-icon"
            ><Icon :name="r.icon" /><span v-if="r.count" class="count">{{ r.count }}</span></span
          >
          <span class="text">
            <span>{{ r.label }}</span>
            <small v-if="r.to === '/partager' && shareNote" class="note" :class="{ due: home.pending }">{{ shareNote }}</small>
          </span>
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
  /* Même hauteur que le bandeau des autres écrans (ScreenBar.vue) : Mwa ne bouge pas d'un écran à l'autre. */
  padding-top: 0;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: var(--title-size);
}
/* Univers : 2 grandes tuiles (les deux plus remplis) puis 3 petites sur une ligne, sans case vide. */
.tiles {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr));
  gap: 10px;
}
.tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  height: 148px;
  padding: 14px;
  overflow: hidden;
  text-align: left;
  background: color-mix(in oklab, var(--vivid) var(--tint), var(--bg));
  border: 0;
  border-radius: 20px;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.tile:nth-child(-n + 2) {
  grid-column: span 3;
}
.tile:nth-child(n + 3) {
  grid-column: span 2;
  height: 136px;
  padding: 12px;
  border-radius: 17px;
}
.tile:nth-child(n + 3) .tile-label {
  font-size: 0.97rem;
}
/* L'univers en cours : celui que montrent Collection, Scanner et Rangement. */
.tile.current {
  background: color-mix(in oklab, var(--vivid) calc(var(--tint) * 1.7), var(--bg));
}
/* Le contour passe par-dessus les pochettes, pour faire tout le tour. */
.tile.current::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 2;
  border: 3px solid var(--uni);
  border-radius: inherit;
  pointer-events: none;
}
.tile:active {
  transform: scale(0.98);
}
.tile:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
.tile-label {
  font-weight: 700;
  font-size: 1.12rem;
  line-height: 1.12;
  letter-spacing: -0.01em;
  /* 2 lignes au plus, quelle que soit la langue. */
  display: -webkit-box;
  -webkit-line-clamp: 2;
  line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.tile-count {
  font-size: 0.9rem;
  opacity: 0.75;
}
/* Pochettes posées de travers dans le coin, coupées par le bord de la tuile. Leur forme suit l'univers. */
.tile-art {
  position: absolute;
  right: 0;
  bottom: 0;
  pointer-events: none;
}
.art.cover {
  --w: 84px;
  position: absolute;
  right: -8px;
  bottom: -14px;
  width: var(--w) !important;
  height: calc(var(--w) * var(--shape, 1)) !important;
  border-radius: 7px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
  transform: rotate(7deg);
}
/* Rien à la place d'une image pas encore arrivée. */
.art.waiting {
  opacity: 0;
}
.art.cover + .art.cover {
  right: 58px;
  bottom: -26px;
  transform: rotate(-8deg);
  z-index: 1;
}
.tall {
  --shape: 1.42;
}
.tall .art.cover {
  --w: 70px;
  bottom: -26px;
}
.tall .art.cover + .art.cover {
  bottom: -38px;
}
/* Petites tuiles : une seule pochette. */
.tile:nth-child(n + 3) .art.cover {
  --w: 70px;
  right: 6px;
  bottom: -16px;
}
.tile:nth-child(n + 3) .tall .art.cover {
  --w: 60px;
  right: 10px;
  bottom: -24px;
}
.tile:nth-child(n + 3) .art.cover + .art.cover {
  display: none;
}
.art-icon {
  position: absolute;
  right: 10px;
  bottom: 10px;
  width: 58px;
  height: 58px;
  color: var(--uni);
  opacity: 0.85;
}
.tile:nth-child(n + 3) .art-icon {
  width: 46px;
  height: 46px;
}
/* « Chercher dans tout » : toujours sous le titre. */
.home-search-row {
  position: relative;
}
.home-search {
  width: 100%;
  padding-left: 44px;
  padding-right: 44px;
}
.search-icon {
  position: absolute;
  top: 50%;
  left: 14px;
  transform: translateY(-50%);
  color: var(--muted);
  pointer-events: none;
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
  min-height: var(--bar-height);
  flex-wrap: nowrap;
}
.gear {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 999px;
  color: var(--text);
  font-size: 1.45rem;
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
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 14px 4px;
  margin-top: 6px;
}
.entry {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  color: var(--text);
  text-align: center;
  text-decoration: none;
  font-size: 0.82rem;
  font-weight: 500;
  line-height: 1.15;
}
@media (max-width: 340px) {
  .entry {
    font-size: 0.7rem;
  }
}
.entry:active {
  transform: scale(0.97);
}
.entry-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 50px;
  border-radius: 15px;
  background: var(--surface);
  font-size: 1.3rem;
}
@media (hover: hover) {
  .entry:hover .entry-icon {
    background: var(--surface-2);
  }
}
.text {
  display: flex;
  flex-direction: column;
  /* Grands caractères du téléphone : le mot déborde un peu, plutôt que « Statistique / s ». */
  align-items: center;
}
.text small {
  color: var(--muted);
  font-size: 0.75rem;
}
.count {
  position: absolute;
  top: -6px;
  right: -7px;
  min-width: 21px;
  padding: 0 6px;
  border-radius: 11px;
  background: var(--primary);
  color: var(--primary-text);
  font-size: 0.75rem;
  font-weight: 700;
  line-height: 21px;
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
    height: 190px;
    padding: 18px;
    border-radius: 22px;
  }
  .tile:nth-child(n) .tile-label {
    font-size: 1.15rem;
  }
  .tile:nth-child(n) .art.cover {
    --w: 96px;
    right: 6px;
    bottom: -14px;
  }
  .tile:nth-child(n) .tall .art.cover {
    right: 6px;
    --w: 82px;
    bottom: -22px;
  }
  .tile:nth-child(n) .tile-art .art.cover + .art.cover {
    display: flex;
    right: 78px;
    bottom: -34px;
  }
  .shortcuts {
    grid-template-columns: repeat(8, minmax(0, 1fr));
    margin-top: 14px;
  }
  .entry {
    font-size: 0.9rem;
  }
  .entry-icon {
    width: 72px;
    height: 62px;
    border-radius: 18px;
    font-size: 1.6rem;
  }
}
</style>
