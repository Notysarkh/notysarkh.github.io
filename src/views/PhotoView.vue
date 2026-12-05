<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useMedia } from '../composables/useMedia'
import { itemsOf } from '../db/database'
import type { Candidate, Cd, MusicFormat, Platform, VideoFormat } from '../db/types'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { platformLabel } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { addCd } from '../services/collection'
import { alreadyOwnedItem, draftForPhotoItem, resolveSeenItem, sameItem, type PhotoItem } from '../services/photoItems'
import { saveSetting, settings } from '../services/settings'
import { hasAnthropicKey, readItemsFromPhoto } from '../services/vision'

// Identification par photo, dans tous les univers : une couverture / jaquette / pochette, ou une rangée vue par la
// tranche. Claude lit les titres (et l'auteur, l'artiste, la console ou le support), l'appli cherche chaque objet
// dans les bases de l'univers, tu vérifies puis tu ajoutes.

interface Row extends PhotoItem {
  id: number
  platform?: Platform
  support?: VideoFormat | MusicFormat
  add: boolean
  owned?: Cd
  /** Déjà dans la liste (même objet sur une photo précédente) : décoché. */
  twin?: boolean
  resolving: boolean
}

const { media, w } = useMedia()
const isGame = computed(() => media.value === 'jeu')
const supportLabels = computed<Record<string, string> | null>(() =>
  media.value === 'video' ? VIDEO_FORMAT_LABELS : media.value === 'cd' ? MUSIC_FORMAT_LABELS : null,
)
/** Mots de l'écran, selon l'univers. */
const words = computed(() =>
  ({
    jeu: { cover: 'une jaquette', row: 'une rangée de jeux vus par la tranche', read: 'les titres et la console' },
    livre: { cover: 'une couverture', row: 'une rangée de livres vus par le dos', read: 'les titres, les auteurs et les tomes' },
    cd: { cover: 'une pochette', row: 'une rangée de CD ou de vinyles vus par la tranche', read: 'les artistes, les titres et le support' },
    video: { cover: 'une jaquette', row: 'une rangée de DVD ou de Blu-ray vus par la tranche', read: 'les titres et le support' },
  })[media.value],
)

const titleOf = (r: Row) => r.chosen?.draft.title ?? r.seen.title
const creatorOf = (r: Row) => r.chosen?.draft.artist ?? r.seen.creator
const keyOf = (r: Row) => ({ title: titleOf(r), platform: r.platform, creator: creatorOf(r) })

const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const rows = reactive<Row[]>([])
const reading = ref(false)
const error = ref('')
const photo = ref<string>()
const added = ref(0)
let nextId = 1

