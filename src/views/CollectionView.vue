<script setup lang="ts">
import { boardInfoText } from '../lib/boardGames'
import Icon from '../components/Icon.vue'
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import CoverImage from '../components/CoverImage.vue'
import StatusBadge from '../components/StatusBadge.vue'
import BackupReminder from '../components/BackupReminder.vue'
import ScoreChips from '../components/ScoreChips.vue'
import { externalScore } from '../lib/scores'
import { seasonsLabel } from '../lib/seasons'
import { estimatedValue, money } from '../services/prices'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, CdStatus } from '../db/types'
import { digitsOnly } from '../lib/barcode'
import { fuzzyFilter } from '../lib/fuzzy'
import { useDebounced } from '../composables/useDebounced'
import { normalizeText } from '../lib/text'
import { ownersOf, shelvedDate, withoutBarcode } from '../services/collection'
import { borrowersOf, deleteMany, lendMany, markShelved, setOwnerMany, toggleTagMany, toggleTrade } from '../services/bulk'
import { cleanTag, hasTag, tagChoices, tagCounts, tagKey } from '../lib/tags'
import { starterTags } from '../services/tags'
import { shortLocation } from '../services/layout'
import { currentMedia, layoutAppliedAtFor, rulesFor, saveSetting, settings } from '../services/settings'
import { seriesLabel } from '../classification/engine'
import { VIDEO_FORMAT_LABELS } from '../services/films'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { mediaInfo, mediaOf } from '../lib/media'
import SourceCredits from '../components/SourceCredits.vue'
import { PLAY_LABELS, gameCopyText } from '../lib/gameInfo'
import type { PileStatus, PlayStatus } from '../db/types'
import { inPile, pileLabel, pileOf, pileStatusesFor } from '../services/pile'
import { isOne, shown, plural, t } from '../i18n'

// Liste de la collection, avec recherche, filtre, tri et thème.
// (« À vérifier » est désormais un mode du Scanner.)

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
/** Seulement les fiches de l'univers en cours (CD, livres…). */
const cds = computed(() => all.value.filter((c) => mediaOf(c) === currentMedia()))
const media = computed(() => mediaInfo(currentMedia()))

const search = ref('')
// « Voir les N » depuis la recherche de l'accueil : la même recherche, ici.
const route = useRoute()
watch(
  () => route.query.q,
  (q, old) => {
    if (typeof q === 'string') search.value = q
    // Onglet Collection touché après « Voir les N » : la liste complète revient.
    else if (typeof old === 'string') search.value = ''
  },
  { immediate: true },
)
// La liste suit la recherche après une courte pause de frappe : pas de saccade sur une grosse collection.
// (Après la recherche reçue de l'accueil, pour l'afficher tout de suite.)
const query = useDebounced(search)
/** Un seul filtre : statut de la fiche (identifié, à vérifier, manuel), sans code-barres, ou état du rangement. */
const filter = ref<
  | CdStatus
  | 'tous'
  | 'sansCode'
  | 'aRanger'
  | 'ranges'
  | 'pretes'
  | 'echange'
  | `jeu:${PlayStatus}`
  | `pile:${PileStatus}`
  | `tag:${string}`
>('tous')
const sort = ref<'artiste' | 'recent' | 'rangement' | 'note' | 'prix' | 'avis'>('artiste')
/** Tri décroissant ; les objets sans valeur à la fin, par titre. */
const byDesc = (x: number | undefined, y: number | undefined) => (y ?? -Infinity) - (x ?? -Infinity)
/** Couleur de ma note : verte à partir de 80, bleue de 50 à 79, orange en dessous ; grise sans note. */
const scoreClass = (r: number | undefined) => (r === undefined ? 'none' : r >= 80 ? 'high' : r >= 50 ? 'mid' : 'low')
const themeFilter = ref<string>('tous')

// Thèmes (nom et couleur) attribués lors du dernier classement appliqué.
const themeList = computed(() => rulesFor(currentMedia()).themes)
const themes = computed(() => new Map(themeList.value.map((t) => [t.id, t])))
const isBook = computed(() => currentMedia() === 'livre')
const isVideo = computed(() => currentMedia() === 'video')
const isGame = computed(() => currentMedia() === 'jeu')
const isBoard = computed(() => currentMedia() === 'societe')
const themeLabel = (id: string | undefined) => (id ? (themes.value.get(id)?.name ?? t('À classer')) : '')
const themeColor = (id: string | undefined) => (id ? (themes.value.get(id)?.color ?? '#9aa0a6') : 'transparent')

