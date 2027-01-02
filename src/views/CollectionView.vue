<script setup lang="ts">
import { useMood } from '../services/mood'
import { boardInfoText } from '../lib/boardGames'
import Icon from '../components/Icon.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CoverImage from '../components/CoverImage.vue'
import BulkActions from '../components/BulkActions.vue'
import StatusBadge from '../components/StatusBadge.vue'
import BackupReminder from '../components/BackupReminder.vue'
import ScoreChips from '../components/ScoreChips.vue'
import { seasonsLabel } from '../lib/seasons'
import { estimatedValue, money } from '../services/prices'
import { useAllItems } from '../services/allItems'
import type { Cd } from '../db/types'
import { digitsOnly } from '../lib/barcode'
import { digitalBadge, isDigitalOnly } from '../lib/digital'
import { fuzzyFilter } from '../lib/fuzzy'
import { useDrawn } from '../composables/useDrawn'
import { useThemes } from '../composables/useThemes'
import { useDebounced } from '../composables/useDebounced'
import { isTv, seriesText } from '../lib/seriesKind'
import { normalizeText } from '../lib/text'
import { shelvedDate, withoutBarcode } from '../services/collection'
import { defaultSort, filterItems, sortItems, type CollectionFilter, type CollectionSort } from '../services/collectionList'
import { tagCounts, tagKey } from '../lib/tags'
import { searchText } from '../services/globalSearch'
import { shortLocation } from '../services/layout'
import { currentMedia, layoutAppliedAtFor, myPlatforms, rulesFor, saveSetting, settings } from '../services/settings'
import { seriesLabel } from '../classification/engine'
import { VIDEO_FORMAT_LABELS } from '../services/films'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel, platformsIn } from '../lib/platforms'
import { mediaInfo, mediaOf, universesByCount } from '../lib/media'
import SourceCredits from '../components/SourceCredits.vue'
import { PLAY_LABELS, gameCopyText } from '../lib/gameInfo'
import type { PileStatus, PlayStatus } from '../db/types'
import { inPile, pileLabel, pileOf, pileStatusesFor } from '../services/pile'
import { shown, plural, t } from '../i18n'
import { kept } from '../services/screenState'

// Liste de la collection, avec recherche, filtre, tri et thème.
// (« À vérifier » est désormais un mode du Scanner.)

const all = useAllItems()
/** Seulement les fiches de l'univers en cours (CD, livres…). */
const cds = computed(() => all.value.filter((c) => mediaOf(c) === currentMedia()))
const media = computed(() => mediaInfo(currentMedia()))
/** Univers vide, mais pas les autres (un livre scanné depuis Musique va dans Livres & BD) : où sont les objets. */
const elsewhere = computed(() => {
  if (cds.value.length) return []
  return universesByCount(all.value)
    .map((m) => ({ ...m, label: m.label, many: m.many, n: all.value.filter((c) => mediaOf(c) === m.id).length }))
    .filter((m) => m.n)
})

// « Voir les N » depuis la recherche de l'accueil : la même recherche, ici.
const { q } = useRoute().query
const search = kept('search', ref(typeof q === 'string' ? q : ''))
// La liste suit la recherche après une courte pause de frappe : pas de saccade sur une grosse collection.
// (Après la recherche reçue de l'accueil, pour l'afficher tout de suite.)
const query = useDebounced(search)
/** Un seul filtre : statut de la fiche (identifié, à vérifier, manuel), sans code-barres, ou état du rangement. */
const filter = kept('filter', ref<CollectionFilter>('tous'))
/** Tri de départ de l'univers : par titre (films, jeux) ou par artiste / auteur (musique, livres). */
const baseSort = computed(() => defaultSort(currentMedia()))
const sort = kept('sort', ref<CollectionSort>(baseSort.value))
/** Couleur de ma note : verte à partir de 80, bleue de 50 à 79, orange en dessous ; grise sans note. */
const scoreClass = (r: number | undefined) => (r === undefined ? 'none' : r >= 80 ? 'high' : r >= 50 ? 'mid' : 'low')
const themeFilter = kept('themeFilter', ref<string>('tous'))

