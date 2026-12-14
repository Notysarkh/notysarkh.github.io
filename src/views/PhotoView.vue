<script setup lang="ts">
import KeyPrompt from '../components/KeyPrompt.vue'
import Icon from '../components/Icon.vue'
import { computed, onMounted, reactive, ref } from 'vue'
import { takePendingPhoto } from '../services/pendingPhoto'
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
import { canReadWithoutKey, lastOcrText, readItemsWithoutKey, type OcrMode } from '../services/mlkitOcr'
import { isOne, plural, t } from '../i18n'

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
/** Consigne de l'écran, selon l'univers (phrase entière, pour la traduction). */
const advice = computed(
  () =>
    ({
      jeu: t('Une jaquette ou une rangée de jeux par la tranche, bien droite, sans reflets.'),
      livre: t('Une couverture ou une rangée de livres par le dos, bien droite, sans reflets.'),
      cd: t('Une pochette ou une rangée de disques par la tranche, bien droite, sans reflets.'),
      video: t('Une jaquette ou une rangée de films par la tranche, bien droite, sans reflets.'),
      societe: t('Le dessus d’une boîte ou une pile de boîtes par la tranche, bien droite, sans reflets.'),
    })[media.value],
)

const titleOf = (r: Row) => r.chosen?.draft.title ?? r.seen.title
const creatorOf = (r: Row) => r.chosen?.draft.artist ?? r.seen.creator
const keyOf = (r: Row) => ({ title: titleOf(r), platform: r.platform, creator: creatorOf(r) })

// Sans clé Anthropic, dans l'appli Android : lecture sur le téléphone (ML Kit). Il faut dire si c'est une
// couverture (un objet) ou une rangée (un objet par tranche), l'OCR ne le devine pas.
const local = computed(() => !hasAnthropicKey() && canReadWithoutKey())
const ocrMode = ref<OcrMode>('tranches')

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
    const hint = isGame.value ? settings.scanPlatform || undefined : undefined
    const seen = local.value ? await readItemsWithoutKey(dataUrl, m, ocrMode.value, hint) : await readItemsFromPhoto(dataUrl, m, hint)
    if (!seen.length) error.value = t('Aucun {one} reconnu : rapproche-toi, évite les reflets, cadre droit.', { one: w.value.one })
    const fresh = seen.map((s) => {
      const row = reactive<Row>({
        id: nextId++,
        seen: s,
        candidates: [],
        platform: s.platform,
        support: s.support,
        add: false,
        resolving: true,
      })
      rows.push(row)
      return row
    })
    // Recherche de chaque objet, l'un après l'autre (les bases en ligne limitent le rythme).
    for (const row of fresh) {
      const r = await resolveSeenItem(row.seen, m)
      row.seen = r.seen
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
    error.value = e instanceof Error ? t(e.message) : t('Lecture impossible pour le moment.')
  } finally {
    reading.value = false
  }
}

// Image venue du Scanner (« Lire la boîte ») : lue tout de suite.
onMounted(() => {
  const shot = takePendingPhoto()
  if (shot && (hasAnthropicKey() || local.value)) {
    ocrMode.value = 'face'
    void onPhoto(shot)
  }
})

function choose(row: Row, key: string) {
  row.chosen = row.candidates.find((c: Candidate) => c.key === key)
  row.platform = row.chosen?.draft.platform ?? row.platform
}

const toAdd = computed(() => rows.filter((r) => r.add && !r.resolving))
const busy = computed(() => reading.value || rows.some((r) => r.resolving))
/** Bilan affiché en haut : objets détectés (toutes photos), recherche en cours, à ajouter, déjà là. */
const summary = computed(() => {
  const searching = rows.filter((r) => r.resolving).length
  return {
    searching,
    owned: rows.filter((r) => !r.resolving && r.owned).length,
    twins: rows.filter((r) => !r.resolving && !r.owned && r.twin).length,
  }
})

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
const count = (n: number) => `${n} ${isOne(n) ? w.value.one : w.value.many}`
</script>

