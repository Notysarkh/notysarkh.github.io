<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Candidate, Digital, MusicFormat, Platform, VideoFormat } from '../db/types'
import { isOne, plural, shown, t } from '../i18n'
import { boardInfoText } from '../lib/boardGames'
import { hasDigital } from '../lib/digital'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { sourceLabel } from '../lib/sources'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { addPicked, removeAdded } from '../services/addPicked'
import { useAllItems } from '../services/allItems'
import { key, ownedFinder } from '../services/photoItems'
import { kept } from '../services/screenState'
import { completeSeries, filmSagas, ownsSeason, seriesIn, tvSeries, type FoundSeries } from '../services/seriesSearch'
import { hasTmdbKey } from '../services/tmdb'
import { offerUndo } from '../services/undo'
import CoverImage from './CoverImage.vue'
import DigitalChoice from './DigitalChoice.vue'
import Icon from './Icon.vue'
import KeyPrompt from './KeyPrompt.vue'
import PlatformSelect from './PlatformSelect.vue'
import { yearText } from '../lib/yearText'

// Résultats d'une recherche par titre. Toucher une ligne ouvre sa fiche avant de l'enregistrer ;
// cocher plusieurs lignes les ajoute d'un coup, sans perdre la liste.

const props = defineProps<{
  results: Candidate[]
  media: MediaKind
  /** Cases à cocher (pas quand on cherche un seul objet : fiche à corriger, code-barres scanné). */
  several: boolean
  /** Résultat dont la fiche s'ouvre. */
  picking?: string
  /** Le titre cherché : sert à trouver la saga d'un film. */
  query?: string
  /** Mes envies : ce que font les cases cochées, à la place d'un ajout à la collection. */
  addWishes?: (list: Candidate[]) => Promise<void>
  /** Mes envies : ce résultat y est-il déjà ? */
  wished?: (c: Candidate) => boolean
}>()
const emit = defineEmits<{ pick: [c: Candidate] }>()
/** Console de la recherche : celle des jeux dont la base ne la donne pas. */
const platform = defineModel<Platform | undefined>('platform')

const checked = kept('checked', ref<string[]>([]))
const digital = kept('digital', ref<Digital | undefined>())
const support = kept('support', ref<VideoFormat | MusicFormat | ''>(''))
watch(
  () => props.results,
  () => {
    checked.value = []
    series.value = undefined
  },
)

// Une série entière : ses tomes seuls, dans l'ordre, tous cochés. Un 2e appui rend toute la liste.
const series = kept('series', ref<FoundSeries | undefined>())
const sagas = kept('sagas', ref<FoundSeries[]>([]))
const found = computed(() => (!props.several ? [] : props.media === 'video' ? sagas.value : seriesIn(props.results)))
/** Films sans clé TMDB : le bouton reste, et propose de la saisir. */
const sagaNeedsKey = computed(() => props.several && props.media === 'video' && !!props.query?.trim() && !hasTmdbKey())
const keyAsked = ref(false)
let sagaRun = 0
async function findSagas() {
  const mine = ++sagaRun
  sagas.value = []
  if (!props.several || props.media !== 'video' || !props.query?.trim()) return
  // TMDB muet : pas de bouton, la liste des films reste.
  const [shows, films] = await Promise.all([tvSeries, filmSagas].map((find) => find(props.query!, props.results).catch(() => [])))
  if (mine === sagaRun) sagas.value = [...shows, ...films]
}
watch([() => props.results, hasTmdbKey], findSagas)
// (retour sur cet écran : les sagas déjà trouvées sont encore là)
if (!sagas.value.length) void findSagas()
const completing = ref(false)
const list = computed(() => series.value?.volumes ?? props.results)
const have = (c: Candidate) => owned.value.has(c.key) || !!props.wished?.(c)
const tick = (volumes: Candidate[]) => {
  checked.value = [...checked.value, ...volumes.filter((c) => !have(c)).map((c) => c.key)]
}
async function toggleSeries(s: FoundSeries) {
  checked.value = []
  completing.value = false
  if (series.value?.key === s.key) return void (series.value = undefined)
  series.value = s
  tick(s.volumes)
  // Une saga arrive entière ; les tomes d'un livre se complètent à la BnF.
  if (props.media !== 'livre') return
  completing.value = true
  const stop = () => series.value?.key !== s.key || gone
  await completeSeries(
    s,
    (more) => {
      const before = new Set(series.value?.volumes.map((c) => c.key))
      series.value = more
      tick(more.volumes.filter((c) => !before.has(c.key)))
    },
    stop,
  ).catch(() => {
    // BnF muette : les tomes déjà trouvés restent.
  })
  if (!stop()) completing.value = false
}
let gone = false
onBeforeUnmount(() => {
  gone = true
  sagaRun++
})
const countOf = (s: FoundSeries) => (series.value?.key === s.key ? series.value.volumes.length : s.volumes.length)

