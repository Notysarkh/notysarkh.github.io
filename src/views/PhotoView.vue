<script lang="ts">
import { reactive } from 'vue'
import type { Cd, MusicFormat, Platform, VideoFormat } from '../db/types'
import type { MediaKind } from '../lib/media'
import type { PhotoItem } from '../services/photoItems'
import type { PhotoReader } from '../services/photoReader'
import { yearText } from '../lib/yearText'

interface Row extends PhotoItem {
  id: number
  platform?: Platform
  support?: VideoFormat | MusicFormat
  add: boolean
  owned?: Cd
  /** Déjà dans la liste (même objet sur une photo précédente) : décoché. */
  twin?: boolean
  resolving: boolean
  /** Numéro de la photo qui l'a lu (pour relire cette photo avec Claude). */
  shot: number
}

const newSession = () => ({
  rows: [] as Row[],
  photo: undefined as string | undefined,
  /** Numéro de la dernière photo, et le lecteur qui l'a lue. */
  shot: 0,
  lastReader: undefined as PhotoReader | undefined,
  reading: false,
  error: '',
})
/** Une liste par univers, gardée tant que l'appli est ouverte : changer d'écran ne perd pas une lecture (parfois payée). */
const sessions = reactive<Partial<Record<MediaKind, ReturnType<typeof newSession>>>>({})
let nextId = 1
</script>

<script setup lang="ts">
import { useMood } from '../services/mood'
import { beginLongWork, LONG_ENOUGH } from '../services/longWork'
import KeyPrompt from '../components/KeyPrompt.vue'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import Icon from '../components/Icon.vue'
import { computed, onMounted, ref, toRefs } from 'vue'
import { takePendingPhoto } from '../services/pendingPhoto'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { useMedia } from '../composables/useMedia'
import { itemsOf } from '../db/database'
import type { Candidate } from '../db/types'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { shrinkPhoto } from '../lib/image'
import { platformLabel } from '../lib/platforms'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { addCd } from '../services/collection'
import { alreadyOwnedItem, draftForPhotoItem, otherEdition, resolveSeenItems, sameItem, volumeOf } from '../services/photoItems'
import { saveSetting, settings } from '../services/settings'
import { canReadWithClaude, type SeenItem } from '../services/vision'
import { demoStepLabel } from '../services/demo'
import { offerUndo } from '../services/undo'
import { askDemoConsentEarly, isDoubtful, mergeReread, photoSize, readPhoto, readerReady, currentReader } from '../services/photoReader'
import { lastOcrText } from '../services/mlkitOcr'
import { isOne, plural, t } from '../i18n'

// Identification par photo, dans tous les univers : une couverture / jaquette / pochette, ou une rangée vue par la
// tranche. Claude lit les titres (et l'auteur, l'artiste, la console ou le support), l'appli cherche chaque objet
// dans les bases de l'univers, tu vérifies puis tu ajoutes.

const { media, w } = useMedia()
const isGame = computed(() => media.value === 'jeu')
const supportLabels = computed<Record<string, string> | null>(() =>
  media.value === 'video' ? VIDEO_FORMAT_LABELS : media.value === 'cd' ? MUSIC_FORMAT_LABELS : null,
)
/** Consigne de l'écran, selon l'univers (phrase entière, pour la traduction). */
const advice = computed(
  () =>
    ({
      jeu: t('Une jaquette ou une rangée de tranches, bien droite, sans reflets.'),
      livre: t('Une couverture ou une rangée de dos, bien droite, sans reflets.'),
      cd: t('Une pochette ou une rangée de tranches, bien droite, sans reflets.'),
      video: t('Une jaquette ou une rangée de tranches, bien droite, sans reflets.'),
      societe: t('Une boîte ou une pile de boîtes, bien droite, sans reflets.'),
    })[media.value],
)

const titleOf = (r: Row) => r.chosen?.draft.title ?? r.seen.title
const creatorOf = (r: Row) => r.chosen?.draft.artist ?? r.seen.creator
const keyOf = (r: Row) => ({
  title: titleOf(r),
  platform: r.platform,
  creator: creatorOf(r),
  series: r.chosen?.draft.series,
  volume: (r.chosen && volumeOf(r.chosen.draft)) ?? r.seen.volume,
})

const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
sessions[media.value] ??= newSession()
// Relue dans `sessions` : c'est la version réactive.
const session = sessions[media.value]!
const { rows: list, reading, error, photo, shot, lastReader } = toRefs(session)
const rows = list.value
const added = ref(0)

const hint = () => (isGame.value ? settings.scanPlatform || undefined : undefined)

async function onPhoto(dataUrl: string) {
  photo.value = dataUrl
  error.value = ''
  added.value = 0
  reading.value = true
  rereadKeyAsked.value = false
  const m = media.value
  const reader = currentReader()
  try {
    const seen = await readPhoto(dataUrl, m, hint(), reader)
    shot.value++
    lastReader.value = reader
    if (!seen.length) error.value = t('Aucun {one} reconnu : rapproche-toi, évite les reflets, cadre droit.', { one: w.value.one })
    await addRows(seen, m)
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Lecture impossible pour le moment.')
  } finally {
    reading.value = false
  }
}