// Thèmes (nom et couleur) : toujours à jour, sans attendre « Appliquer » dans Rangement.
const themeList = computed(() => rulesFor(currentMedia()).themes)
const themes = computed(() => new Map(themeList.value.map((t) => [t.id, t])))
const isBook = computed(() => currentMedia() === 'livre')
const isVideo = computed(() => currentMedia() === 'video')
const isGame = computed(() => currentMedia() === 'jeu')
const isBoard = computed(() => currentMedia() === 'societe')
const { themeIdOf, shelfOrderOf } = useThemes(currentMedia)
// Jeux vidéo : la console remplace le thème à l'écran (28/12/2026). Seules les consoles possédées sont proposées.
const NO_PLATFORM = 'sans'
const consoleOptions = computed(() => [
  ...platformsIn(cds.value, myPlatforms()).map((id) => ({ id: id as string, name: platformLabel(id) })),
  ...(cds.value.some((cd) => !cd.platform) ? [{ id: NO_PLATFORM, name: platformLabel(undefined) }] : []),
])
const themeOptions = computed(() => (isGame.value ? consoleOptions.value : [...themeList.value, { id: 'a_classer', name: t('À classer') }]))
const groupOf = (cd: Cd) => (isGame.value ? (cd.platform ?? NO_PLATFORM) : themeIdOf(cd))
const themeLabel = (id: string) => themes.value.get(id)?.name ?? t('À classer')
const themeColor = (id: string) => themes.value.get(id)?.color ?? '#9aa0a6'

const counts = computed(() => {
  const c = {
    tous: cds.value.length,
    identifie: 0,
    a_verifier: 0,
    manuel: 0,
    sansCode: 0,
    aRanger: 0,
    ranges: 0,
    pretes: 0,
    echange: 0,
    numerique: 0,
  }
  const play: Partial<Record<PlayStatus, number>> = {}
  const pile: Partial<Record<PileStatus, number>> = {}
  for (const cd of cds.value) {
    const p = pileOf(cd)
    if (p) pile[p] = (pile[p] ?? 0) + 1
    c[cd.status]++
    if (cd.loan) c.pretes++
    if (cd.forTrade) c.echange++
    if (cd.digital) c.numerique++
    if (cd.playStatus) play[cd.playStatus] = (play[cd.playStatus] ?? 0) + 1
    if (withoutBarcode(cd)) c.sansCode++
    if (cd.shelvedAt) c.ranges++
    else if (!isDigitalOnly(cd)) c.aRanger++
  }
  return { ...c, play, pile }
})
/** Livres et films : où j'en suis (« Ma pile »). */
const pileKeys = computed(() => pileStatusesFor(currentMedia(), cds.value.some(isTv)))
const playKeys = Object.keys(PLAY_LABELS) as PlayStatus[]
/** Étiquettes de cet univers, avec leur nombre d'objets (groupe « Étiquettes » du filtre). */
const tagList = computed(() => tagCounts(cds.value))

const filtered = computed(() => {
  const q = normalizeText(query.value)
  const qDigits = digitsOnly(query.value)
  let list = filterItems(cds.value, filter.value)
  if (themeFilter.value !== 'tous') list = list.filter((cd) => groupOf(cd) === themeFilter.value)
  if (q) {
    // Un code-barres tapé (au moins 5 chiffres) : recherche directe sur le code.
    const byCode = qDigits.length >= 5 ? list.filter((cd) => cd.barcode?.includes(qDigits)) : []
    // Sinon recherche tolérante (fautes de frappe, accents) sur l'artiste, le titre, le label, les genres…
    // Avec le tri par défaut, les meilleures correspondances d'abord ; avec un autre tri (prix, note…), ce tri-là.
    // Le nom exact d'une série : elle d'abord, entière et dans l'ordre (bouton de la fiche, ou nom tapé).
    const series = byCode.length
      ? []
      : sortItems(
          list.filter((cd) => cd.series && normalizeText(seriesLabel(cd.series)) === q),
          'titre',
        )
    const inSeries = new Set(series.map((cd) => cd.id))
    const found = byCode.length ? byCode : [...series, ...fuzzyFilter(list, query.value, searchText).filter((cd) => !inSeries.has(cd.id))]
    return sort.value === baseSort.value ? found : sortItems(found, sort.value, shelfOrderOf)
  }
  return sortItems(list, sort.value, shelfOrderOf)
})

