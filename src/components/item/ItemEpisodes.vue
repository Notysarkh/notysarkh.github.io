<script setup lang="ts">
import { computed, watch } from 'vue'
import { useLiveQuery } from '../../composables/useLiveQuery'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { singleSeason } from '../../lib/boxTitles'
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
const info = computed(() => season.value && infos.value.get(season.value.key))
watch([() => props.cd.id, season, hasTmdbKey], () => void refreshTitles(props.cd), { immediate: true })
watch(info, (i) => i && season.value && void loadEpisodes(i, season.value.season!), { immediate: true })
</script>

<template>
  <details v-if="info?.episodes?.length" class="card">
    <summary>
      <strong>{{ t('Épisodes') }}</strong><span class="small muted"> · {{ info.episodes.length }}</span>
    </summary>
    <EpisodeList :episodes="info.episodes" playable @play="$emit('play', $event)" />
    <p class="small muted source">{{ t('Infos : {source}', { source: info.source! }) }}</p>
  </details>
</template>

<style scoped>
.source {
  margin: 8px 0 0;
}
</style>