/** Ajoute les objets lus à la liste, puis les cherche dans les bases. Chacun s'affiche dès qu'il est trouvé, sans attendre les autres. */
async function addRows(seen: SeenItem[], m: typeof media.value) {
  const fresh = seen.map((s) => {
    const row = reactive<Row>({
      id: nextId++,
      seen: s,
      candidates: [],
      platform: s.platform,
      support: s.support,
      add: false,
      resolving: true,
      shot: shot.value,
    })
    rows.push(row)
    return row
  })
  const progress = reactive({ done: 0, total: fresh.length })
  const end =
    fresh.length >= LONG_ENOUGH
      ? beginLongWork({
          line: () => ({ ...progress, text: t('Objets de la photo : {done} / {total}', progress) }),
        })
      : undefined
  try {
    const found = resolveSeenItems(
      fresh.map((row) => row.seen),
      m,
    )
    const show = async (row: Row, i: number) => {
      const r = await found[i]
      row.candidates = r.candidates
      row.chosen = r.chosen
      row.error = r.error
      row.platform ??= r.chosen?.draft.platform
      row.owned = alreadyOwnedItem(all.value, m, keyOf(row))
      row.twin = rows.some((o) => o !== row && !o.resolving && sameItem(keyOf(o), keyOf(row)))
      row.add = !row.owned && !row.twin && (!!row.chosen || row.seen.confidence !== 'basse')
      row.resolving = false
      progress.done++
    }
    await Promise.all(fresh.map(show))
  } finally {
    end?.()
  }
}

// --- « Relire avec Claude » : après une lecture par le téléphone, seules les lectures douteuses sont remplacées. ---
const doubtfulCount = computed(() => rows.filter((r) => r.shot === shot.value && isDoubtful(r.seen)).length)
const canReread = computed(() => lastReader.value === 'telephone' && !!photo.value && doubtfulCount.value > 0)
const rereadKeyAsked = ref(false)

async function rereadWithClaude() {
  if (!canReadWithClaude()) {
    rereadKeyAsked.value = true
    return
  }
  if (!photo.value) return
  error.value = ''
  reading.value = true
  const m = media.value
  try {
    const fromClaude = await readPhoto(await shrinkPhoto(photo.value, photoSize('claude')), m, hint(), 'claude')
    const mine = rows.filter((r) => r.shot === shot.value)
    const { kept, added: fresh } = mergeReread(
      mine.map((r) => r.seen),
      fromClaude,
      (a, b) => sameItem(a, b),
    )
    // Les lectures douteuses de cette photo partent ; Claude ajoute ce que le téléphone n'avait pas lu sûrement.
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].shot === shot.value && !kept.includes(rows[i].seen)) rows.splice(i, 1)
    lastReader.value = 'claude'
    await addRows(fresh, m)
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Lecture impossible pour le moment.')
  } finally {
    reading.value = false
  }
}

// Image venue du Scanner (« Lire la boîte ») : lue tout de suite.
// Sinon, en lecture offerte, l'accord est demandé dès l'ouverture : la vérification anti-robot se prépare pendant le cadrage.
onMounted(() => {
  void recheckOwned()
  const pending = takePendingPhoto()
  if (pending && readerReady()) void onPhoto(pending)
  else void askDemoConsentEarly()
})

/** Liste retrouvée : ce qui a été ajouté ailleurs entre-temps est décoché. */
async function recheckOwned() {
  if (!rows.length) return
  const now = await itemsOf(media.value)
  for (const row of rows) {
    if (row.resolving || row.owned) continue
    row.owned = alreadyOwnedItem(now, media.value, keyOf(row))
    if (row.owned) row.add = false
  }
}

function clearList() {
  const before = rows.splice(0)
  const shown = photo.value
  photo.value = undefined
  error.value = ''
  offerUndo(t('Liste effacée'), () => {
    rows.unshift(...before)
    photo.value ??= shown
  })
}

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

const adding = ref(false)
async function addAll() {
  // Double appui : la première demande suffit.
  if (adding.value) return
  adding.value = true
  try {
    let n = 0
    for (const row of [...toAdd.value]) {
      await addCd(draftForPhotoItem(row, media.value, { platform: row.platform, support: row.support }))
      // Ajouté : décoché aussitôt, pour qu'un nouvel essai après une erreur ne le reprenne pas.
      row.add = false
      n++
    }
    added.value = n
    rows.splice(0, rows.length)
    photo.value = undefined
  } finally {
    adding.value = false
  }
}
const WHY = computed(() => t('Une photo suffit pour ajouter toute une rangée de tranches ou une pile d’un coup.'))
const count = (n: number) => `${n} ${isOne(n) ? w.value.one : w.value.many}`
useMood(() => (busy.value ? 'search' : !!error.value && 'puzzled'))
</script>