// --- Filtre, tri et thème repliés derrière le bouton « Filtres » ---
const controlsOpen = kept('controlsOpen', ref(false))
function toggleControls() {
  controlsOpen.value = !controlsOpen.value
}
/** Ce qui n'est pas « par défaut », en clair (affiché sous la recherche quand les menus sont repliés). */
const FILTER_LABELS = computed<Record<string, string>>(() => ({
  identifie: t('Identifiés'),
  a_verifier: t('À vérifier'),
  manuel: t('Manuels'),
  sansCode: t('Sans code-barres'),
  aRanger: t('À ranger'),
  ranges: t('Rangés'),
  pretes: t('Prêtés'),
  echange: t('À échanger / à vendre'),
  numerique: t('En numérique'),
  ...Object.fromEntries(playKeys.map((k) => [`jeu:${k}`, PLAY_LABELS[k]])),
  ...Object.fromEntries(pileKeys.value.map((k) => [`pile:${k}`, pileLabel(currentMedia(), k)])),
}))
const SORT_LABELS = computed<Record<CollectionSort, string>>(() => ({
  titre: t('Titre'),
  artiste: isBook.value ? t('Auteur') : isVideo.value ? t('Réalisateur') : isGame.value || isBoard.value ? t('Éditeur') : t('Artiste'),
  recent: t('Derniers ajouts'),
  note: t('Ma note'),
  avis: t('Avis extérieurs'),
  prix: t('Prix'),
  rangement: t('Ordre de rangement'),
}))
const activeParts = computed(() => {
  const parts: string[] = []
  if (filter.value.startsWith('tag:')) parts.push(filter.value.slice(4))
  else if (filter.value !== 'tous') parts.push(FILTER_LABELS.value[filter.value] ?? filter.value)
  if (sort.value !== baseSort.value) parts.push(t('Tri : {name}', { name: SORT_LABELS.value[sort.value] }))
  if (themeFilter.value !== 'tous')
    parts.push(
      t(isGame.value ? 'Console : {name}' : 'Thème : {name}', {
        name: themeOptions.value.find((o) => o.id === themeFilter.value)?.name ?? '',
      }),
    )
  return parts
})
const activeCount = computed(() => activeParts.value.length)
const activeSummary = computed(() => activeParts.value.join(' · '))
function clearControls() {
  filter.value = 'tous'
  sort.value = baseSort.value
  themeFilter.value = 'tous'
}

// Affichage progressif : 100 CD d'abord, puis « afficher plus » (fluide même avec 750 CD).
const limit = kept('limit', ref(100))
const drawn = useDrawn(() => Math.min(limit.value, filtered.value.length))
const visible = computed(() => filtered.value.slice(0, drawn.value))
/** Grandes pochettes : livres et films en format portrait, disques et jeux presque carrés. */
const coverRatio = computed(() =>
  media.value.id === 'cd' || media.value.id === 'societe' ? '1' : media.value.id === 'jeu' ? '5 / 6' : '2 / 3',
)
/** « Capitaine Comète T4 » : le titre donne déjà la série et le tome. */
function titleSaysSeries(cd: Cd): boolean {
  const title = normalizeText(cd.title)
  const series = normalizeText(seriesLabel(cd.series ?? ''))
  if (!series || !title.startsWith(series)) return false
  return cd.volume === undefined || new RegExp(`(^|\\D)0*${cd.volume}(\\D|$)`).test(title.slice(series.length))
}
/** Musique et livres, triés par artiste ou auteur : son nom passe en premier, en gras (choix du 26/12/2026). */
const creatorFirst = (cd: Cd) => (mediaOf(cd) === 'cd' || mediaOf(cd) === 'livre') && !!cd.artist.trim() && cd.artist !== 'Inconnu'
/** Deuxième ligne de la liste, après le titre s'il y est : support, série, auteur (s'il n'est pas déjà en gras), année, genres. */
function details(cd: Cd): string[] {
  const out: string[] = []
  // « Capitaine Comète T4 » dit déjà la série et le tome : la place reste pour la suite.
  const series = titleSaysSeries(cd) ? undefined : seriesText(cd)
  // Film : sa saga en premier, pour que le numéro ne soit pas coupé au bout de la ligne.
  if (!isBook.value && series) out.push(`${series.name} ${series.number}`.trim())
  if (cd.media === 'jeu') out.push(platformLabel(cd.platform) + (gameCopyText(cd) ? ` (${gameCopyText(cd)})` : ''))
  if (cd.media === 'societe') out.push(boardInfoText(cd))
  if (cd.isExpansion) out.push(t('Extension'))
  if (cd.videoFormat) out.push(VIDEO_FORMAT_LABELS[cd.videoFormat])
  if (mediaOf(cd) === 'cd') out.push(MUSIC_FORMAT_LABELS[cd.musicFormat ?? 'cd'])
  if (cd.boxSet && cd.seasons?.length) out.push(t('Coffret {seasons}', { seasons: seasonsLabel(cd.seasons) }))
  else if (cd.boxSet)
    out.push(cd.contents?.length ? plural(cd.contents.length, 'Coffret de {n} film', 'Coffret de {n} films') : t('Coffret'))
  if (isBook.value && series) out.push(seriesLabel(cd.series!) + (cd.volume ? ` ${cd.volume}` : ''))
  if (!creatorFirst(cd)) out.push(shown(cd.artist))
  if (cd.year) out.push(String(cd.year))
  if (cd.genres.length) out.push(cd.genres.join(', '))
  return out.filter(Boolean)
}
/** Valeur de chaque objet (la mienne, sinon l'estimation Discogs). */
const valueOf = (cd: Cd) => estimatedValue(cd)

