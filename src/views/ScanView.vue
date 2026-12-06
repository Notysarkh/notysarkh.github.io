<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import ScanQueueItem from '../components/ScanQueueItem.vue'
import ShelvingPanel from '../components/ShelvingPanel.vue'
import ReviewList from '../components/ReviewList.vue'
import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { ScanItem } from '../db/types'
import { signal, unlockAudio } from '../lib/feedback'
import { hasDiscogsToken } from '../services/discogs'
import { addScan, isReady, retryErrors, sendUnknownToReview, validateReady } from '../services/scanQueue'
import { isIsbn } from '../services/books'
import { hasTmdbKey } from '../services/tmdb'
import { hasRawgKey } from '../services/rawg'
import PlatformSelect from '../components/PlatformSelect.vue'
import type { Platform } from '../db/types'
import { currentMedia, saveSetting, settings } from '../services/settings'
import { mediaInfo } from '../lib/media'
import { plural, t } from '../i18n'
import T from '../components/T.vue'

// Écran de scan, en trois modes :
// - « Ajouter » : caméra (ou saisie du code), file d'attente, validation groupée ;
// - « Ranger » : chaque CD rescanné affiche son emplacement dans les meubles (après un scan d'inventaire) ;
// - « À vérifier » : les objets reconnus avec un doute, à corriger ou confirmer (pas de caméra).

const route = useRoute()
const router = useRouter()
const media = computed(() => mediaInfo(currentMedia()))
const isCd = computed(() => media.value.id === 'cd')
type Mode = 'ajouter' | 'ranger' | 'verifier'
const mode = ref<Mode>(route.query.mode === 'ranger' || route.query.mode === 'verifier' ? route.query.mode : 'ajouter')
watch(mode, (m) => void router.replace({ query: m === 'ajouter' ? {} : { mode: m } }))
/** Nombre d'objets « à vérifier » dans l'univers en cours (pastille du 3e mode). */
const reviewAll = useLiveQuery(() => db.cds.where('status').equals('a_verifier').toArray(), [] as Cd[])
const toReview = computed(() => reviewAll.value.filter((c) => mediaOf(c) === media.value.id).length)
const shelving = ref<InstanceType<typeof ShelvingPanel>>()

const queue = useLiveQuery(() => db.scans.orderBy('scannedAt').reverse().toArray(), [] as ScanItem[])
const ownedAlbums = useLiveQuery(
  async () => new Set((await db.cds.orderBy('mbReleaseGroupId').uniqueKeys()) as string[]),
  new Set<string>(),
)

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
function show(text: string, cls: string) {
  message.value = { text, cls }
  clearTimeout(messageTimer)
  messageTimer = setTimeout(() => (message.value = null), 4000)
}

// Hors mode rafale, on met la caméra en pause après chaque code.
const paused = ref(false)

async function onCode(code: string) {
  if (mode.value === 'ranger') {
    // La caméra se met en pause tant que la fiche « Où le ranger » est ouverte (voir @open).
    signal((await shelving.value?.handle(code)) ?? 'warn')
    return
  }
  const result = await addScan(code)
  if (result === 'ajoute') {
    signal('ok')
    show(
      isCd.value && isIsbn(code)
        ? t('ISBN {code} : c’est un livre, il ira dans « Livres / BD ».', { code })
        : t('Code {code} ajouté à la file.', { code }),
      'notice-ok',
    )
    if (!settings.burstMode) paused.value = true
  } else if (result === 'deja_dans_la_file') {
    signal('warn')
    show(t('Code {code} déjà dans la file.', { code }), 'notice-warn')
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
    const n = await validateReady()
    show(plural(n, '{n} élément ajouté à ta collection.', '{n} éléments ajoutés à ta collection.'), 'notice-ok')
  } finally {
    busy.value = false
  }
}

