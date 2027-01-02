<script setup lang="ts">
import { useMood } from '../services/mood'
import StreamSheet from '../components/StreamSheet.vue'
import { JELLYFIN } from '../lib/jellyfinCompare'
import { jellyfinAvailable } from '../services/jellyfin'
import { settings } from '../services/settings'
import { digitalBadge, hasStore, isDigitalOnly } from '../lib/digital'
import { computed, onMounted, ref, watch } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import ContinueList from '../components/ContinueList.vue'
import EnjoyButton from '../components/EnjoyButton.vue'
import Icon from '../components/Icon.vue'
import { allItemsNow, useAllItems } from '../services/allItems'
import type { Cd } from '../db/types'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { useUniverseFilter } from '../services/universeFilter'
import { useUniverseOrder } from '../services/universeOrder'
import { hasPile } from '../services/pile'
import { locationLabel } from '../services/layout'
import {
  affinityReason,
  candidates,
  draw,
  genresOf,
  reasonsFor,
  TIME_LIMITS,
  RATING_CHOICES,
  fmtMinutes,
  type TonightFilters,
} from '../services/tonight'
import { plural, shown as shownName, t } from '../i18n'
import { toContinue } from '../services/episodes'
import { kept } from '../services/screenState'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « Que lire, voir, écouter ou jouer ce soir ? » : 3 suggestions, et « Autre chose » pour en tirer 3 autres.

const all = useAllItems()
const loaded = kept('loaded', ref(false))
/** La base a été lue au moins une fois (collection vide comprise : on affiche alors l'état vide). */
const ready = ref(false)
onMounted(async () => {
  await allItemsNow().catch(() => {})
  ready.value = true
})
// L'univers le plus rempli est présélectionné (demande du 26/12/2026 ; avant : l'univers en cours).
const filters = kept(
  'filters',
  ref<TonightFilters>({ media: universeOrder.value[0].id, genre: '', time: 'any', mood: 'any', minRating: 0, home: false }),
).value

/** Univers présents dans la collection (les autres ne sont pas proposés). */
const universes = computed(() => universeOrder.value.filter((m) => all.value.some((c) => mediaOf(c) === m.id)))
// Univers en cours vide : on repasse sur « Tout ».
watch(universes, (list) => {
  if (list.length && filters.media !== 'any' && !list.some((m) => m.id === filters.media)) filters.media = 'any'
})
const genres = computed(() => genresOf(all.value, filters.media))
/** Le temps disponible ne sert à rien pour les jeux. */
const timeUseful = computed(() => filters.media !== 'jeu')
/** Jeux de société : combien de joueurs ce soir ? */
const PLAYER_CHOICES = [1, 2, 3, 4, 5, 6, 8]
/** « À continuer » répond à « Peu importe » et à « Dans ma pile » ; un autre filtre cherche autre chose. */
const continuing = computed(
  () =>
    (filters.media === 'any' || filters.media === 'video') &&
    (filters.mood === 'any' || filters.mood === 'pile') &&
    !filters.genre &&
    filters.time === 'any' &&
    !filters.minRating,
)
const started = computed(() => (continuing.value ? toContinue(all.value).filter((n) => !filters.home || onJellyfin(n.cd)) : []))
/** Films commencés sur Jellyfin : la réponse du serveur arrive après le premier tirage. */
const startedFilms = ref<string[]>([])
const found = computed(() => {
  const f = candidates(all.value, filters)
  // Une série ou un film à continuer est déjà en haut : pas deux fois.
  const above = new Set([...started.value.map((n) => n.cd.id), ...startedFilms.value])
  return above.size ? { ...f, items: f.items.filter((c) => !above.has(c.id)) } : f
})

// Les suggestions : des identifiants, lus dans la collection à jour (le bouton « Vu ce soir » les modifie).
const pickedIds = kept('pickedIds', ref<string[]>([]))
const shownIds = new Set<string>(pickedIds.value)
const restarted = kept('restarted', ref(false))
const byId = computed(() => new Map(all.value.map((c) => [c.id, c])))
const picks = computed(() => pickedIds.value.map((id) => byId.value.get(id)).filter((c): c is Cd => !!c))

