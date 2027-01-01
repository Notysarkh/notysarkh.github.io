<script setup lang="ts">
import { useMood } from '../services/mood'
import Icon from './Icon.vue'
import { computed, ref, watch } from 'vue'
import type { Candidate, MusicFormat, Platform, ScanItem, VideoFormat } from '../db/types'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { BOOK_KIND_LABELS, FORMAT_LABELS } from '../lib/formats'
import { VIDEO_FORMAT_LABELS } from '../services/films'
import { CONFIDENCE_THRESHOLD } from '../services/identify'
import {
  chooseCandidate,
  dropScan,
  finalDraft,
  isBookScan,
  isReady,
  needsAction,
  retryErrors,
  searchInUniverse,
  setInclude,
  setScanPlatform,
  setScanSupport,
  useSearchResult,
} from '../services/scanQueue'
import { searchBooks } from '../services/books'
import { searchFilms } from '../services/films'
import { searchGames } from '../services/games'
import { boardInfoText, boardSearchLink } from '../lib/boardGames'
import { searchBoardGames } from '../services/boardSearch'
import { searchByText } from '../services/identify'
import { settings } from '../services/settings'
import { platformLabel } from '../lib/platforms'
import CoverImage from './CoverImage.vue'
import ReaderSwitch from './ReaderSwitch.vue'
import PlatformSelect from './PlatformSelect.vue'
import { readerReady, readPhoto } from '../services/photoReader'
import { shrinkPhoto } from '../lib/image'
import PhotoCapture from './PhotoCapture.vue'
import { sourceLabel } from '../lib/sources'
import SourceCredits from './SourceCredits.vue'
import { mediaInfo } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import { shown, t } from '../i18n'
import { yearText } from '../lib/yearText'

// Un code-barres dans la file d'attente, avec son état et les actions possibles.

const props = defineProps<{
  item: ScanItem
  /** Albums (release groups) déjà présents dans la collection, pour signaler une autre édition. */
  ownedAlbums: Set<string>
}>()

// La fiche telle qu'elle sera ajoutée (tient compte de ton choix éventuel).
const draft = computed(() => finalDraft(props.item))

// Trouvé sans souci : une seule ligne (touche pour corriger). Un élément à traiter reste déplié.
const compact = computed(() => isReady(props.item) && !needsAction(props.item) && !otherEdition.value)
const open = ref(false)
const keyAsked = ref(false)
function toggleOpen() {
  if (compact.value) open.value = !open.value
}

const stateInfo = computed(() => {
  switch (props.item.state) {
    case 'en_attente':
      return { cls: 'badge-info', text: t('En attente') }
    case 'recherche':
      return { cls: 'badge-info', text: t('Recherche…') }
    case 'trouve':
      if (!isReady(props.item)) return { cls: 'badge-info', text: t('Finalisation…') }
      return (draft.value?.confidence ?? 0) >= CONFIDENCE_THRESHOLD
        ? { cls: 'badge-ok', text: t('Trouvé') }
        : { cls: 'badge-warn', text: t('Douteux') }
    case 'a_choisir':
      return { cls: 'badge-warn', text: t('À choisir') }
    case 'introuvable':
      return { cls: 'badge-danger', text: t('Introuvable') }
    default:
      return { cls: 'badge-danger', text: t('Erreur') }
  }
})

