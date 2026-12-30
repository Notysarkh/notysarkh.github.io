<script setup lang="ts">
import { REACTION_MS, react, useMood } from '../services/mood'
import type { MwaFace } from '../components/Mwa.vue'
import Icon from '../components/Icon.vue'
import { computed, ref, watch } from 'vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import ScanAnswer from '../components/ScanAnswer.vue'
import ScanQueueItem from '../components/ScanQueueItem.vue'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import CoverImage from '../components/CoverImage.vue'
import WhereToShelve from '../components/WhereToShelve.vue'
import { clearRecentAdds, noteRecentAdds, recentAdds } from '../services/recentAdds'
import { inFreeShelving, locationLabel } from '../services/layout'
import { platformLabel } from '../lib/platforms'
import { isDigitalOnly } from '../lib/digital'
import { mediaOf } from '../lib/media'
import { signal, unlockAudio } from '../lib/feedback'
import { hasDiscogsToken } from '../services/discogs'
import {
  addScan,
  emptyQueue,
  isReady,
  needsAction,
  retryErrors,
  sendUnknownToReview,
  setScanHint,
  useSearchResult,
  validateReady,
} from '../services/scanQueue'
import { photoSize, prepareRead, readPhoto, readerReady } from '../services/photoReader'
import { resolveSeenItem } from '../services/photoItems'
import { setPendingPhoto } from '../services/pendingPhoto'
import { demoStepLabel } from '../services/demo'
import { photoToThumbnail } from '../lib/image'
import { useRouter } from 'vue-router'
import { isIsbn } from '../services/books'
import { hasTmdbKey } from '../services/tmdb'
import { hasRawgKey } from '../services/rawg'
import PlatformSelect from '../components/PlatformSelect.vue'
import type { Platform } from '../db/types'
import { currentMedia, layoutAppliedAtFor, saveSetting, settings } from '../services/settings'
import { offerUndo } from '../services/undo'
import { mediaInfo } from '../lib/media'
import { plural, shown, t } from '../i18n'
import T from '../components/T.vue'

// Écran de scan, pour ajouter : caméra (ou saisie du code), file d'attente, validation groupée.
// (Ranger sa pile se fait depuis l'écran Rangement ; les fiches « à vérifier » sont dans la Collection.)

const media = computed(() => mediaInfo(currentMedia()))
const isCd = computed(() => media.value.id === 'cd')

const queue = useLiveQuery(() => db.scans.orderBy('scannedAt').reverse().toArray(), [] as ScanItem[])
const ownedAlbums = useLiveQuery(
  async () => new Set((await db.cds.orderBy('mbReleaseGroupId').uniqueKeys()) as string[]),
  new Set<string>(),
)

const toDo = computed(() => queue.value.filter(needsAction))
const others = computed(() => queue.value.filter((i) => !needsAction(i)))

const counts = computed(() => {
  const c = { attente: 0, prets: 0, choisir: 0, introuvables: 0, erreurs: 0 }
  for (const i of queue.value) {
    if (i.state === 'en_attente' || i.state === 'recherche' || (i.state === 'trouve' && !isReady(i))) c.attente++
    else if (i.state === 'trouve' && i.include) c.prets++
    else if (i.state === 'a_choisir') c.choisir++
    else if (i.state === 'introuvable') c.introuvables++
    else if (i.state === 'erreur') c.erreurs++
  }
  return c
})

// Message après chaque scan
const message = ref<{ text: string; cls: string } | null>(null)
let messageTimer: ReturnType<typeof setTimeout> | undefined
function show(text: string, cls: string, face: MwaFace = cls === 'notice-ok' ? 'happy' : 'puzzled') {
  message.value = { text, cls }
  react(face)
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => (message.value = null), REACTION_MS)
}

const router = useRouter()
const scanner = ref<InstanceType<typeof BarcodeScanner>>()
/** Caméra allumée : le message se lit sur son image, le reste de l'écran est trop bas. */
const onCamera = computed(() => !!scanner.value?.running)

