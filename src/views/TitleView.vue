<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import KeyPrompt from '../components/KeyPrompt.vue'
import EpisodeList from '../components/item/EpisodeList.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, PileStatus } from '../db/types'
import { plural, shown, t } from '../i18n'
import { boxTitles } from '../lib/boxTitles'
import { mediaOf } from '../lib/media'
import { seriesText } from '../lib/seriesKind'
import { pileLabel, pileStatusesFor, setTitleStatus, titleStatusOf } from '../services/pile'
import { useScreenTitle } from '../services/screenTitle'
import { saveSetting } from '../services/settings'
import type { TitleInfo } from '../services/titleDb'
import { loadEpisodes, refreshTitles, titleInfos } from '../services/titleInfo'
import { titleName } from '../services/titleName'
import { hasTmdbKey } from '../services/tmdb'
import { fmtMinutes } from '../services/tonight'

// Un film ou une saison d'un coffret (option C du 02/01/2027) : ses infos et son « Vu ».
// Ce n'est pas une fiche : la place, le prêt, la valeur et la suppression restent sur le coffret.

const props = defineProps<{ id: string; cle: string }>()
const router = useRouter()

/** null : le coffret n'existe plus ; undefined : lecture en cours. */
const cd = useLiveQuery(
  async () => (await db.cds.get(props.id)) ?? null,
  undefined as Cd | null | undefined,
  () => props.id,
)
const titles = computed(() => (cd.value ? boxTitles(cd.value) : []))
const at = computed(() => titles.value.findIndex((x) => x.key === props.cle))
const title = computed(() => titles.value[at.value])
const before = computed(() => titles.value[at.value - 1])
const after = computed(() => (at.value < 0 ? undefined : titles.value[at.value + 1]))
const isSeason = computed(() => title.value?.season !== undefined)
useScreenTitle(() => (isSeason.value ? t('Saison') : t('Film')))

const infos = useLiveQuery(
  () => (cd.value ? titleInfos(cd.value) : new Map<string, TitleInfo>()),
  new Map<string, TitleInfo>(),
  // Le titre, pas la fiche entière : cocher « Vu » ne doit pas faire clignoter l'affiche.
  () => cd.value && JSON.stringify([cd.value.id, cd.value.title, cd.value.series, titles.value]),
)
const info = computed(() => infos.value.get(props.cle))
watch([() => JSON.stringify([cd.value?.id, titles.value]), hasTmdbKey], () => cd.value && void refreshTitles(cd.value), { immediate: true })
watch(info, (i) => i && title.value?.season !== undefined && void loadEpisodes(i, title.value.season), { immediate: true })

const name = computed(() => (title.value ? titleName(title.value) : ''))
const line = computed(() => {
  const i = info.value
  return [
    i?.director && shown(i.director),
    i?.year,
    i?.durationMin && fmtMinutes(i.durationMin),
    i?.episodeCount && plural(i.episodeCount, '{n} épisode', '{n} épisodes'),
  ]
    .filter(Boolean)
    .join(' · ')
})
const series = computed(() => (cd.value ? seriesText(cd.value)?.name : undefined))

const status = computed(() => (cd.value && title.value ? titleStatusOf(cd.value, title.value.key) : undefined))
function choose(s: PileStatus) {
  void setTitleStatus(props.id, props.cle, status.value === s ? undefined : s)
}
/** D'un titre à l'autre sans empiler les écrans : Retour ramène au coffret. */
function go(key: string) {
  void router.replace({ name: 'titre', params: { id: props.id, cle: key } })
}
function showUniverse() {
  if (cd.value) void saveSetting('lastMedia', mediaOf(cd.value))
}
const long = computed(() => (info.value?.synopsis?.length ?? 0) > 130)
const open = ref(false)
const keyAsked = ref(false)
watch(
  () => props.cle,
  () => {
    open.value = false
    keyAsked.value = false
  },
)
</script>