const sizeOf = (s: FoundSeries) =>
  s.tv
    ? plural(countOf(s), '{n} saison', '{n} saisons')
    : props.media === 'video'
      ? plural(countOf(s), '{n} film', '{n} films')
      : `${shown(s.creator)} · ${plural(countOf(s), '{n} tome', '{n} tomes')}`

const picked = computed(() => list.value.filter((c) => checked.value.includes(c.key)))

const all = useAllItems()
const isOwned = computed(() => ownedFinder(all.value, props.media))
/** Films de tes coffrets : une saga ne les coche pas. */
const boxed = computed(
  () => new Set(all.value.filter((c) => mediaOf(c) === 'video' && !c.seasons?.length).flatMap((c) => (c.contents ?? []).map(key))),
)
const owned = computed(
  () =>
    new Set(
      list.value
        .filter(
          (c) =>
            isOwned.value({
              title: c.draft.title,
              platform: c.draft.platform,
              creator: c.draft.artist,
              series: c.draft.series,
              volume: c.draft.volume,
            }) ||
            (!!series.value?.tv && ownsSeason(all.value, c.draft)) ||
            (!!series.value && !series.value.tv && props.media === 'video' && boxed.value.has(key(c.draft.title))),
        )
        .map((c) => c.key),
    ),
)

const supportLabels = computed<Record<string, string> | null>(() =>
  digital.value?.only || props.addWishes
    ? null
    : props.media === 'video'
      ? VIDEO_FORMAT_LABELS
      : props.media === 'cd'
        ? MUSIC_FORMAT_LABELS
        : null,
)
const needsPlatform = computed(() => !props.addWishes && props.media === 'jeu' && picked.value.some((c) => !c.draft.platform))
const storeMissing = computed(() => !!digital.value && !digital.value.stores.length)
const platformMissing = computed(() => needsPlatform.value && !platform.value)

/** Ajout en cours : combien de fiches faites, sur combien. */
const adding = ref<{ done: number; total: number }>()
const addLabel = computed(() => {
  if (adding.value) return t('Ajout… {done} / {total}', adding.value)
  if (storeMissing.value) return t('Choisis un service')
  if (platformMissing.value) return t('Choisis la console')
  const n = picked.value.length
  if (props.addWishes) return plural(n, 'Ajouter {n} envie', 'Ajouter {n} envies')
  if (digital.value?.only) return plural(n, 'Ajouter {n} fiche', 'Ajouter {n} fiches')
  const w = mediaInfo(props.media)
  return t('✓ Ajouter {what}', { what: `${n} ${isOne(n) ? w.one : w.many}` })
})

async function add() {
  // Double appui : la première demande suffit.
  if (adding.value || !picked.value.length) return
  const list = [...picked.value]
  const ids: string[] = []
  adding.value = { done: 0, total: list.length }
  if (props.addWishes) {
    try {
      await props.addWishes(list)
      checked.value = []
    } finally {
      adding.value = undefined
    }
    return
  }
  try {
    await addPicked(list, { platform: platform.value, support: support.value || undefined, digital: digital.value }, (c, id) => {
      ids.push(id)
      checked.value = checked.value.filter((k) => k !== c.key)
      adding.value = { done: ids.length, total: list.length }
    })
  } finally {
    adding.value = undefined
    if (ids.length) offerUndo(plural(ids.length, '{n} fiche ajoutée.', '{n} fiches ajoutées.'), () => removeAdded(ids))
  }
}
</script>