// --- Jeux : « Lire la boîte » (Claude lit la face avant, vue par la caméra du scanner) ---
// Beaucoup de codes-barres de jeux sont inconnus des bases gratuites : le jeu est alors reconnu par sa boîte,
// et garde le code-barres scanné. Sans jeu en attente, l'image part sur l'écran « Par photo ».
// Jeux de société : même bouton (aucune base ne connaît leurs codes-barres, la boîte fait la fiche).
const isGame = computed(() => media.value.id === 'jeu' || media.value.id === 'societe')
/** Le dernier jeu scanné dont le code est inconnu. */
const unknownGame = computed(() =>
  isGame.value ? queue.value.find((i) => i.media === media.value.id && i.state === 'introuvable') : undefined,
)
const readingBox = ref(false)
const boxInput = ref<HTMLInputElement>()

// Lecteur pas prêt (pas de clé, ou téléphone hors de l'appli Android) : le bouton reste là et explique.
const boxKeyAsked = ref(false)
async function readBox() {
  if (!readerReady()) {
    boxKeyAsked.value = true
    return
  }
  if (!(await prepareRead())) return
  const shot = scanner.value?.snapshot()
  if (shot) void readBoxImage(shot)
  // Caméra éteinte : l'appareil photo du téléphone.
  else boxInput.value?.click()
}
async function onBoxFile(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) await readBoxImage(await photoToThumbnail(file, photoSize()))
}
async function readBoxImage(dataUrl: string) {
  const target = unknownGame.value
  if (!target) {
    setPendingPhoto(dataUrl)
    await router.push('/photo')
    return
  }
  readingBox.value = true
  try {
    const kind = target.media === 'societe' ? 'societe' : 'jeu'
    const hint = kind === 'jeu' ? (target.platform ?? (settings.scanPlatform || undefined)) : undefined
    const [seen] = await readPhoto(dataUrl, kind, hint)
    if (!seen) {
      signal('warn')
      show(t('Rien de lu sur la boîte : montre la face avant bien droite, sans reflets, puis réessaie.'), 'notice-warn')
      return
    }
    const platform = seen.platform ?? hint
    const found = await resolveSeenItem({ ...seen, platform }, kind, target.barcode)
    if (found.chosen) {
      await useSearchResult(target.id, found.chosen, platform, undefined, 'Code-barres inconnu : jeu reconnu sur la photo de sa boîte')
      signal('ok')
      show(t('« {title} » lu sur la boîte (code {code} gardé).', { title: found.chosen.draft.title, code: target.barcode }), 'notice-ok')
    } else {
      await setScanHint(target.id, seen.title, platform)
      signal('warn')
      show(t('Lu : « {title} », mais introuvable dans les bases : corrige le titre dans la file.', { title: seen.title }), 'notice-warn')
    }
  } catch (e) {
    signal('error')
    show(e instanceof Error ? t(e.message) : t('Lecture de la photo impossible.'), 'notice-danger')
  } finally {
    readingBox.value = false
  }
}

// Hors mode rafale, on met la caméra en pause après chaque code.
const paused = ref(false)

/** Rafale allumée pendant une pause : le scan reprend tout de suite. */
async function toggleBurst() {
  await saveSetting('burstMode', !settings.burstMode)
  if (settings.burstMode) paused.value = false
}

async function onCode(code: string) {
  const result = await addScan(code)
  if (result === 'ajoute') {
    signal('ok')
    show(
      isCd.value && isIsbn(code)
        ? t('ISBN {code} : c’est un livre, il ira dans « Livres & BD ».', { code })
        : t('Code {code} ajouté à la file.', { code }),
      'notice-ok',
    )
    if (!settings.burstMode) paused.value = true
  } else if (result === 'deja_dans_la_file') {
    signal('warn')
    show(t('Code {code} déjà dans la file.', { code }), 'notice-warn', 'wide')
  } else {
    signal('error')
    show(t('Le code {code} semble faux (clé de contrôle incorrecte). Vérifie-le.', { code }), 'notice-danger')
  }
}

