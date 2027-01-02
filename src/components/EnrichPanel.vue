<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { enrichJob, startEnrich, stopEnrich } from '../services/enrichJob'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useAllItems } from '../services/allItems'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import {
  artistsToCheckSortName,
  cdsWithoutDiscogs,
  cdsWithoutReleaseDetails,
  completion,
  missingArtistIds,
} from '../services/classification'
import { hasDiscogsToken } from '../services/discogs'
import { canPrice, needsPrice } from '../services/prices'
import { needsInfo } from '../services/missingSearch'
import { hasRawgKey } from '../services/rawg'
import { hasTmdbKey } from '../services/tmdb'
import { needsScores, scoresAvailable } from '../services/scores'
import { needsFilmDetails } from '../services/filmDetails'
import { needsDuration } from '../services/durations'
import { fmtTime, plural, t } from '../i18n'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « À remplir » : un seul bouton pour tout ce que l'appli peut aller chercher en ligne, à la suite :
// 0. images, genres, années, auteurs… qui manquent, dans tous les univers (services/missingSearch.ts) ;
// 1. genres et noms de tri de la musique (MusicBrainz, Discogs), pour un classement plus juste ;
// 2. avis extérieurs (Metacritic, IMDb, Rotten Tomatoes, MusicBrainz) ;
// 3. durées des films et des albums (pour « Ce soir ? ») ;
// 4. prix de la musique (Discogs).
// Par défaut, seulement ce qui manque ; la case « Tout remettre à jour » relit aussi notes et prix déjà connus.

/** Univers choisi en haut de l'écran : on ne compte et on ne cherche que lui (absent : tous). */
const props = defineProps<{ media?: MediaKind }>()
const everyItem = useAllItems()
const all = computed(() => (props.media ? everyItem.value.filter((c) => mediaOf(c) === props.media) : everyItem.value))
const everything = ref(enrichJob.everything)

// --- Ce qui reste à faire ---
const infos = computed(() => all.value.filter((c) => needsInfo(c, everything.value)))
const missingArtists = useLiveQuery(async () => (await missingArtistIds()).length, 0)
const missingDiscogs = useLiveQuery(async () => (await cdsWithoutDiscogs()).length, 0)
const missingDetails = useLiveQuery(async () => (await cdsWithoutReleaseDetails()).length, 0)
const missingSorts = useLiveQuery(async () => (await artistsToCheckSortName()).length, 0)
const genres = computed(() =>
  props.media && props.media !== 'cd' ? 0 : missingArtists.value + missingDiscogs.value + missingDetails.value + missingSorts.value,
)

// Libellés en français, traduits à l'affichage.
const SCORE_UNIVERSES: { id: MediaKind; label: string }[] = [
  { id: 'jeu', label: 'Jeux' },
  { id: 'video', label: 'Films' },
  { id: 'cd', label: 'Musique' },
]
const scoresToDo = computed(() =>
  universeOrder.value
    .flatMap((m) => SCORE_UNIVERSES.filter((u) => u.id === m.id))
    .map((u) => ({
      ...u,
      available: scoresAvailable(u.id),
      count: all.value.filter((c) => mediaOf(c) === u.id && needsScores(c, everything.value)).length,
    }))
    .filter((u) => u.count),
)
const scoresCount = computed(() => scoresToDo.value.filter((u) => u.available).reduce((n, u) => n + u.count, 0))
const filmDetails = computed(() => all.value.filter((c) => needsFilmDetails(c, everything.value)).length)
const durations = computed(() => all.value.filter((c) => needsDuration(c, everything.value)).length)
const prices = computed(() => all.value.filter((c) => canPrice(c) && (everything.value || needsPrice(c))).length)
/** Clés gratuites qui feraient trouver plus de choses : une seule ligne pour toutes (revue UX du 29/12/2026). */
const missingKeys = computed(() => {
  const media = new Set(infos.value.map(mediaOf))
  const noScores = new Set(scoresToDo.value.filter((u) => !u.available).map((u) => u.id))
  return [
    ...(!hasTmdbKey() && media.has('video') ? ['TMDB'] : []),
    ...(noScores.has('video') ? ['OMDb'] : []),
    ...(!hasRawgKey() && (media.has('jeu') || noScores.has('jeu')) ? ['RAWG'] : []),
    ...(!hasDiscogsToken() && hasMusic.value && !prices.value ? ['Discogs'] : []),
  ]
})
const hasMusic = computed(() => all.value.some((c) => mediaOf(c) === 'cd'))
const total = computed(() => infos.value.length + filmDetails.value + genres.value + scoresCount.value + durations.value + prices.value)
/**
 * Durée approximative : ≈ 4 s par fiche à compléter (plusieurs bases), 1,1 s par élément MusicBrainz (genres, durées), 1,5 s par note, 2,5 à 5 s par prix (Discogs).
 * Les prix avancent en même temps que le reste : c'est la plus longue des deux files qui compte.
 */
const minutes = computed(() =>
  Math.max(
    1,
    Math.round(
      Math.max(
        infos.value.length * 4 + filmDetails.value * 2 + genres.value * 1.1 + scoresCount.value * 1.5 + durations.value * 1.1,
        prices.value * (hasDiscogsToken() ? 5 : 2.5),
      ) / 60,
    ),
  ),
)