<template>
  <main class="page stack">
    <RouterLink to="/scan" class="small">{{ t('← Retour au scanner') }}</RouterLink>
    <h1><Icon name="camera" /> {{ t('{label} par photo', { label: w.label }) }}</h1>
    <!-- Sans clé : l'écran reste là, il explique et propose de saisir la clé tout de suite. -->
    <KeyPrompt
      v-if="!hasAnthropicKey() && !local"
      service="anthropic"
      :why="
        t(
          'Une photo suffit pour ajouter plusieurs objets d’un coup : une rangée de tranches, une pile de jeux, une pochette au code inconnu.',
        )
      "
    />
    <template v-else>
      <!-- Total des objets détectés (toutes les photos de la série), en haut de la page. -->
      <p v-if="rows.length" class="notice summary" role="status">
        <strong>{{
          plural(rows.length, '{n} {word} détecté', '{n} {word} détectés', { word: isOne(rows.length) ? w.one : w.many })
        }}</strong>
        <template v-if="summary.searching"> · {{ t('recherche en cours ({n})', { n: summary.searching }) }}</template>
        <template v-else> · {{ t('{n} à ajouter', { n: toAdd.length }) }}</template>
        <template v-if="summary.owned"> · {{ t('{n} déjà dans ta collection', { n: summary.owned }) }}</template>
        <template v-if="summary.twins"> · {{ t('{n} en double', { n: summary.twins }) }}</template>
      </p>
      <p class="small muted">{{ advice }}</p>
      <template v-if="local">
        <p class="small muted">{{ t('Lecture sans clé, sur ton téléphone : vérifie chaque titre avant d’ajouter.') }}</p>
        <div class="segmented" role="radiogroup" :aria-label="t('Type de photo')">
          <button
            type="button"
            role="radio"
            :aria-checked="ocrMode === 'tranches'"
            :class="{ on: ocrMode === 'tranches' }"
            @click="ocrMode = 'tranches'"
          >
            {{ t('Rangée vue par la tranche') }}
          </button>
          <button
            type="button"
            role="radio"
            :aria-checked="ocrMode === 'face'"
            :class="{ on: ocrMode === 'face' }"
            @click="ocrMode = 'face'"
          >
            {{ t('Couverture ou jaquette') }}
          </button>
        </div>
        <details v-if="lastOcrText">
          <summary class="small">{{ t('Texte lu par le téléphone (essai)') }}</summary>
          <textarea class="ocr-text" readonly :value="lastOcrText" rows="12"></textarea>
        </details>
      </template>
      <label v-if="isGame" class="stack">
        <span class="small"
          ><strong>{{ t('Console') }}</strong></span
        >
        <PlatformSelect
          :model-value="settings.scanPlatform || undefined"
          :empty-label="t('Plusieurs consoles / à deviner')"
          @update:model-value="saveSetting('scanPlatform', $event ?? '')"
        />
      </label>
      <PhotoCapture
        :has-photo="!!photo"
        hd
        :max-size="local ? 3072 : undefined"
        :label="rows.length ? t('Photo suivante') : t('Prendre la photo')"
        @photo="onPhoto"
      />
      <p v-if="reading" class="notice small">{{ t('Lecture de la photo…') }}</p>
      <p v-if="error" class="notice notice-warn small">{{ error }}</p>
      <p v-if="added" class="notice notice-ok small">
        {{
          plural(added, '{n} {word} ajouté à ta collection.', '{n} {word} ajoutés à ta collection.', {
            word: isOne(added) ? w.one : w.many,
          })
        }}
      </p>

      <ul v-if="rows.length" class="plain stack list">
        <li v-for="row in rows" :key="row.id" class="card row item" :class="{ off: !row.add }">
          <input
            v-model="row.add"
            type="checkbox"
            :aria-label="t('Ajouter {title}', { title: row.seen.title })"
            :disabled="row.resolving"
          />
          <CoverImage :urls="row.chosen?.draft.coverUrls ?? []" :label="row.seen.title" :size="48" />
          <div class="grow stack info">
            <div>
              <strong>{{ titleOf(row) }}</strong>
              <span v-if="!isGame && creatorOf(row)" class="muted"> · {{ creatorOf(row) }}</span>
              <span v-if="row.seen.confidence !== 'haute'" class="badge badge-warn">{{
                row.seen.confidence === 'basse' ? t('lecture basse') : t('lecture moyenne')
              }}</span>
            </div>
            <span class="small muted">
              {{ t('Lu : « {title} »', { title: row.seen.title }) }}<template v-if="row.seen.creator"> · {{ row.seen.creator }}</template
              ><template v-if="row.seen.volume"> · {{ t('n° {n}', { n: row.seen.volume }) }}</template
              ><template v-if="row.seen.platform"> · {{ platformLabel(row.seen.platform) }}</template>
            </span>
            <span v-if="row.resolving" class="small muted">{{ t('Recherche…') }}</span>
            <span v-else-if="row.owned" class="small badge badge-info">{{ t('Déjà dans ta collection') }}</span>
            <span v-else-if="row.twin" class="small badge badge-info">{{ t('Déjà dans la liste') }}</span>
            <span v-else-if="!row.chosen" class="small muted">{{ t('Pas trouvé : ajouté « à vérifier ».') }}</span>
            <select
              v-if="row.candidates.length > 1"
              :value="row.chosen?.key ?? ''"
              class="small"
              :aria-label="t('Autre résultat')"
              @change="choose(row, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ t('— garder le titre lu —') }}</option>
              <option v-for="c in row.candidates" :key="c.key" :value="c.key">
                {{ c.draft.title }}<template v-if="!isGame && c.draft.artist"> · {{ c.draft.artist }}</template
                ><template v-if="c.draft.platform"> · {{ platformLabel(c.draft.platform) }}</template
                ><template v-if="c.draft.year"> · {{ c.draft.year }}</template>
              </option>
            </select>
            <PlatformSelect
              v-if="isGame"
              :model-value="row.platform"
              :empty-label="t('Console ?')"
              @update:model-value="row.platform = $event"
            />
            <select
              v-if="supportLabels"
              :value="row.support ?? ''"
              class="small"
              :aria-label="t('Support')"
              @change="row.support = (($event.target as HTMLSelectElement).value || undefined) as VideoFormat | MusicFormat | undefined"
            >
              <option value="">{{ t('Support : celui de la fiche trouvée') }}</option>
              <option v-for="(label, k) in supportLabels" :key="k" :value="k">{{ label }}</option>
            </select>
          </div>
        </li>
      </ul>
      <button v-if="rows.length" class="btn btn-primary btn-big" :disabled="busy || !toAdd.length" @click="addAll">
        {{ busy ? t('Recherche en cours…') : t('✓ Ajouter {what}', { what: count(toAdd.length) }) }}
      </button>
    </template>
  </main>
</template>

<style scoped>
.ocr-text {
  width: 100%;
  font-family: monospace;
  font-size: 0.8rem;
}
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