// Saisie manuelle du code (ou douchette USB sur PC, qui « tape » le code comme un clavier)
const typed = ref('')
async function submitTyped() {
  const code = typed.value.trim()
  if (!code) return
  unlockAudio()
  // On vide le champ tout de suite : une douchette peut envoyer le code suivant très vite.
  typed.value = ''
  await onCode(code)
}

const busy = ref(false)
async function validate() {
  busy.value = true
  try {
    const ids = await validateReady()
    noteRecentAdds(ids)
    const n = ids.length
    show(plural(n, '{n} élément ajouté à ta collection.', '{n} éléments ajoutés à ta collection.'), 'notice-ok')
  } finally {
    busy.value = false
  }
}

// --- Ajoutés à l'instant : chacun garde un bouton « Ranger » (sa place dans le meuble, puis « ✓ Rangé »). ---
const recent = useLiveQuery(
  async () => (await db.cds.bulkGet(recentAdds.value)).filter((c): c is Cd => !!c),
  [] as Cd[],
  () => recentAdds.value.join(),
)
/** L'objet dont la fiche « Où le ranger » est ouverte. */
const openId = ref<string>()
/** « Ranger » possible : objet de l'univers affiché, dans un rangement calculé (pas un meuble rangé sur place). */
const canShelve = (cd: Cd) =>
  mediaOf(cd) === currentMedia() &&
  !isDigitalOnly(cd) &&
  !inFreeShelving(cd) &&
  (!!cd.location || !!cd.noBox || !!layoutAppliedAtFor(mediaOf(cd)))
const subtitle = (cd: Cd) =>
  [cd.media === 'jeu' ? platformLabel(cd.platform) : shown(cd.artist), locationLabel(cd)].filter(Boolean).join(' · ')
function clearRecent() {
  openId.value = undefined
  const before = [...recentAdds.value]
  clearRecentAdds()
  offerUndo(t('Liste effacée'), () => {
    recentAdds.value = [...new Set([...recentAdds.value, ...before])]
  })
}

async function unknownToReview() {
  const n = await sendUnknownToReview()
  show(plural(n, '{n} code envoyé dans « À vérifier ».', '{n} codes envoyés dans « À vérifier ».'), 'notice-ok')
}

/** La clé de service qui améliorerait la reconnaissance dans cet univers, si elle manque. */
const missingKey = computed(() =>
  media.value.id === 'cd' && !hasDiscogsToken()
    ? 'Discogs'
    : media.value.id === 'video' && !hasTmdbKey()
      ? 'TMDB'
      : media.value.id === 'jeu' && !hasRawgKey()
        ? 'RAWG'
        : '',
)
// Tant que la file cherche ; puis perplexe si un code qu'on cherchait n'est trouvé nulle part.
useMood(() => (readingBox.value || (counts.value.attente > 0 && navigator.onLine)) && 'search')
watch(queue, (now, before) => {
  const wasSearched = new Set(before.filter((i) => i.state !== 'introuvable').map((i) => i.id))
  if (now.some((i) => i.state === 'introuvable' && wasSearched.has(i.id))) react('puzzled')
})
</script>