<template>
  <main class="page stack">
    <!-- Qui lit : le téléphone ou Claude. Sans clé ou hors de l'appli Android, l'écran reste là et explique. -->
    <ReaderSwitch compact :why="WHY" />
    <!-- Total des objets détectés (toutes les photos de la série), en haut de la page. -->
    <p v-if="rows.length" class="notice summary" role="status">
      <strong>{{ plural(rows.length, '{n} {word} détecté', '{n} {word} détectés', { word: isOne(rows.length) ? w.one : w.many }) }}</strong>
      <template v-if="summary.searching"> · {{ t('recherche en cours ({n})', { n: summary.searching }) }}</template>
      <template v-else> · {{ t('{n} à ajouter', { n: toAdd.length }) }}</template>
      <template v-if="summary.owned"> · {{ t('{n} déjà dans ta collection', { n: summary.owned }) }}</template>
      <template v-if="summary.twins"> · {{ t('{n} en double', { n: summary.twins }) }}</template>
    </p>
    <p class="small muted tip">{{ advice }}</p>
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
      v-if="readerReady()"
      :has-photo="!!photo"
      hd
      reads
      :label="rows.length ? t('Photo suivante') : t('Prendre la photo')"
      @photo="onPhoto"
    />
    <p v-if="reading" class="notice small">
      <span>{{ demoStepLabel() || t('Lecture de la photo…') }}</span>
    </p>
    <p v-if="error" class="notice notice-warn small">{{ error }}</p>
    <!-- Tout le texte lu par le téléphone, pour comprendre une erreur de lecture. -->
    <details v-if="lastOcrText && lastReader === 'telephone'">
      <summary class="small">{{ t('Texte lu par l’appareil') }}</summary>
      <textarea class="ocr-text" readonly :value="lastOcrText" rows="12"></textarea>
    </details>
    <!-- Après le téléphone : relire seulement les lectures douteuses avec Claude. -->
    <button v-if="canReread && !reading" class="btn" type="button" @click="rereadWithClaude">
      <Icon name="new" />
      {{ t('Relire avec Claude ({n} douteux)', { n: doubtfulCount }) }}
    </button>
    <KeyPrompt
      v-if="rereadKeyAsked && !canReadWithClaude()"
      service="anthropic"
      :why="t('Claude relit la photo et remplace les titres dont l’appareil n’était pas sûr.')"
    />
    <p v-if="added" class="notice notice-ok small">
      {{
        plural(added, '{n} {word} ajouté à ta collection.', '{n} {word} ajoutés à ta collection.', {
          word: isOne(added) ? w.one : w.many,
        })
      }}
    </p>

    <ul v-if="rows.length" class="plain stack list">
      <li v-for="row in rows" :key="row.id" class="card row item" :class="{ off: !row.add }">
        <input v-model="row.add" type="checkbox" :aria-label="t('Ajouter {title}', { title: row.seen.title })" :disabled="row.resolving" />
        <CoverImage :urls="row.chosen?.draft.coverUrls ?? []" :label="row.seen.title" :size="48" />
        <div class="grow stack info">
          <div>
            <strong>{{ titleOf(row) }}</strong>
            <span v-if="!isGame && creatorOf(row)" class="muted"> · {{ creatorOf(row) }}</span>
            <span v-if="row.seen.confidence !== 'haute'" class="badge badge-warn">{{
              row.seen.confidence === 'basse' ? t('lecture basse') : t('lecture moyenne')
            }}</span>
            <span v-if="otherEdition(row)" class="badge badge-warn">{{ t('Édition à vérifier') }}</span>
          </div>
          <span class="small muted">
            {{ t('Lu : « {title} »', { title: row.seen.title }) }}<template v-if="row.seen.creator"> · {{ row.seen.creator }}</template
            ><template v-if="row.seen.publisher"> · {{ row.seen.publisher }}</template
            ><template v-if="row.seen.year"> · {{ row.seen.year }}</template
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
              ><template v-if="row.seen.year && c.draft.label"> · {{ c.draft.label }}</template
              ><template v-if="yearText(c.draft)"> · {{ yearText(c.draft) }}</template>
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
    <button v-if="rows.length" class="btn" type="button" :disabled="busy || adding" @click="clearList">
      <Icon name="trash" /> {{ t('Vider la liste') }}
    </button>
    <button v-if="rows.length" class="btn btn-primary btn-big add-bar" :disabled="busy || adding || !toAdd.length" @click="addAll">
      {{ busy ? t('Recherche en cours…') : t('✓ Ajouter {what}', { what: count(toAdd.length) }) }}
    </button>
  </main>
</template>

<style scoped>
.tip {
  margin: 0;
}
.ocr-text {
  width: 100%;
  font-family: monospace;
  font-size: 0.8rem;
}
.list {
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
/* « Ajouter N » reste visible en bas de l'écran, même avec une longue rangée de tranches. */
.add-bar {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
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
