<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import ScanQueueItem from '../components/ScanQueueItem.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import CoverImage from '../components/CoverImage.vue'
import WhereToShelve from '../components/WhereToShelve.vue'
import { clearRecentAdds, noteRecentAdds, recentAdds } from '../services/recentAdds'
import { inFreeShelving, locationLabel } from '../services/layout'
import { platformLabel } from '../lib/platforms'
import { mediaOf } from '../lib/media'
import { signal, unlockAudio } from '../lib/feedback'
import { hasDiscogsToken } from '../services/discogs'
import { addScan, isReady, retryErrors, sendUnknownToReview, validateReady } from '../services/scanQueue'
import { isIsbn } from '../services/books'
import { hasTmdbKey } from '../services/tmdb'
import { hasRawgKey } from '../services/rawg'
import PlatformSelect from '../components/PlatformSelect.vue'
import type { Platform } from '../db/types'
import { currentMedia, layoutAppliedAtFor, saveSetting, settings } from '../services/settings'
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
  mediaOf(cd) === currentMedia() && !inFreeShelving(cd) && (!!cd.location || !!cd.noBox || !!layoutAppliedAtFor(mediaOf(cd)))
const subtitle = (cd: Cd) =>
  [cd.media === 'jeu' ? platformLabel(cd.platform) : shown(cd.artist), locationLabel(cd)].filter(Boolean).join(' · ')
function clearRecent() {
  openId.value = undefined
  clearRecentAdds()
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
    <!-- Sans code-barres, code inconnu, coffret, rangée de tranches -->
    <div class="row by-title">
      <RouterLink to="/ajouter" class="btn grow"
        ><Icon name="search" /> {{ media.id === 'video' ? t('Par titre / coffret') : t('Par titre') }}</RouterLink
      >
      <RouterLink to="/photo" class="btn grow"><Icon name="camera" /> {{ t('Par photo') }}</RouterLink>
    </div>

    <label v-if="media.id === 'jeu'" class="row small console-pick">
      {{ t('Console') }}
      <PlatformSelect
        class="grow"
        :model-value="settings.scanPlatform || undefined"
        :empty-label="t('à choisir par jeu')"
        @update:model-value="saveSetting('scanPlatform', ($event ?? '') as Platform | '')"
      />
    </label>

    <p v-if="missingKey" class="small muted">
      <T k="Astuce : clé {key} dans les {link} pour mieux reconnaître." :params="{ key: missingKey }"
        ><template #link
          ><RouterLink to="/reglages">{{ t('Réglages') }}</RouterLink></template
        ></T
      >
    </p>

    <BarcodeScanner :paused="paused" @detected="onCode" @resume="paused = false" />

    <form class="row" @submit.prevent="submitTyped">
      <input
        v-model="typed"
        class="grow"
        inputmode="numeric"
        autocomplete="off"
        :placeholder="t('…ou tape le code-barres')"
        :aria-label="t('Code-barres')"
      />
      <button class="btn" type="submit">{{ t('Ajouter') }}</button>
    </form>

    <label class="row small">
      <input
        type="checkbox"
        :checked="settings.burstMode"
        @change="saveSetting('burstMode', ($event.target as HTMLInputElement).checked)"
      />
      {{ t('Mode rafale') }}
    </label>

    <p v-if="message" class="notice" :class="message.cls" role="status">{{ message.text }}</p>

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
    <p v-else class="muted small">{{ t('File vide.') }}</p>
  </main>
</template>

<style scoped>
.console-pick {
  gap: 4px;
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