<template>
  <main class="page stack scan-page">
    <label v-if="media.id === 'jeu'" class="row small console-pick">
      {{ t('Console') }}
      <PlatformSelect
        class="grow"
        :model-value="settings.scanPlatform || undefined"
        :empty-label="t('à choisir par jeu')"
        @update:model-value="saveSetting('scanPlatform', ($event ?? '') as Platform | '')"
      />
    </label>

    <BarcodeScanner ref="scanner" :paused="paused" :boards="media.id === 'societe'" @detected="onCode" @resume="paused = false">
      <template #tools>
        <button
          class="cam-tool"
          :class="{ on: settings.burstMode }"
          type="button"
          :aria-pressed="settings.burstMode"
          :aria-label="t('Mode rafale')"
          @click="toggleBurst"
        >
          {{ t('Rafale') }}
        </button>
      </template>
      <template #answer><ScanAnswer v-if="message && onCamera" :ok="message.cls === 'notice-ok'" :text="message.text" /></template>
    </BarcodeScanner>
    <p class="sr-only" role="status">{{ onCamera ? message?.text : '' }}</p>

    <!-- Code-barres inconnu (jeux, jeux de société) : la boîte est lue par le lecteur choisi, le code est gardé. -->
    <template v-if="unknownGame">
      <p class="notice notice-warn small" role="status">
        {{
          t('Jeu inconnu (code {code}) : montre la face avant de la boîte, puis touche « Lire la boîte ».', { code: unknownGame.barcode })
        }}
      </p>
      <button class="btn btn-primary" :disabled="readingBox" @click="readBox">
        <Icon name="camera" /> {{ readingBox ? demoStepLabel() || t('Lecture de la boîte…') : t('Lire la boîte') }}
      </button>
      <input ref="boxInput" type="file" accept="image/*" capture="environment" hidden @change="onBoxFile" />
      <ReaderSwitch
        v-if="boxKeyAsked && !readerReady()"
        :why="t('« Lire la boîte » reconnaît le jeu sur la photo de sa face avant, même quand son code-barres est inconnu.')"
      />
    </template>

    <form class="row" @submit.prevent="submitTyped">
      <input
        v-model="typed"
        class="grow code-field"
        inputmode="numeric"
        autocomplete="off"
        :placeholder="t('Code-barres')"
        :aria-label="t('Code-barres')"
      />
      <button class="btn" type="submit">{{ t('Chercher ce code') }}</button>
    </form>

    <!-- Les autres façons d'ajouter : une photo (un objet ou toute une rangée), le titre, ou une liste (Kindle, Steam, tableur…). -->
    <RouterLink to="/photo" class="btn door">
      <Icon name="camera" />
      <strong>{{ t('Lire une photo') }}</strong>
    </RouterLink>
    <RouterLink to="/rangement/sur-place" class="btn door">
      <Icon name="layers" />
      <strong>{{ t('Scanner une étagère') }}</strong>
    </RouterLink>
    <RouterLink to="/ajouter" class="btn door">
      <Icon name="search" />
      <strong>{{ media.id === 'video' ? t('Par titre / coffret') : t('Par titre') }}</strong>
    </RouterLink>
    <RouterLink to="/importer" class="btn door">
      <Icon name="file-up" />
      <strong>{{ t('Importer une liste') }}</strong>
    </RouterLink>
    <!-- Astuce de clé : après les boutons, pour ne pas repousser la caméra. -->
    <p v-if="missingKey" class="small muted">
      <T k="Astuce : clé {key} dans les {link} pour mieux reconnaître." :params="{ key: missingKey }"
        ><template #link
          ><RouterLink to="/reglages">{{ t('Réglages') }}</RouterLink></template
        ></T
      >
    </p>
    <p v-if="message && !onCamera" class="notice" :class="message.cls" role="status">
      {{ message.text }}
    </p>

    <section v-if="recent.length" class="stack">
      <div class="row">
        <h2 class="grow">{{ t('Ajoutés à l’instant ({n})', { n: recent.length }) }}</h2>
        <button class="btn btn-small" @click="clearRecent">{{ t('Effacer la liste') }}</button>
      </div>
      <ul class="cd-list">
        <li v-for="cd in recent" :key="cd.id" class="stack recent">
          <div class="cd-row">
            <CoverImage :urls="cd.coverUrls" :photo="cd.coverPhoto" :label="cd.title" />
            <RouterLink :to="{ name: 'cd', params: { id: cd.id } }" class="grow info">
              <span class="title">{{ cd.title }}</span>
              <span class="artist">{{ subtitle(cd) }}</span>
            </RouterLink>
            <span v-if="cd.shelvedAt" class="badge badge-ok">{{ t('✓ Rangé') }}</span>
            <button
              v-else-if="canShelve(cd)"
              class="btn btn-small"
              :aria-expanded="openId === cd.id"
              @click="openId = openId === cd.id ? undefined : cd.id"
            >
              <Icon name="box" /> {{ t('Ranger') }}
            </button>
          </div>
          <WhereToShelve
            v-if="openId === cd.id"
            :cd-id="cd.id"
            :done-label="t('Fermer')"
            @done="openId = undefined"
            @close="openId = undefined"
          />
        </li>
      </ul>
    </section>

    <section v-if="queue.length" class="stack">
      <div class="row queue-head">
        <h2 class="grow">{{ t('File d’attente ({n})', { n: queue.length }) }}</h2>
        <button class="btn btn-small btn-danger" :disabled="busy" :aria-label="t('Vider la file de scan')" @click="emptyQueue">
          <Icon name="trash" /> {{ t('Vider') }}
        </button>
      </div>
      <p class="muted small">
        {{ plural(counts.prets, '{n} prêt', '{n} prêts') }}
        <template v-if="counts.attente"> · {{ t('{n} en cours (≈ {s} s)', { n: counts.attente, s: counts.attente * 2 }) }}</template>
        <template v-if="counts.choisir"> · {{ t('{n} à choisir', { n: counts.choisir }) }}</template>
        <template v-if="counts.introuvables"> · {{ plural(counts.introuvables, '{n} introuvable', '{n} introuvables') }}</template>
        <template v-if="counts.erreurs"> · {{ t('{n} en erreur', { n: counts.erreurs }) }}</template>
      </p>

      <div class="row">
        <button v-if="counts.introuvables" class="btn btn-small" @click="unknownToReview">
          {{ t('Mettre les introuvables « À vérifier »') }}
        </button>
        <button v-if="counts.erreurs" class="btn btn-small" @click="retryErrors()">{{ t('Relancer les recherches ratées') }}</button>
      </div>

      <!-- D'abord ce qui te demande quelque chose, puis les trouvés (une ligne chacun). -->
      <template v-if="toDo.length">
        <h3 class="queue-sec">{{ t('À traiter ({n})', { n: toDo.length }) }}</h3>
        <ul class="cd-list">
          <ScanQueueItem v-for="item in toDo" :key="item.id" :item="item" :owned-albums="ownedAlbums" />
        </ul>
        <h3 v-if="others.length" class="queue-sec">{{ t('Trouvés ({n}) · touche pour corriger', { n: others.length }) }}</h3>
      </template>
      <ul v-if="others.length" class="cd-list">
        <ScanQueueItem v-for="item in others" :key="item.id" :item="item" :owned-albums="ownedAlbums" />
      </ul>
      <!-- Collé en bas de l'écran, au-dessus de la barre de navigation : toujours sous le pouce, même avec 20 objets. -->
      <button v-if="counts.prets" class="btn btn-primary btn-big validate-bar" :disabled="busy" @click="validate">
        {{ t('✓ Ajouter {n} à ma collection', { n: counts.prets }) }}
      </button>
    </section>
    <p v-else class="muted small">{{ t('File vide.') }}</p>
  </main>
</template>

<style scoped>
.queue-sec {
  margin: 4px 2px 0;
  font-size: 0.8rem;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--muted);
}
.validate-bar {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
}
/* Photo d'une couverture en cours : la barre se remet à sa place, sinon elle couvre « Prendre la photo ». */
section:has(.camera) .validate-bar {
  position: static;
}
.queue-head {
  margin-top: 16px;
}
.queue-head h2 {
  margin: 0;
}
.door {
  justify-content: flex-start;
  text-align: left;
  gap: 14px;
  padding: 12px 20px;
  border-radius: 18px;
}
.console-pick {
  gap: 4px;
}
.recent {
  gap: 8px;
}
.recent .info {
  min-width: 0;
  display: flex;
  flex-direction: column;
  color: inherit;
  text-decoration: none;
}
.recent .btn,
.recent .badge {
  flex-shrink: 0;
}
.console-pick {
  flex-wrap: nowrap;
  align-items: center;
}
</style>