<template>
  <div v-if="found.length || sagaNeedsKey" class="series">
    <button v-if="sagaNeedsKey" type="button" class="chip" :aria-expanded="keyAsked" @click="keyAsked = !keyAsked">
      <strong><Icon name="key" /> {{ t('Saga entière') }}</strong>
    </button>
    <button
      v-for="s in found"
      :key="s.key"
      type="button"
      class="chip"
      :class="{ on: series?.key === s.key }"
      :aria-pressed="series?.key === s.key"
      :disabled="!!adding"
      @click="toggleSeries(s)"
    >
      <strong>{{ media === 'video' && !s.tv ? t('Saga {name}', { name: s.name }) : t('Série {name}', { name: s.name }) }}</strong>
      <span class="small">{{ sizeOf(s) }}{{ series?.key === s.key && completing ? '…' : '' }}</span>
    </button>
  </div>
  <KeyPrompt v-if="sagaNeedsKey && keyAsked" service="tmdb" :why="t('Tous les films d’une saga, à cocher d’un coup.')" />
  <ul v-if="list.length" class="cd-list">
    <li v-for="c in list" :key="c.key" class="line">
      <label v-if="several" class="tick">
        <input
          v-model="checked"
          type="checkbox"
          :value="c.key"
          :disabled="!!adding"
          :aria-label="t('Ajouter {title}', { title: c.draft.title })"
        />
      </label>
      <button type="button" class="cd-row result" :disabled="!!picking || !!adding" @click="emit('pick', c)">
        <CoverImage :urls="c.draft.coverUrls" :label="c.draft.title" />
        <span class="grow">
          <span class="title">{{ c.draft.title }}</span>
          <span class="artist">
            <template v-if="media === 'livre' && c.draft.series && c.draft.volume">{{ t('Tome {n}', { n: c.draft.volume }) }} · </template>
            <template v-if="c.draft.media === 'jeu'">{{ c.draft.platform ? platformLabel(c.draft.platform) : t('Console ?') }} · </template>
            {{ shown(c.draft.artist) }}<template v-if="yearText(c.draft)"> · {{ yearText(c.draft) }}</template>
            <template v-if="c.draft.label && c.draft.media === 'livre'"> · {{ c.draft.label }}</template>
            <template v-if="c.draft.genres.length"> · {{ c.draft.genres.join(', ') }}</template>
            <template v-if="c.draft.media === 'societe' && boardInfoText(c.draft)"> · {{ boardInfoText(c.draft) }}</template>
          </span>
          <span class="badges">
            <span class="badge badge-info">{{ picking === c.key ? '…' : sourceLabel(c.key) }}</span>
            <span v-if="several && owned.has(c.key)" class="badge badge-ok">{{ t('Déjà dans ta collection') }}</span>
            <span v-if="wished?.(c)" class="badge badge-ok">{{ t('Dans tes envies') }}</span>
          </span>
        </span>
      </button>
    </li>
  </ul>
  <template v-if="picked.length || adding">
    <DigitalChoice v-if="hasDigital(media) && !addWishes" v-model="digital" :media="media" class="flat" />
    <select v-if="supportLabels" v-model="support" :aria-label="t('Support')">
      <option value="">{{ t('Support : celui de la fiche trouvée') }}</option>
      <option v-for="(label, k) in supportLabels" :key="k" :value="k">{{ label }}</option>
    </select>
    <PlatformSelect v-if="needsPlatform" v-model="platform" :empty-label="t('Console ?')" />
    <button type="button" class="btn btn-primary btn-big add-bar" :disabled="!!adding || storeMissing || platformMissing" @click="add">
      {{ addLabel }}
    </button>
  </template>
</template>

<style scoped>
.line {
  display: flex;
  align-items: center;
}
/* Zone à toucher de 44 px autour de la case. */
.tick {
  flex: none;
  display: flex;
  align-items: center;
  align-self: stretch;
  width: 38px;
  min-height: 44px;
  cursor: pointer;
}
.result {
  flex: 1;
  min-width: 0;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.result .title,
.result .artist {
  display: block;
}
/* Titre sur deux lignes au plus : des albums d'un même artiste commencent souvent pareil. */
.result .title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  white-space: normal;
  line-height: 1.25;
}
.badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
/* Les séries trouvées : une ligne qui défile sur le côté s'il y en a plusieurs. */
.series {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
}
.series .chip {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: 85%;
  min-height: 44px;
  padding: 8px 14px;
  border: 0;
  border-radius: 12px;
  background: var(--surface-2);
  color: var(--text);
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.series .chip > * {
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.series .chip.on {
  background: var(--text);
  color: var(--bg);
}
.flat {
  padding: 0;
}
/* Reste visible en bas de l'écran, même avec une longue liste (comme « Lire une photo »). */
.add-bar {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
}
</style>
