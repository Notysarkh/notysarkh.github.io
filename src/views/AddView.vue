<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DigitalChoice from '../components/DigitalChoice.vue'
import CdForm from '../components/CdForm.vue'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import { db } from '../db/database'
import type { Candidate, CdDraft, Platform } from '../db/types'
import { FORMAT_LABELS } from '../lib/formats'
import { hasDigital } from '../lib/digital'
import { digitalDraft } from '../services/digital'
import { addCd, replaceIdentity } from '../services/collection'
import { refreshScoresOf } from '../services/scores'
import { hasDiscogsToken } from '../services/discogs'
import { enrichCandidate, searchByText } from '../services/identify'
import { removeScan } from '../services/scanQueue'
import { currentMedia, settings } from '../services/settings'
import { isIsbn, searchBooks } from '../services/books'
import { sourceLabel } from '../lib/sources'
import T from '../components/T.vue'
import SourceCredits from '../components/SourceCredits.vue'
import { searchFilms, videoSize } from '../services/films'
import { hasTmdbKey } from '../services/tmdb'
import { gameSize, searchGames } from '../services/games'
import { hasRawgKey } from '../services/rawg'
import { platformLabel } from '../lib/platforms'
import PlatformSelect from '../components/PlatformSelect.vue'
import BoxSetBuilder, { type BoxSetResult } from '../components/BoxSetBuilder.vue'
import { canonicalBarcode } from '../lib/barcode'
import { mediaOf, type MediaKind } from '../lib/media'
import { shown, t } from '../i18n'
import { boardDraft, boardInfoText } from '../lib/boardGames'
import { shareChoice } from '../services/gameUpc'
import { searchBoardsByTitle } from '../services/boardSearch'

// Plan B quand le code-barres ne suffit pas :
// 1) photo de la pochette (facultatif, aide-mémoire) ;
// 2) recherche par artiste + titre (livres : titre + auteur dans le catalogue de la BnF), avec choix ;
// 3) en dernier recours, saisie manuelle.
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
const platform = ref<Platform | undefined>(settings.scanPlatform || undefined)

/** Code de la boîte : celui de la file, sinon celui de la fiche à corriger. */
const boardCode = ref(barcode)
const photo = ref<string>()
const artist = ref('')
const title = ref('')
const searching = ref(false)
const searchError = ref('')
const results = ref<Candidate[] | null>(null)
const searchWarnings = ref<string[]>([])

// Si on corrige un CD existant, on pré-remplit la recherche avec ce qu'on sait déjà.
if (cdId) {
  void db.cds.get(cdId).then((cd) => {
    if (!cd) return
    media.value = mediaOf(cd)
    if (cd.artist !== 'Inconnu') artist.value = cd.artist
    if (!cd.title.startsWith('Code ') && !cd.title.startsWith('ISBN ')) title.value = cd.title
    if (media.value === 'video' || media.value === 'jeu') artist.value = ''
    if (cd.platform) platform.value = cd.platform
    boardCode.value ??= cd.barcode
    photo.value = cd.coverPhoto
  })
}

async function search() {
  if (!artist.value.trim() && !title.value.trim()) return
  searching.value = true
  searchError.value = ''
  searchWarnings.value = []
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
    }
  } catch (e) {
    searchError.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    searching.value = false
  }
}

// Fiche en cours d'édition (après un choix ou pour la saisie manuelle)
const draft = ref<CdDraft | null>(null)
const picking = ref<string>()

