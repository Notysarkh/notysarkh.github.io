<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import type { Cd } from '../db/types'
import { plural, t } from '../i18n'
import { boxTitles, type BoxTitle } from '../lib/boxTitles'
import { nextEpisode, tickEpisodes, type NextEpisode } from '../services/episodes'
import { jellyfinAvailable } from '../services/jellyfin'
import { startedFilms, type StartedFilm } from '../services/jellyfinSeen'
import { settings } from '../services/settings'
import type { TitleInfo } from '../services/titleDb'
import { groupName, loadEpisodes, refreshTitles, titleInfos } from '../services/titleInfo'
import { titleItem } from '../services/titleItem'
import { titleName } from '../services/titleName'
import { fmtMinutes } from '../services/tonight'
import CoverImage from './CoverImage.vue'
import Icon from './Icon.vue'
import PlayRow from './PlayRow.vue'

// « À continuer », en haut de Ce soir : l'épisode suivant de mes séries, et les films commencés chez moi.

/** Les trois idées doivent rester visibles sans faire défiler : au-delà, un bouton. */
const SHOWN = 2

const props = defineProps<{ all: readonly Cd[]; episodes: NextEpisode[] }>()
const emit = defineEmits<{ play: [item: Cd, episode?: number]; films: [ids: string[]] }>()

const linked = computed(() => jellyfinAvailable() && !!settings.jellyfin)
const films = shallowRef<StartedFilm[]>([])
/** Loin de la maison, le serveur ne répond pas : la liste se passe de lui. */
async function readFilms() {
  if (!linked.value || !props.all.length) return
  films.value = await startedFilms(props.all).catch(() => [])
  emit(
    'films',
    films.value.map((f) => f.cd.id),
  )
}
onMounted(readFilms)
watch(() => props.all.length > 0, readFilms)

const open = ref(false)
const ids = computed(() => [...new Set(props.episodes.map((n) => n.cd.id))].join(' '))
const infos = useLiveQuery(
  async () => new Map(await Promise.all(props.episodes.map(async (n) => [n.cd.id, await titleInfos(n.cd)] as const))),
  new Map<string, Map<string, TitleInfo>>(),
  ids,
)

interface Row {
  id: string
  cd: Cd
  title?: BoxTitle
  name: string
  detail: string
  play: [Cd, number?]
  tick?: () => void
}
const rows = computed<Row[]>(() => [
  ...films.value.flatMap((f): Row[] => {
    // La fiche telle qu'elle est maintenant : supprimée entre-temps, elle n'est plus là.
    const cd = props.all.find((c) => c.id === f.cd.id)
    if (!cd) return []
    const title = boxTitles(cd).find((x) => x.key === f.key)
    return [
      {
        id: `film ${cd.id}/${f.key ?? ''}`,
        cd,
        title,
        name: title ? titleName(title) : cd.title,
        detail: t('Arrêté à {time}', { time: fmtMinutes(f.minutes) }),
        play: [title ? titleItem(cd, title) : cd],
      },
    ]
  }),
  ...props.episodes.flatMap(({ cd, season }): Row[] => {
    const info = infos.value.get(cd.id)?.get(season.key)
    const numbers = info?.episodes?.map((e) => e.number) ?? []
    const n = nextEpisode(cd, season.key, numbers)
    if (n === undefined) return []
    const inBox = boxTitles(cd).some((x) => x.key === season.key)
    return [
      {
        id: `${cd.id}/${season.key}`,
        cd,
        title: inBox ? season : undefined,
        name: cd.series ? groupName(cd) : cd.title,
        detail: [t('Saison {s}, épisode {n}', { s: season.season, n }), info?.episodes?.find((e) => e.number === n)?.title]
          .filter(Boolean)
          .join(' · '),
        play: [inBox ? titleItem(cd, season, info) : cd, n],
        // Liste inconnue : on ne saurait pas dire que la saison est finie.
        ...(numbers.length ? { tick: () => void tickEpisodes(cd.id, season.key, [n], true, numbers) } : {}),
      },
    ]
  }),
])
const shownRows = computed(() => (open.value ? rows.value : rows.value.slice(0, SHOWN)))

// Le titre de l'épisode et la fin de la saison viennent des mêmes infos que la page de la saison.
watch(
  () => [ids.value, open.value] as const,
  async () => {
    for (const { cd, season } of props.episodes.slice(0, open.value ? undefined : SHOWN)) {
      await refreshTitles(cd)
      const info = (await titleInfos(cd)).get(season.key)
      if (info) await loadEpisodes(info, season.season)
    }
  },
  { immediate: true },
)
const target = (r: Row) =>
  r.title ? { name: 'titre', params: { id: r.cd.id, cle: r.title.key } } : { name: 'cd', params: { id: r.cd.id } }
</script>

<template>
  <section v-if="rows.length" class="card continue">
    <h2>{{ t('À continuer') }}</h2>
    <ul>
      <li v-for="r in shownRows" :key="r.id">
        <RouterLink :to="target(r)" class="open">
          <CoverImage :urls="r.cd.coverUrls" :photo="r.cd.coverPhoto" :label="r.cd.title" :size="48" />
          <span class="text">
            <strong>{{ r.name }}</strong>
            <span class="small muted">{{ r.detail }}</span>
          </span>
        </RouterLink>
        <button
          v-if="r.tick"
          type="button"
          class="seen"
          :aria-label="t('Épisode vu : {title}', { title: r.name })"
          :title="t('Vu')"
          @click="r.tick"
        >
          <Icon name="check" />
        </button>
        <PlayRow v-if="linked" :title="r.name" @click="$emit('play', ...r.play)" />
      </li>
    </ul>
    <button v-if="rows.length > SHOWN" type="button" class="btn btn-small" :aria-expanded="open" @click="open = !open">
      {{ open ? t('Moins') : plural(rows.length - SHOWN, 'Voir l’autre', 'Voir les {n} autres') }}
    </button>
  </section>
</template>

<style scoped>
.continue {
  padding: 10px 14px;
}
h2 {
  margin: 0;
  font-size: 1rem;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 7px 0;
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
.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow-wrap: anywhere;
}
.text > .small {
  overflow: hidden;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.seen {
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
</style>