async function onPhoto(dataUrl: string) {
  photo.value = dataUrl
  error.value = ''
  added.value = 0
  reading.value = true
  const m = media.value
  try {
    const seen = await readItemsFromPhoto(dataUrl, m, isGame.value ? settings.scanPlatform || undefined : undefined)
    if (!seen.length) error.value = `Aucun ${w.value.one} reconnu sur cette photo : rapproche-toi, évite les reflets, et cadre bien droit.`
    const fresh = seen.map((s) => {
      const row = reactive<Row>({ id: nextId++, seen: s, candidates: [], platform: s.platform, support: s.support, add: false, resolving: true })
      rows.push(row)
      return row
    })
    // Recherche de chaque objet, l'un après l'autre (les bases en ligne limitent le rythme).
    for (const row of fresh) {
      const r = await resolveSeenItem(row.seen, m)
      row.candidates = r.candidates
      row.chosen = r.chosen
      row.error = r.error
      row.platform ??= r.chosen?.draft.platform
      row.owned = alreadyOwnedItem(all.value, m, keyOf(row))
      row.twin = rows.some((o) => o !== row && !o.resolving && sameItem(keyOf(o), keyOf(row)))
      row.add = !row.owned && !row.twin && (!!row.chosen || row.seen.confidence !== 'basse')
      row.resolving = false
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Lecture impossible pour le moment.'
  } finally {
    reading.value = false
  }
}

function choose(row: Row, key: string) {
  row.chosen = row.candidates.find((c: Candidate) => c.key === key)
  row.platform = row.chosen?.draft.platform ?? row.platform
}

const toAdd = computed(() => rows.filter((r) => r.add && !r.resolving))
const busy = computed(() => reading.value || rows.some((r) => r.resolving))

async function addAll() {
  let n = 0
  for (const row of toAdd.value) {
    await addCd(draftForPhotoItem(row, media.value, { platform: row.platform, support: row.support }))
    n++
  }
  added.value = n
  rows.splice(0, rows.length)
  photo.value = undefined
}
const count = (n: number) => `${n} ${n > 1 ? w.value.many : w.value.one}`
</script>

<template>
  <main class="page stack">
    <RouterLink to="/scan" class="small">← Retour au scanner</RouterLink>
    <h1>📸 {{ w.label }} par photo</h1>
    <p v-if="!hasAnthropicKey()" class="notice notice-warn">
      Il faut d'abord ta clé API Anthropic dans les <RouterLink to="/reglages">Réglages</RouterLink> (section
      « Reconnaissance par photo »).
    </p>
    <template v-else>
      <p class="small muted">
        Photographie {{ words.cover }}, ou {{ words.row }} (20 à 30 d'un coup, bien droits, sans reflets). Claude lit
        {{ words.read }}, puis l'appli cherche chaque {{ w.one }}. Vérifie la liste avant d'ajouter. La photo est envoyée à
        Anthropic pour être lue.
      </p>
      <label v-if="isGame" class="stack">
        <span class="small"><strong>Console des jeux photographiés</strong> (aide la lecture des tranches)</span>
        <PlatformSelect :model-value="settings.scanPlatform || undefined" empty-label="Plusieurs consoles / à deviner" @update:model-value="saveSetting('scanPlatform', $event ?? '')" />
      </label>
      <PhotoCapture :has-photo="!!photo" hd :label="rows.length ? 'Photo suivante' : 'Prendre la photo'" @photo="onPhoto" />
      <p v-if="reading" class="notice small">Lecture de la photo…</p>
      <p v-if="error" class="notice notice-warn small">{{ error }}</p>
      <p v-if="added" class="notice notice-ok small">{{ count(added) }} ajouté{{ added > 1 ? 's' : '' }} à ta collection.</p>

      <ul v-if="rows.length" class="plain stack list">
        <li v-for="row in rows" :key="row.id" class="card row item" :class="{ off: !row.add }">
          <input v-model="row.add" type="checkbox" :aria-label="`Ajouter ${row.seen.title}`" :disabled="row.resolving" />
          <CoverImage :urls="row.chosen?.draft.coverUrls ?? []" :label="row.seen.title" :size="48" />
          <div class="grow stack info">
            <div>
              <strong>{{ titleOf(row) }}</strong>
              <span v-if="!isGame && creatorOf(row)" class="muted"> · {{ creatorOf(row) }}</span>
              <span v-if="row.seen.confidence !== 'haute'" class="badge badge-warn">lecture {{ row.seen.confidence }}</span>
            </div>
            <span class="small muted">
              Lu : « {{ row.seen.title }} »<template v-if="row.seen.creator"> · {{ row.seen.creator }}</template><template v-if="row.seen.volume"> · n° {{ row.seen.volume }}</template><template v-if="row.seen.platform"> · {{ platformLabel(row.seen.platform) }}</template>
            </span>
            <span v-if="row.resolving" class="small muted">Recherche…</span>
            <span v-else-if="row.owned" class="small badge badge-info">Déjà dans ta collection</span>
            <span v-else-if="row.twin" class="small badge badge-info">Déjà dans la liste (photo précédente)</span>
            <span v-else-if="!row.chosen" class="small muted">Pas trouvé : il sera ajouté « à vérifier ».</span>
            <select v-if="row.candidates.length > 1" :value="row.chosen?.key ?? ''" class="small" aria-label="Autre résultat" @change="choose(row, ($event.target as HTMLSelectElement).value)">
              <option value="">— garder le titre lu —</option>
              <option v-for="c in row.candidates" :key="c.key" :value="c.key">
                {{ c.draft.title }}<template v-if="!isGame && c.draft.artist"> · {{ c.draft.artist }}</template><template v-if="c.draft.platform"> · {{ platformLabel(c.draft.platform) }}</template><template v-if="c.draft.year"> · {{ c.draft.year }}</template>
              </option>
            </select>
            <PlatformSelect v-if="isGame" :model-value="row.platform" empty-label="Console ?" @update:model-value="row.platform = $event" />
            <select v-if="supportLabels" :value="row.support ?? ''" class="small" aria-label="Support" @change="row.support = (($event.target as HTMLSelectElement).value || undefined) as VideoFormat | MusicFormat | undefined">
              <option value="">Support : celui de la fiche trouvée</option>
              <option v-for="(label, k) in supportLabels" :key="k" :value="k">{{ label }}</option>
            </select>
          </div>
        </li>
      </ul>
      <button v-if="rows.length" class="btn btn-primary btn-big" :disabled="busy || !toAdd.length" @click="addAll">
        {{ busy ? 'Recherche en cours…' : `✓ Ajouter ${count(toAdd.length)}` }}
      </button>
    </template>
  </main>
</template>

<style scoped>
.list {
  gap: 6px;
}
.item {
  flex-wrap: nowrap;
  align-items: flex-start;
  padding: 10px;
}
.item.off {
  opacity: 0.55;
}
.info {
  gap: 4px;
  min-width: 0;
}
</style>
