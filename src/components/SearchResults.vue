<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Candidate, Digital, MusicFormat, Platform, VideoFormat } from '../db/types'
import { isOne, plural, shown, t } from '../i18n'
import { boardInfoText } from '../lib/boardGames'
import { hasDigital } from '../lib/digital'
import { mediaInfo, type MediaKind } from '../lib/media'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { sourceLabel } from '../lib/sources'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { addPicked, removeAdded } from '../services/addPicked'
import { useAllItems } from '../services/allItems'
import { ownedFinder } from '../services/photoItems'
import { kept } from '../services/screenState'
import { offerUndo } from '../services/undo'
import CoverImage from './CoverImage.vue'
import DigitalChoice from './DigitalChoice.vue'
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
}>()
const emit = defineEmits<{ pick: [c: Candidate] }>()
/** Console de la recherche : celle des jeux dont la base ne la donne pas. */
const platform = defineModel<Platform | undefined>('platform')

const checked = kept('checked', ref<string[]>([]))
const digital = kept('digital', ref<Digital | undefined>())
const support = kept('support', ref<VideoFormat | MusicFormat | ''>(''))
watch(
  () => props.results,
  () => (checked.value = []),
)

const picked = computed(() => props.results.filter((c) => checked.value.includes(c.key)))

const all = useAllItems()
const isOwned = computed(() => ownedFinder(all.value, props.media))
const owned = computed(
  () =>
    new Set(
      props.results
        .filter((c) => isOwned.value({ title: c.draft.title, platform: c.draft.platform, creator: c.draft.artist, volume: c.draft.volume }))
        .map((c) => c.key),
    ),
)

const supportLabels = computed<Record<string, string> | null>(() =>
  digital.value?.only ? null : props.media === 'video' ? VIDEO_FORMAT_LABELS : props.media === 'cd' ? MUSIC_FORMAT_LABELS : null,
)
const needsPlatform = computed(() => props.media === 'jeu' && picked.value.some((c) => !c.draft.platform))
const storeMissing = computed(() => !!digital.value && !digital.value.stores.length)
const platformMissing = computed(() => needsPlatform.value && !platform.value)

/** Ajout en cours : combien de fiches faites, sur combien. */
const adding = ref<{ done: number; total: number }>()
const addLabel = computed(() => {
  if (adding.value) return t('Ajout… {done} / {total}', adding.value)
  if (storeMissing.value) return t('Choisis un service')
  if (platformMissing.value) return t('Choisis la console')
  const n = picked.value.length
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
  <ul v-if="results.length" class="cd-list">
    <li v-for="c in results" :key="c.key" class="line">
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
            <template v-if="c.draft.media === 'jeu'">{{ c.draft.platform ? platformLabel(c.draft.platform) : t('Console ?') }} · </template>
            {{ shown(c.draft.artist) }}<template v-if="yearText(c.draft)"> · {{ yearText(c.draft) }}</template>
            <template v-if="c.draft.label && c.draft.media === 'livre'"> · {{ c.draft.label }}</template>
            <template v-if="c.draft.genres.length"> · {{ c.draft.genres.join(', ') }}</template>
            <template v-if="c.draft.media === 'societe' && boardInfoText(c.draft)"> · {{ boardInfoText(c.draft) }}</template>
          </span>
          <span class="badges">
            <span class="badge badge-info">{{ picking === c.key ? '…' : sourceLabel(c.key) }}</span>
            <span v-if="several && owned.has(c.key)" class="badge badge-ok">{{ t('Déjà dans ta collection') }}</span>
          </span>
        </span>
      </button>
    </li>
  </ul>
  <template v-if="picked.length || adding">
    <DigitalChoice v-if="hasDigital(media)" v-model="digital" :media="media" class="flat" />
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