/** Ce dont dépend une ligne de la liste, à part sa fiche : si rien n'a changé, « Afficher plus » ou un appui long ne la recalcule pas. */
const rowContext = computed(() => [
  themes.value,
  selecting.value,
  settings.language,
  settings.country,
  settings.currency,
  settings.furniture,
  layoutAppliedAtFor(currentMedia()),
])

// --- Sélection de plusieurs objets : bouton « Sélectionner » (30/12/2026) ou appui long sur une ligne, puis actions groupées. ---
const selected = ref(new Set<string>())
/** Ouvert par le bouton : on reste en sélection même quand rien n'est coché. */
const picking = ref(false)
const selecting = computed(() => picking.value || selected.value.size > 0)
const selectedItems = computed(() => cds.value.filter((cd) => selected.value.has(cd.id)))
const allSelected = computed(() => filtered.value.length > 0 && filtered.value.every((cd) => selected.value.has(cd.id)))
const bulkNote = ref('')
function toggleItem(id: string) {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
  bulkNote.value = ''
}
function clearSelection() {
  picking.value = false
  selected.value = new Set()
  bulkNote.value = ''
}
function toggleAll() {
  selected.value = allSelected.value ? new Set() : new Set(filtered.value.map((cd) => cd.id))
}
// Recherche ou filtre changé pendant une sélection : on ne garde que les objets encore affichés,
// pour qu'une action (Supprimer, Prêter…) ne touche jamais un objet qu'on ne voit plus.
watch(filtered, (list) => {
  if (!selected.value.size) return
  const shown = new Set(list.map((cd) => cd.id))
  if ([...selected.value].some((id) => !shown.has(id))) selected.value = new Set([...selected.value].filter((id) => shown.has(id)))
})

// Appui long : 500 ms sans bouger le doigt (sur PC : clic droit). Le clic qui suit n'ouvre pas la fiche.
let pressTimer: ReturnType<typeof setTimeout> | undefined
let pressStart: { x: number; y: number } | null = null
let longPressed = false
function onPressStart(e: PointerEvent, id: string) {
  longPressed = false
  if (e.button !== 0) return
  pressStart = { x: e.clientX, y: e.clientY }
  clearTimeout(pressTimer)
  pressTimer = setTimeout(() => {
    pressStart = null
    longPressed = true
    toggleItem(id)
    navigator.vibrate?.(15)
  }, 500)
}
function onPressMove(e: PointerEvent) {
  if (pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) cancelPress()
}
function cancelPress() {
  clearTimeout(pressTimer)
  pressStart = null
}
/** Menu du navigateur (appui long sur un lien, clic droit) : remplacé par la sélection. */
function onContextMenu(e: MouseEvent, id: string) {
  e.preventDefault()
  if (longPressed) return
  cancelPress()
  longPressed = true
  toggleItem(id)
}
/** En mode sélection, un appui coche ou décoche au lieu d'ouvrir la fiche. */
function onItemClick(e: MouseEvent, id: string) {
  if (!longPressed && !selecting.value) return
  e.preventDefault()
  e.stopPropagation()
  if (longPressed) longPressed = false
  else toggleItem(id)
}

/** L'autre affichage que celui en cours : liste ou pochettes. */
const otherView = computed(() =>
  settings.collectionView === 'liste'
    ? { id: 'pochettes' as const, icon: 'grid' as const, label: t('Pochettes') }
    : { id: 'liste' as const, icon: 'list' as const, label: t('Liste') },
)
function switchView() {
  void saveSetting('collectionView', otherView.value.id)
}
useMood(() => !cds.value.length && 'asleep')
</script>

