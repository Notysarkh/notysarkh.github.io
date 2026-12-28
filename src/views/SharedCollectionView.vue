<script setup lang="ts">
import Icon from '../components/Icon.vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { offerUndo } from '../services/undo'
import { fuzzyFilter } from '../lib/fuzzy'
import { universesByCount, mediaInfo, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { fmtDate, plural, t } from '../i18n'
import {
  checkBarcode,
  collectionName,
  listReceived,
  parseShare,
  removeReceived,
  saveReceived,
  searchText,
  type ReceivedCollection,
  type ScanCheck,
  type SharedItem,
  type SharedWish,
  takeSharedFile,
} from '../services/sharedCollection'
import { importHousehold, importSummary, isHouseholdText } from '../services/household'
import { useRoute, useRouter } from 'vue-router'
import { kept } from '../services/screenState'

// « Collection partagée » : la page que le proche ouvre avec le fichier reçu (WhatsApp, mail…).
// Lecture seule : on cherche si un objet y est déjà (par titre, ou en scannant le code-barres en magasin),
// et on regarde les idées cadeaux. Rien n'est ajouté à la collection de personne.

const PAGE = 100

const collections = ref<ReceivedCollection[]>([])
const selectedId = kept('selectedId', ref(''))
const loaded = ref(false)
const current = computed(() => collections.value.find((c) => c.id === selectedId.value) ?? collections.value[0])

const tab = kept('tab', ref<'collection' | 'idees'>('collection'))
const query = kept('query', ref(''))
const media = kept('media', ref<MediaKind | ''>(''))
const limit = kept('limit', ref(PAGE))
const searchInput = ref<HTMLInputElement>()

const message = ref('')
const error = ref('')
const fileInput = ref<HTMLInputElement>()

async function refresh() {
  collections.value = await listReceived()
  loaded.value = true
}
const route = useRoute()
const router = useRouter()
onMounted(async () => {
  await refresh()
  await openReceived()
})
// Arrivée par « Partager > Mediamwa » (WhatsApp, Fichiers…) : le fichier est ouvert tout seul.
// (Appli Android native : un fichier peut aussi arriver alors que cette page est déjà ouverte ; elle est alors recréée.)
async function openReceived() {
  if (!route.query.recu) return
  void router.replace({ query: {} })
  const text = await takeSharedFile()
  if (text) await openText(text)
}

// Changer de collection, de recherche ou d'univers : on repart des premiers résultats.
watch([selectedId, query, media], () => (limit.value = PAGE))

function pickFile() {
  fileInput.value?.click()
}

async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  await openText(await file.text())
}

/** Ouvre le contenu d'un fichier reçu (choisi à la main, ou arrivé par « Partager > Mediamwa »). */
async function openText(text: string) {
  message.value = ''
  error.value = ''
  // Collection complète d'un membre du foyer (« Envoyer au foyer ») : fusionnée avec la mienne, après accord.
  if (isHouseholdText(text)) {
    if (!window.confirm(t('C’est la collection d’un membre de ton foyer. La fusionner avec la tienne ?'))) return
    try {
      message.value = importSummary(await importHousehold(text))
    } catch (err) {
      error.value = err instanceof Error ? t(err.message) : t('Import impossible.')
    }
    return
  }
  try {
    const shared = parseShare(text)
    const saved = await saveReceived(shared)
    await refresh()
    selectedId.value = saved.id
    tab.value = 'collection'
    message.value = t('{name} : {count}, envoyée le {date}.', {
      name: collectionName(saved),
      count: plural(saved.items.length, '{n} objet', '{n} objets'),
      date: fmtDate(saved.at),
    })
  } catch (err) {
    error.value = err instanceof Error ? t(err.message) : t('Fichier illisible.')
  }
}

async function remove() {
  const c = current.value
  if (!c) return
  await removeReceived(c.id)
  offerUndo(t('« {name} » retiré', { name: collectionName(c) }), async () => {
    await saveReceived(c, c.receivedAt)
    await refresh()
  })
  selectedId.value = ''
  await refresh()
}

// --- Recherche ---
const counts = computed(() => {
  const n: Partial<Record<MediaKind, number>> = {}
  for (const i of current.value?.items ?? []) n[i.m] = (n[i.m] ?? 0) + 1
  return n
})
const mediaWithItems = computed(() =>
  universesByCount((current.value?.items ?? []).map((i) => ({ media: i.m }))).filter((m) => counts.value[m.id]),
)
const filtered = computed(() => {
  const items = (current.value?.items ?? []).filter((i) => !media.value || i.m === media.value)
  const sorted = query.value.trim()
    ? items
    : [...items].sort((a, b) => a.t.localeCompare(b.t, 'fr', { sensitivity: 'base', numeric: true }))
  return fuzzyFilter(sorted, query.value, searchText)
})
const shown = computed(() => filtered.value.slice(0, limit.value))
function showMore() {
  limit.value += PAGE
}