// --- Code introuvable : recherche par titre directement dans la file ---
const media = computed(() => (isBookScan(props.item) ? 'livre' : (props.item.media ?? 'cd')))
const query = ref(props.item.hint ?? '')
// Nom de produit trouvé pendant l'identification (film ou jeu US / UK) : la recherche par titre est pré-remplie.
watch(
  () => props.item.hint,
  (h) => {
    if (h && !query.value) query.value = h
  },
)
/** Auteur (livres) ou artiste (CD). */
const who = ref('')
const searchPlatform = ref<Platform | undefined>(props.item.platform ?? (settings.scanPlatform || undefined))
/** Films et musique : le support (un film inconnu n'est pas forcément un DVD). */
const searchSupport = ref<string>(props.item.media === 'video' ? 'dvd' : 'cd')
const supportLabels = computed<Record<string, string>>(() => (media.value === 'video' ? VIDEO_FORMAT_LABELS : MUSIC_FORMAT_LABELS))
const hasSupport = computed(() => media.value === 'video' || media.value === 'cd')
const currentSupport = computed(() => (media.value === 'video' ? (draft.value?.videoFormat ?? 'dvd') : (draft.value?.musicFormat ?? 'cd')))
// Mauvais univers (un DVD scanné dans Musique) : le code se cherche ailleurs d'un appui. Pas pour un ISBN, toujours un
// livre, ni pour un objet qui attend déjà à sa place sur une étagère de cet univers.
const universes = useUniverseOrder()
const otherUniverses = computed(() =>
  props.item.placeAt || isBookScan({ barcode: props.item.barcode, media: 'cd' }) ? [] : universes.value.filter((m) => m.id !== media.value),
)
watch(media, (m) => {
  results.value = null
  searchError.value = ''
  query.value = props.item.hint ?? ''
  who.value = ''
  searchSupport.value = m === 'video' ? 'dvd' : 'cd'
  searchPlatform.value = props.item.platform ?? (settings.scanPlatform || undefined)
})
/** « la jaquette », « la couverture », « la pochette ». */
const photoLabel = computed(() =>
  media.value === 'livre'
    ? t('Lire la couverture (photo)')
    : media.value === 'societe'
      ? t('Lire la boîte (photo)')
      : media.value === 'cd'
        ? t('Lire la pochette (photo)')
        : t('Lire la jaquette (photo)'),
)
const results = ref<Candidate[] | null>(null)
const searching = ref(false)
const searchError = ref('')
const picking = ref('')

async function searchTitle() {
  if (!query.value.trim() && !who.value.trim()) {
    searchError.value = t('Tape d’abord un titre.')
    return
  }
  searching.value = true
  searchError.value = ''
  try {
    if (media.value === 'jeu') results.value = await searchGames(query.value, searchPlatform.value)
    else if (media.value === 'video') results.value = await searchFilms(query.value)
    else if (media.value === 'societe') results.value = await searchBoardGames(query.value, who.value, {}, 'high', props.item.barcode)
    else if (media.value === 'livre') results.value = await searchBooks(query.value, who.value)
    else results.value = (await searchByText(who.value, query.value)).candidates
  } catch (e) {
    searchError.value = e instanceof Error ? t(e.message) : t('Recherche impossible pour le moment.')
  } finally {
    searching.value = false
  }
}
/** Jeu au code-barres inconnu : le lecteur choisi lit la jaquette, puis la recherche se lance avec le titre lu. */
const readingPhoto = ref(false)
/** Photo de la boîte d'un jeu de société : image de la fiche si aucune n'est trouvée en ligne. */
const boxPhoto = ref<string>()
async function readCover(photo: string) {
  readingPhoto.value = true
  searchError.value = ''
  try {
    const m = media.value
    const [g] = await readPhoto(photo, m, m === 'jeu' ? searchPlatform.value : undefined)
    if (!g) {
      searchError.value = t('Rien de reconnu sur la photo : tape le titre.')
      return
    }
    query.value = g.title
    // Jeu de société : ce qui est lu sur la boîte fait la fiche (joueurs, durée, âge compris).
    if (m === 'societe') {
      boxPhoto.value = await shrinkPhoto(photo, 320)
      if (g.creator) who.value = g.creator
      searching.value = true
      try {
        results.value = await searchBoardGames(g.title, g.creator, g.board, 'high', props.item.barcode)
      } finally {
        searching.value = false
      }
      return
    }
    // Auteur (livres) ou artiste (musique) lus sur la couverture ; console (jeux) ; support (films, musique).
    if ((m === 'livre' || m === 'cd') && g.creator && !/^compilation$/i.test(g.creator)) who.value = g.creator
    if (g.platform) searchPlatform.value = g.platform
    if (g.support) searchSupport.value = g.support
    await searchTitle()
  } catch (e) {
    searchError.value = e instanceof Error ? t(e.message) : t('Lecture de la photo impossible.')
  } finally {
    readingPhoto.value = false
  }
}

