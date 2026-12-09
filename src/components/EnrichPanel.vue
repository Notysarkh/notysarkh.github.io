<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import {
  artistsToCheckSortName,
  cdsWithoutDiscogs,
  cdsWithoutReleaseDetails,
  completeCollection,
  completion,
  missingArtistIds,
} from '../services/classification'
import { hasDiscogsToken } from '../services/discogs'
import { canPrice, needsPrice, refreshPrices, type PricesProgress } from '../services/prices'
import { needsScores, refreshScores, scoresAvailable } from '../services/scores'
import { needsDuration, refreshDurations } from '../services/durations'
import { fmtTime, plural, t } from '../i18n'

// « Compléter mes fiches » : un seul bouton pour tout ce que l'appli peut aller chercher en ligne, à la suite :
// 1. genres et noms de tri de la musique (MusicBrainz, Discogs), pour un classement plus juste ;
// 2. avis extérieurs (Metacritic, IMDb, Rotten Tomatoes, MusicBrainz) ;
// 3. durées des films et des albums (pour « Ce soir ? ») ;
// 4. prix de la musique (Discogs).
// Par défaut, seulement ce qui manque ; la case « Tout remettre à jour » relit aussi notes et prix déjà connus.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const everything = ref(false)

// --- Ce qui reste à faire ---
const missingArtists = useLiveQuery(async () => (await missingArtistIds()).length, 0)
const missingDiscogs = useLiveQuery(async () => (await cdsWithoutDiscogs()).length, 0)
const missingDetails = useLiveQuery(async () => (await cdsWithoutReleaseDetails()).length, 0)
const missingSorts = useLiveQuery(async () => (await artistsToCheckSortName()).length, 0)
const genres = computed(() => missingArtists.value + missingDiscogs.value + missingDetails.value + missingSorts.value)

// Libellés en français, traduits à l'affichage.
const SCORE_UNIVERSES: { id: MediaKind; label: string; need: string }[] = [
  { id: 'jeu', label: 'Jeux', need: 'clé RAWG requise' },
  { id: 'video', label: 'Films', need: 'clé OMDb requise' },
  { id: 'cd', label: 'Musique', need: '' },
]
const scoresToDo = computed(() =>
  SCORE_UNIVERSES.map((u) => ({
    ...u,
    available: scoresAvailable(u.id),
    count: all.value.filter((c) => mediaOf(c) === u.id && needsScores(c, everything.value)).length,
  })).filter((u) => u.count),
)
const scoresCount = computed(() => scoresToDo.value.filter((u) => u.available).reduce((n, u) => n + u.count, 0))
const durations = computed(() => all.value.filter((c) => needsDuration(c, everything.value)).length)
const prices = computed(() => all.value.filter((c) => canPrice(c) && (everything.value || needsPrice(c))).length)
const hasMusic = computed(() => all.value.some((c) => mediaOf(c) === 'cd'))
const total = computed(() => genres.value + scoresCount.value + durations.value + prices.value)
/** Durée approximative : ≈ 1,1 s par élément MusicBrainz (genres, durées), 1,5 s par note, 2,5 à 5 s par prix (Discogs). */
const minutes = computed(() =>
  Math.max(
    1,
    Math.round((genres.value * 1.1 + scoresCount.value * 1.5 + durations.value * 1.1 + prices.value * (hasDiscogsToken() ? 5 : 2.5)) / 60),
  ),
)

// --- Lancement ---
const running = ref(false)
const step = ref('')
const progress = ref<{ done: number; total: number } | null>(null)
const pausedUntil = ref<number>()
const priceRefused = ref(false)
const result = ref('')
let stop = false