function detail(i: SharedItem | SharedWish): string {
  const volume = 'v' in i && i.v != null ? t('tome {n}', { n: i.v }) : ''
  const series = 's' in i && i.s && i.s !== i.t ? [i.s, volume].filter(Boolean).join(', ') : volume
  return [i.c, series, i.p && platformLabel(i.p), mediaInfo(i.m).label, 'd' in i && i.d && t('en numérique')].filter(Boolean).join(' · ')
}

// --- Scan en magasin ---
const scanning = ref(false)
const scanned = ref<{ code: string; check: ScanCheck } | null>(null)

function startScan() {
  scanned.value = null
  scanning.value = true
}
function stopScan() {
  scanning.value = false
}
function onCode(code: string) {
  if (!current.value) return
  scanned.value = { code, check: checkBarcode(current.value, code) }
}
/** Pas trouvé par le code-barres : une autre édition est peut-être là, on cherche par le titre. */
async function searchByTitle() {
  scanning.value = false
  scanned.value = null
  tab.value = 'collection'
  await nextTick()
  searchInput.value?.focus()
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="gift" /> {{ t('Collection partagée') }}</h1>

    <input ref="fileInput" type="file" hidden data-testid="share-file" @change="onFile" />
    <p v-if="message" class="small notice notice-ok" role="status">{{ message }}</p>
    <p v-if="error" class="small notice notice-danger" role="alert">{{ error }}</p>

    <section v-if="loaded && !current" class="card stack">
      <p>{{ t('Quelqu’un t’a envoyé sa collection Mediamwa pour éviter les cadeaux en double ?') }}</p>
      <ol class="small steps">
        <li>{{ t('Dans WhatsApp, ne touche pas le fichier : ton téléphone l’ouvrirait avec une autre appli.') }}</li>
        <li>{{ t('Ici, touche « Ouvrir le fichier ».') }}</li>
        <li>
          {{ t('Choisis le fichier « collection-mediamwa… » : dans Récents, ou dans le dossier WhatsApp Documents.') }}
        </li>
        <li>{{ t('Cherche un titre, ou scanne le code-barres en magasin.') }}</li>
      </ol>
      <button type="button" class="btn btn-primary" @click="pickFile"><Icon name="file-up" /> {{ t('Ouvrir le fichier') }}</button>
      <p class="small muted">
        {{
          t(
            'Fichier introuvable ? Dans WhatsApp, appuie longuement sur le fichier, puis Partager > Enregistrer dans Fichiers (ou Télécharger), et recommence.',
          )
        }}
      </p>
      <p class="small muted">
        {{ t('Tu as l’appli Mediamwa ? Appuie longuement sur le fichier dans WhatsApp, puis Partager > Mediamwa.') }}
      </p>
      <p class="small muted">{{ t('La collection reste dans ce navigateur. Pas besoin de compte ni de l’appli.') }}</p>
    </section>

    <template v-if="current">
      <div v-if="collections.length > 1" class="chips" role="radiogroup" :aria-label="t('Collections reçues')">
        <button
          v-for="c in collections"
          :key="c.id"
          type="button"
          class="chip"
          :class="{ active: c.id === current.id }"
          role="radio"
          :aria-checked="c.id === current.id"
          @click="selectedId = c.id"
        >
          {{ c.from || t('Sans nom') }}
        </button>
      </div>

      <section class="card stack">
        <h2>{{ collectionName(current) }}</h2>
        <p class="small muted">
          {{ plural(current.items.length, '{n} objet', '{n} objets') }} · {{ t('envoyée le {date}', { date: fmtDate(current.at) }) }}
        </p>
        <button v-if="!scanning" type="button" class="btn btn-primary" @click="startScan">
          <Icon name="scan" /> {{ t('Scanner en magasin') }}
        </button>
        <button v-else type="button" class="btn" @click="stopScan"><Icon name="close" /> {{ t('Arrêter le scan') }}</button>
      </section>

      <section v-if="scanning" class="stack">
        <BarcodeScanner :paused="false" @detected="onCode" />
        <article
          v-if="scanned"
          class="card stack result"
          :class="scanned.check.owned.length ? 'owned' : 'free'"
          role="status"
          data-testid="scan-result"
        >
          <template v-if="scanned.check.owned.length">
            <p class="verdict">
              <Icon name="check" />
              {{ scanned.check.owned.every((i) => i.d) ? t('Déjà dans sa collection, en numérique') : t('Déjà dans sa collection') }}
            </p>
            <p v-for="(i, n) in scanned.check.owned" :key="n" class="small">
              <strong>{{ i.t }}</strong> <span class="muted">{{ detail(i) }}</span>
            </p>
          </template>
          <template v-else>
            <p class="verdict">{{ t('Pas dans sa collection') }}</p>
            <p class="small muted">
              {{ t('Avec ce code-barres ({code}). Une autre édition y est peut-être : vérifie par le titre.', { code: scanned.code }) }}
            </p>
            <p v-for="(w, n) in scanned.check.wished" :key="n" class="small notice notice-ok">
              <Icon name="gift" /> {{ t('Bonne idée : « {title} » est dans ses idées cadeaux.', { title: w.t }) }}
            </p>
            <button type="button" class="btn" @click="searchByTitle"><Icon name="search" /> {{ t('Chercher par le titre') }}</button>
          </template>
        </article>
      </section>

      <div class="chips" role="tablist">
        <button
          type="button"
          class="chip"
          role="tab"
          :class="{ active: tab === 'collection' }"
          :aria-selected="tab === 'collection'"
          @click="tab = 'collection'"
        >
          <Icon name="collection" /> {{ t('Sa collection') }}
        </button>
        <button
          type="button"
          class="chip"
          role="tab"
          :class="{ active: tab === 'idees' }"
          :aria-selected="tab === 'idees'"
          @click="tab = 'idees'"
        >
          <Icon name="gift" /> {{ t('Idées cadeaux ({n})', { n: current.wishes.length }) }}
        </button>
      </div>

      <template v-if="tab === 'collection'">
        <input
          ref="searchInput"
          v-model="query"
          type="search"
          :placeholder="t('Titre, auteur, artiste, série…')"
          :aria-label="t('Chercher dans sa collection')"
        />
        <div v-if="mediaWithItems.length > 1" class="chips" role="radiogroup" :aria-label="t('Univers')">
          <button type="button" class="chip" role="radio" :class="{ active: !media }" :aria-checked="!media" @click="media = ''">
            {{ t('Tout') }}
          </button>
          <button
            v-for="m in mediaWithItems"
            :key="m.id"
            type="button"
            class="chip"
            role="radio"
            :class="{ active: media === m.id }"
            :aria-checked="media === m.id"
            @click="media = m.id"
          >
            <Icon :name="m.icon" /> {{ m.label }} ({{ counts[m.id] }})
          </button>
        </div>
        <p class="small muted" role="status">{{ plural(filtered.length, '{n} résultat', '{n} résultats') }}</p>
        <p v-if="query.trim() && !filtered.length" class="notice">
          {{ t('Rien de tel dans sa collection : a priori, tu peux l’offrir.') }}
        </p>
        <ul class="items">
          <li v-for="(i, n) in shown" :key="n" class="item">
            <strong>{{ i.t }}</strong>
            <span class="small muted">{{ detail(i) }}</span>
          </li>
        </ul>
        <button v-if="filtered.length > shown.length" type="button" class="btn" @click="showMore">{{ t('Voir plus') }}</button>
      </template>

      <template v-else>
        <p v-if="!current.wishes.length" class="muted">{{ t('Pas d’idée cadeau dans ce fichier.') }}</p>
        <ul class="items">
          <li v-for="(w, n) in current.wishes" :key="n" class="item">
            <strong>{{ w.t }}</strong>
            <span class="small muted">{{ detail(w) }}</span>
            <span v-if="w.n" class="small">{{ w.n }}</span>
          </li>
        </ul>
      </template>

      <div class="row">
        <button type="button" class="btn grow" @click="pickFile"><Icon name="file-up" /> {{ t('Ouvrir un autre fichier') }}</button>
        <button type="button" class="btn grow" @click="remove"><Icon name="trash" /> {{ t('Retirer de cet appareil') }}</button>
      </div>
    </template>

    <RouterLink to="/" class="small muted">{{ t('Découvrir Mediamwa') }}</RouterLink>
  </main>
</template>

<style scoped>
.chips {
  gap: 6px;
}
.steps {
  margin: 0;
  padding-left: 1.2em;
}
.items {
  list-style: none;
  margin: 0;
  padding: 0;
}
.item {
  display: flex;
  flex-direction: column;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
}
.result {
  border-left: 8px solid var(--border);
}
.result.owned {
  border-left-color: var(--ok, #2e7d32);
}
.result.free {
  border-left-color: var(--primary);
}
.verdict {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 700;
}
</style>