function another() {
  const d = draw(found.value.items, shownIds, 3, Math.random, Date.now(), found.value.affinity)
  if (d.restarted) shownIds.clear()
  for (const c of d.picks) shownIds.add(c.id)
  pickedIds.value = d.picks.map((c) => c.id)
  restarted.value = d.restarted
}
/** Un film arrivé dans « À continuer » laisse sa place à une autre idée ; les deux autres ne bougent pas. */
function filmsStarted(ids: string[]) {
  startedFilms.value = ids
  const left = pickedIds.value.filter((id) => !ids.includes(id))
  if (left.length === pickedIds.value.length) return
  const fresh = found.value.items.filter((c) => !shownIds.has(c.id))
  const more = draw(fresh, shownIds, pickedIds.value.length - left.length, Math.random, Date.now(), found.value.affinity).picks
  for (const c of more) shownIds.add(c.id)
  pickedIds.value = [...left, ...more.map((c) => c.id)]
}
function restart() {
  shownIds.clear()
  another()
}

// Premier tirage dès que la collection est lue (souvent déjà le cas à l'ouverture) ; nouveau tirage à chaque changement de filtre.
watch(
  all,
  (v) => {
    if (loaded.value || !v.length) return
    loaded.value = true
    filters.media = universeOrder.value[0].id
    another()
  },
  { immediate: true },
)
watch(
  () => filters.media,
  () => {
    if (!genres.value.includes(filters.genre)) filters.genre = ''
    if (!timeUseful.value) filters.time = 'any'
    if (filters.media !== 'societe') filters.players = 0
  },
)
watch(() => ({ ...filters }), restart, { deep: true })

/** Ce que veulent dire « court » et « moyen », selon l'univers choisi. */
const timeHelp = computed(() => {
  if (filters.time === 'any') return ''
  const k = filters.time
  const parts: string[] = []
  const has = (m: MediaKind) => filters.media === 'any' || filters.media === m
  if (has('video')) parts.push(t('film de moins de {d}', { d: fmtMinutes(TIME_LIMITS.video![k]) }))
  if (has('cd')) parts.push(t('album de moins de {d}', { d: fmtMinutes(TIME_LIMITS.cd![k]) }))
  if (has('livre')) parts.push(t('livre de moins de {n} pages', { n: TIME_LIMITS.livre![k] }))
  if (has('societe')) parts.push(t('partie de moins de {d}', { d: fmtMinutes(TIME_LIMITS.societe![k]) }))
  return parts.join(', ')
})

// --- Filtres repliés ---
const filtersOpen = kept('filtersOpen', ref(false))
const MOOD_LABELS = computed<Record<string, string>>(() => ({
  new: t('Jamais vu, lu, écouté…'),
  loved: t('Déjà aimé'),
  similar: t('Ce que j’aime'),
  pile: t('Dans ma pile'),
}))
/** « Dans ma pile » : seulement pour les livres et les films (ou « Peu importe »). */
const pileUseful = computed(() => filters.media === 'any' || hasPile(filters.media))
watch(pileUseful, (ok) => {
  if (!ok && filters.mood === 'pile') filters.mood = 'any'
})
/** « Chez moi » : dès qu'une fiche de cet univers porte la marque « Jellyfin ». */
const onJellyfin = (cd: Cd) => hasStore(cd.digital, JELLYFIN)
const homeUseful = computed(() => all.value.some((c) => (filters.media === 'any' || mediaOf(c) === filters.media) && onJellyfin(c)))
watch(homeUseful, (ok) => {
  if (!ok) filters.home = false
})
const streamSheet = ref<InstanceType<typeof StreamSheet>>()
const canPlay = (cd: Cd) => mediaOf(cd) !== 'livre' && jellyfinAvailable() && !!settings.jellyfin && onJellyfin(cd)
/** Les filtres choisis, en clair (affichés à côté du bouton quand ils sont repliés). */
const activeParts = computed(() => {
  const parts: string[] = []
  if (filters.home) parts.push(t('Chez moi'))
  if (filters.mood !== 'any') parts.push(MOOD_LABELS.value[filters.mood])
  if (filters.genre) parts.push(filters.genre)
  if (filters.time === 'court') parts.push(t('Court'))
  if (filters.time === 'moyen') parts.push(t('Pas trop long'))
  if (filters.players) parts.push(plural(filters.players, '{n} joueur', '{n} joueurs'))
  if (filters.minRating) parts.push(t('{n}/100 et plus', { n: filters.minRating }))
  return parts
})
const activeCount = computed(() => activeParts.value.length)
const activeSummary = computed(() => activeParts.value.join(' · '))
function toggleFilters() {
  filtersOpen.value = !filtersOpen.value
}
function clearFilters() {
  Object.assign(filters, { genre: '', time: 'any', mood: 'any', minRating: 0, players: 0, home: false })
}