<template>
  <main class="page stack title-page">
    <p v-if="cd !== undefined && !title" class="notice notice-danger">{{ t('Ce titre n’est plus dans le coffret.') }}</p>
    <template v-if="cd && title">
      <div class="head">
        <CoverImage :key="title.key" :urls="info?.posterUrl ? [info.posterUrl] : []" :label="name" class="poster" />
        <h1>{{ name }}</h1>
        <p v-if="line" class="muted">{{ line }}</p>
        <RouterLink v-if="series" :to="{ path: '/collection', query: { q: series } }" class="series-link" @click="showUniverse">
          {{ series }}
        </RouterLink>
        <div class="segmented" role="radiogroup" :aria-label="t('Où j’en suis')">
          <button
            v-for="s in pileStatusesFor('video')"
            :key="s"
            type="button"
            role="radio"
            :aria-checked="status === s"
            :class="{ on: status === s }"
            @click="choose(s)"
          >
            {{ pileLabel('video', s) }}
          </button>
        </div>
      </div>

      <RouterLink :to="`/cd/${id}`" class="card box-link">
        <span
          ><Icon name="box" /> <strong>{{ t('Dans le coffret') }}</strong><span class="small muted"> · {{ cd.title }}</span></span
        >
        <Icon name="chevron-right" />
      </RouterLink>

      <section v-if="info?.synopsis" class="card synopsis">
        <h2>{{ t('Synopsis') }}</h2>
        <p :class="{ folded: long && !open }">{{ info.synopsis }}</p>
        <button v-if="long" type="button" class="linkish small" :aria-expanded="open" @click="open = !open">
          {{ open ? t('Réduire') : t('Lire la suite') }}
        </button>
      </section>
      <template v-else-if="!hasTmdbKey()">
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
        <EpisodeList :key="title.key" :episodes="info.episodes" />
      </section>

      <dl v-if="info?.actors?.length || info?.genres?.length" class="card facts">
        <template v-if="info.actors?.length">
          <dt>{{ t('Acteurs') }}</dt>
          <dd>{{ info.actors.join(', ') }}</dd>
        </template>
        <template v-if="info.genres?.length">
          <dt>{{ t('Genres') }}</dt>
          <dd>{{ info.genres.join(', ') }}</dd>
        </template>
      </dl>
      <p v-if="info?.source" class="small muted source">{{ t('Infos : {source}', { source: info.source }) }}</p>

      <nav v-if="before || after" class="around">
        <button v-if="before" type="button" class="btn" @click="go(before.key)">
          <Icon name="chevron-left" /><span>{{ titleName(before) }}</span>
        </button>
        <button v-if="after" type="button" class="btn next" @click="go(after.key)">
          <span>{{ titleName(after) }}</span><Icon name="chevron-right" />
        </button>
      </nav>
    </template>
  </main>
</template>

<style scoped>
.head {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
}
.poster {
  width: 156px !important;
  height: 222px !important;
  margin-bottom: 8px;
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
.series-link {
  padding: 6px;
  color: inherit;
  font-weight: 600;
  text-underline-offset: 3px;
}
.box-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: inherit;
  text-decoration: none;
}
section h2 {
  margin: 0 0 6px;
  font-size: 1rem;
}
.synopsis p {
  margin: 0;
  line-height: 1.45;
  white-space: pre-line;
  overflow-wrap: anywhere;
}
.folded {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
.linkish {
  min-height: 0;
  margin-top: 6px;
  padding: 4px 0;
  border: 0;
  background: none;
  color: var(--primary);
  font-family: inherit;
  text-decoration: underline;
  cursor: pointer;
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
.source {
  margin: 0;
  text-align: center;
}
.around {
  display: flex;
  gap: 8px;
}
.around .btn {
  min-width: 0;
  max-width: calc(50% - 4px);
}
.around .btn span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.next {
  margin-left: auto;
}
</style>
