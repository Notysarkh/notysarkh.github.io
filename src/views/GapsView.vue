<script setup lang="ts">
import { useMood } from '../services/mood'
import Icon from '../components/Icon.vue'
import { computed, onMounted, ref, toRaw, watch } from 'vue'
import { useDrawn } from '../composables/useDrawn'
import { allItemsNow, useAllItems } from '../services/allItems'
import KeyPrompt from '../components/KeyPrompt.vue'
import { mediaInfo, type MediaKind } from '../lib/media'
import { useUniverseFilter } from '../services/universeFilter'
import { useUniverseOrder } from '../services/universeOrder'
import { seasonsText } from '../lib/seasons'
import { collectSeries, groupSeries, numberWish, setSeriesTotal, unitsOf, type SeriesGaps } from '../services/gaps'
import { gapsJob, ignoreOnlineEntry, refreshOnlineGaps, stopOnlineGaps, type Lane } from '../services/gapsOnline'
import { filmSagasOf, sagaGaps, withoutSagas } from '../services/sagas'
import { seriesLink } from '../services/seriesPage'
import { hasTmdbKey } from '../services/tmdb'
import { syncAge } from '../services/household'
import { myPlatforms, saveSetting, settings } from '../services/settings'
import { byName, onlineGaps, wishFromEntry, type OnlineEntry, type OnlineGaps } from '../lib/gapsOnline'
import { platformLabel } from '../lib/platforms'
import { fmtDate, plural, t } from '../i18n'
import { followedOnly, ignoreKey, isUpcoming, unfollowedKeys, visibleReleases, wishFromRelease, type Release } from '../lib/releases'
import { checkReleases, dismissRelease, followAgain, unfollowSeries } from '../services/releases'
import { coverArtUrls } from '../services/musicbrainz'
import { offerUndo } from '../services/undo'
import { activeWishes, matchWish, removeWish, starWish, type Wish } from '../services/wishlist'
import { kept } from '../services/screenState'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « Mes manques » : les numéros qui manquent dans tes séries (tomes de BD, épisodes d'une saga, saisons).
// À consulter avant d'aller en brocante ; le mode Brocante te signale aussi un objet qui complète une série.

const all = useAllItems()
/** Sagas dont les films sont connus (TMDB) : leurs vrais titres, à la place des numéros. */
const sagas = computed(() => sagaGaps(all.value, toRaw(settings.gapsOnline).lists, settings.gapsIgnored))
const everySeries = computed(() =>
  withoutSagas(collectSeries(all.value, settings.seriesTotals), sagas.value).map((s) =>
    s.suggested && !s.source ? { ...s, source: settings.gapsOnline.totalsFrom?.[s.key]?.source ?? 'Wikidata' } : s,
  ),
)
const allSeries = computed(() => followedOnly(everySeries.value, settings.releasesIgnored))
// Filtre par univers (revue du 17/12/2026). Lot F (19/12/2026) : jeux vidéo et musique en plus, trouvés en ligne.
const media = kept('media', ref<MediaKind | 'any'>('any'))
const UNIVERSES: MediaKind[] = ['livre', 'jeu', 'cd', 'video']
const gapUniverses = computed(() => universeOrder.value.filter((m) => UNIVERSES.includes(m.id)))
/** Séries de jeux et discographies (dernière recherche en ligne), comparées à ta collection. */
const allOnline = computed(() =>
  // toRaw : réglage toujours remplacé en entier, inutile de surveiller chacun de ses titres (lent).
  followedOnly(
    [...onlineGaps(all.value, toRaw(settings.gapsOnline), settings.gapsIgnored, myPlatforms()), ...sagas.value],
    settings.releasesIgnored,
  ),
)
/** Manques par univers, affichés dans les pastilles. Un univers sans manque garde sa pastille (sans nombre) :
 *  on peut le choisir pour y lancer « Chercher en ligne » seul (21/12/2026). */
const counts = computed(() =>
  Object.fromEntries(
    UNIVERSES.map((m) => [
      m,
      allSeries.value.filter((s) => s.media === m).reduce((n, s) => n + s.missing.length, 0) +
        allOnline.value.filter((g) => g.media === m).reduce((n, g) => n + g.missing.length, 0) || undefined,
    ]),
  ),
)
const inUniverse = <T extends { media: MediaKind }>(list: T[]) =>
  media.value === 'any' ? list : list.filter((s) => s.media === media.value)
const series = computed(() => inUniverse(allSeries.value))
const online = computed(() => inUniverse(allOnline.value))
const withGaps = computed(() => series.value.filter((s) => s.missing.length))
const onlineWithGaps = computed(() => online.value.filter((g) => g.missing.length))
const complete = computed(() => series.value.filter((s) => !s.missing.length))
const showComplete = kept('showComplete', ref(false))
const totalMissing = computed(
  () => withGaps.value.reduce((n, s) => n + s.missing.length, 0) + onlineWithGaps.value.reduce((n, g) => n + g.missing.length, 0),
)
const listCount = computed(() => withGaps.value.length + onlineWithGaps.value.length)

/** Cartes dessinées par paquets : les premières tout de suite. */
const drawn = useDrawn(() => listCount.value, 10, 40)
const groups = computed(() => {
  let left = drawn.value
  const take = <T,>(list: T[]) => {
    const part = list.slice(0, left)
    left -= part.length
    return part
  }
  return groupsOf(withGaps.value, onlineWithGaps.value)
    .map((g) => ({ media: g.media, series: take(g.series), lists: take(g.lists) }))
    .filter((g) => g.series.length || g.lists.length)
})
const groupsOf = (list: SeriesGaps[], lists: OnlineGaps[]) =>
  gapUniverses.value
    .map((m) => ({
      media: m,
      series: list.filter((s) => s.media === m.id),
      lists: lists.filter((g) => g.media === m.id),
    }))
    .filter((g) => g.series.length || g.lists.length)

// Recherche en ligne (Wikidata, MusicBrainz) : à la demande, en tâche de fond (services/gapsOnline.ts),
// sur l'univers choisi dans les pastilles (21/12/2026) ; résultat gardé sur le téléphone.
const job = gapsJob
const offline = ref(false)
function searchOnline() {
  if (job.running) return
  offline.value = !navigator.onLine
  if (offline.value) return
  void refreshOnlineGaps(all.value, { scope: media.value })
}
/** « Chercher en ligne », ou « Chercher en ligne : Musique » quand un univers est choisi. */
const searchLabel = computed(() =>
  media.value === 'any' ? t('Chercher en ligne') : t('Chercher en ligne : {label}', { label: mediaInfo(media.value).label }),
)
/** Sagas de films sans clé TMDB : leurs titres manquants restent proposés, avec la clé à saisir. */
const sagasNeedKey = computed(() => !hasTmdbKey() && filmSagasOf(groupSeries(all.value)).length > 0)
const keyAsked = ref(false)
watch(hasTmdbKey, (key) => {
  if (key && keyAsked.value && navigator.onLine && !job.running) void refreshOnlineGaps(all.value, { scope: 'video' })
})
/** Progression d'une file, ex. « 12 / 80 ». */
const laneText = (l: Lane | null) => (l ? `${l.done} / ${l.total}` : '')

/** Les titres affichés d'une liste (les 3 premiers, ou tous une fois dépliée). */
const opened = kept('opened', ref(new Set<string>()))
const shown = (g: OnlineGaps) => (opened.value.has(g.key) ? g.missing : g.missing.slice(0, 3))
function open(g: OnlineGaps) {
  opened.value = new Set([...opened.value, g.key])
}
/** Jeu : une de tes consoles où il existe. */
const entryPlatform = (g: OnlineGaps, e: OnlineEntry) =>
  g.media === 'jeu' ? myPlatforms().find((x) => e.platforms?.includes(x)) : undefined
/** « N64 » pour un jeu (une de tes consoles s'il en a plusieurs), l'année pour un album. */
function entryHint(g: OnlineGaps, e: OnlineEntry): string {
  const p = entryPlatform(g, e)
  if (p) return platformLabel(p)
  return e.year ? String(e.year) : ''
}
/** « Majora’s Mask » plutôt que « The Legend of Zelda: Majora’s Mask » : le nom de la série est déjà affiché. */
function shortTitle(g: OnlineGaps, e: OnlineEntry): string {
  const prefix = g.name.trim().toLowerCase()
  const rest = e.title.slice(prefix.length).replace(/^\s*[:\-–]\s*/, '')
  return e.title.toLowerCase().startsWith(prefix) && rest.length >= 3 && rest !== e.title.slice(prefix.length) ? rest : e.title
}
function ignore(g: OnlineGaps, e: OnlineEntry) {
  const id = entryId(g, e)
  void ignoreOnlineEntry(g.key, e.id)
  offerUndo(t('« {title} » écarté', { title: e.title }), () => saveSetting('gapsIgnored', without(settings.gapsIgnored, id)))
}
const without = (list: string[], id: string) => list.filter((x) => x !== id)
const together = (a: string[], b: string[]) => [...new Set([...a, ...b])]
const entryWish = (g: OnlineGaps, e: OnlineEntry) => wishFromEntry(g, e, entryPlatform(g, e))
const entryId = (g: OnlineGaps, e: OnlineEntry) => `${g.key}/${e.id}`
/** Les titres affichés déjà dans tes envies (étoile pleine). */
const wished = computed(() => {
  const out = new Map<string, Wish>()
  const list = activeWishes(toRaw(settings.wishlist))
  if (!list.length) return out
  for (const g of onlineWithGaps.value)
    for (const e of shown(g)) {
      const w = entryWish(g, e)
      const hit = matchWish({ ...w, artist: w.creator ?? '' }, list)
      if (hit) out.set(entryId(g, e), hit)
    }
  return out
})
/** Étoile : ajoute le titre à tes envies ; un 2e appui le retire. Elle reste là pour changer d'avis : pas d'« Annuler ». */
async function toggleWish(g: OnlineGaps, e: OnlineEntry) {
  const hit = wished.value.get(entryId(g, e))
  if (!hit) {
    const coverUrl = g.media === 'cd' ? coverArtUrls(undefined, e.id)[0] : undefined
    await starWish({ ...entryWish(g, e), ...(coverUrl ? { coverUrl } : {}) })
    return
  }
  await removeWish(hit.id)
}
/** Tomes, saisons, films numérotés (22/12/2026) : l'étoile de la carte ouvre les numéros, chacun avec la sienne. */
const picking = kept('picking', ref(new Set<string>()))
const wishedNumbers = computed(() => {
  const out = new Map<string, Map<number, Wish>>()
  const list = activeWishes(toRaw(settings.wishlist)).filter((w) => w.media === 'livre' || w.media === 'video')
  if (!list.length) return out
  for (const s of withGaps.value) {
    const hits = new Map<number, Wish>()
    for (const n of s.missing) {
      const w = numberWish(s, n)
      const hit = matchWish({ ...w, artist: w.creator ?? '' }, list)
      if (hit) hits.set(n, hit)
    }
    if (hits.size) out.set(s.key, hits)
  }
  return out
})
const isNumberWished = (s: SeriesGaps, n: number) => !!wishedNumbers.value.get(s.key)?.has(n)
function togglePicking(s: SeriesGaps) {
  const next = new Set(picking.value)
  if (!next.delete(s.key)) next.add(s.key)
  picking.value = next
}
async function toggleNumber(s: SeriesGaps, n: number) {
  const hit = wishedNumbers.value.get(s.key)?.get(n)
  if (hit) await removeWish(hit.id)
  else await starWish(numberWish(s, n))
}
function restoreIgnored() {
  const before = [...settings.gapsIgnored]
  void saveSetting('gapsIgnored', [])
  offerUndo(plural(before.length, '{n} titre rétabli', '{n} titres rétablis'), () =>
    saveSetting('gapsIgnored', together(before, settings.gapsIgnored)),
  )
}

// Nouveautés de tes séries (20/12/2026) : tomes (BnF), saisons (TVmaze), jeux et films annoncés (Wikidata).
// Vérifiées toutes seules (au plus une fois par jour) ; « Chercher en ligne » les revérifie aussi.
const todayIso = () => new Date().toISOString().slice(0, 10)
const allReleases = computed(() => visibleReleases(settings.releases.found, settings.releasesIgnored, all.value, todayIso()))
const releases = computed(() => inUniverse(allReleases.value))
const releaseIcon = (r: Release) => mediaInfo(r.media).icon
/** « Tome 25 », « Saison 3 », ou le nom du jeu / film. */
function releaseHead(r: Release): string {
  if (!r.number) return r.title
  return r.media === 'livre' ? t('Tome {n}', { n: r.number }) : t('Saison {n}', { n: r.number })
}
/** « Sortie le 19/11/2026 », « Sortie en 2028 », « Annoncée », « Sorti en 2025 ». */
function releaseWhen(r: Release): string {
  if (!r.date) return t('Annoncée')
  const exact =
    r.date.length === 10
      ? fmtDate(new Date(`${r.date}T12:00:00`))
      : r.date.length === 7
        ? `${r.date.slice(5)}/${r.date.slice(0, 4)}`
        : r.date
  const day = r.date.length === 10
  if (isUpcoming(r, todayIso())) return day ? t('Sortie le {date}', { date: exact }) : t('Sortie en {date}', { date: exact })
  return day ? t('Sorti le {date}', { date: exact }) : t('Sorti en {date}', { date: exact })
}
const wishOf = (r: Release) => wishFromRelease(r, { volume: t('tome'), season: t('saison') })
/** Les nouveautés déjà dans tes envies (étoile pleine). */
const wishedReleases = computed(() => {
  const out = new Map<string, Wish>()
  const list = activeWishes(toRaw(settings.wishlist))
  for (const r of releases.value) {
    const w = wishOf(r)
    const hit = matchWish({ ...w, artist: w.creator ?? '' }, list)
    if (hit) out.set(r.id, hit)
  }
  return out
})
/** Étoile d'une nouveauté : ajoute aux envies ; un 2e appui la retire (26/12/2026). */
async function toggleRelease(r: Release) {
  const hit = wishedReleases.value.get(r.id)
  if (hit) await removeWish(hit.id)
  else await starWish(wishOf(r))
}
function dismiss(r: Release) {
  void dismissRelease(r)
  offerUndo(t('« {title} » écarté', { title: wishOf(r).title }), () =>
    saveSetting('releasesIgnored', without(settings.releasesIgnored, ignoreKey.release(r.id))),
  )
}
/** « Ne plus suivre » une série ou un artiste (21/12/2026) : ses manques et ses nouveautés disparaissent. */
async function unfollow(key: string, name: string) {
  await unfollowSeries(key)
  offerUndo(t('« {name} » n’est plus suivi', { name }), () => followAgain(key))
}
/** Ce que tu ne suis plus, pour pouvoir le reprendre un par un. */
const showUnfollowed = kept('showUnfollowed', ref(false))
const unfollowed = computed(() => {
  const names = new Map<string, string>()
  for (const r of settings.releases.found) names.set(r.series, r.seriesName)
  for (const l of settings.gapsOnline.lists) names.set(l.key, l.name)
  for (const s of everySeries.value) names.set(s.key, s.name)
  return unfollowedKeys(settings.releasesIgnored)
    .map((key) => ({ key, media: key.split(':')[0] as MediaKind, name: names.get(key) ?? key.slice(key.indexOf(':') + 1) }))
    .sort((a, b) => byName.compare(a.name, b.name))
})
/** Nouveautés écartées une par une (sans les séries que tu ne suis plus). */
const dismissed = computed(() => settings.releasesIgnored.filter((x) => x.startsWith(ignoreKey.release(''))))
function restoreReleases() {
  const gone = new Set(dismissed.value)
  void saveSetting(
    'releasesIgnored',
    settings.releasesIgnored.filter((x) => !gone.has(x)),
  )
  offerUndo(plural(gone.size, '{n} nouveauté rétablie', '{n} nouveautés rétablies'), () =>
    saveSetting('releasesIgnored', together([...gone], settings.releasesIgnored)),
  )
}
onMounted(() => {
  void allItemsNow().then((list) => checkReleases(list))
})

function setTotal(s: SeriesGaps, v: string) {
  const n = Number(v)
  void setSeriesTotal(s.key, v.trim() && n > 0 ? n : undefined)
}
useUniverseFilter(() =>
  all.value.length ? { value: media.value, options: gapUniverses.value, counts: counts.value, pick: (v) => (media.value = v) } : undefined,
)
useMood(() => (job.running ? 'search' : !allSeries.value.length && !allOnline.value.length && 'asleep'))
</script>

<template>
  <main class="page stack">
    <div v-if="!job.running" class="row">
      <button type="button" class="btn btn-small" @click="searchOnline"><Icon name="globe" /> {{ searchLabel }}</button>
    </div>
    <!-- Recherche en cours (21/12/2026) : une barre par service, elle continue si tu changes d'écran. -->
    <div v-if="job.running" class="card stack job" role="status">
      <p v-if="job.resumed" class="notice small">{{ t('Repris là où il s’était arrêté.') }}</p>
      <div class="job-steps">
        <template v-if="job.wikidata">
          <p class="small">
            <strong>{{ t('BD et jeux (Wikidata)') }}</strong> · {{ laneText(job.wikidata) }}
          </p>
          <progress :value="job.wikidata.done" :max="job.wikidata.total || 1"></progress>
        </template>
        <template v-if="job.music">
          <p class="small">
            <strong>{{ t('Musique (MusicBrainz)') }}</strong> · {{ laneText(job.music) }}
          </p>
          <progress :value="job.music.done" :max="job.music.total || 1"></progress>
        </template>
        <template v-if="job.films">
          <p class="small">
            <strong>{{ t('Films et séries (TMDB, TVmaze)') }}</strong> · {{ laneText(job.films) }}
          </p>
          <progress :value="job.films.done" :max="job.films.total || 1"></progress>
        </template>
        <template v-if="job.releases">
          <p class="small">
            <strong>{{ t('Nouveautés de tes séries') }}</strong>
          </p>
          <progress></progress>
        </template>
      </div>
      <p v-if="job.waiting" class="notice notice-warn small">{{ t('Connexion perdue : reprise dès son retour.') }}</p>
      <button type="button" class="btn btn-small btn-stop" @click="stopOnlineGaps">{{ t('Arrêter') }}</button>
    </div>
    <p v-if="offline" class="notice notice-warn">{{ t('Pas de connexion internet.') }}</p>
    <p v-if="!job.running && job.error" class="notice notice-warn">
      {{ t('Recherche en ligne incomplète : {error}', { error: t(job.error) }) }}
    </p>
    <p v-else-if="!job.running && job.result" class="notice notice-ok small">{{ job.result }}</p>
    <p v-if="!allSeries.length && !allOnline.length" class="notice">
      <span>{{
        t('Aucune série numérotée : renseigne « Série » et « Tome » (livres) ou « Saga ou série TV » et « N° » (films) sur les fiches.')
      }}</span>
    </p>
    <p v-else-if="!series.length && !online.length" class="notice">
      {{ t('Aucune série dans cet univers.') }}
    </p>
    <p v-else class="small">
      {{ plural(totalMissing, '{n} manque', '{n} manques') }} {{ plural(listCount, 'dans {n} série.', 'dans {n} séries.') }}
      <span v-if="settings.gapsOnline.at" class="muted">{{ t('En ligne : {age}', { age: syncAge(settings.gapsOnline.at) }) }}</span>
    </p>

    <section v-if="releases.length" class="stack">
      <h2><Icon name="new" /> {{ t('Nouveautés') }}</h2>
      <article v-for="r in releases" :key="r.id" class="card release">
        <span class="line"
          ><Icon :name="releaseIcon(r)" /> <strong>{{ r.seriesName }}</strong> · <span class="head-num">{{ releaseHead(r) }}</span></span
        >
        <span v-if="r.number && r.title" class="small line">{{ r.title }}</span>
        <span class="row small when">
          <span class="grow" :class="{ soon: isUpcoming(r, todayIso()) }">{{ releaseWhen(r) }}</span>
          <a v-if="r.source === 'tvmaze' && r.url" class="source" :href="r.url" target="_blank" rel="noopener">TVmaze</a>
          <span v-else-if="r.source === 'wikidata'" class="source">Wikidata</span>
          <span v-else class="source">BnF</span>
        </span>
        <span class="row actions">
          <button
            type="button"
            class="drop star big"
            :class="{ on: wishedReleases.has(r.id) }"
            :aria-pressed="wishedReleases.has(r.id)"
            :aria-label="t('Mes envies : {title}', { title: wishOf(r).title })"
            @click="toggleRelease(r)"
          >
            <Icon name="star" :filled="wishedReleases.has(r.id)" />
          </button>
          <span class="grow"></span>
          <button type="button" class="btn btn-small" @click="unfollow(r.series, r.seriesName)">{{ t('Ne plus suivre') }}</button>
          <button type="button" class="drop" :aria-label="t('Écarter {title}', { title: releaseHead(r) })" @click="dismiss(r)">
            <Icon name="close" />
          </button>
        </span>
      </article>
    </section>

    <section v-for="g in groups" :key="g.media.id" class="stack">
      <h2><Icon :name="g.media.icon" /> {{ g.media.label }}</h2>
      <template v-if="g.media.id === 'video' && sagasNeedKey">
        <button type="button" class="btn btn-small" :aria-expanded="keyAsked" @click="keyAsked = !keyAsked">
          <Icon name="key" /> {{ t('Titres des films qui manquent') }}
        </button>
        <KeyPrompt v-if="keyAsked" service="tmdb" :why="t('Le vrai titre de chaque film qui manque à tes sagas.')" />
      </template>
      <!-- Carte compacte (18/12/2026) : nom et auteur sur une ligne, les manques, puis ce que tu as et le total. -->
      <article v-for="s in g.series" :key="s.key" class="card serie">
        <span class="title-row">
          <span class="line grow"
            ><RouterLink :to="seriesLink(s.items[0])" class="serie-link">{{ s.name }}</RouterLink
            ><span v-if="s.creator" class="small muted"> · {{ s.creator }}</span></span
          >
          <button
            type="button"
            class="drop corner"
            :aria-label="t('Ne plus suivre {name}', { name: s.name })"
            @click="unfollow(s.key, s.name)"
          >
            <Icon name="close" />
          </button>
        </span>
        <span class="title-row">
          <span class="missing grow"
            >{{ s.missing.length > 1 ? t('Manquent :') : t('Manque :') }} {{ unitsOf(s)[s.missing.length > 1 ? 'many' : 'one'] }}
            {{ seasonsText(s.missing) }}</span
          >
          <button
            type="button"
            class="drop star corner"
            :class="{ on: wishedNumbers.has(s.key) }"
            :aria-expanded="picking.has(s.key)"
            :aria-label="t('Mes envies : {title}', { title: s.name })"
            @click="togglePicking(s)"
          >
            <Icon name="star" :filled="wishedNumbers.has(s.key)" />
          </button>
        </span>
        <span v-if="picking.has(s.key)" class="titles">
          <button
            v-for="n in s.missing"
            :key="n"
            type="button"
            class="title-tag number star"
            :class="{ on: isNumberWished(s, n) }"
            :aria-pressed="isNumberWished(s, n)"
            :aria-label="t('Mes envies : {title}', { title: numberWish(s, n).title })"
            @click="toggleNumber(s, n)"
          >
            <Icon name="star" :filled="isNumberWished(s, n)" /> {{ n }}
          </button>
        </span>
        <label class="row small muted total">
          <span class="grow">{{ t('Tu as : {list}', { list: seasonsText(s.owned) }) }}</span>
          {{ t('sur') }}
          <input
            :value="s.total ?? ''"
            inputmode="numeric"
            placeholder="?"
            :aria-label="t('Nombre total de {units} de {name}', { units: unitsOf(s).many, name: s.name })"
            @change="setTotal(s, ($event.target as HTMLInputElement).value)"
          />
          <span v-if="s.suggested" class="source">{{ s.source }}</span>
        </label>
      </article>
      <!-- Séries de jeux et discographies : les titres qui manquent ; ☆ pour les mettre dans tes envies, ✕ pour les écarter. -->
      <article v-for="l in g.lists" :key="l.key" class="card serie">
        <span class="title-row">
          <span class="line grow"
            ><RouterLink v-if="l.media === 'video'" :to="{ name: 'serie', params: { cle: l.key } }" class="serie-link">{{
              l.name
            }}</RouterLink
            ><strong v-else>{{ l.name }}</strong
            ><span class="small muted"> · {{ t('{owned} sur {total}', { owned: l.owned, total: l.total }) }}</span></span
          >
          <button
            type="button"
            class="drop corner"
            :aria-label="t('Ne plus suivre {name}', { name: l.name })"
            @click="unfollow(l.key, l.name)"
          >
            <Icon name="close" />
          </button>
        </span>
        <span class="titles">
          <span v-for="e in shown(l)" :key="e.id" class="title-tag"
            ><button
              type="button"
              class="drop star"
              :class="{ on: wished.has(entryId(l, e)) }"
              :aria-pressed="wished.has(entryId(l, e))"
              :aria-label="t('Mes envies : {title}', { title: e.title })"
              @click="toggleWish(l, e)"
            >
              <Icon name="star" :filled="wished.has(entryId(l, e))" /></button
            ><span
              >{{ shortTitle(l, e) }}<template v-if="entryHint(l, e)"> · {{ entryHint(l, e) }}</template></span
            ><button type="button" class="drop" :aria-label="t('Écarter {title}', { title: e.title })" @click="ignore(l, e)">
              <Icon name="close" /></button
          ></span>
          <button v-if="shown(l).length < l.missing.length" type="button" class="title-tag more" @click="open(l)">
            +{{ l.missing.length - shown(l).length }}
          </button>
          <span v-if="l.media === 'video'" class="source">TMDB</span>
        </span>
      </article>
    </section>

    <section v-if="complete.length" class="stack">
      <button class="btn btn-small" @click="showComplete = !showComplete">
        {{
          showComplete
            ? t('Masquer les séries sans trou ({n})', { n: complete.length })
            : t('Afficher les séries sans trou ({n})', { n: complete.length })
        }}
      </button>
      <template v-if="showComplete">
        <article v-for="s in complete" :key="s.key" class="card row serie-ok">
          <span class="grow">
            <Icon :name="mediaInfo(s.media).icon" /> <RouterLink :to="seriesLink(s.items[0])" class="serie-link">{{ s.name }}</RouterLink>
            <span class="small muted"> · {{ unitsOf(s).many }} {{ seasonsText(s.owned) }}</span>
          </span>
          <label class="row small total">
            {{ t('sur') }}
            <input
              :value="s.total ?? ''"
              inputmode="numeric"
              placeholder="?"
              :aria-label="t('Nombre total de {units} de {name}', { units: unitsOf(s).many, name: s.name })"
              @change="setTotal(s, ($event.target as HTMLInputElement).value)"
            />
          </label>
        </article>
      </template>
    </section>

    <section v-if="unfollowed.length" class="stack">
      <button type="button" class="btn btn-small" :aria-expanded="showUnfollowed" @click="showUnfollowed = !showUnfollowed">
        {{ t('Plus suivis ({n})', { n: unfollowed.length }) }}
      </button>
      <template v-if="showUnfollowed">
        <article v-for="u in unfollowed" :key="u.key" class="card title-row gone">
          <span class="line grow"
            ><Icon :name="mediaInfo(u.media).icon" /> <strong>{{ u.name }}</strong></span
          >
          <button
            type="button"
            class="btn btn-small"
            :aria-label="t('Suivre à nouveau {name}', { name: u.name })"
            @click="followAgain(u.key)"
          >
            <Icon name="undo" /> {{ t('Suivre') }}
          </button>
        </article>
      </template>
    </section>
    <button v-if="dismissed.length" type="button" class="btn btn-small" @click="restoreReleases">
      {{ t('Rétablir les nouveautés écartées ({n})', { n: dismissed.length }) }}
    </button>
    <button v-if="settings.gapsIgnored.length" type="button" class="btn btn-small" @click="restoreIgnored">
      {{ t('Rétablir les titres écartés ({n})', { n: settings.gapsIgnored.length }) }}
    </button>
  </main>
</template>

<style scoped>
.job {
  padding: 10px 14px;
  gap: 4px;
}
.job p {
  margin: 0;
}
.job progress {
  width: 100%;
}
.source {
  font-size: 0.78rem;
  background: var(--info-bg);
  border-radius: 8px;
  padding: 1px 6px;
}
.titles {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}
.titles .source {
  align-self: center;
}
.title-tag {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  background: var(--warn-bg);
  color: var(--warn);
  border-radius: 8px;
  padding: 0;
  font-family: inherit;
  font-size: 0.85rem;
  font-weight: 700;
  border: 0;
}
.title-tag.more {
  padding: 1px 10px;
  min-height: 34px;
  cursor: pointer;
}
.drop {
  border: 0;
  background: none;
  color: var(--muted);
  padding: 4px;
  min-height: 0;
  cursor: pointer;
  display: inline-flex;
}
/* Un numéro (tome, saison) : toute la pastille est le bouton. */
.title-tag.number {
  min-width: 52px;
  min-height: 36px;
  padding: 1px 9px;
  gap: 5px;
  justify-content: center;
  cursor: pointer;
}
.title-tag.number:not(.on) :deep(svg) {
  color: var(--muted);
}
/* Deux boutons par titre : assez grands pour le pouce, étoile à gauche et croix à droite. */
.title-tag .drop {
  min-width: 34px;
  min-height: 34px;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}
/* Dans tes envies : étoile pleine, à la couleur d'accent (choix du 26/12/2026). */
.star.on :deep(svg) {
  color: var(--accent);
}
/* Étoile d'une nouveauté : assez grande pour le pouce, alignée sur le texte de la carte. */
.star.big {
  min-width: 40px;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  margin-left: -8px;
  font-size: 1.3rem;
}
.title-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.title-row /* Assez haut pour le pouce, sans écarter les lignes de la carte. */
.serie-link {
  display: inline-block;
  margin: -6px 0;
  padding: 6px 0;
  color: inherit;
  font-weight: 700;
  text-underline-offset: 3px;
}
.line {
  min-width: 0;
  flex-shrink: 1;
}
/* Croix de toute la série, dans le coin de la carte (elle déborde sur la marge pour rester facile à toucher). */
.corner {
  min-width: 40px;
  min-height: 40px;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin: -8px -12px -6px 0;
}
.gone {
  padding: 8px 14px;
}
.serie {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 14px;
}
.line {
  overflow: hidden;
  white-space: nowrap;
  flex-shrink: 0;
  text-overflow: ellipsis;
}
.serie-ok {
  padding: 10px 14px;
}
.release {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 14px;
}
.head-num {
  font-weight: 700;
}
.when .soon {
  font-weight: 700;
}
.actions {
  align-items: center;
  gap: 6px;
}
.missing {
  font-weight: 700;
  color: var(--warn);
}
.serie-ok {
  flex-wrap: nowrap;
}
.total input {
  width: 4em;
  min-height: 32px;
  padding: 2px 6px;
}
</style>