/** Depuis le mode rangement : un CD inconnu est ajouté à la file du mode « Ajouter ». */
async function addFromShelving(code: string) {
  mode.value = 'ajouter'
  await onCode(code)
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
</script>

<template>
  <main class="page stack">
    <h1 class="head">{{ t('Scanner') }}</h1>
    <div class="modes" role="tablist" :aria-label="t('Mode du scanner')">
      <button role="tab" class="chip" :class="{ active: mode === 'ajouter' }" :aria-selected="mode === 'ajouter'" @click="mode = 'ajouter'">
        <Icon name="plus" /> {{ t('Ajouter') }}
      </button>
      <button role="tab" class="chip" :class="{ active: mode === 'ranger' }" :aria-selected="mode === 'ranger'" @click="mode = 'ranger'">
        <Icon name="box" /> {{ t('Ranger') }}
      </button>
      <button
        role="tab"
        class="chip"
        :class="{ active: mode === 'verifier' }"
        :aria-selected="mode === 'verifier'"
        @click="mode = 'verifier'"
      >
        <Icon name="search" /> {{ t('À vérifier') }}<span v-if="toReview" class="pill">{{ toReview }}</span>
      </button>
    </div>

    <ReviewList v-if="mode === 'verifier'" />
    <template v-else>
      <!-- Sans code-barres, code inconnu, coffret, rangée de tranches -->
      <div v-if="mode === 'ajouter'" class="row by-title">
        <RouterLink to="/ajouter" class="btn btn-primary grow"
          ><Icon name="search" /> {{ media.id === 'video' ? t('Par titre / coffret') : t('Par titre') }}</RouterLink
        >
        <RouterLink to="/photo" class="btn grow"><Icon name="camera" /> {{ t('Par photo') }}</RouterLink>
      </div>

      <label v-if="media.id === 'jeu' && mode === 'ajouter'" class="row small console-pick">
        {{ t('Console') }}
        <PlatformSelect
          class="grow"
          :model-value="settings.scanPlatform || undefined"
          :empty-label="t('à choisir par jeu')"
          @update:model-value="saveSetting('scanPlatform', ($event ?? '') as Platform | '')"
        />
      </label>

      <p v-if="mode === 'ajouter' && missingKey" class="small muted">
        <T k="Astuce : clé {key} dans les {link} pour mieux reconnaître." :params="{ key: missingKey }"
          ><template #link
            ><RouterLink to="/reglages">{{ t('Réglages') }}</RouterLink></template
          ></T
        >
      </p>

      <BarcodeScanner :paused="paused" :compact="mode === 'ranger'" @detected="onCode" @resume="paused = false" />

      <form class="row" @submit.prevent="submitTyped">
        <input
          v-model="typed"
          class="grow"
          inputmode="numeric"
          autocomplete="off"
          :placeholder="t('…ou tape le code-barres')"
          :aria-label="t('Code-barres')"
        />
        <button class="btn" type="submit">{{ mode === 'ranger' ? t('Chercher') : t('Ajouter') }}</button>
      </form>

      <label v-if="mode === 'ajouter'" class="row small">
        <input
          type="checkbox"
          :checked="settings.burstMode"
          @change="saveSetting('burstMode', ($event.target as HTMLInputElement).checked)"
        />
        {{ t('Mode rafale') }}
      </label>

      <ShelvingPanel v-if="mode === 'ranger'" ref="shelving" @add="addFromShelving" @open="paused = $event" />

      <p v-if="message" class="notice" :class="message.cls" role="status">{{ message.text }}</p>

      <section v-if="mode === 'ajouter' && queue.length" class="stack">
        <h2>{{ t('File d’attente ({n})', { n: queue.length }) }}</h2>
        <p class="muted small">
          {{ plural(counts.prets, '{n} prêt', '{n} prêts') }}
          <template v-if="counts.attente"> · {{ t('{n} en cours (≈ {s} s)', { n: counts.attente, s: counts.attente * 2 }) }}</template>
          <template v-if="counts.choisir"> · {{ t('{n} à choisir', { n: counts.choisir }) }}</template>
          <template v-if="counts.introuvables"> · {{ plural(counts.introuvables, '{n} introuvable', '{n} introuvables') }}</template>
          <template v-if="counts.erreurs"> · {{ t('{n} en erreur', { n: counts.erreurs }) }}</template>
        </p>

        <button class="btn btn-primary btn-big" :disabled="!counts.prets || busy" @click="validate">
          {{ t('✓ Ajouter {n} à ma collection', { n: counts.prets }) }}
        </button>
        <div class="row">
          <button v-if="counts.introuvables" class="btn btn-small" @click="unknownToReview">
            {{ t('Introuvables → « À vérifier »') }}
          </button>
          <button v-if="counts.erreurs" class="btn btn-small" @click="retryErrors()">{{ t('Réessayer les erreurs') }}</button>
        </div>

        <ul class="cd-list">
          <ScanQueueItem v-for="item in queue" :key="item.id" :item="item" :owned-albums="ownedAlbums" />
        </ul>
      </section>
      <p v-else-if="mode === 'ajouter'" class="muted small">{{ t('File vide.') }}</p>
    </template>
  </main>
</template>

<style scoped>
.console-pick {
  gap: 4px;
}
.modes {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}
.modes .chip {
  padding: 9px 4px;
  font-weight: 600;
  font-size: 0.85rem;
}
.pill {
  display: inline-block;
  margin-left: 4px;
  min-width: 18px;
  padding: 0 5px;
  border-radius: 9px;
  background: var(--accent);
  color: #1b1f2a;
  font-size: 0.7rem;
  line-height: 18px;
}
.chip.active .pill {
  background: var(--primary-text);
  color: var(--primary);
}
.by-title {
  gap: 8px;
}
.by-title .btn {
  text-align: center;
  justify-content: center;
}
.head {
  margin: 0;
}
.console-pick {
  flex-wrap: nowrap;
  align-items: center;
}
</style>