const counts = computed(() => {
  const c = { tous: cds.value.length, identifie: 0, a_verifier: 0, manuel: 0, sansCode: 0, aRanger: 0, ranges: 0, pretes: 0, echange: 0 }
  const play: Partial<Record<PlayStatus, number>> = {}
  const pile: Partial<Record<PileStatus, number>> = {}
  for (const cd of cds.value) {
    const p = pileOf(cd)
    if (p) pile[p] = (pile[p] ?? 0) + 1
    c[cd.status]++
    if (cd.loan) c.pretes++
    if (cd.forTrade) c.echange++
    if (cd.playStatus) play[cd.playStatus] = (play[cd.playStatus] ?? 0) + 1
    if (withoutBarcode(cd)) c.sansCode++
    if (cd.shelvedAt) c.ranges++
    else c.aRanger++
  }
  return { ...c, play, pile }
})
/** Livres et films : où j'en suis (« Ma pile »). */
const pileKeys = computed(() => pileStatusesFor(currentMedia()))
const playKeys = Object.keys(PLAY_LABELS) as PlayStatus[]
/** Étiquettes de cet univers, avec leur nombre d'objets (groupe « Étiquettes » du filtre). */
const tagList = computed(() => tagCounts(cds.value))

// Texte de recherche de chaque CD, préparé une seule fois (et non à chaque lettre tapée).
const haystacks = computed(
  () =>
    new Map(
      cds.value.map((cd) => [
        cd.id,
        normalizeText(
          [
            cd.artist,
            cd.artistSort,
            cd.title,
            cd.series,
            cd.label,
            ...cd.genres,
            ...cd.styles,
            cd.year,
            ...(cd.contents ?? []),
            ...(cd.tags ?? []),
          ].join(' '),
        ),
      ]),
    ),
)

const filtered = computed(() => {
  const f = filter.value
  const q = normalizeText(query.value)
  const qDigits = digitsOnly(query.value)
  let list =
    f === 'tous'
      ? cds.value
      : f === 'sansCode'
        ? cds.value.filter(withoutBarcode)
        : f === 'aRanger'
          ? cds.value.filter((cd) => !cd.shelvedAt)
          : f === 'ranges'
            ? cds.value.filter((cd) => !!cd.shelvedAt)
            : f === 'pretes'
              ? cds.value.filter((cd) => !!cd.loan)
              : f === 'echange'
                ? cds.value.filter((cd) => !!cd.forTrade)
                : f.startsWith('jeu:')
                  ? cds.value.filter((cd) => `jeu:${cd.playStatus}` === f)
                  : f.startsWith('pile:')
                    ? cds.value.filter((cd) => `pile:${pileOf(cd)}` === f)
                    : f.startsWith('tag:')
                      ? cds.value.filter((cd) => hasTag(cd, f.slice(4)))
                      : cds.value.filter((cd) => cd.status === f)
  if (themeFilter.value !== 'tous') list = list.filter((cd) => (cd.themeId ?? 'aucun') === themeFilter.value)
  if (q) {
    // Un code-barres tapé (au moins 5 chiffres) : recherche directe sur le code.
    const byCode = qDigits.length >= 5 ? list.filter((cd) => cd.barcode?.includes(qDigits)) : []
    // Sinon recherche tolérante (fautes de frappe, accents) sur l'artiste, le titre, le label, les genres…
    // Avec le tri par défaut, les meilleures correspondances d'abord ; avec un autre tri (prix, note…), ce tri-là.
    const found = byCode.length ? byCode : fuzzyFilter(list, query.value, (cd) => haystacks.value.get(cd.id) ?? '')
    return sort.value === 'artiste' ? found : sorted(found)
  }
  return sorted(list)
})

