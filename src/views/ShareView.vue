<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, onMounted, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, newId } from '../db/database'
import type { Cd } from '../db/types'
import { plural, t } from '../i18n'
import { saveSetting, settings } from '../services/settings'
import { shareLists, shareText } from '../services/shareLists'
import { buildShare, listReceived, sendShare, shareFile, shareLink, shareMessage } from '../services/sharedCollection'
import { activeWishes } from '../services/wishlist'
import { buildHouseholdFile, householdStatus, importHousehold, importSummary, markHouseholdSent, syncAge } from '../services/household'

// « Partager » (raccourci de l'Accueil) : tout ce qui part vers les autres, au même endroit.
// - Ma collection, pour les cadeaux : fichier pour les proches (page « Collection partagée »).
// - Mes listes, pour les échanges : envies + objets « À échanger / à vendre », en texte ou en PDF.
// - Les collections reçues de mes proches.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const wishes = computed(() => activeWishes(settings.wishlist))
const receivedCount = ref(0)
onMounted(async () => (receivedCount.value = (await listReceived()).length))

// --- Ma collection, pour les cadeaux ---
const giftName = ref(settings.shareName)
const giftBusy = ref(false)
const giftStatus = ref('')
async function shareCollection() {
  if (!all.value.length) {
    giftStatus.value = t('Ta collection est vide : scanne d’abord quelques objets.')
    return
  }
  giftBusy.value = true
  giftStatus.value = ''
  try {
    const name = giftName.value.trim()
    if (name !== settings.shareName) await saveSetting('shareName', name)
    if (!settings.shareId) await saveSetting('shareId', newId())
    const file = shareFile(buildShare(all.value, settings.wishlist, name, settings.shareId))
    const how = await sendShare(file, shareMessage(shareLink()))
    if (how === 'telecharge') {
      giftStatus.value = t('Fichier « {name} » téléchargé. Envoie-le avec ce lien : {link}', { name: file.name, link: shareLink() })
    } else if (how === 'partage') {
      giftStatus.value = t('Collection envoyée.')
    }
  } finally {
    giftBusy.value = false
  }
}

// Lien de la page « Collection partagée », à coller dans un message à côté du fichier.
const link = shareLink()
const linkCopied = ref(false)
async function copyLink(e: Event) {
  try {
    await navigator.clipboard.writeText(link)
    linkCopied.value = true
    setTimeout(() => (linkCopied.value = false), 2500)
  } catch {
    // Presse-papiers refusé : on sélectionne le texte pour une copie à la main.
    ;((e.currentTarget as HTMLElement).previousElementSibling as HTMLInputElement | null)?.select()
  }
}

// --- Mon foyer : la même collection sur plusieurs téléphones (conjoint, colocataires) ---
/** Dernier échange et fiches changées depuis le dernier envoi : pour savoir quand renvoyer. */
const home = computed(() => householdStatus(all.value, settings))
const homeBusy = ref(false)
const homeStatus = ref<{ text: string; cls: string } | null>(null)
const homeInput = ref<HTMLInputElement>()
async function sendHousehold() {
  homeBusy.value = true
  homeStatus.value = null
  try {
    const file = await buildHouseholdFile()
    const how = await sendShare(
      file,
      t('Ma collection Mediamwa pour notre foyer. Dans Mediamwa : Accueil > Partager > « Recevoir du foyer », ou Partager > Mediamwa.'),
    )
    if (how === 'telecharge' || how === 'partage') await markHouseholdSent()
    if (how === 'telecharge') homeStatus.value = { text: t('Fichier « {name} » téléchargé.', { name: file.name }), cls: 'notice-ok' }
    else if (how === 'partage') homeStatus.value = { text: t('Collection envoyée.'), cls: 'notice-ok' }
  } finally {
    homeBusy.value = false
  }
}
async function receiveHousehold(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  homeBusy.value = true
  homeStatus.value = null
  try {
    homeStatus.value = { text: importSummary(await importHousehold(await file.text(), file.name)), cls: 'notice-ok' }
  } catch (err) {
    homeStatus.value = { text: err instanceof Error ? t(err.message) : t('Import impossible.'), cls: 'notice-danger' }
  } finally {
    homeBusy.value = false
  }
}