<template>
  <main class="page page-wide stack" :class="{ 'with-bulk': selecting }">
    <!-- Mode sélection : le titre laisse la place au nombre d'objets choisis. -->
    <div v-if="selecting" class="title-row sel-head">
      <button type="button" class="btn btn-small" :aria-label="t('Annuler la sélection')" @click="clearSelection">
        <Icon name="close" />
      </button>
      <strong class="grow">{{ plural(selected.size, '{n} sélectionné', '{n} sélectionnés') }}</strong>
      <button type="button" class="btn btn-small" @click="toggleAll">{{ allSelected ? t('Aucun') : t('Tout') }}</button>
    </div>
    <!-- Statistiques : dans le bandeau, pour laisser de la place à la recherche (demande du 30/12/2026). -->
    <Teleport v-if="cds.length" defer to="#screen-tools">
      <RouterLink
        :to="{ path: '/statistiques', query: { univers: media.id } }"
        class="screen-tool"
        :aria-label="t('Stats')"
        :title="t('Stats')"
        ><Icon name="chart"
      /></RouterLink>
    </Teleport>
    <BackupReminder />
    <p v-if="bulkNote" class="notice notice-warn" role="status">{{ bulkNote }}</p>
    <RouterLink v-if="counts.a_verifier" to="/a-verifier" class="notice notice-warn review-link">
      <Icon name="search" />
      <span class="grow">{{ plural(counts.a_verifier, '{n} fiche à vérifier', '{n} fiches à vérifier') }}</span>
      <span aria-hidden="true">→</span>
    </RouterLink>

    <!-- Recherche et bouton « Filtres » sur une ligne ; filtre, tri et thème repliés (revue du 17/12/2026). -->
    <div class="search-row">
      <Icon name="search" class="search-icon" />
      <input
        v-model="search"
        class="grow"
        type="search"
        :placeholder="
          isBook
            ? t('Auteur, titre, série, ISBN…')
            : isVideo
              ? t('Titre, réalisateur, code-barres…')
              : isGame || isBoard
                ? t('Titre, éditeur, code-barres…')
                : t('Artiste, titre, code-barres…')
        "
        :aria-label="t('Rechercher')"
      />
      <button
        v-if="cds.length"
        type="button"
        class="btn btn-small"
        :class="{ 'btn-primary': activeCount }"
        :aria-expanded="controlsOpen"
        aria-controls="collection-controls"
        :aria-label="t('Filtres')"
        @click="toggleControls"
      >
        <Icon name="sliders" /><span v-if="activeCount"> {{ activeCount }}</span>
      </button>
      <!-- Un seul bouton : il montre l'autre affichage. -->
      <button
        v-if="cds.length"
        type="button"
        class="screen-tool"
        :aria-label="otherView.label"
        :title="otherView.label"
        @click="switchView"
      >
        <Icon :name="otherView.icon" />
      </button>
      <button
        v-if="cds.length && !selecting"
        type="button"
        class="screen-tool"
        :aria-label="t('Sélectionner')"
        :title="t('Sélectionner')"
        @click="picking = true"
      >
        <Icon name="check" />
      </button>
    </div>
    <p v-if="activeCount && !controlsOpen" class="small muted active-list">
      {{ activeSummary }}
      <button type="button" class="link-btn" @click="clearControls">{{ t('Effacer') }}</button>
    </p>

    <!-- Filtre, tri et thème : trois menus identiques sur une ligne ; celui qui n'est pas « par défaut » est surligné. -->
    <div v-if="cds.length" v-show="controlsOpen" id="collection-controls" class="controls">
      <label :class="{ on: filter !== 'tous' }">
        <span>{{ t('Filtre') }}</span>
        <select v-model="filter">
          <option value="tous">{{ t('Tous ({n})', { n: counts.tous }) }}</option>
          <optgroup :label="t('Fiche')">
            <option value="identifie">{{ t('Identifiés ({n})', { n: counts.identifie }) }}</option>
            <option value="a_verifier">{{ t('À vérifier ({n})', { n: counts.a_verifier }) }}</option>
            <option value="manuel">{{ t('Manuels ({n})', { n: counts.manuel }) }}</option>
            <option value="sansCode">{{ t('Sans code-barres ({n})', { n: counts.sansCode }) }}</option>
          </optgroup>
          <optgroup :label="t('Rangement')">
            <option value="aRanger">{{ t('À ranger ({n})', { n: counts.aRanger }) }}</option>
            <option value="ranges">{{ t('Rangés ({n})', { n: counts.ranges }) }}</option>
          </optgroup>
          <optgroup :label="t('Suivi')">
            <option value="pretes">{{ t('Prêtés ({n})', { n: counts.pretes }) }}</option>
            <option value="echange">{{ t('À échanger / à vendre ({n})', { n: counts.echange }) }}</option>
            <option v-if="counts.numerique || filter === 'numerique'" value="numerique">
              {{ t('En numérique ({n})', { n: counts.numerique }) }}
            </option>
          </optgroup>
          <optgroup v-if="isGame" :label="t('Où j’en suis')">
            <option v-for="k in playKeys" :key="k" :value="`jeu:${k}`">{{ PLAY_LABELS[k] }} ({{ counts.play[k] ?? 0 }})</option>
          </optgroup>
          <optgroup v-if="tagList.length" :label="t('Mes étiquettes')">
            <option v-for="tg in tagList" :key="tagKey(tg.name)" :value="`tag:${tg.name}`">{{ tg.name }} ({{ tg.n }})</option>
          </optgroup>
          <optgroup v-if="pileKeys.length" :label="t('Où j’en suis')">
            <option v-for="k in pileKeys" :key="k" :value="`pile:${k}`">
              {{ pileLabel(currentMedia(), k) }} ({{ counts.pile[k] ?? 0 }})
            </option>
          </optgroup>
        </select>
      </label>
      <label :class="{ on: sort !== baseSort }">
        <span>{{ t('Tri') }}</span>
        <select v-model="sort">
          <option v-for="(label, k) in SORT_LABELS" :key="k" :value="k">{{ label }}</option>
        </select>
      </label>
      <label :class="{ on: themeFilter !== 'tous' }">
        <span>{{ isGame ? t('Console') : t('Thème') }}</span>
        <select v-model="themeFilter">
          <option value="tous">{{ isGame ? t('Toutes') : t('Tous') }}</option>
          <option v-for="th in themeOptions" :key="th.id" :value="th.id">{{ th.name }}</option>
        </select>
      </label>
    </div>

    <ul v-if="settings.collectionView === 'pochettes'" class="cover-grid" :class="{ selecting }">
      <li
        v-for="(cd, i) in visible"
        :key="cd.id"
        v-memo="[cd, selected.has(cd.id), rowContext]"
        :class="{ picked: selected.has(cd.id) }"
        @pointerdown="onPressStart($event, cd.id)"
        @pointermove="onPressMove"
        @pointerup="cancelPress"
        @pointercancel="cancelPress"
        @contextmenu="onContextMenu($event, cd.id)"
        @click.capture="onItemClick($event, cd.id)"
      >
        <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="cover-card" draggable="false">
          <span v-if="selecting" class="pick on-cover-pick" :class="{ on: selected.has(cd.id) }"
            ><Icon v-if="selected.has(cd.id)" name="tick"
          /></span>
          <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" fill :ratio="coverRatio" :later="i >= 12" />
          <StatusBadge v-if="cd.status === 'a_verifier'" :status="cd.status" class="on-cover" />
          <strong class="title" :class="{ work: !creatorFirst(cd) }">{{ creatorFirst(cd) ? shown(cd.artist) : cd.title }}</strong>
          <span class="artist" :class="{ work: creatorFirst(cd) }">
            <template v-if="cd.media === 'jeu'">{{ platformLabel(cd.platform) }}</template>
            <template v-else-if="creatorFirst(cd)">{{ cd.title }}</template>
            <template v-else>{{ shown(cd.artist) }}</template>
          </span>
          <span v-if="shortLocation(cd)" class="small where" :class="{ todo: !cd.shelvedAt }">
            <Icon :name="cd.shelvedAt ? 'pin' : 'box'" /> {{ cd.shelvedAt ? shortLocation(cd) : t('à ranger') }}
          </span>
          <span v-if="cd.digital" class="small where"><Icon name="cloud" /> {{ digitalBadge(cd) }}</span>
        </RouterLink>
      </li>
    </ul>
    <ul v-else class="cd-list" :class="{ selecting }">
      <li
        v-for="(cd, i) in visible"
        :key="cd.id"
        v-memo="[cd, themeIdOf(cd), selected.has(cd.id), rowContext]"
        :class="{ picked: selected.has(cd.id) }"
        @pointerdown="onPressStart($event, cd.id)"
        @pointermove="onPressMove"
        @pointerup="cancelPress"
        @pointercancel="cancelPress"
        @contextmenu="onContextMenu($event, cd.id)"
        @click.capture="onItemClick($event, cd.id)"
      >
        <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="cd-row" draggable="false">
          <span v-if="selecting" class="pick" :class="{ on: selected.has(cd.id) }"><Icon v-if="selected.has(cd.id)" name="tick" /></span>
          <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" :later="i >= 12" />
          <div class="grow">
            <div v-if="creatorFirst(cd)" class="title">{{ shown(cd.artist) }}</div>
            <div v-else class="title work">{{ cd.title }}</div>
            <div class="artist">
              <span v-if="creatorFirst(cd)" class="work">{{ cd.title }}</span>{{
                [...(creatorFirst(cd) ? [''] : []), ...details(cd)].join(' · ')
              }}
            </div>
            <ScoreChips :cd="cd" />
            <div v-if="!isGame" class="small theme">
              <span class="dot" :style="{ background: themeColor(themeIdOf(cd)) }"></span>{{ themeLabel(themeIdOf(cd)) }}
            </div>
            <div v-if="shortLocation(cd)" class="small where">
              <Icon name="pin" /> {{ shortLocation(cd) }}
              <span v-if="cd.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(cd) }) }}</span>
              <span v-else class="badge badge-warn">{{ t('à ranger') }}</span>
            </div>
            <div v-else-if="layoutAppliedAtFor(currentMedia()) && !isDigitalOnly(cd)" class="small muted">
              <Icon name="box" /> {{ t('à ranger (voir la fiche)') }}
            </div>
            <span v-if="withoutBarcode(cd)" class="badge badge-info nocode">{{ t('sans code-barres') }}</span>
            <span v-if="cd.digital" class="badge badge-info nocode"><Icon name="cloud" /> {{ digitalBadge(cd) }}</span>
            <span v-if="cd.loan" class="badge badge-warn nocode">{{ t('prêté à {name}', { name: cd.loan.to }) }}</span>
            <span v-if="cd.forTrade" class="badge badge-info nocode">{{ t('à échanger') }}</span>
            <span v-if="cd.playStatus" class="badge nocode">{{ PLAY_LABELS[cd.playStatus] }}</span>
            <span v-if="inPile(cd)" class="badge badge-info nocode">{{ pileLabel(mediaOf(cd), cd.pileStatus!) }}</span>
          </div>
          <div class="side">
            <span class="score" :class="scoreClass(cd.rating)" :title="cd.rating === undefined ? t('Pas encore noté') : t('Ma note')">
              {{ cd.rating ?? '–' }}<small>/100</small>
            </span>
            <span v-if="valueOf(cd)" class="small value" :title="valueOf(cd)!.source === 'moi' ? t('Ma valeur') : t('Estimation Discogs')">
              {{ valueOf(cd)!.source === 'moi' ? '' : '≈ ' }}{{ money(valueOf(cd)!.value, valueOf(cd)!.currency) }}
            </span>
            <StatusBadge v-if="cd.status === 'a_verifier'" :status="cd.status" />
          </div>
        </RouterLink>
      </li>
    </ul>

    <p v-if="cds.length && !filtered.length" class="muted">{{ t('Aucun résultat avec ces filtres.') }}</p>
    <button v-if="filtered.length > limit" class="btn" @click="limit += 200">
      {{ t('Afficher plus ({n} restants)', { n: filtered.length - limit }) }}
    </button>
    <!-- RAWG demande un lien sur chaque page qui montre ses données. -->
    <SourceCredits :keys="cds.some((c) => c.rawgId) ? ['rawg:'] : []" />

    <div v-if="!cds.length" class="card stack">
      <p>
        <span>{{
          elsewhere.length ? t('Aucun {one} pour l’instant.', { one: media.one }) : t('Ta collection est vide pour l’instant.')
        }}</span>
      </p>
      <RouterLink to="/scan" class="btn btn-primary btn-big"
        ><Icon name="scan" /> {{ t('Scanner mes premiers {many}', { many: media.many }) }}</RouterLink
      >
      <RouterLink to="/importer" class="btn"
        ><Icon name="file-up" /> {{ t('Importer une liste (Excel, Goodreads, Letterboxd…)') }}</RouterLink
      >
      <button
        v-for="m in elsewhere"
        :key="m.id"
        type="button"
        class="btn uni-btn"
        :style="{ '--uni': `var(--uni-${m.id})`, '--vivid': `var(--tint-${m.id})` }"
        @click="saveSetting('lastMedia', m.id)"
      >
        {{ t('Voir mes {many} ({n})', { many: m.many, n: m.n }) }}
      </button>
    </div>

    <BulkActions v-if="selected.size" :items="selectedItems" :all="all" :media="media" @done="clearSelection" @note="bulkNote = $event" />
  </main>
