<script setup lang="ts">
import type { IconName } from '../lib/icons'
import Icon from './Icon.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { needsScores, refreshScores, scoresAvailable, type ScoresProgress } from '../services/scores'
import { fmtDate, t } from '../i18n'

// Réglages : récupération des avis extérieurs (Metacritic, IMDb, Rotten Tomatoes, MusicBrainz) de la collection.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
// Libellés en français, traduits à l'affichage (traductions : « Jeux », « clé RAWG requise »… dans en.ts).
const UNIVERSES: { id: MediaKind; icon: IconName; label: string; source: string; need: string }[] = [
  { id: 'jeu', icon: 'game', label: 'Jeux', source: 'Metacritic (via RAWG)', need: 'clé RAWG requise' },
  { id: 'video', icon: 'film', label: 'Films', source: 'Metacritic, IMDb, Rotten Tomatoes (via OMDb)', need: 'clé OMDb requise' },
  { id: 'cd', icon: 'music', label: 'Musique', source: 'note MusicBrainz', need: '' },
]
/** Par univers : objets qui peuvent avoir une note, et date de la dernière mise à jour. */
const stats = computed(() => {
  const m = new Map<MediaKind, { count: number; last: number }>()
  for (const cd of all.value) {
    if (!needsScores(cd, true)) continue
    const st = m.get(mediaOf(cd)) ?? { count: 0, last: 0 }
    st.count++
    st.last = Math.max(st.last, cd.scoresAt ?? 0)
    m.set(mediaOf(cd), st)
  }
  return m
})
const dateOf = (at: number) => fmtDate(at, { day: 'numeric', month: 'long' })

const running = ref<MediaKind | null>(null)
const progress = ref<ScoresProgress | null>(null)
const lastResult = ref('')
let stop = false
async function run(media: MediaKind, everything = true) {
  running.value = media
  lastResult.value = ''
  stop = false
  const p = await refreshScores(media, (x) => (progress.value = x), { all: everything, shouldStop: () => stop })
  running.value = null
  lastResult.value = t('{done} vérifiés, {found} avec une note.', { done: p.done, found: p.found })
}
</script>

<template>
  <div class="stack">
    <h2 class="sub">{{ t('Avis extérieurs') }}</h2>
    <p class="small muted">
      {{
        t(
          'Jeux : Metacritic (RAWG) · Films : Metacritic, IMDb, Rotten Tomatoes (OMDb) · Musique : MusicBrainz. Garde l’écran ouvert pendant la mise à jour.',
        )
      }}
    </p>
    <div v-for="u in UNIVERSES" :key="u.id" class="row universe">
      <span class="grow small">
        <strong><Icon :name="u.icon" /> {{ t(u.label) }}</strong> · {{ t(u.source) }}<br />
        <span class="muted">
          {{ t('{n} à noter', { n: stats.get(u.id)?.count ?? 0 })
          }}<template v-if="stats.get(u.id)?.last">
            · {{ t('dernière mise à jour le {date}', { date: dateOf(stats.get(u.id)!.last) }) }}</template
          >
        </span>
        <span v-if="!scoresAvailable(u.id)" class="muted"> · {{ t(u.need) }}</span>
      </span>
      <button class="btn btn-small" :disabled="!!running || !scoresAvailable(u.id) || !stats.get(u.id)?.count" @click="run(u.id)">
        {{ t('Récupérer toutes les notes') }}
      </button>
    </div>
    <template v-if="running && progress">
      <progress :value="progress.done" :max="progress.total || 1"></progress>
      <p class="small">
        {{ t('{done} / {total} · {found} avec une note', { done: progress.done, total: progress.total, found: progress.found }) }}
      </p>
      <button class="btn btn-small btn-stop" @click="stop = true">{{ t('Arrêter') }}</button>
    </template>
    <p v-if="lastResult" class="notice notice-ok small">{{ lastResult }}</p>
  </div>
</template>

<style scoped>
h2.sub {
  margin: 8px 0 0;
  font-size: 0.95rem;
}
.universe {
  flex-wrap: nowrap;
}
</style>
