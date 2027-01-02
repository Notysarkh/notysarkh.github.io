<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute } from 'vue-router'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import KeyPrompt from '../components/KeyPrompt.vue'
import PlayRow from '../components/PlayRow.vue'
import StreamSheet from '../components/StreamSheet.vue'
import { useSeries } from '../composables/useSeries'
import { useWishStars } from '../composables/useWishStars'
import { plural, shown, t } from '../i18n'
import { jellyfinAvailable } from '../services/jellyfin'
import { titleItem } from '../services/titleItem'
import { rowDone, rowPlace, toggleDone, type SeriesRow } from '../services/seriesPage'
import { useScreenTitle } from '../services/screenTitle'
import { hasTmdbKey } from '../services/tmdb'
import { fmtMinutes } from '../services/tonight'

// Une saga, une série TV, une série de livres ou de BD : ses titres dans l'ordre, seuls, en coffret ou manquants.

const props = defineProps<{ cle: string }>()
const route = useRoute()
const { all, group, page } = useSeries(
  () => props.cle,
  () => (typeof route.query.fiche === 'string' ? route.query.fiche : undefined),
)
const isSaga = computed(() => page.value?.media === 'video' && !page.value.tv)
useScreenTitle(() => (isSaga.value ? t('Saga') : undefined))

const count = computed(() => {
  const p = page.value
  if (!p) return ''
  if (p.total) return t('{owned} sur {total}', { owned: p.owned, total: p.total })
  if (p.media === 'livre') return plural(p.owned, '{n} tome', '{n} tomes')
  return p.tv ? plural(p.owned, '{n} saison', '{n} saisons') : plural(p.owned, '{n} film', '{n} films')
})
const details = (r: SeriesRow) =>
  [
    r.year,
    r.creator && shown(r.creator),
    r.minutes && fmtMinutes(r.minutes),
    r.episodes && plural(r.episodes, '{n} épisode', '{n} épisodes'),
  ]
    .filter(Boolean)
    .join(' · ')
function target(r: SeriesRow) {
  if (r.missing) return r.missing.opens ? { name: 'manque', params: { cle: group.value!.key, titre: r.missing.title } } : undefined
  return r.box ? { name: 'titre', params: { id: r.cd!.id, cle: r.box.key } } : `/cd/${r.cd!.id}`
}
/** Un film ou une saison que tu as se lance d'ici, comme depuis sa fiche. */
const streamSheet = ref<InstanceType<typeof StreamSheet>>()
const playable = (r: SeriesRow) => jellyfinAvailable() && page.value?.media === 'video' && !!r.cd
const play = (r: SeriesRow) => streamSheet.value?.open(r.box ? titleItem(r.cd!, r.box, { year: r.year }) : r.cd!)
const doneLabel = (r: SeriesRow) =>
  page.value?.media === 'livre' ? t('« {title} » : lu', { title: r.name }) : t('« {title} » : vu', { title: r.name })

const { starred, toggle } = useWishStars(() => page.value?.rows.flatMap((r) => r.missing?.wish ?? []) ?? [])

/** Saga sans clé TMDB : les vrais titres restent proposés. */
const needsKey = computed(() => isSaga.value && !hasTmdbKey())
const keyAsked = ref(false)
</script>

<template>
  <main class="page stack">
    <p v-if="!page && all.length" class="notice">{{ t('Cette série n’est plus dans ta collection.') }}</p>
    <template v-if="page">
      <div class="top">
        <h2>{{ page.name }}</h2>
        <span class="muted">{{ count }}</span>
      </div>
      <div v-if="page.total" class="bar" role="img" :aria-label="count">
        <span :style="{ width: `${(100 * page.owned) / page.total}%`, background: `var(--uni-${page.media})` }"></span>
      </div>

      <ol class="card rows">
        <li v-for="r in page.rows" :key="r.id" :class="{ missing: r.missing }">
          <component :is="target(r) ? 'RouterLink' : 'span'" :to="target(r)" class="open">
            <CoverImage :urls="r.coverUrls" :photo="r.photo" :label="r.title" later class="poster" />
            <span class="text">
              <strong>{{ r.name }}</strong>
              <span v-if="details(r)" class="small muted">{{ details(r) }}</span>
              <span v-if="rowPlace(r)" class="place">{{ rowPlace(r) }}</span>
            </span>
          </component>
          <button
            v-if="r.missing"
            type="button"
            class="act star"
            :class="{ on: starred(r.missing.wish) }"
            :aria-pressed="starred(r.missing.wish)"
            :aria-label="t('Mes envies : {title}', { title: r.name })"
            @click="toggle(r.missing.wish)"
          >
            <Icon name="star" :filled="starred(r.missing.wish)" />
          </button>
          <button
            v-else
            type="button"
            class="act done"
            :class="{ on: rowDone(r) }"
            :aria-pressed="rowDone(r)"
            :aria-label="doneLabel(r)"
            @click="toggleDone(r)"
          >
            <Icon name="check" />
          </button>
          <PlayRow v-if="playable(r)" :title="r.name" @click="play(r)" />
          <Icon v-else name="chevron-right" class="chevron" :class="{ none: !target(r) }" />
        </li>
      </ol>

      <template v-if="needsKey">
        <KeyPrompt v-if="keyAsked" service="tmdb" :why="t('Le vrai titre de chaque film qui manque à tes sagas.')" />
        <button v-else type="button" class="btn btn-small" @click="keyAsked = true">
          <Icon name="key" /> {{ t('Titres des films qui manquent') }}
        </button>
      </template>
      <StreamSheet ref="streamSheet" />
    </template>
  </main>
</template>

<style scoped>
.top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.top h2 {
  min-width: 0;
  margin: 0;
  overflow-wrap: anywhere;
}
.top span {
  flex: none;
}
/* À la couleur de l'univers, comme sa pastille. */
.bar {
  height: 6px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
}
.bar span {
  display: block;
  height: 100%;
  border-radius: inherit;
}
.rows {
  margin: 0;
  padding: 4px 14px;
  list-style: none;
}
li {
  position: relative;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 9px 0;
}
li + li {
  border-top: 1px solid var(--line);
}
.open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  color: inherit;
  text-decoration: none;
}
/* Toute la ligne ouvre le titre, chevron compris ; la coche et l'étoile passent devant. */
a.open::after {
  content: '';
  position: absolute;
  inset: 0;
}
.poster {
  width: 50px !important;
  height: 71px !important;
  border-radius: 7px;
  font-size: 0.85rem;
}
.missing .poster {
  opacity: 0.55;
}
.text {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.text strong {
  line-height: 1.25;
  overflow-wrap: anywhere;
}
.place {
  color: var(--muted);
  font-size: 0.8rem;
  font-weight: 700;
}
.missing .place {
  color: var(--warn);
}
.act {
  position: relative;
  z-index: 1;
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: var(--muted);
  font-size: 1.45rem;
  cursor: pointer;
}
.done.on {
  color: var(--ok);
}
.star.on {
  color: var(--accent);
}
.chevron {
  flex: none;
  color: var(--muted);
}
.none {
  visibility: hidden;
}
</style>