</template>

<style scoped>
/* Sélection (appui long) : pas de sélection de texte ni de menu du navigateur sur les lignes. */
.cd-list li,
.cover-grid li {
  -webkit-touch-callout: none;
  user-select: none;
}
.sel-head {
  align-items: center;
}
.pick {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 8px;
  border: 2px solid var(--border);
  background: var(--surface);
  color: var(--primary-text);
  font-size: 0.85rem;
}
.pick.on {
  background: var(--primary);
  border-color: var(--primary);
}
.on-cover-pick {
  position: absolute;
  top: 8px;
  left: 8px;
  z-index: 2;
}
.cover-grid li {
  position: relative;
}
.picked .cd-row {
  box-shadow:
    inset 0 0 0 2px var(--primary),
    var(--shadow);
  background: var(--info-bg);
}
.picked .cover-card {
  outline: 3px solid var(--primary);
  outline-offset: 3px;
  border-radius: var(--radius-sm);
}
.with-bulk {
  padding-bottom: calc(var(--nav-height) + 110px + env(safe-area-inset-bottom));
}
.review-link {
  display: flex;
  align-items: center;
  gap: 8px;
  color: inherit;
  text-decoration: none;
  font-weight: 600;
}
.side {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
}
.score {
  font-weight: 700;
  font-size: 1.05rem;
  border-radius: 8px;
  padding: 2px 8px;
  white-space: nowrap;
}
.score small {
  font-weight: 400;
  font-size: 0.65rem;
}
.score.high {
  background: var(--ok-bg);
  color: var(--ok);
}
.score.mid {
  background: var(--info-bg, var(--surface-2));
  color: var(--info, var(--text));
}
.score.low {
  background: var(--warn-bg);
  color: var(--warn);
}
.value {
  white-space: nowrap;
  color: var(--muted);
}
.score.none {
  color: var(--muted);
}
/* Trois menus de même taille sur une ligne, libellé discret au-dessus. */
.search-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.search-row {
  position: relative;
}
.search-icon {
  position: absolute;
  left: 14px;
  color: var(--muted);
  pointer-events: none;
}
/* Champ court sur un téléphone : l'exemple se termine par « … ». */
.search-row input {
  text-overflow: ellipsis;
  min-width: 0;
  padding-left: 44px;
}
.search-row .btn {
  min-height: 46px;
  min-width: 46px;
  flex: none;
}
.active-list {
  margin: -6px 0 0;
}
.link-btn {
  border: 0;
  background: none;
  padding: 0 4px;
  color: var(--primary);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}