function sorted(list: Cd[]): Cd[] {
  return [...list].sort((a, b) =>
    sort.value === 'recent'
      ? b.createdAt - a.createdAt
      : sort.value === 'note'
        ? (b.rating ?? -1) - (a.rating ?? -1) || a.title.localeCompare(b.title, 'fr')
        : sort.value === 'prix'
          ? byDesc(estimatedValue(a)?.value, estimatedValue(b)?.value) || a.title.localeCompare(b.title, 'fr')
          : sort.value === 'avis'
            ? byDesc(externalScore(a), externalScore(b)) || a.title.localeCompare(b.title, 'fr')
            : sort.value === 'rangement'
              ? (a.shelfOrder ?? Infinity) - (b.shelfOrder ?? Infinity)
              : a.artistSort.localeCompare(b.artistSort, 'fr', { sensitivity: 'base' }) ||
                (a.year ?? 0) - (b.year ?? 0) ||
                a.title.localeCompare(b.title, 'fr'),
  )
}

// --- Filtre, tri et thème repliés derrière le bouton « Filtres » ---
const controlsOpen = ref(false)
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
  ...Object.fromEntries(playKeys.map((k) => [`jeu:${k}`, PLAY_LABELS[k]])),
  ...Object.fromEntries(pileKeys.value.map((k) => [`pile:${k}`, pileLabel(currentMedia(), k)])),
}))
const SORT_LABELS = computed<Record<string, string>>(() => ({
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
  if (sort.value !== 'artiste') parts.push(t('Tri : {name}', { name: SORT_LABELS.value[sort.value] }))
  if (themeFilter.value !== 'tous')
    parts.push(
      t('Thème : {name}', {
        name:
          themeFilter.value === 'aucun'
            ? t('Pas classés')
            : themeFilter.value === 'a_classer'
              ? t('À classer')
              : themeLabel(themeFilter.value),
      }),
    )
  return parts
})
const activeCount = computed(() => activeParts.value.length)
const activeSummary = computed(() => activeParts.value.join(' · '))
function clearControls() {
  filter.value = 'tous'
  sort.value = 'artiste'
  themeFilter.value = 'tous'
}

// Affichage progressif : 100 CD d'abord, puis « afficher plus » (fluide même avec 750 CD).
const limit = ref(100)
const visible = computed(() => filtered.value.slice(0, limit.value))
/** Grandes pochettes : livres et films en format portrait, disques et jeux presque carrés. */
const coverRatio = computed(() =>
  media.value.id === 'cd' || media.value.id === 'societe' ? '1' : media.value.id === 'jeu' ? '5 / 6' : '2 / 3',
)
/** Valeur de chaque objet (la mienne, sinon l'estimation Discogs). */
const valueOf = (cd: Cd) => estimatedValue(cd)

// --- Sélection de plusieurs objets (2.0, lot C, option A) : appui long sur une ligne, puis actions groupées. ---
const selected = ref(new Set<string>())
const selecting = computed(() => selected.value.size > 0)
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
  moreOpen.value = false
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

/** « 3 jeux », « 1 livre »… pour les messages d'annulation. */
const items = (n: number) => (isOne(n) ? media.value.one : media.value.many)
async function doShelve() {
  const n = await markShelved(selectedItems.value, (k) => plural(k, '{n} {item} noté rangé', '{n} {item} notés rangés', { item: items(k) }))
  if (n) clearSelection()
  else bulkNote.value = t('Aucun n’a encore de place : calcule les places dans Rangement.')
}
async function doTrade() {
  await toggleTrade(selectedItems.value, (k, on) =>
    on
      ? plural(k, '{n} {item} à échanger', '{n} {item} à échanger', { item: items(k) })
      : plural(k, '{n} {item} retiré des échanges', '{n} {item} retirés des échanges', { item: items(k) }),
  )
  clearSelection()
}
/** Menu « Plus » de la barre de sélection : Étiquette, Supprimer. */
const moreOpen = ref(false)
function toggleMore() {
  moreOpen.value = !moreOpen.value
}
async function doDelete() {
  moreOpen.value = false
  await deleteMany(selectedItems.value, (k) => plural(k, '{n} {item} supprimé', '{n} {item} supprimés', { item: items(k) }))
  clearSelection()
}

// Petit volet « À qui » / « Prêter » : prénoms déjà utilisés en un appui, ou un nouveau.
const sheet = ref<HTMLDialogElement>()
const sheetMode = ref<'owner' | 'loan' | 'tags'>('owner')
const sheetName = ref('')
const owners = computed(() => ownersOf(all.value))
const borrowers = computed(() => borrowersOf(all.value))
const someLent = computed(() => selectedItems.value.some((cd) => cd.loan))
function openSheet(mode: 'owner' | 'loan' | 'tags') {
  moreOpen.value = false
  sheetMode.value = mode
  sheetName.value = ''
  sheet.value?.showModal()
}
function closeSheet() {
  sheet.value?.close()
}
function onSheetBackdrop(e: MouseEvent) {
  if (e.target === sheet.value) closeSheet()
}
async function applyOwner(name: string) {
  closeSheet()
  await setOwnerMany(selectedItems.value, name, (k) =>
    name.trim()
      ? plural(k, '{n} {item} à {name}', '{n} {item} à {name}', { item: items(k), name: name.trim() })
      : plural(k, '{n} {item} en commun', '{n} {item} en commun', { item: items(k) }),
  )
  clearSelection()
}
async function applyLoan(name: string) {
  closeSheet()
  await lendMany(selectedItems.value, name, (k) =>
    name.trim()
      ? plural(k, '{n} {item} prêté à {name}', '{n} {item} prêtés à {name}', { item: items(k), name: name.trim() })
      : plural(k, '{n} {item} rendu', '{n} {item} rendus', { item: items(k) }),
  )
  clearSelection()
}
// Étiquettes de la sélection : toutes mes étiquettes (tous univers) puis des idées ; un appui ajoute ou retire.
const sheetTags = computed(() =>
  tagChoices(
    tagCounts(all.value).map((x) => x.name),
    starterTags(),
  ),
)
/** Nombre d'objets sélectionnés qui portent l'étiquette. */
const taggedCount = (tag: string) => selectedItems.value.filter((cd) => hasTag(cd, tag)).length
async function applyTag(tag: string, force?: boolean) {
  const name = cleanTag(tag)
  if (!name) return
  sheetName.value = ''
  // Le volet reste ouvert : on peut mettre plusieurs étiquettes de suite à la même sélection.
  await toggleTagMany(
    selectedItems.value,
    name,
    (k, on) =>
      on
        ? plural(k, '« {tag} » ajoutée à {n} {item}', '« {tag} » ajoutée à {n} {item}', { item: items(k), tag: name })
        : plural(k, '« {tag} » retirée de {n} {item}', '« {tag} » retirée de {n} {item}', { item: items(k), tag: name }),
    force,
  )
}
function submitSheet() {
  if (!sheetName.value.trim()) return
  if (sheetMode.value === 'tags') void applyTag(sheetName.value, true)
  else if (sheetMode.value === 'owner') void applyOwner(sheetName.value)
  else void applyLoan(sheetName.value)
}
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
    <!-- Titre, avec les statistiques et la bascule liste / pochettes sur la même ligne. -->
    <div v-else class="title-row">
      <h1 class="grow">{{ t('Mes {many}', { many: media.many }) }}</h1>
      <RouterLink
        v-if="cds.length"
        :to="{ path: '/statistiques', query: { univers: media.id } }"
        class="btn btn-small stats-link"
        :aria-label="t('Stats')"
        ><Icon name="chart" /><span class="stats-text"> {{ t('Stats') }}</span></RouterLink
      >
      <div v-if="cds.length" class="segmented" role="radiogroup" :aria-label="t('Affichage')">
        <button
          type="button"
          role="radio"
          :aria-checked="settings.collectionView === 'liste'"
          :aria-label="t('Liste')"
          :class="{ on: settings.collectionView === 'liste' }"
          @click="saveSetting('collectionView', 'liste')"
        >
          <Icon name="list" />
        </button>
        <button
          type="button"
          role="radio"
          :aria-checked="settings.collectionView === 'pochettes'"
          :aria-label="t('Pochettes')"
          :class="{ on: settings.collectionView === 'pochettes' }"
          @click="saveSetting('collectionView', 'pochettes')"
        >
          <Icon name="grid" />
        </button>
      </div>
    </div>
    <BackupReminder />
    <p v-if="bulkNote" class="notice notice-warn" role="status">{{ bulkNote }}</p>
    <RouterLink v-if="counts.a_verifier" to="/a-verifier" class="notice notice-warn review-link">
      <Icon name="search" />
      <span class="grow">{{ plural(counts.a_verifier, '{n} fiche à vérifier', '{n} fiches à vérifier') }}</span>
      <span aria-hidden="true">→</span>
    </RouterLink>

    <!-- Recherche et bouton « Filtres » sur une ligne ; filtre, tri et thème repliés (revue du 17/12/2026). -->
    <div v-if="!media.comingInStep" class="search-row">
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
    </div>
    <p v-if="activeCount && !controlsOpen" class="small muted active-list">
      {{ activeSummary }}
      <button type="button" class="link-btn" @click="clearControls">{{ t('Effacer') }}</button>
    </p>

    <!-- Filtre, tri et thème : trois menus identiques sur une ligne ; celui qui n'est pas « par défaut » est surligné. -->
    <div v-if="!media.comingInStep && cds.length" v-show="controlsOpen" id="collection-controls" class="controls">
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
      <label :class="{ on: sort !== 'artiste' }">
        <span>{{ t('Tri') }}</span>
        <select v-model="sort">
          <option value="artiste">
            {{ isBook ? t('Auteur') : isVideo ? t('Réalisateur') : isGame || isBoard ? t('Éditeur') : t('Artiste') }}
          </option>
          <option value="recent">{{ t('Derniers ajouts') }}</option>
          <option value="note">{{ t('Ma note') }}</option>
          <option value="avis">{{ t('Avis extérieurs') }}</option>
          <option value="prix">{{ t('Prix') }}</option>
          <option value="rangement">{{ t('Ordre de rangement') }}</option>
        </select>
      </label>
      <label :class="{ on: themeFilter !== 'tous' }">
        <span>{{ t('Thème') }}</span>
        <select v-model="themeFilter">
          <option value="tous">{{ t('Tous') }}</option>
          <option v-for="th in themeList" :key="th.id" :value="th.id">{{ th.name }}</option>
          <option value="a_classer">{{ t('À classer') }}</option>
          <option value="aucun">{{ t('Pas classés') }}</option>
        </select>
      </label>
    </div>

    <ul v-if="settings.collectionView === 'pochettes'" class="cover-grid" :class="{ selecting }">
      <li
        v-for="cd in visible"
        :key="cd.id"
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
          <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" fill :ratio="coverRatio" />
          <StatusBadge v-if="cd.status === 'a_verifier'" :status="cd.status" class="on-cover" />
          <strong class="title">{{ cd.title }}</strong>
          <span class="artist">
            <template v-if="cd.media === 'jeu'">{{ platformLabel(cd.platform) }}</template>
            <template v-else>{{ shown(cd.artist) }}</template>
          </span>
          <span v-if="shortLocation(cd)" class="small where" :class="{ todo: !cd.shelvedAt }">
            <Icon :name="cd.shelvedAt ? 'pin' : 'box'" /> {{ cd.shelvedAt ? shortLocation(cd) : t('à ranger') }}
          </span>
        </RouterLink>
      </li>
    </ul>
    <ul v-else class="cd-list" :class="{ selecting }">
      <li
        v-for="cd in visible"
        :key="cd.id"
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
          <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" />
          <div class="grow">
            <div class="title">{{ cd.title }}</div>
            <div class="artist">
              <template v-if="cd.media === 'jeu'"
                >{{ platformLabel(cd.platform) }}<template v-if="gameCopyText(cd)"> ({{ gameCopyText(cd) }})</template> ·
              </template>
              <template v-if="cd.media === 'societe' && boardInfoText(cd)">{{ boardInfoText(cd) }} · </template>
              <template v-if="cd.isExpansion">{{ t('Extension') }} · </template>
              <template v-if="cd.videoFormat">{{ VIDEO_FORMAT_LABELS[cd.videoFormat] }} · </template>
              <template v-if="cd.musicFormat">{{ MUSIC_FORMAT_LABELS[cd.musicFormat] }} · </template>
              <template v-if="cd.boxSet && cd.seasons?.length"
                >{{ t('Coffret {seasons}', { seasons: seasonsLabel(cd.seasons) }) }} ·
              </template>
              <template v-else-if="cd.boxSet"
                >{{ cd.contents?.length ? plural(cd.contents.length, 'Coffret de {n} film', 'Coffret de {n} films') : t('Coffret') }} ·
              </template>
              <template v-if="cd.series && !cd.videoFormat"
                >{{ seriesLabel(cd.series) }}<template v-if="cd.volume"> {{ cd.volume }}</template> ·
              </template>
              {{ shown(cd.artist) }}<template v-if="cd.year"> · {{ cd.year }}</template>
              <template v-if="cd.genres.length"> · {{ cd.genres.join(', ') }}</template>
            </div>
            <ScoreChips :cd="cd" />
            <div v-if="cd.themeId" class="small theme">
              <span class="dot" :style="{ background: themeColor(cd.themeId) }"></span>{{ themeLabel(cd.themeId) }}
            </div>
            <div v-if="shortLocation(cd)" class="small where">
              <Icon name="pin" /> {{ shortLocation(cd) }}
              <span v-if="cd.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(cd) }) }}</span>
              <span v-else class="badge badge-warn">{{ t('à ranger') }}</span>
            </div>
            <div v-else-if="layoutAppliedAtFor(currentMedia())" class="small muted">
              <Icon name="box" /> {{ t('à ranger (voir la fiche)') }}
            </div>
            <span v-if="withoutBarcode(cd)" class="badge badge-info nocode">{{ t('sans code-barres') }}</span>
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

    <div v-if="!cds.length && media.comingInStep" class="card stack">
      <p>
        <Icon :name="media.icon" />
        {{
          t('L’univers {label} arrive à l’étape {step} de la version 2.', {
            label: media.label,
            step: media.comingInStep,
          })
        }}
      </p>
      <RouterLink to="/" class="btn">{{ t('← Choisir un autre univers') }}</RouterLink>
    </div>
    <div v-else-if="!cds.length" class="card stack">
      <p>{{ t('Ta collection est vide pour l’instant.') }}</p>
      <RouterLink to="/scan" class="btn btn-primary btn-big"
        ><Icon name="scan" /> {{ t('Scanner mes premiers {many}', { many: media.many }) }}</RouterLink
      >
      <RouterLink to="/importer" class="btn"
        ><Icon name="file-up" /> {{ t('Importer une liste (Excel, Goodreads, Letterboxd…)') }}</RouterLink
      >
    </div>

    <!-- Actions sur la sélection : au-dessus de la barre de navigation. -->
    <nav v-if="selecting" class="bulk-bar" :aria-label="t('Actions sur la sélection')">
      <button type="button" @click="doShelve">
        <Icon name="pin" /><span>{{ t('Rangé') }}</span>
      </button>
      <button type="button" @click="openSheet('owner')">
        <Icon name="user" /><span>{{ t('À qui') }}</span>
      </button>
      <button type="button" @click="doTrade">
        <Icon name="repeat" /><span>{{ t('Échanger') }}</span>
      </button>
      <button type="button" @click="openSheet('loan')">
        <Icon name="lend" /><span>{{ t('Prêter') }}</span>
      </button>
      <button type="button" :aria-expanded="moreOpen" @click="toggleMore">
        <Icon name="more" /><span>{{ t('Plus') }}</span>
      </button>
      <div v-if="moreOpen" class="more-menu" role="menu">
        <button type="button" role="menuitem" @click="openSheet('tags')"><Icon name="tag" /> {{ t('Étiquette…') }}</button>
        <button type="button" role="menuitem" class="danger" @click="doDelete"><Icon name="trash" /> {{ t('Supprimer') }}</button>
      </div>
    </nav>

    <dialog ref="sheet" class="sheet" @click="onSheetBackdrop">
      <form class="stack sheet-inner" @submit.prevent="submitSheet">
        <div class="row">
          <strong class="grow">
            {{
              sheetMode === 'owner'
                ? t('À qui ? ({n})', { n: selected.size })
                : sheetMode === 'tags'
                  ? t('Étiquettes ({n})', { n: selected.size })
                  : plural(selected.size, 'Prêter {n} {item}', 'Prêter {n} {item}', { item: items(selected.size) })
            }}
          </strong>
          <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="closeSheet"><Icon name="close" /></button>
        </div>
        <div class="chips sheet-chips">
          <template v-if="sheetMode === 'tags'">
            <button
              v-for="tg in sheetTags"
              :key="tagKey(tg)"
              type="button"
              class="chip"
              :class="{ active: taggedCount(tg) === selected.size, partial: taggedCount(tg) > 0 && taggedCount(tg) < selected.size }"
              :aria-pressed="taggedCount(tg) === selected.size"
              @click="applyTag(tg)"
            >
              <Icon v-if="taggedCount(tg) === selected.size" name="tick" /> {{ tg
              }}<template v-if="taggedCount(tg) && taggedCount(tg) < selected.size"> · {{ taggedCount(tg) }}/{{ selected.size }}</template>
            </button>
          </template>
          <template v-else-if="sheetMode === 'owner'">
            <button type="button" class="chip" @click="applyOwner('')">{{ t('Commun') }}</button>
            <button v-for="o in owners" :key="o" type="button" class="chip" @click="applyOwner(o)">{{ o }}</button>
          </template>
          <template v-else>
            <button v-for="b in borrowers" :key="b" type="button" class="chip" @click="applyLoan(b)">{{ b }}</button>
          </template>
        </div>
        <div class="row">
          <input
            v-model="sheetName"
            class="grow"
            type="text"
            autocomplete="off"
            enterkeyhint="done"
            :maxlength="sheetMode === 'tags' ? 30 : undefined"
            :placeholder="sheetMode === 'tags' ? t('Nouvelle étiquette') : sheetMode === 'owner' ? t('Autre prénom') : t('À qui ?')"
            :aria-label="sheetMode === 'tags' ? t('Nouvelle étiquette') : sheetMode === 'owner' ? t('Autre prénom') : t('À qui ?')"
          />
          <button type="submit" class="btn btn-primary" :disabled="!sheetName.trim()">{{ t('OK') }}</button>
        </div>
        <button v-if="sheetMode === 'loan' && someLent" type="button" class="btn" @click="applyLoan('')">
          <Icon name="undo" /> {{ t('Rendus') }}
        </button>
      </form>
    </dialog>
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
.bulk-bar {
  position: fixed;
  left: 12px;
  right: 12px;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 10px);
  z-index: 40;
  max-width: 560px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  padding: 6px;
  border-radius: var(--radius-sm);
  background: var(--primary);
  box-shadow: var(--shadow-strong);
}
.bulk-bar button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-height: 54px;
  padding: 6px 2px;
  border: 0;
  border-radius: 10px;
  background: none;
  color: var(--primary-text);
  font: inherit;
  font-size: 0.72rem;
  cursor: pointer;
}
.bulk-bar button :deep(svg) {
  font-size: 1.25rem;
}
.bulk-bar button:active {
  background: rgb(255 255 255 / 14%);
}
.sheet {
  width: min(92vw, 26rem);
  padding: 0;
  border: 0;
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);
}
.sheet::backdrop {
  background: rgba(10, 14, 24, 0.55);
}
.sheet-inner {
  padding: 16px;
}
.sheet-chips {
  flex-wrap: wrap;
}
.sheet-chips .chip.partial {
  border-color: var(--primary);
}
.more-menu {
  position: absolute;
  right: 6px;
  bottom: calc(100% + 8px);
  min-width: 190px;
  padding: 6px 0;
  border-radius: 12px;
  background: var(--surface);
  box-shadow: var(--shadow-strong);
}
.bulk-bar .more-menu button {
  flex-direction: row;
  justify-content: flex-start;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 10px 16px;
  border-radius: 0;
  color: var(--text);
  font-size: 1rem;
}
.bulk-bar .more-menu button.danger {
  color: var(--danger);
}
.sheet-chips:empty {
  display: none;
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
.search-row input {
  min-width: 0;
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
.title-row h1 {
  margin: 0;
  min-width: 0;
}
/* Téléphone étroit : « Stats » réduit à son icône, pour que le titre tienne sur une ligne. */
@media (max-width: 400px) {
  .stats-text {
    display: none;
  }
}
.title-row .segmented button {
  min-height: 32px;
  padding: 0 10px;
}
/* Grandes pochettes : 2 par ligne sur téléphone, plus sur grand écran. */
.cover-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 16px 12px;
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
  font-size: 0.85rem;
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