// --- Lancement : le travail tourne dans services/enrichJob.ts (il continue si tu changes d'écran) ---
const running = computed(() => enrichJob.running)
const run = () => void startEnrich(everything.value, props.media)
const runLabel = computed(() =>
  props.media
    ? t('Compléter : {label} (≈ {n} min)', { label: mediaInfo(props.media).label, n: minutes.value })
    : t('Tout compléter (environ {n} min)', { n: minutes.value }),
)
/** Univers du travail en cours ou fini (l'écran peut en montrer un autre). */
const jobLabel = computed(() => (enrichJob.media ? `${mediaInfo(enrichJob.media).label} · ` : ''))
/** Progression de la file « genres, avis, durées » : celle des genres (état partagé) ou celle de l'étape en cours. */
const infoShown = computed(() => (completion.running ? { done: completion.done, total: completion.total } : enrichJob.info.progress))
</script>

<template>
  <div class="stack">
    <ul class="small todo">
      <li v-if="infos.length">
        {{ plural(infos.length, '{n} fiche à compléter (image, genre, année…)', '{n} fiches à compléter (image, genre, année…)') }}
      </li>
      <li v-if="filmDetails">
        {{ plural(filmDetails, '{n} film à détailler (acteurs, synopsis)', '{n} films à détailler (acteurs, synopsis)') }}
      </li>
      <li v-if="genres">
        {{
          plural(
            genres,
            '{n} élément pour classer ta musique (genres, noms de tri)',
            '{n} éléments pour classer ta musique (genres, noms de tri)',
          )
        }}
      </li>
      <li v-for="u in scoresToDo.filter((s) => s.available)" :key="u.id">
        {{ t('Avis à chercher : {n} ({label})', { n: u.count, label: t(u.label) }) }}
      </li>
      <li v-if="durations">
        {{ plural(durations, '{n} durée à chercher (films, albums)', '{n} durées à chercher (films, albums)') }}
      </li>
      <li v-if="prices">
        {{ plural(prices, '{n} disque à évaluer (Discogs)', '{n} disques à évaluer (Discogs)') }}
      </li>
      <li v-if="!total" class="muted">{{ t('✓ Rien à compléter pour l’instant.') }}</li>
    </ul>
    <RouterLink v-if="missingKeys.length" :to="{ path: '/reglages', query: { ouvrir: 'cles' } }" class="small">
      {{
        plural(missingKeys.length, 'Clé gratuite à ajouter : {keys}', 'Clés gratuites à ajouter : {keys}', { keys: missingKeys.join(', ') })
      }}
    </RouterLink>
    <label class="row small"
      ><input v-model="everything" type="checkbox" :disabled="running && !enrichJob.auto" />
      {{ t('Tout remettre à jour (notes et prix déjà connus aussi)') }}</label
    >

    <template v-if="running">
      <p v-if="enrichJob.resumed" class="notice small">{{ t('Repris là où il s’était arrêté.') }}</p>
      <div class="job-steps">
        <template v-if="enrichJob.info.step">
          <p class="small">
            <strong>{{ jobLabel }}{{ enrichJob.info.step }}</strong
            ><template v-if="infoShown"> · {{ infoShown.done }} / {{ infoShown.total }}</template>
          </p>
          <progress :value="infoShown?.done ?? 0" :max="infoShown?.total || 1"></progress>
        </template>
        <template v-if="enrichJob.prices.step">
          <p class="small">
            <strong>{{ enrichJob.prices.step }}</strong><template v-if="enrichJob.prices.progress">
              · {{ enrichJob.prices.progress.done }} / {{ enrichJob.prices.progress.total }}</template
            >
          </p>
          <progress :value="enrichJob.prices.progress?.done ?? 0" :max="enrichJob.prices.progress?.total || 1"></progress>
        </template>
      </div>
      <p v-if="enrichJob.pausedUntil" class="notice small">
        {{
          t('Pause d’une minute (limite de Discogs) : reprise vers {time}, plus lentement.', {
            time: fmtTime(enrichJob.pausedUntil),
          })
        }}
      </p>
    </template>
    <!-- Lancé par l'appli à l'ouverture : le bouton reste, pour que la recherche continue appli réduite, avec sa notification. -->
    <button v-if="!running || enrichJob.auto" class="btn btn-primary" :disabled="!total" @click="run">
      <Icon name="search" /> {{ runLabel }}
    </button>
    <button v-if="running" class="btn btn-small btn-stop" @click="stopEnrich">{{ t('Arrêter') }}</button>

    <p v-if="enrichJob.result" class="notice notice-ok small" role="status">{{ jobLabel }}{{ enrichJob.result }}</p>
    <p v-if="enrichJob.priceRefused" class="notice notice-warn small">
      {{ t('Prix conseillé refusé : remplis tes paramètres de vendeur Discogs. Les prix les plus bas continuent.') }}
      <a href="https://www.discogs.com/settings/seller" target="_blank" rel="noopener">{{ t('Mes paramètres de vendeur Discogs ↗') }}</a>
    </p>
    <p v-if="completion.errors" class="small muted">
      {{ plural(completion.errors, '{n} élément non récupéré.', '{n} éléments non récupérés.') }}
    </p>
    <details v-if="completion.sortChanges.length" class="small">
      <summary>{{ plural(completion.sortChanges.length, '{n} nom de tri corrigé', '{n} noms de tri corrigés') }}</summary>
      <ul>
        <li v-for="c in completion.sortChanges" :key="c">{{ c }}</li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.todo {
  margin: 0;
  padding-left: 18px;
}
</style>