async function pick(c: Candidate) {
  picking.value = c.key
  try {
    await useSearchResult(
      props.item.id,
      c,
      searchPlatform.value,
      hasSupport.value ? (searchSupport.value as VideoFormat | MusicFormat) : undefined,
      undefined,
      media.value === 'societe' ? boxPhoto.value : undefined,
    )
    results.value = null
  } finally {
    picking.value = ''
  }
}
const sourceOf = sourceLabel
const placeholder = computed(() =>
  media.value === 'jeu' || media.value === 'societe'
    ? t('Titre du jeu')
    : media.value === 'video'
      ? t('Titre du film ou de la série')
      : media.value === 'livre'
        ? t('Titre du livre')
        : t('Titre de l’album'),
)

const otherEdition = computed(
  () => !props.item.duplicateOfIds.length && !!draft.value?.mbReleaseGroupId && props.ownedAlbums.has(draft.value.mbReleaseGroupId),
)
useMood(() => searching.value && 'search')
</script>

<template>
  <li class="item card" :class="{ compact: compact && !open }">
    <div class="row top">
      <input
        v-if="item.state === 'trouve'"
        type="checkbox"
        :checked="item.include"
        :aria-label="item.include ? t('Ne pas l’ajouter à la collection') : t('L’ajouter à la collection')"
        @change="setInclude(item.id, ($event.target as HTMLInputElement).checked)"
      />
      <CoverImage :urls="draft?.coverUrls" :label="draft?.title" :size="compact && !open ? 40 : 56" />
      <component
        :is="compact ? 'button' : 'div'"
        class="grow main"
        v-bind="compact ? { type: 'button', 'aria-expanded': open, title: t('Corriger') } : {}"
        @click="toggleOpen"
      >
        <div class="title">{{ draft?.title ?? t('Code {code}', { code: item.barcode }) }}</div>
        <div class="muted small">
          <template v-if="draft">
            {{ shown(draft.artist) }}<template v-if="draft.year"> · {{ draft.year }}</template>
            <template v-if="draft.media === 'jeu'"> · {{ draft.platform ? platformLabel(draft.platform) : t('Console ?') }}</template>
            <template v-else-if="draft.media === 'video'">
              · {{ VIDEO_FORMAT_LABELS[draft.videoFormat ?? 'dvd']
              }}<template v-if="draft.discCount > 1"> × {{ draft.discCount }}</template></template
            >
            <template v-else-if="draft.media === 'societe'"
              ><template v-if="boardInfoText(draft)"> · {{ boardInfoText(draft) }}</template></template
            >
            <template v-else-if="draft.media === 'livre'">
              · {{ BOOK_KIND_LABELS[draft.bookKind ?? 'livre'] }}<template v-if="draft.label"> · {{ draft.label }}</template></template
            >
            <template v-else> · {{ FORMAT_LABELS[draft.format] }}</template>
          </template>
        </div>
      </component>
      <span class="badge" :class="stateInfo.cls">{{ stateInfo.text }}</span>
    </div>

    <template v-if="!compact || open">
      <p v-if="item.duplicateOfIds.length" class="notice notice-warn small">
        {{ t('Déjà dans ta collection (coche pour un 2e exemplaire).') }}
      </p>
      <p v-else-if="otherEdition" class="notice small">{{ t('Tu as déjà cet album dans une autre édition.') }}</p>
      <label
        v-if="draft?.media === 'jeu' && (item.state === 'trouve' || item.state === 'a_choisir') && !draft.platform"
        class="field small"
      >
        {{ t('Console ?') }}
        <PlatformSelect :model-value="undefined" @update:model-value="$event && setScanPlatform(item.id, $event)" />
      </label>
      <label v-if="hasSupport && draft && (item.state === 'trouve' || item.state === 'a_choisir')" class="row small support">
        {{ t('Support :') }}
        <select
          :value="currentSupport"
          :aria-label="t('Support')"
          @change="setScanSupport(item.id, ($event.target as HTMLSelectElement).value as VideoFormat | MusicFormat)"
        >
          <option v-for="(label, key) in supportLabels" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <p v-if="item.state === 'erreur'" class="notice notice-danger small">{{ item.error && t(item.error) }}</p>
      <!-- Code introuvable : on cherche par le titre, sans quitter la file -->
      <div v-if="item.state === 'introuvable' && otherUniverses.length" class="stack-tight" role="group" :aria-label="t('Autre univers')">
        <strong class="small">{{ t('Ce n’est pas un {one} ?', { one: mediaInfo(media).one }) }}</strong>
        <div class="row elsewhere">
          <button
            v-for="m in otherUniverses"
            :key="m.id"
            type="button"
            class="btn btn-small uni-btn"
            :style="{ '--uni': `var(--uni-${m.id})`, '--vivid': `var(--tint-${m.id})` }"
            @click="searchInUniverse(item.id, m.id)"
          >
            {{ m.label }}
          </button>
        </div>
      </div>
      <form v-if="item.state === 'introuvable'" class="stack find" @submit.prevent="searchTitle">
        <p class="muted small">{{ t('Code inconnu : cherche par le titre (le code est gardé).') }}</p>
        <input
          v-model="query"
          type="search"
          :placeholder="placeholder"
          :aria-label="placeholder"
          autocomplete="off"
          enterkeyhint="search"
        />
        <div class="row">
          <input
            v-if="media === 'cd' || media === 'livre' || media === 'societe'"
            v-model="who"
            class="grow"
            :placeholder="media === 'cd' ? t('Artiste') : media === 'societe' ? t('Éditeur (facultatif)') : t('Auteur (facultatif)')"
            :aria-label="media === 'cd' ? t('Artiste') : media === 'societe' ? t('Éditeur') : t('Auteur')"
            autocomplete="off"
          />
          <PlatformSelect v-if="media === 'jeu'" v-model="searchPlatform" class="grow" :empty-label="t('Toutes les consoles')" />
          <select v-if="hasSupport" v-model="searchSupport" :aria-label="t('Support')" class="support-select">
            <option v-for="(label, key) in supportLabels" :key="key" :value="key">{{ label }}</option>
          </select>
          <button class="btn btn-small btn-primary" type="submit" :disabled="searching">
            <Icon name="search" /> {{ searching ? t('Recherche…') : t('Chercher') }}
          </button>
        </div>
        <button v-if="!readerReady()" type="button" class="btn btn-small photo-btn" @click="keyAsked = true">
          <Icon name="camera" /> {{ photoLabel }}
        </button>
        <ReaderSwitch v-if="keyAsked && !readerReady()" :why="t('Code inconnu ? Une photo de la pochette ou de la boîte suffit.')" />
        <PhotoCapture
          v-if="readerReady()"
          :has-photo="false"
          hd
          reads
          small
          :disabled="readingPhoto"
          :label="readingPhoto ? t('Lecture de la photo…') : photoLabel"
          @photo="readCover"
        />
        <p v-if="searchError" class="notice notice-danger small">{{ searchError }}</p>
        <p v-if="results && !results.length" class="small muted">{{ t('Aucun résultat : moins de mots ?') }}</p>
        <p v-if="media === 'societe' && results && query.trim()" class="small">
          <a :href="boardSearchLink(query).url" target="_blank" rel="noopener">{{ boardSearchLink(query).label }}</a>
        </p>
        <SourceCredits v-if="results?.length" :keys="results.map((c) => c.key)" />
        <div v-if="results?.length" class="choices">
          <button v-for="c in results.slice(0, 8)" :key="c.key" type="button" class="choice" :disabled="!!picking" @click="pick(c)">
            <CoverImage :urls="c.draft.coverUrls" :label="c.draft.title" :size="44" />
            <span class="grow">
              <strong>{{ c.draft.title }}</strong><br />
              <span class="muted small">
                <template v-if="c.draft.media === 'jeu'"
                  >{{ c.draft.platform ? platformLabel(c.draft.platform) : t('Console ?') }} ·
                </template>
                {{ shown(c.draft.artist) }}<template v-if="yearText(c.draft)"> · {{ yearText(c.draft) }}</template>
              </span>
            </span>
            <span class="badge badge-info">{{ picking === c.key ? '…' : sourceOf(c.key) }}</span>
          </button>
        </div>
      </form>

      <!-- Plusieurs albums possibles : tu choisis -->
      <fieldset v-if="item.state === 'a_choisir'" class="choices">
        <legend class="small muted">{{ t('Plusieurs fiches : laquelle as-tu ?') }}</legend>
        <button v-for="c in item.candidates" :key="c.key" class="choice" @click="chooseCandidate(item.id, c.key)">
          <CoverImage :urls="c.draft.coverUrls" :label="c.draft.title" :size="44" />
          <span class="grow">
            <strong>{{ c.draft.title }}</strong><br />
            <span class="muted small">
              {{ shown(c.draft.artist) }}<template v-if="yearText(c.draft)"> · {{ yearText(c.draft) }}</template>
              <template v-if="c.draft.label"> · {{ c.draft.label }}</template>
            </span>
          </span>
        </button>
      </fieldset>

      <details v-if="draft && item.state === 'trouve'" class="small">
        <summary class="muted">{{ t('Pourquoi {n}% ?', { n: draft.confidence }) }}</summary>
        <ul>
          <li v-for="r in draft.confidenceReasons" :key="r">{{ t(r) }}</li>
        </ul>
        <p v-if="draft.genres.length || draft.styles.length" class="muted">
          {{ t('Genres : {list}', { list: [...draft.genres, ...draft.styles].join(', ') }) }}
        </p>
      </details>

      <div class="row actions">
        <button v-if="item.state === 'erreur'" class="btn btn-small" @click="retryErrors()">{{ t('Relancer la recherche') }}</button>
        <RouterLink
          v-if="item.state !== 'en_attente' && item.state !== 'recherche'"
          class="btn btn-small"
          :to="{ name: 'ajouter', query: { code: item.barcode, scan: item.id } }"
        >
          {{ item.state === 'introuvable' ? t('Saisir à la main') : t('Chercher par titre') }}
        </RouterLink>
        <button class="btn btn-small btn-danger" @click="dropScan(item.id)">{{ t('Retirer de la file') }}</button>
      </div>
    </template>
  </li>
</template>

<style scoped>
.item {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  list-style: none;
}
.top {
  flex-wrap: nowrap;
}
.item.compact {
  padding: 8px 10px;
}
.main {
  min-width: 0;
  text-align: left;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  padding: 0;
}
button.main {
  cursor: pointer;
}
.title {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.notice {
  margin: 0;
  padding: 8px 10px;
}
.choices {
  border: 0;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.choice {
  display: flex;
  gap: 10px;
  align-items: center;
  text-align: left;
  font: inherit;
  color: inherit;
  background: var(--surface-2);
  border: 0;
  border-radius: var(--radius-sm);
  padding: 8px;
  cursor: pointer;
}
.actions {
  justify-content: flex-end;
}
.support select {
  min-height: 32px;
  padding: 2px 22px 2px 6px;
  background-position: right 5px center;
  background-size: 12px;
}
.find {
  gap: 8px;
}
.find p {
  margin: 0;
}
details ul {
  margin: 4px 0;
  padding-left: 20px;
}
</style>
