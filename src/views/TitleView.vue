<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Icon from '../components/Icon.vue'
import StreamSheet from '../components/StreamSheet.vue'
import SendSeen from '../components/item/SendSeen.vue'
import TitleSheet from '../components/item/TitleSheet.vue'
import { useHomeDetails } from '../composables/useHomeDetails'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, PileStatus } from '../db/types'
import { t } from '../i18n'
import { boxTitles } from '../lib/boxTitles'
import { seriesText } from '../lib/seriesKind'
import { seenIn, tickEpisodes } from '../services/episodes'
import { pileLabel, pileStatusesFor, setTitleStatus, titleStatusOf } from '../services/pile'
import { seriesLink } from '../services/seriesPage'
import { useScreenTitle } from '../services/screenTitle'
import type { TitleInfo } from '../services/titleDb'
import { loadEpisodes, refreshTitles, titleInfos } from '../services/titleInfo'
import { titleItem } from '../services/titleItem'
import { titleName } from '../services/titleName'
import { hasTmdbKey } from '../services/tmdb'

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
const series = computed(() => (cd.value ? seriesText(cd.value)?.name : undefined))

const status = computed(() => (cd.value && title.value ? titleStatusOf(cd.value, title.value.key) : undefined))
function choose(s: PileStatus) {
  void setTitleStatus(props.id, props.cle, status.value === s ? undefined : s)
}
/** Ce que Jellyfin sait de ce film ou de cette saison. */
const { home, reread: rereadHome } = useHomeDetails(
  () => (cd.value && title.value ? titleItem(cd.value, title.value, info.value) : undefined),
  () => cd.value && title.value && JSON.stringify([cd.value.id, title.value, cd.value.series, info.value?.year]),
)
/** Une saison : ses épisodes vus. */
const numbers = computed(() => info.value?.episodes?.map((e) => e.number) ?? [])
const seen = computed(() => (cd.value && isSeason.value ? seenIn(cd.value, props.cle, numbers.value) : undefined))
const tick = (episodes: number[], on: boolean) => void tickEpisodes(props.id, props.cle, episodes, on, numbers.value)
/** Ce film seul, ou cette saison, et l'épisode touché. */
const streamSheet = ref<InstanceType<typeof StreamSheet>>()
function play(episode?: number) {
  if (cd.value && title.value) streamSheet.value?.open(titleItem(cd.value, title.value, info.value), episode)
}
/** D'un titre à l'autre sans empiler les écrans : Retour ramène au coffret. */
function go(key: string) {
  void router.replace({ name: 'titre', params: { id: props.id, cle: key } })
}
</script>

<template>
  <main class="page stack title-page">
    <p v-if="cd !== undefined && !title" class="notice notice-danger">{{ t('Ce titre n’est plus dans le coffret.') }}</p>
    <template v-if="cd && title">
      <TitleSheet :name="name" :info="info" :is-season="isSeason" :seen="seen" :home="home" playable @play="play" @tick="tick">
        <template #under>
          <RouterLink v-if="series" :to="seriesLink(cd)" class="series-link">
            {{ series }}
          </RouterLink>
          <div class="segmented" role="radiogroup" :aria-label="t('Où j’en suis')">
            <button
              v-for="s in pileStatusesFor('video', isSeason)"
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
          <SendSeen :id="`${cd.id}/${title.key}`" :home="home" :seen="status === 'fini'" @changed="rereadHome" />
        </template>
        <RouterLink :to="`/cd/${id}`" class="card box-link">
          <span
            ><Icon name="box" /> <strong>{{ t('Dans le coffret') }}</strong><span class="small muted"> · {{ cd.title }}</span></span
          >
          <Icon name="chevron-right" />
        </RouterLink>

        <template #end>
          <nav v-if="before || after" class="around">
            <button v-if="before" type="button" class="btn" @click="go(before.key)">
              <Icon name="chevron-left" /><span>{{ titleName(before) }}</span>
            </button>
            <button v-if="after" type="button" class="btn next" @click="go(after.key)">
              <span>{{ titleName(after) }}</span><Icon name="chevron-right" />
            </button>
          </nav>
        </template>
      </TitleSheet>
      <StreamSheet ref="streamSheet" />
    </template>
  </main>
</template>

<style scoped>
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