const creatorOf = (cd: Cd) => shownName(cd.artist)
/** Raisons affichées : d'abord la ressemblance avec un coup de cœur (envie « dans la veine… »). */
function reasons(cd: Cd): string[] {
  const a = found.value.affinity?.get(cd.id)
  return a ? [affinityReason(cd, a), ...reasonsFor(cd)] : reasonsFor(cd)
}
useUniverseFilter(() => ({ value: filters.media, options: universes.value, pick: (v) => (filters.media = v) }))
useMood(() => !picks.value.length && (loaded.value || !!all.value.length || ready.value) && (all.value.length ? 'puzzled' : 'asleep'))
</script>

<template>
  <main class="page stack tonight">
    <!-- Filtres repliés : les 3 idées doivent tenir dans le premier écran (revue du 17/12/2026). -->
    <div class="toolbar">
      <button
        type="button"
        class="btn btn-small"
        :class="{ 'btn-primary': activeCount }"
        :aria-expanded="filtersOpen"
        aria-controls="tonight-filters"
        @click="toggleFilters"
      >
        <Icon name="sliders" />
        {{ activeCount ? plural(activeCount, '{n} filtre', '{n} filtres') : t('Filtres') }}
      </button>
      <RouterLink to="/historique" class="screen-tool" :aria-label="t('Mon historique')" :title="t('Mon historique')"
        ><Icon name="history"
      /></RouterLink>
      <button v-if="found.items.length" type="button" class="btn btn-small" @click="another">
        <Icon name="dice" /> {{ t('Autre chose') }}
      </button>
    </div>
    <p v-if="activeCount && !filtersOpen" class="small muted active-list">{{ activeSummary }}</p>

    <div v-show="filtersOpen" id="tonight-filters" class="card stack filters-box">
      <div class="filters">
        <label class="field">
          {{ t('Envie') }}
          <select v-model="filters.mood">
            <option value="any">{{ t('Peu importe') }}</option>
            <option value="new">{{ t('Jamais vu, lu, écouté…') }}</option>
            <option value="loved">{{ t('Déjà aimé') }}</option>
            <option value="similar">{{ t('Ce que j’aime') }}</option>
            <option v-if="pileUseful" value="pile">{{ t('Dans ma pile') }}</option>
          </select>
        </label>
        <label class="field">
          {{ t('Genre') }}
          <select v-model="filters.genre">
            <option value="">{{ t('Tous') }}</option>
            <option v-for="g in genres" :key="g" :value="g">{{ g }}</option>
          </select>
        </label>
        <label v-if="timeUseful" class="field">
          {{ t('Temps') }}
          <select v-model="filters.time">
            <option value="any">{{ t('Peu importe') }}</option>
            <option value="court">{{ t('Court') }}</option>
            <option value="moyen">{{ t('Pas trop long') }}</option>
          </select>
        </label>
        <label v-if="filters.media === 'societe'" class="field">
          {{ t('Joueurs') }}
          <select v-model.number="filters.players">
            <option :value="0">{{ t('Peu importe') }}</option>
            <option v-for="n in PLAYER_CHOICES" :key="n" :value="n">{{ n }}</option>
          </select>
        </label>
        <label class="field">
          {{ t('Note') }}
          <select v-model.number="filters.minRating">
            <option :value="0">{{ t('Peu importe') }}</option>
            <option v-for="r in RATING_CHOICES" :key="r" :value="r">{{ t('{n}/100 et plus', { n: r }) }}</option>
          </select>
        </label>
        <label v-if="homeUseful" class="field">
          {{ t('Où') }}
          <select v-model="filters.home">
            <option :value="false">{{ t('Peu importe') }}</option>
            <option :value="true">{{ t('Chez moi (Jellyfin)') }}</option>
          </select>
        </label>
      </div>
      <p v-if="timeHelp" class="small muted">{{ timeHelp }}.</p>
      <button v-if="activeCount" type="button" class="btn btn-small" @click="clearFilters">
        <Icon name="close" /> {{ t('Effacer les filtres') }}
      </button>
    </div>

    <ContinueList v-if="continuing" :all="all" :episodes="started" @films="filmsStarted" @play="(cd, n) => streamSheet?.open(cd, n)" />

    <!-- Ce qui explique un résultat vide ou étonnant reste visible, même filtres repliés. -->
    <p v-if="found.unknownLength" class="small muted">
      {{ t('{n} sans durée connue, écarté(s) par le filtre de temps.', { n: found.unknownLength }) }}
      <RouterLink to="/completer-fiches">{{ t('À remplir') }}</RouterLink>
    </p>
    <p v-if="found.unrated" class="small muted">
      {{ t('{n} sans note (ni la tienne ni d’avis extérieurs), écarté(s) par le filtre de note.', { n: found.unrated }) }}
      <RouterLink to="/completer-fiches">{{ t('À remplir') }}</RouterLink>
    </p>
    <p v-if="filters.mood === 'similar'" class="small muted">
      <template v-if="found.noFavorites">
        {{
          t(
            'Pas encore de coup de cœur : sur la fiche d’un objet que tu as aimé, touche « Lu / Vu / Écouté / Joué ce soir » ou « Une fois passée », et donne-lui 70/100 ou plus.',
          )
        }}
      </template>
      <template v-else-if="filtersOpen">
        {{ t('Même artiste, auteur, réalisateur ou série que ce que tu as aimé récemment, ou un genre en commun.') }}
      </template>
    </p>
    <p v-if="restarted" class="notice small">{{ t('Tout a été proposé : on recommence.') }}</p>

    <template v-if="loaded || all.length || ready">
      <ul v-if="picks.length" class="picks">
        <li v-for="cd in picks" :key="cd.id" class="card pick">
          <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="cover">
            <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" :size="72" />
          </RouterLink>
          <div class="stack info">
            <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="title">{{ cd.title }}</RouterLink>
            <p class="small muted byline">
              <Icon v-if="filters.media === 'any'" :name="mediaInfo(mediaOf(cd)).icon" :aria-label="mediaInfo(mediaOf(cd)).label" />
              {{ creatorOf(cd) }}<template v-if="cd.year"> · {{ cd.year }}</template>
            </p>
            <ul class="reasons">
              <li v-for="r in reasons(cd)" :key="r" class="badge badge-info">{{ r }}</li>
            </ul>
            <p class="small where">
              <Icon :name="isDigitalOnly(cd) ? 'cloud' : 'pin'" />
              <span>{{
                isDigitalOnly(cd)
                  ? digitalBadge(cd)
                  : (locationLabel(cd) ?? (cd.noBox ? t('Rangé à part (sans boîte)') : t('Pas encore rangé')))
              }}</span>
            </p>
            <div class="actions">
              <button v-if="canPlay(cd)" type="button" class="btn btn-small btn-primary" @click="streamSheet?.open(cd)">
                <Icon name="play" /> {{ t('Lancer') }}
              </button>
              <EnjoyButton :cd="cd" compact />
            </div>
          </div>
        </li>
      </ul>
      <p v-else-if="all.length" class="notice">
        <span>{{ t('Rien ne correspond à ces critères.') }}</span>
      </p>
      <div v-else class="card stack">
        <p>
          <span>{{ t('Ta collection est vide : scanne quelques objets, et les idées arrivent ici.') }}</span>
        </p>
        <RouterLink to="/scan" class="btn btn-primary"><Icon name="scan" /> {{ t('Scanner') }}</RouterLink>
      </div>
      <button v-if="found.items.length && picks.length" class="btn" @click="another"><Icon name="dice" /> {{ t('Autre chose') }}</button>
    </template>
    <StreamSheet ref="streamSheet" />
  </main>
</template>

<style scoped>
.toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
}
.active-list {
  margin: -6px 0 0;
}
.filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 9rem), 1fr));
  gap: 8px;
}
.filters-box p {
  margin: 0;
}
.picks {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 22rem), 1fr));
  gap: 10px;
}
.pick {
  display: flex;
  gap: 12px;
  align-items: flex-start;
  padding: 12px;
}
.cover {
  flex: none;
}
.info {
  gap: 4px;
  min-width: 0;
  flex: 1;
}
.info p {
  margin: 0;
}
.byline,
.where {
  display: flex;
  align-items: center;
  gap: 6px;
}
/* L'emplacement tient sur une ligne : le détail est sur la fiche. */
.where span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}
.title {
  font-weight: 700;
  font-size: 1.05rem;
  color: var(--text);
  text-decoration: none;
  /* La zone à toucher reste haute, sans creuser un trou au-dessus de l'auteur. */
  margin-block: -9px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.reasons {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
</style>
