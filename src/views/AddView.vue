<script setup lang="ts">
import Mwa from '../components/Mwa.vue'
import Icon from '../components/Icon.vue'
import { computed, nextTick, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DigitalChoice from '../components/DigitalChoice.vue'
import CdForm from '../components/CdForm.vue'
import CoverImage from '../components/CoverImage.vue'
import SearchResults from '../components/SearchResults.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import { db } from '../db/database'
import type { Candidate, CdDraft, Platform } from '../db/types'
import { FORMAT_LABELS } from '../lib/formats'
import { hasDigital } from '../lib/digital'
import { digitalDraft } from '../services/digital'
import { addCd, replaceIdentity } from '../services/collection'
import { refreshScoresOf } from '../services/scores'
import { hasDiscogsToken } from '../services/discogs'
import { searchByText } from '../services/identify'
import { pickedDetails, pickedDraft } from '../services/addPicked'
import { keepScroll, kept } from '../services/screenState'
import { removeScan } from '../services/scanQueue'
import { currentMedia, settings } from '../services/settings'
import { isIsbn, searchBooks } from '../services/books'
import T from '../components/T.vue'
import SourceCredits from '../components/SourceCredits.vue'
import { searchFilms, videoSize } from '../services/films'
import { hasTmdbKey } from '../services/tmdb'
import { gameSize, searchGames } from '../services/games'
import { hasRawgKey } from '../services/rawg'
import PlatformSelect from '../components/PlatformSelect.vue'
import BoxSetBuilder, { type BoxSetResult } from '../components/BoxSetBuilder.vue'
import { canonicalBarcode } from '../lib/barcode'
import { mediaOf, type MediaKind } from '../lib/media'
import { t } from '../i18n'
import { boardDraft } from '../lib/boardGames'
import { shareChoice } from '../services/gameUpc'
import { searchBoardsByTitle } from '../services/boardSearch'

// Plan B quand le code-barres ne suffit pas :
// 1) recherche par artiste + titre (livres : titre + auteur dans le catalogue de la BnF), avec choix ;
// 2) en dernier recours, saisie manuelle.
// Ta photo (facultative) s'ajoute sur la fiche trouvée ou saisie, avant ou après l'enregistrement.
//
// Paramètres possibles dans l'adresse :
//   code = code-barres déjà connu ; scan = élément de la file à retirer une fois enregistré ;
//   cd = CD de la collection à corriger (au lieu d'en créer un nouveau).

const route = useRoute()
const router = useRouter()
const barcode = typeof route.query.code === 'string' ? route.query.code : undefined
const scanId = typeof route.query.scan === 'string' ? route.query.scan : undefined
const cdId = typeof route.query.cd === 'string' ? route.query.cd : undefined
/** CD ou livre : celui de la fiche à corriger, sinon un ISBN est un livre, sinon l'univers en cours. */
const media = ref<MediaKind>(barcode && isIsbn(barcode) ? 'livre' : currentMedia())
// (un film choisi après un code-barres inconnu reste un film : l'univers en cours est « Films »)
const isBook = computed(() => media.value === 'livre')
const isVideo = computed(() => media.value === 'video')
const isGame = computed(() => media.value === 'jeu')
/** Jeux de société : aucune base à interroger, la fiche se remplit à la main (ou par « Par photo »). */
const isBoard = computed(() => media.value === 'societe')
/** Jeux : console cherchée (par défaut celle de l'écran Scanner). */
const platform = kept('platform', ref<Platform | undefined>(settings.scanPlatform || undefined))

/** Code de la boîte : celui de la file, sinon celui de la fiche à corriger. */
const boardCode = ref(barcode)
/** Ta photo : gardée si tu reviens à la liste pour choisir un autre résultat. */
const photo = ref<string>()
const photoOpen = ref(false)
function setPhoto(p: string | undefined) {
  photo.value = p
  if (draft.value) draft.value.coverPhoto = p
  photoOpen.value = false
}
// La recherche et ses résultats restent quand on revient d'une fiche avec Retour.
const artist = kept('artist', ref(''))
const title = kept('title', ref(''))
const searching = ref(false)
const searchError = ref('')
const results = kept('results', ref<Candidate[] | null>(null))
/** Défilement de la liste au moment d'ouvrir un résultat. */
const listTop = kept('listTop', ref(0))
const searchWarnings = ref<string[]>([])
const discogsRefused = ref(false)

// Si on corrige un CD existant, on pré-remplit la recherche avec ce qu'on sait déjà.
if (cdId) {
  void db.cds.get(cdId).then((cd) => {
    if (!cd) return
    media.value = mediaOf(cd)
    // Retour sur une recherche déjà faite : ce qu'on y avait tapé reste.
    if (!results.value) {
      if (cd.artist !== 'Inconnu') artist.value = cd.artist
      if (!cd.title.startsWith('Code ') && !cd.title.startsWith('ISBN ')) title.value = cd.title
      if (media.value === 'video' || media.value === 'jeu') artist.value = ''
    }
    if (cd.platform) platform.value = cd.platform
    boardCode.value ??= cd.barcode
    photo.value = cd.coverPhoto
  })
}

async function search() {
  if (!artist.value.trim() && !title.value.trim()) return
  // Le clavier du téléphone se ferme : il cacherait les résultats.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  searching.value = true
  searchError.value = ''
  searchWarnings.value = []
  discogsRefused.value = false
  try {
    if (isBoard.value) {
      results.value = await searchBoardsByTitle(title.value, boardCode.value)
    } else if (isBook.value) {
      results.value = await searchBooks(title.value, artist.value)
    } else if (isVideo.value) {
      results.value = await searchFilms(title.value)
    } else if (isGame.value) {
      results.value = await searchGames(title.value, platform.value)
    } else {
      const found = await searchByText(artist.value, title.value)
      results.value = found.candidates
      searchWarnings.value = found.warnings
      discogsRefused.value = found.discogsRefused
    }
  } catch (e) {
    searchError.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    searching.value = false
  }
}

/** Rien sur la console choisie (celle du Scanner, souvent) : la même recherche sans elle. */
async function searchAllPlatforms() {
  platform.value = undefined
  await search()
}

// Fiche en cours d'édition (après un choix ou pour la saisie manuelle)
const draft = ref<CdDraft | null>(null)
const picking = ref<string>()

async function pick(c: Candidate) {
  picking.value = c.key
  const full = await pickedDetails(c)
  picking.value = undefined
  const chosen = pickedDraft(full, platform.value)
  listTop.value = window.scrollY
  draft.value = { ...chosen, barcode: barcode ?? chosen.barcode, coverPhoto: photo.value }
  window.scrollTo(0, 0)
}
/** « ← Retour » du formulaire : la liste des résultats, là où on l'avait laissée. */
async function closeDraft() {
  draft.value = null
  photoOpen.value = false
  await nextTick()
  window.scrollTo(0, listTop.value)
}

function manual() {
  if (isBoard.value) {
    draft.value = {
      ...boardDraft(title.value, artist.value),
      barcode,
      coverPhoto: photo.value,
      confidenceReasons: ['Saisi à la main'],
    }
    window.scrollTo(0, 0)
    return
  }
  draft.value = {
    ...(isBook.value ? { media: 'livre' as const, bookKind: 'livre' as const, heightCm: 20 } : {}),
    ...(isVideo.value ? { media: 'video' as const, videoFormat: 'dvd' as const } : {}),
    ...(isGame.value ? { media: 'jeu' as const, platform: platform.value } : {}),
    barcode,
    artist: isVideo.value ? 'Réalisateur inconnu' : isGame.value ? 'Éditeur inconnu' : artist.value.trim(),
    artistSort: '',
    title: title.value.trim(),
    genres: [],
    styles: [],
    format: isBook.value || isVideo.value || isGame.value ? 'autre' : 'standard',
    discCount: 1,
    thicknessMm: isBook.value ? 25 : settings.thickness.standard,
    ...(isVideo.value ? videoSize('dvd', 1) : {}),
    ...(isGame.value ? gameSize(platform.value, 1) : {}),
    coverUrls: [],
    coverPhoto: photo.value,
    isCompilation: false,
    status: 'manuel',
    confidence: 100,
    confidenceReasons: ['Saisi à la main'],
    source: 'manuel',
  }
  window.scrollTo(0, 0)
}

// --- Coffret de films : une seule fiche, films choisis depuis la recherche ---
const boxBuilder = ref(false)
function fromBoxSet(b: BoxSetResult) {
  boxBuilder.value = false
  draft.value = {
    media: 'video',
    videoFormat: b.videoFormat,
    boxSet: true,
    contents: b.contents,
    series: b.saga,
    // Coffret de série : ses saisons ; il se range à la place de sa première saison.
    ...(b.seasons?.length ? { seasons: b.seasons, volume: Math.min(...b.seasons.filter((n) => n > 0)) || undefined } : {}),
    barcode: barcode ? canonicalBarcode(barcode) : undefined,
    artist: b.artist,
    artistSort: b.artistSort,
    title: b.name,
    year: b.year,
    genres: b.genres,
    styles: [],
    format: 'autre',
    discCount: b.contents.length,
    ...videoSize(b.videoFormat, b.contents.length),
    coverUrls: b.coverUrls,
    coverPhoto: photo.value,
    isCompilation: false,
    status: 'identifie',
    confidence: 90,
    confidenceReasons: ['Coffret créé par toi depuis la recherche'],
    source: 'manuel',
  }
  window.scrollTo(0, 0)
}

/** Nouvelle fiche sans code scanné : l'objet, le numérique, ou les deux (jamais pour les jeux de société). */
const asksDigital = computed(() => !cdId && !barcode && !!draft.value && hasDigital(mediaOf(draft.value)))
/** Numérique choisi, mais pas encore où. */
const storeMissing = computed(() => !!draft.value?.digital && !draft.value.digital.stores.length)
const canSave = computed(() => !!draft.value?.artist.trim() && !!draft.value?.title.trim() && !storeMissing.value)

const saving = ref(false)
async function save() {
  // Double appui : une seule fiche.
  if (!draft.value || !canSave.value || saving.value) return
  saving.value = true
  try {
    await store(draft.value)
  } finally {
    saving.value = false
  }
}
async function store(d: CdDraft) {
  let id = cdId
  if (cdId) await replaceIdentity(cdId, d)
  else id = await addCd(digitalDraft(d))
  if (d.media === 'societe') void shareChoice(boardCode.value, d.bggId)
  // Notes extérieures (Metacritic, IMDb…) récupérées en arrière-plan.
  if (id) void refreshScoresOf(id)
  if (scanId) {
    await removeScan(scanId)
    await router.push('/scan')
  } else {
    if (results.value) keepScroll(listTop.value)
    await router.push({ name: 'cd', params: { id } })
  }
}
</script>

<template>
  <main class="page stack">
    <h1 v-if="draft?.digital?.only">{{ t('Ajouter en numérique') }}</h1>
    <h1 v-else-if="isBoard">{{ cdId ? t('Corriger un jeu') : t('Ajouter un jeu de société') }}</h1>
    <h1 v-else-if="isGame">{{ cdId ? t('Corriger un jeu') : t('Ajouter un jeu par son titre') }}</h1>
    <h1 v-else-if="isVideo">{{ cdId ? t('Corriger un film') : t('Ajouter un film par son titre') }}</h1>
    <h1 v-else-if="isBook">
      {{ cdId ? t('Corriger un livre') : barcode ? t('Ajouter un livre à la main') : t('Ajouter un livre par son titre') }}
    </h1>
    <h1 v-else>{{ cdId ? t('Corriger un CD') : barcode ? t('Ajouter un CD à la main') : t('Ajouter un CD par son titre') }}</h1>
    <p v-if="barcode" class="muted small">{{ t('{label} : {code}', { label: isBook ? 'ISBN' : t('Code-barres'), code: barcode }) }}</p>

    <BoxSetBuilder v-if="boxBuilder && !draft" @done="fromBoxSet" @cancel="boxBuilder = false" />

    <template v-if="!draft && !boxBuilder">
      <form class="stack search-form" @submit.prevent="search">
        <template v-if="isBoard">
          <label class="field"
            >{{ t('Titre du jeu') }}
            <input v-model="title" autocomplete="off" enterkeyhint="search" :placeholder="t('français ou anglais')"
          /></label>
        </template>
        <template v-else-if="isGame">
          <label class="field">{{ t('Titre du jeu') }} <input v-model="title" autocomplete="off" enterkeyhint="search" /></label>
          <label class="field">{{ t('Console') }} <PlatformSelect v-model="platform" :empty-label="t('Toutes les consoles')" /></label>
        </template>
        <template v-else-if="isVideo">
          <label class="field"
            >{{ t('Titre du film ou de la série') }} <input v-model="title" autocomplete="off" enterkeyhint="search"
          /></label>
        </template>
        <template v-else-if="isBook">
          <label class="field">{{ t('Titre') }} <input v-model="title" autocomplete="off" enterkeyhint="search" /></label>
          <label class="field"
            >{{ t('Auteur (nom de famille)') }} <input v-model="artist" autocomplete="off" enterkeyhint="search"
          /></label>
        </template>
        <template v-else>
          <label class="field">{{ t('Artiste') }} <input v-model="artist" autocomplete="off" enterkeyhint="search" /></label>
          <label class="field">{{ t('Titre de l’album') }} <input v-model="title" autocomplete="off" enterkeyhint="search" /></label>
        </template>
        <button class="btn btn-primary" type="submit" :disabled="searching">
          <Icon name="search" /> {{ searching ? t('Recherche…') : t('Rechercher') }}
        </button>
      </form>
      <p v-if="isVideo && !hasTmdbKey()" class="muted small">
        <T k="Catalogue de la BnF. Ajoute ta clé TMDB dans les {link} pour chercher aussi sur TMDB."
          ><template #link
            ><RouterLink to="/reglages">{{ t('Réglages') }}</RouterLink></template
          ></T
        >
      </p>
      <p v-if="isGame && !hasRawgKey()" class="muted small">
        <T k="Catalogue de la BnF (jeux édités en France). Ajoute ta clé RAWG dans les {link} pour les jeux importés."
          ><template #link
            ><RouterLink to="/reglages">{{ t('Réglages') }}</RouterLink></template
          ></T
        >
      </p>
      <p v-if="!isBook && !isVideo && !isGame && !isBoard && !hasDiscogsToken()" class="muted small">
        {{ t('Recherche sur MusicBrainz uniquement.') }}
        <RouterLink :to="{ path: '/reglages', query: { ouvrir: 'cles' } }">{{
          t('Ajoute ton jeton Discogs (gratuit) pour trouver plus de disques →')
        }}</RouterLink>
      </p>
      <p v-if="searchError" class="notice notice-danger">{{ searchError }} {{ t('Réessaie dans quelques secondes.') }}</p>
      <p v-for="w in searchWarnings" :key="w" class="notice notice-warn small">{{ t(w) }} {{ t('Résultats partiels.') }}</p>
      <p v-if="discogsRefused" class="notice notice-warn small">
        {{ t('Discogs refuse ton jeton. Résultats partiels.') }}
        <RouterLink :to="{ path: '/reglages', query: { ouvrir: 'cles' } }">{{ t('Vérifier le jeton →') }}</RouterLink>
      </p>

      <template v-if="results">
        <p v-if="!results.length" class="notice mwa-line">
          <Mwa face="puzzled" :size="48" /><span>{{ t('Aucun résultat. Essaie avec moins de mots, ou passe à la saisie manuelle.') }}</span>
        </p>
        <button v-if="!results.length && isGame && platform" type="button" class="btn" :disabled="searching" @click="searchAllPlatforms">
          <Icon name="search" /> {{ t('Chercher sur toutes les consoles') }}
        </button>
        <SourceCredits :keys="results.map((c) => c.key)" />
        <SearchResults
          v-model:platform="platform"
          :results="results"
          :media="media"
          :several="!cdId && !barcode"
          :picking="picking"
          @pick="pick"
        />
      </template>
      <!-- Les recours, toujours sous la recherche (et sous ses résultats). -->
      <div class="other-ways">
        <button v-if="isVideo && !cdId" class="btn" @click="boxBuilder = true"><Icon name="box" /> {{ t('Créer un coffret') }}</button>
        <button class="btn" @click="manual">
          <Icon name="pencil" /> {{ results?.length ? t('Pas dans la liste : saisir à la main') : t('Saisir à la main') }}
        </button>
      </div>
    </template>

    <template v-else-if="draft">
      <div class="row">
        <!-- Ta photo : le même bouton que sur une fiche de la collection. -->
        <CoverImage :urls="draft.coverUrls" :photo="draft.coverPhoto" :label="draft.title" :size="96">
          <template #default="{ empty }">
            <button
              v-if="!photoOpen"
              type="button"
              class="photo-add"
              :class="{ empty }"
              :aria-label="draft.coverPhoto ? t('Changer ma photo') : t('Ajouter ma photo')"
              :title="draft.coverPhoto ? t('Changer ma photo') : t('Ajouter ma photo')"
              @click="photoOpen = true"
            >
              <Icon name="camera" />
            </button>
          </template>
        </CoverImage>
        <p v-if="!draft.digital?.only" class="muted small grow">
          <template v-if="isBoard">{{ t('Vérifie la taille de la boîte : elle décide de la place occupée.') }}</template>
          <template v-else-if="isGame">{{ t('Vérifie la console : elle décide de la place du jeu.') }}</template>
          <template v-else-if="isVideo">{{ t('Vérifie le support et le nombre de disques : ils décident de la place occupée.') }}</template>
          <template v-else-if="isBook">{{ t('Épaisseur estimée d’après les pages : corrige-la si tu l’as mesurée.') }}</template>
          <template v-else>{{
            t('Format : {format} (par défaut si inconnu — corrige si besoin).', { format: FORMAT_LABELS[draft.format] })
          }}</template>
        </p>
      </div>
      <section v-if="photoOpen" class="card stack">
        <h2>{{ t('Ma photo pour cette fiche') }}</h2>
        <PhotoCapture :has-photo="!!draft.coverPhoto" :max-size="480" @photo="setPhoto" />
        <button class="btn btn-small" @click="photoOpen = false">{{ t('Annuler') }}</button>
      </section>
      <button v-else-if="draft.coverPhoto && draft.coverUrls.length" class="linkish small" @click="setPhoto(undefined)">
        {{ t('Remettre l’image trouvée') }}
      </button>
      <DigitalChoice v-if="asksDigital" v-model="draft.digital" :media="mediaOf(draft)" />
      <CdForm v-model="draft" />
      <div class="row">
        <button class="btn" @click="closeDraft">{{ t('← Retour') }}</button>
        <button class="btn btn-primary grow" :disabled="!canSave || saving" @click="save">
          {{ storeMissing ? t('Choisis un service') : t('Enregistrer') }}
        </button>
      </div>
    </template>
  </main>
</template>

<style scoped>
/* Champs avec un contour, comme le code-barres du Scanner : le gris est pour les boutons. */
.search-form :is(input, select) {
  background-color: var(--bg);
  border-color: var(--muted);
}
.search-form ::placeholder {
  color: var(--muted);
  opacity: 1;
}
/* Côte à côte si la place le permet, sinon l'un sous l'autre. */
.other-ways {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 14rem), 1fr));
  gap: 8px;
}
/* Zone à toucher de 44 px dans le coin ; tout le cadre quand il est vide. */
.photo-add {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  background: none;
  color: var(--text);
  cursor: pointer;
}
.photo-add:not(.empty)::before {
  content: '';
  position: absolute;
  inset: 5px;
  z-index: -1;
  border-radius: 999px;
  background: var(--raised);
  box-shadow: 0 2px 8px rgb(0 0 0 / 25%);
}
.photo-add:not(.empty) {
  isolation: isolate;
}
.photo-add.empty {
  inset: 0;
  width: auto;
  height: auto;
  color: var(--muted);
  font-size: 2rem;
}
</style>