.controls {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.controls label {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.controls span {
  font-size: 0.72rem;
  color: var(--muted);
  padding-left: 4px;
}
.controls select {
  width: 100%;
  min-width: 0;
  padding: 7px 22px 7px 6px;
  background-position: right 5px center;
  background-size: 12px;
  font-size: 0.85rem;
  text-overflow: ellipsis;
}
.controls .on select {
  border-color: var(--accent);
  background-color: var(--accent-soft);
}
.controls .on span {
  color: var(--primary);
  font-weight: 600;
}
.theme {
  color: var(--muted);
  display: flex;
  align-items: center;
  gap: 6px;
}
.dot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  flex: none;
}
.where {
  font-weight: 600;
}
.nocode {
  margin-top: 2px;
}
.where .badge {
  margin-left: 4px;
}
.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* Pochettes : 3 par ligne sur téléphone, plus sur grand écran. */
.cover-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 16px 10px;
}
/* Tablette : pochettes plus grandes. */
@media (min-width: 700px) {
  .cover-grid {
    grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
    gap: 20px 14px;
  }
}
/* PC : pochettes un peu plus grandes, et la liste sur plusieurs colonnes pour remplir la largeur. */
@media (min-width: 1200px) {
  .cover-grid {
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: 20px 16px;
  }
  .cd-list {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(420px, 1fr));
  }
}
.cover-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: inherit;
  text-decoration: none;
  min-width: 0;
}
.cover-card .cover {
  margin-bottom: 6px;
  box-shadow: var(--shadow);
}
.cover-card .title,
.cover-card .artist,
.cover-card .where {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cover-card .artist {
  color: var(--muted);
  font-size: 0.8rem;
}
.cover-card .title {
  font-size: 0.875rem;
  font-weight: 600;
}
.cover-card .where {
  color: var(--muted);
  font-weight: 400;
}
.cover-card .where.todo {
  color: var(--warn);
  font-weight: 600;
}
.on-cover {
  position: absolute;
  top: 8px;
  left: 8px;
}
</style>
