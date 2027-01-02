<script setup lang="ts">
import { computed, watch } from 'vue'
import { useLiveQuery } from '../../composables/useLiveQuery'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { singleSeason } from '../../lib/boxTitles'
import { seenIn, tickEpisodes } from '../../services/episodes'
import type { TitleInfo } from '../../services/titleDb'
import { loadEpisodes, refreshTitles, titleInfos } from '../../services/titleInfo'
import { hasTmdbKey } from '../../services/tmdb'
import EpisodeList from './EpisodeList.vue'

// Fiche d'une seule saison : ses épisodes, repliés (une saison peut en avoir vingt-quatre).

const props = defineProps<{ cd: Cd }>()
defineEmits<{ play: [episode: number] }>()
const season = computed(() => singleSeason(props.cd))
const infos = useLiveQuery(
  () => titleInfos(props.cd),
  new Map<string, TitleInfo>(),
  () => JSON.stringify([props.cd.id, props.cd.series, props.cd.volume, props.cd.seasons]),
)
const key = computed(() => season.value?.key ?? '')
const info = computed(() => season.value && infos.value.get(season.value.key))
const numbers = computed(() => info.value?.episodes?.map((e) => e.number) ?? [])
const seen = computed(() => seenIn(props.cd, key.value, numbers.value))
const count = computed(() => {
  const [n, total] = [seen.value.size, numbers.value.length]
  return n && n < total ? t('{owned} sur {total}', { owned: n, total }) : total
})
const tick = (episodes: number[], on: boolean) => void tickEpisodes(props.cd.id, key.value, episodes, on, numbers.value)
watch([() => props.cd.id, season, hasTmdbKey], () => void refreshTitles(props.cd), { immediate: true })
watch(info, (i) => i && season.value && void loadEpisodes(i, season.value.season!), { immediate: true })
</script>

<template>
  <details v-if="info?.episodes?.length" class="card">
    <summary>
      <strong>{{ t('Épisodes') }}</strong><span class="small muted"> · {{ count }}</span>
    </summary>
    <EpisodeList :episodes="info.episodes" :seen="seen" playable @tick="tick" @play="$emit('play', $event)" />
    <p class="small muted source">{{ t('Infos : {source}', { source: info.source! }) }}</p>
  </details>
</template>

<style scoped>
.source {
  margin: 8px 0 0;
}
</style>