// --- Mes listes, pour les échanges ---
const lists = computed(() => shareLists(all.value, settings.wishlist))
const tradeCount = computed(() => lists.value.trade.reduce((n, g) => n + g.lines.length, 0))
const listsStatus = ref('')
async function shareListsText() {
  const text = shareText(lists.value)
  listsStatus.value = ''
  if (navigator.share) {
    try {
      await navigator.share({ title: t('Mes listes Mediamwa'), text })
      return
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    listsStatus.value = t('Listes copiées : colle-les dans un message.')
  } catch {
    window.prompt(t('Copie ce texte :'), text)
  }
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="share" /> {{ t('Partager') }}</h1>

    <details class="card group share-group">
      <summary>
        <Icon name="gift" /> {{ t('Ma collection, pour les cadeaux') }}
        <span class="small muted"
          >{{ plural(all.length, '{n} objet', '{n} objets') }} · {{ plural(wishes.length, '{n} envie', '{n} envies') }}</span
        >
      </summary>
      <div class="stack group-body">
        <p class="small muted">
          {{ t('Ta collection et tes envies (idées cadeaux). Tes proches cherchent ou scannent en magasin, sans appli ni compte.') }}
        </p>
        <p class="small">
          <strong>{{ plural(all.length, '{n} objet', '{n} objets') }} · {{ plural(wishes.length, '{n} envie', '{n} envies') }}</strong>
        </p>
        <label class="stack-tight">
          <span class="small">{{ t('Ton prénom (affiché chez eux)') }}</span>
          <input v-model="giftName" type="text" autocomplete="given-name" maxlength="40" />
        </label>
        <button class="btn btn-primary" :disabled="giftBusy" @click="shareCollection">
          <Icon name="upload" /> {{ t('Envoyer ma collection') }}
        </button>
        <p class="small muted">
          {{ t('Sans prix, emplacements ni notes. Renvoie-le après de gros ajouts.') }}
        </p>
        <div class="stack-tight">
          <span class="small">{{ t('Lien à envoyer avec le fichier') }}</span>
          <span class="row">
            <input
              class="grow"
              type="text"
              readonly
              :value="link"
              :aria-label="t('Lien à envoyer avec le fichier')"
              data-testid="share-link"
              @focus="($event.target as HTMLInputElement).select()"
            />
            <button type="button" class="btn btn-small" @click="copyLink">
              <Icon name="copy" /> {{ linkCopied ? t('Copié') : t('Copier') }}
            </button>
          </span>
        </div>
        <p v-if="giftStatus" class="small notice notice-ok" role="status">{{ giftStatus }}</p>
      </div>
    </details>

    <details class="card group share-group">
      <summary>
        <Icon name="home" /> {{ t('Mon foyer') }}
        <span class="small" :class="home.pending ? 'sync-state due' : 'muted'"
          >{{ home.lastSync ? t('Dernière synchro : {when}', { when: syncAge(home.lastSync) }) : t('Pas encore de synchro avec ton foyer.')
          }}<template v-if="home.pending">
            · {{ plural(home.pending, '{n} changement à envoyer', '{n} changements à envoyer') }}</template
          ></span
        >
      </summary>
      <div class="stack group-body">
        <p class="small muted">
          {{
            t(
              'La même collection sur plusieurs téléphones. Envoie la tienne, l’autre la reçoit, puis dans l’autre sens : tout est fusionné.',
            )
          }}
        </p>
        <div class="row">
          <button class="btn btn-primary grow" :disabled="homeBusy" @click="sendHousehold">
            <Icon name="upload" /> {{ t('Envoyer au foyer') }}
          </button>
          <button class="btn grow" :disabled="homeBusy" @click="homeInput?.click()">
            <Icon name="file-up" /> {{ t('Recevoir du foyer') }}
          </button>
        </div>
        <input ref="homeInput" type="file" hidden data-testid="home-file" @change="receiveHousehold" />
        <p v-if="home.lastSync" class="small sync-state" :class="{ due: home.pending }">
          {{ t('Dernière synchro : {when}', { when: syncAge(home.lastSync) }) }}
          <template v-if="home.pending"> · {{ plural(home.pending, '{n} changement à envoyer', '{n} changements à envoyer') }}</template>
        </p>
        <p v-else class="small muted">{{ t('Pas encore de synchro avec ton foyer.') }}</p>
        <p class="small muted">{{ t('Chaque fiche peut dire à qui est l’objet (« À qui », dans « Prêter ou vendre »).') }}</p>
        <p v-if="homeStatus" class="small notice" :class="homeStatus.cls" role="status">{{ homeStatus.text }}</p>
      </div>
    </details>

    <details class="card group share-group">
      <summary>
        <Icon name="repeat" /> {{ t('Mes listes, pour les échanges') }}
        <span class="small muted"
          >{{ plural(wishes.length, '{n} envie', '{n} envies') }} ·
          {{ plural(tradeCount, '{n} objet à échanger', '{n} objets à échanger') }}</span
        >
      </summary>
      <div class="stack group-body">
        <p class="small muted">{{ t('Ce que tu cherches et ce que tu veux céder (« À échanger / à vendre »), pour tes amis.') }}</p>
        <p class="small">
          <strong
            >{{ plural(wishes.length, '{n} envie', '{n} envies') }} ·
            {{ plural(tradeCount, '{n} objet à échanger', '{n} objets à échanger') }}</strong
          >
        </p>
        <div class="row">
          <button class="btn grow" :disabled="!wishes.length && !tradeCount" @click="shareListsText">
            <Icon name="upload" /> {{ t('Envoyer en texte') }}
          </button>
          <RouterLink class="btn grow" to="/imprimer/listes"><Icon name="printer" /> {{ t('Imprimer / PDF') }}</RouterLink>
        </div>
        <p v-if="listsStatus" class="small notice notice-ok" role="status">{{ listsStatus }}</p>
      </div>
    </details>

    <RouterLink to="/partage" class="card row received">
      <Icon name="inbox" />
      <span class="grow">{{ t('Collections reçues ({n})', { n: receivedCount }) }}</span>
      <Icon name="chevron-right" />
    </RouterLink>
  </main>
</template>

<style scoped>
/* Chaque partage est replié (revue du 17/12/2026) : le titre et l'essentiel restent visibles. */
.share-group > summary .small {
  display: block;
  margin: 4px 0 0 1.4em;
  font-weight: 400;
}
.sync-state {
  margin: 0;
  color: var(--ok, #2e7d32);
  font-weight: 600;
}
.sync-state.due {
  color: var(--warn);
}
.received {
  align-items: center;
  font-weight: 600;
  color: inherit;
  text-decoration: none;
}
</style>