async function pick(c: Candidate) {
  picking.value = c.key
  const full = c.enriched ? c : await enrichCandidate(c, 'high').catch(() => c)
  picking.value = undefined
  // Jeu sans console connue : celle choisie pour la recherche.
  const chosenPlatform =
    isGame.value && !full.draft.platform && platform.value
      ? { platform: platform.value, ...gameSize(platform.value, full.draft.discCount) }
      : {}
  draft.value = {
    ...full.draft,
    ...chosenPlatform,
    barcode: barcode ?? full.draft.barcode,
    coverPhoto: photo.value,
    status: 'identifie',
    confidence: 85,
    confidenceReasons: [
      isBook.value
        ? 'Choisi par toi après une recherche par titre'
        : isVideo.value || isGame.value
          ? 'Choisi par toi après une recherche par titre'
          : 'Choisi par toi après une recherche texte',
    ],
  }
  window.scrollTo(0, 0)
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
      {{ cdId ? t('Corriger un livre') : barcode ? t('Ajouter un livre à la main') : t('Ajouter un livre sans ISBN') }}
    </h1>
    <h1 v-else>{{ cdId ? t('Corriger un CD') : barcode ? t('Ajouter un CD à la main') : t('Ajouter un CD sans code-barres') }}</h1>
    <p v-if="barcode" class="muted small">{{ t('{label} : {code}', { label: isBook ? 'ISBN' : t('Code-barres'), code: barcode }) }}</p>

    <BoxSetBuilder v-if="boxBuilder && !draft" @done="fromBoxSet" @cancel="boxBuilder = false" />

    <template v-if="!draft && !boxBuilder">
      <section v-if="isVideo && !cdId" class="card stack">
        <h2><Icon name="box" /> {{ t('Un coffret ?') }}</h2>
        <button class="btn" @click="boxBuilder = true"><Icon name="box" /> {{ t('Créer un coffret') }}</button>
      </section>
      <section class="card stack">
        <h2>
          {{
            isBook
              ? t('1. Photo de la couverture (facultatif)')
              : isVideo
                ? t('1. Photo de la jaquette (facultatif)')
                : isGame || isBoard
                  ? t('1. Photo de la boîte (facultatif)')
                  : t('1. Photo de la pochette (facultatif)')
          }}
        </h2>
        <CoverImage v-if="photo" :photo="photo" :size="96" :label="t('Photo')" />
        <PhotoCapture :has-photo="!!photo" @photo="photo = $event" />
      </section>

      <section class="card stack">
        <h2>
          {{
            isBoard
              ? t('2. Rechercher par titre (français ou anglais)')
              : isBook
                ? t('2. Rechercher par titre et auteur')
                : isVideo
                  ? t('2. Rechercher par titre')
                  : isGame
                    ? t('2. Rechercher par titre et console')
                    : t('2. Rechercher par artiste et titre')
          }}
        </h2>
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
        <form class="stack" @submit.prevent="search">
          <template v-if="isBoard">
            <label class="field">{{ t('Titre du jeu') }} <input v-model="title" autocomplete="off" /></label>
            <label class="field">{{ t('Éditeur (facultatif)') }} <input v-model="artist" autocomplete="off" /></label>
          </template>
          <template v-else-if="isGame">
            <label class="field">{{ t('Titre du jeu') }} <input v-model="title" autocomplete="off" /></label>
            <label class="field">{{ t('Console') }} <PlatformSelect v-model="platform" :empty-label="t('Toutes les consoles')" /></label>
          </template>
          <template v-else-if="isVideo">
            <label class="field">{{ t('Titre du film ou de la série') }} <input v-model="title" autocomplete="off" /></label>
          </template>
          <template v-else-if="isBook">
            <label class="field">{{ t('Titre') }} <input v-model="title" autocomplete="off" /></label>
            <label class="field">{{ t('Auteur (nom de famille)') }} <input v-model="artist" autocomplete="off" /></label>
          </template>
          <template v-else>
            <label class="field">{{ t('Artiste') }} <input v-model="artist" autocomplete="off" /></label>
            <label class="field">{{ t('Titre de l’album') }} <input v-model="title" autocomplete="off" /></label>
          </template>
          <button class="btn btn-primary" type="submit" :disabled="searching">
            <Icon name="search" /> {{ searching ? t('Recherche…') : t('Rechercher') }}
          </button>
        </form>
        <p v-if="!isBook && !isVideo && !isGame && !isBoard && !hasDiscogsToken()" class="muted small">
          {{ t('Recherche sur MusicBrainz uniquement.') }}
          <RouterLink :to="{ path: '/reglages', query: { ouvrir: 'cles' } }">{{
            t('Ajoute ton jeton Discogs (gratuit) pour trouver plus de disques →')
          }}</RouterLink>
        </p>
        <p v-if="searchError" class="notice notice-danger">{{ searchError }} {{ t('Réessaie dans quelques secondes.') }}</p>
        <p v-for="w in searchWarnings" :key="w" class="notice notice-warn small">{{ t(w) }} {{ t('Résultats partiels.') }}</p>

        <template v-if="results">
          <p v-if="!results.length" class="notice">{{ t('Aucun résultat. Essaie avec moins de mots, ou passe à la saisie manuelle.') }}</p>
          <SourceCredits :keys="results.map((c) => c.key)" />
          <ul class="cd-list">
            <li v-for="c in results" :key="c.key">
              <button class="cd-row result" :disabled="!!picking" @click="pick(c)">
                <CoverImage :urls="c.draft.coverUrls" :label="c.draft.title" />
                <span class="grow">
                  <span class="title">{{ c.draft.title }}</span>
                  <span class="artist">
                    <template v-if="c.draft.media === 'jeu'"
                      >{{ c.draft.platform ? platformLabel(c.draft.platform) : t('Console ?') }} ·
                    </template>
                    {{ shown(c.draft.artist) }}<template v-if="c.draft.year"> · {{ c.draft.year }}</template>
                    <template v-if="c.draft.label && c.draft.media === 'livre'"> · {{ c.draft.label }}</template>
                    <template v-if="c.draft.genres.length"> · {{ c.draft.genres.join(', ') }}</template>
                    <template v-if="c.draft.media === 'societe' && boardInfoText(c.draft)"> · {{ boardInfoText(c.draft) }}</template>
                  </span>
                </span>
                <span class="badge badge-info">
                  {{ picking === c.key ? '…' : sourceLabel(c.key) }}
                </span>
              </button>
            </li>
          </ul>
        </template>
      </section>

      <section class="card stack">
        <h2>{{ t('3. Pas trouvé ?') }}</h2>
        <button class="btn" @click="manual"><Icon name="pencil" /> {{ t('Saisir à la main') }}</button>
      </section>
    </template>

    <template v-else-if="draft">
      <div class="row">
        <CoverImage :urls="draft.coverUrls" :photo="draft.coverPhoto" :label="draft.title" :size="96" />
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
      <DigitalChoice v-if="asksDigital" v-model="draft.digital" :media="mediaOf(draft)" />
      <CdForm v-model="draft" />
      <div class="row">
        <button class="btn" @click="draft = null">{{ t('← Retour') }}</button>
        <button class="btn btn-primary grow" :disabled="!canSave || saving" @click="save">
          {{ storeMissing ? t('Choisis un service') : t('Enregistrer') }}
        </button>
      </div>
    </template>
  </main>
</template>

<style scoped>
.result {
  width: 100%;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
/* Titres longs : coupés par « … » dans la ligne, sans déborder de la carte. */
.result > .grow {
  min-width: 0;
}
.result .title,
.result .artist {
  display: block;
}
.result .badge {
  flex-shrink: 0;
}
</style>