async function run() {
  running.value = true
  stop = false
  result.value = ''
  priceRefused.value = false
  const found = { scores: 0, prices: 0, durations: 0 }
  try {
    if (genres.value) {
      step.value = t('Genres de la musique (MusicBrainz, Discogs)')
      await completeCollection()
    }
    for (const u of scoresToDo.value.filter((x) => x.available)) {
      if (stop) break
      step.value = t('Avis : {label}', { label: t(u.label) })
      const p = await refreshScores(u.id, (x) => (progress.value = x), { all: everything.value, shouldStop: () => stop })
      found.scores += p.found
    }
    if (durations.value && !stop) {
      step.value = t('Durées des films et des albums')
      const p = await refreshDurations((x) => (progress.value = x), { all: everything.value, shouldStop: () => stop })
      found.durations = p.found
    }
    if (prices.value && !stop) {
      step.value = t('Prix de la musique (Discogs)')
      const p = await refreshPrices(
        (x: PricesProgress) => {
          progress.value = x
          pausedUntil.value = x.pausedUntil
          priceRefused.value = x.suggestions === 'refuse'
        },
        { shouldStop: () => stop, onlyMissing: !everything.value },
      )
      found.prices = p.found
    }
    result.value = stop
      ? t('Arrêté. Le reste sera fait la prochaine fois.')
      : t('Terminé : {scores} avec une note, {durations} avec une durée, {prices} avec un prix.', {
          scores: found.scores,
          durations: found.durations,
          prices: found.prices,
        })
  } finally {
    running.value = false
    step.value = ''
    progress.value = null
    pausedUntil.value = undefined
  }
}
function cancel() {
  stop = true
  completion.cancelled = true
}
/** Progression affichée : celle des genres (état partagé) ou celle de l'étape en cours. */
const shown = computed(() => (completion.running ? { done: completion.done, total: completion.total } : progress.value))
</script>

<template>
  <div class="stack">
    <p class="small muted">{{ t('Ce que l’appli peut aller chercher en ligne, en une fois. Garde l’écran allumé.') }}</p>
    <ul class="small todo">
      <li v-if="genres">
        {{
          plural(
            genres,
            '{n} élément pour classer ta musique (genres, noms de tri)',
            '{n} éléments pour classer ta musique (genres, noms de tri)',
          )
        }}
      </li>
      <li v-for="u in scoresToDo" :key="u.id">
        {{ t('Avis à chercher : {n} ({label})', { n: u.count, label: t(u.label) }) }}
        <span v-if="!u.available" class="muted"> · {{ t(u.need) }}</span>
      </li>
      <li v-if="durations">
        {{ plural(durations, '{n} durée à chercher (films, albums)', '{n} durées à chercher (films, albums)') }}
      </li>
      <li v-if="prices">
        {{ plural(prices, '{n} disque à évaluer (Discogs)', '{n} disques à évaluer (Discogs)') }}
      </li>
      <li v-else-if="!hasDiscogsToken() && hasMusic" class="muted">{{ t('Prix de la musique : jeton Discogs requis') }}</li>
      <li v-if="!total" class="muted">{{ t('✓ Rien à compléter pour l’instant.') }}</li>
    </ul>
    <label class="row small"
      ><input v-model="everything" type="checkbox" :disabled="running" />
      {{ t('Tout remettre à jour (notes et prix déjà connus aussi)') }}</label
    >

    <template v-if="running">
      <p class="small">
        <strong>{{ step }}</strong><template v-if="shown"> · {{ shown.done }} / {{ shown.total }}</template>
      </p>
      <progress :value="shown?.done ?? 0" :max="shown?.total || 1"></progress>
      <p v-if="pausedUntil" class="notice small">
        {{
          t('Pause d’une minute (limite de Discogs) : reprise vers {time}, plus lentement.', {
            time: fmtTime(pausedUntil, { hour: '2-digit', minute: '2-digit' }),
          })
        }}
      </p>
      <button class="btn btn-small btn-stop" @click="cancel">{{ t('Arrêter') }}</button>
    </template>
    <button v-else class="btn btn-primary" :disabled="!total" @click="run">
      <Icon name="search" /> {{ t('Compléter mes fiches (environ {n} min)', { n: minutes }) }}
    </button>

    <p v-if="result" class="notice notice-ok small" role="status">{{ result }}</p>
    <p v-if="priceRefused" class="notice notice-warn small">
      {{ t('Prix conseillé refusé : remplis tes paramètres de vendeur Discogs. Les prix les plus bas continuent.') }}
      <a href="https://www.discogs.com/settings/seller" target="_blank" rel="noopener">{{ t('Mes paramètres de vendeur Discogs ↗') }}</a>
    </p>
    <p v-if="completion.errors" class="small muted">{{ t('{n} élément(s) non récupéré(s).', { n: completion.errors }) }}</p>
    <details v-if="completion.sortChanges.length" class="small">
      <summary>{{ t('{n} nom(s) de tri corrigé(s)', { n: completion.sortChanges.length }) }}</summary>
      <ul>
        <li v-for="c in completion.sortChanges" :key="c">{{ c }}</li>
      </ul>
      <p class="muted">{{ t('Pour corriger un nom : champ « Nom de tri » sur la fiche d’un de ses CD.') }}</p>
    </details>
  </div>
</template>

<style scoped>
.todo {
  margin: 0;
  padding-left: 18px;
}
</style>
