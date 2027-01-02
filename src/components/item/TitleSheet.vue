<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { shown, t } from '../../i18n'
import type { HomeDetails } from '../../services/homeDetails'
import type { TitleInfo } from '../../services/titleDb'
import { episodeCount } from '../../services/titleName'
import { hasTmdbKey } from '../../services/tmdb'
import { fmtMinutes } from '../../services/tonight'
import CoverImage from '../CoverImage.vue'
import Icon from '../Icon.vue'
import KeyPrompt from '../KeyPrompt.vue'
import EpisodeList from './EpisodeList.vue'
import FoldedText from './FoldedText.vue'
import HomeCover from './HomeCover.vue'

// La page d'un titre : dans un coffret (TitleView) ou manquant (MissingTitleView). Chacune pose ses gestes autour.
// Emplacements : `under` (sous le nom), défaut (sous l'en-tête), `end` (en bas).

const props = defineProps<{
  name: string
  info?: TitleInfo
  isSeason?: boolean
  isBook?: boolean
  /** Saison possédée : ses épisodes vus. */
  seen?: ReadonlySet<number>
  /** Possédé : il se regarde. */ playable?: boolean
  /** Ce que dit le serveur Jellyfin : montré seulement là où il manque quelque chose. */
  home?: HomeDetails
}>()
defineEmits<{ play: [episode?: number]; tick: [episodes: number[], on: boolean] }>()

const covers = computed(() => props.info?.coverUrls ?? (props.info?.posterUrl ? [props.info.posterUrl] : []))
const line = computed(() => {
  const i = props.info
  return [
    i?.director && shown(i.director),
    i?.year,
    i?.durationMin && fmtMinutes(i.durationMin),
    i?.episodeCount && episodeCount(i.episodeCount, props.seen?.size),
  ]
    .filter(Boolean)
    .join(' · ')
})
const keyAsked = ref(false)
watch(
  () => props.name,
  () => (keyAsked.value = false),
)
</script>

<template>
  <div class="head">
    <HomeCover v-slot="{ photo, missing }" :key="name" :item="home?.id">
      <div class="cover">
        <CoverImage :urls="covers" :photo="photo" :label="name" class="poster" @missing="missing" />
        <button v-if="playable" type="button" class="play" :aria-label="t('Regarder en ligne')" @click="$emit('play')">
          <Icon name="play" />
        </button>
      </div>
    </HomeCover>
    <h1>{{ name }}</h1>
    <p v-if="line" class="muted">{{ line }}</p>
    <slot name="under"></slot>
  </div>
  <slot></slot>
  <FoldedText v-if="info?.synopsis" :title="isBook ? t('Résumé') : t('Synopsis')" :text="info.synopsis" />
  <FoldedText v-else-if="home?.synopsis" :title="t('Synopsis')" :text="home.synopsis" source="Jellyfin" />
  <template v-else-if="!isBook && !hasTmdbKey()">
    <KeyPrompt
      v-if="keyAsked"
      service="tmdb"
      :why="isSeason ? t('Les épisodes et l’affiche de la saison.') : t('Le synopsis et l’affiche du film.')"
    />
    <section v-else class="card synopsis">
      <h2>{{ t('Synopsis') }}</h2>
      <button type="button" class="btn btn-small" @click="keyAsked = true">{{ t('Ajouter ma clé TMDB gratuite') }}</button>
    </section>
  </template>

  <section v-if="info?.episodes?.length" class="card">
    <h2>{{ t('Épisodes') }}</h2>
    <EpisodeList
      :key="name"
      :episodes="info.episodes"
      :seen="seen"
      :playable="playable"
      @play="$emit('play', $event)"
      @tick="(episodes, on) => $emit('tick', episodes, on)"
    />
  </section>

  <dl v-if="info?.actors?.length || home?.actors.length || info?.genres?.length" class="card facts">
    <template v-if="info?.actors?.length">
      <dt>{{ t('Acteurs') }}</dt>
      <dd>{{ info.actors.join(', ') }}</dd>
    </template>
    <template v-else-if="home?.actors.length">
      <dt>{{ t('Acteurs') }}</dt>
      <dd>
        {{ home.actors.join(', ') }} <span class="small muted from">{{ t('Infos : {source}', { source: 'Jellyfin' }) }}</span>
      </dd>
    </template>
    <template v-if="info?.genres?.length">
      <dt>{{ t('Genres') }}</dt>
      <dd>{{ info.genres.join(', ') }}</dd>
    </template>
  </dl>
  <p v-if="info?.source" class="small muted source">{{ t('Infos : {source}', { source: info.source }) }}</p>

  <slot name="end"></slot>
</template>

<style scoped>
.head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
}
.cover {
  position: relative;
  display: flex;
  margin-bottom: 8px;
}
/* Comme sur la pochette d'une fiche. */
.play {
  position: absolute;
  left: 6px;
  bottom: 6px;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 999px;
  background: var(--raised);
  color: var(--text);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  font-size: 1.15rem;
  cursor: pointer;
}
.poster {
  width: 156px !important;
  height: 222px !important;
  border-radius: 13px;
  box-shadow: 0 14px 34px rgba(0, 0, 0, 0.28);
  font-size: 1.8rem;
}
.head h1,
.head p {
  margin: 0;
}
.head h1 {
  overflow-wrap: anywhere;
}
section h2 {
  margin: 0 0 6px;
  font-size: 1rem;
}
.facts {
  display: grid;
  grid-template-columns: auto 1fr;
  margin: 0;
  padding: 2px 14px;
}
.facts dt {
  color: var(--muted);
}
.facts dt,
.facts dd {
  padding: 11px 0;
}
.facts dd {
  margin: 0;
  padding-left: 14px;
  font-weight: 600;
  text-align: right;
  overflow-wrap: anywhere;
}
.facts dd ~ dt,
.facts dd ~ dd {
  border-top: 1px solid var(--line);
}
.from {
  display: block;
  font-weight: 400;
}
.source {
  margin: 0;
  text-align: center;
}
</style>
