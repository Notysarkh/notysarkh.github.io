<script setup lang="ts">
import { react, useMood } from '../services/mood'
import UniversePill from '../components/UniversePill.vue'
import Icon from '../components/Icon.vue'
import { currencySymbol } from '../lib/region'
import { computed, nextTick, reactive, ref, watch } from 'vue'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import CoverImage from '../components/CoverImage.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import PlatformSelect from '../components/PlatformSelect.vue'
import { useAllItems } from '../services/allItems'
import type { Candidate, Platform } from '../db/types'
import { MEDIA, mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { useUniverseFilter } from '../services/universeFilter'
import { useUniverseOrder } from '../services/universeOrder'
import { canonicalBarcode, isValidGtin } from '../lib/barcode'
import { signal } from '../lib/feedback'
import { platformLabel } from '../lib/platforms'
import { identifyAnyUniverse } from '../services/brocante'
import { demoStepLabel } from '../services/demo'
import { pickedDetails } from '../services/addPicked'
import { bestCover } from '../services/coverCache'
import { beginLongWork, LONG_ENOUGH } from '../services/longWork'
import { draftForPhotoItem, resolveSeenItems, searchItems } from '../services/photoItems'
import { readerReady, readPhoto } from '../services/photoReader'
import SourceCredits from '../components/SourceCredits.vue'
import SearchResults from '../components/SearchResults.vue'
import WishSheet from '../components/WishSheet.vue'
import ShopSheet from '../components/ShopSheet.vue'
import { normalizeText } from '../lib/text'
import { money } from '../services/prices'
import { offerUndo } from '../services/undo'
import { currentMedia, settings } from '../services/settings'
import {
  activeWishes,
  addWishes,
  ownedForWish,
  removeWish,
  removeWishes,
  sameWish,
  updateWish,
  wishFromDraft,
  type NewWish,
  type Wish,
} from '../services/wishlist'
import { fmtDate, plural, t } from '../i18n'
import { kept } from '../services/screenState'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// « Mes envies » : ce que tu cherches, avec le prix maximum que tu es prêt à payer.
// En mode Brocante, l'appli te prévient quand tu tombes dessus.

const all = useAllItems()
const wishes = computed(() => activeWishes(settings.wishlist))
const found = computed(() =>
  settings.wishlist
    .filter((w) => w.foundAt)
    .sort((a, b) => (b.foundAt ?? 0) - (a.foundAt ?? 0))
    .slice(0, 10),
)
/** Filtre par univers de « Ma liste », comme À compléter (18/12/2026). */
const filter = kept('filter', ref<MediaKind | 'any'>('any'))
const counts = computed(() => Object.fromEntries(MEDIA.map((m) => [m.id, wishes.value.filter((w) => w.media === m.id).length])))
const foundShown = computed(() => (filter.value === 'any' ? found.value : found.value.filter((w) => w.media === filter.value)))
/** Par titre ; les tomes d'une série ensemble, dans l'ordre. */
const bySeries = (a: Wish, b: Wish) =>
  (a.series ?? a.title).localeCompare(b.series ?? b.title, 'fr') ||
  (a.volume ?? 0) - (b.volume ?? 0) ||
  (a.series && b.series ? (a.year ?? 0) - (b.year ?? 0) : 0) ||
  a.title.localeCompare(b.title, 'fr')
const groups = computed(() =>
  universeOrder.value
    .filter((m) => filter.value === 'any' || m.id === filter.value)
    .map((m) => ({
      media: m,
      wishes: wishes.value.filter((w) => w.media === m.id).sort(bySeries),
    }))
    .filter((g) => g.wishes.length),
)

// Deux onglets (revue du 17/12/2026) : la liste de mes envies, et l'ajout d'une nouvelle envie.
const tab = kept('tab', ref<'liste' | 'ajouter'>(activeWishes(settings.wishlist).length ? 'liste' : 'ajouter'))

// --- Ajouter ---
const media = ref<MediaKind>(currentMedia())
const title = ref('')
const who = ref('')
const platform = ref<Platform | undefined>()
const busy = ref(false)
const message = ref('')
const toNumber = (v: string) => {
  const n = Number(v.replace(',', '.'))
  return v.trim() && n >= 0 ? n : undefined
}

/** Résultats de la recherche (null = pas encore cherché), comme « Par titre » au Scanner : on choisit avant d'ajouter. */
const results = ref<Candidate[] | null>(null)
const searchError = ref('')
/** Photo de plusieurs objets : un résultat par objet lu. */
const several = ref(false)
/** Augmente quand les résultats sont oubliés : une réponse partie avant ne s'affiche plus. */
let searchRun = 0
function forgetResults() {
  searchRun++
  results.value = null
  several.value = false
  searchError.value = ''
  scannedCode = undefined
}
// Changer d'univers, de titre ou d'auteur : les résultats affichés ne correspondent plus.
watch([media, title, who, platform], forgetResults)

/** Musique et livres : l'artiste ou l'auteur seul suffit. Les autres bases ne cherchent que par titre. */
const asksWho = computed(() => media.value === 'cd' || media.value === 'livre')
const canSearch = computed(() => !!title.value.trim() || (asksWho.value && !!who.value.trim()))

async function search() {
  // Titre ou auteur : l'un des deux suffit.
  if (!canSearch.value) return
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  const mine = ++searchRun
  busy.value = true
  message.value = ''
  searchError.value = ''
  if (!navigator.onLine) {
    results.value = []
    searchError.value = t('Pas de réseau : recherche impossible.')
    busy.value = false
    return
  }
  try {
    // Les mêmes bases que la recherche par titre de l'univers choisi (livres : BnF, Google Books, Open Library…).
    const seen = {
      title: title.value.trim(),
      creator: (asksWho.value && who.value.trim()) || undefined,
      platform: platform.value,
      confidence: 'haute' as const,
    }
    const found = (await searchItems(seen, media.value)).filter((c) => mediaOf(c.draft) === media.value)
    if (mine === searchRun) results.value = found
  } catch (e) {
    if (mine !== searchRun) return
    results.value = []
    searchError.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    busy.value = false
  }
}

/** Remplit le formulaire, sans que ce changement efface les résultats qui vont suivre (voir le watch plus haut). */
async function setForm(m: MediaKind, o: { title?: string; creator?: string; platform?: Platform } = {}) {
  media.value = m
  title.value = o.title ?? ''
  who.value = m === 'cd' || m === 'livre' ? (o.creator ?? '') : ''
  platform.value = o.platform
  await nextTick()
}

// --- Par code-barres : l'univers est trouvé tout seul, comme en Brocante. L'envie vaut pour toutes les éditions. ---
const typedCode = ref('')
/** Le code des résultats affichés : l'envie le garde, pour l'acheter dans cette édition. */
let scannedCode: string | undefined
async function onCode(raw: string) {
  if (busy.value) return
  const code = canonicalBarcode(raw)
  if (!isValidGtin(code)) {
    message.value = t('Le code {code} semble faux (clé de contrôle incorrecte). Vérifie-le.', { code: raw.trim() })
    react('puzzled')
    return
  }
  typedCode.value = ''
  if (!navigator.onLine) {
    message.value = t('Pas de réseau : recherche impossible.')
    return
  }
  busy.value = true
  message.value = t('Recherche…')
  // Les résultats du code précédent ne doivent pas être ajoutés avec ce code-ci.
  forgetResults()
  try {
    const found = await identifyAnyUniverse(code)
    signal(found.candidates.length ? 'ok' : 'warn')
    await setForm(found.media ?? media.value)
    scannedCode = code
    message.value = found.candidates.length ? '' : t('Code inconnu : cherche par le titre.')
    if (!found.candidates.length) react('puzzled')
    if (found.candidates.length) results.value = found.candidates.slice(0, 12)
  } catch (e) {
    signal('warn')
    message.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    busy.value = false
  }
}

// --- Par photo : un objet = la recherche habituelle ; plusieurs = une proposition par objet lu. ---
const photoOpen = ref(false)
async function onPhoto(dataUrl: string) {
  if (busy.value) return
  busy.value = true
  message.value = t('Lecture de la photo…')
  const m = media.value
  const hint = m === 'jeu' ? platform.value : undefined
  let end: (() => void) | undefined
  try {
    const seen = await readPhoto(dataUrl, m, hint)
    if (!seen.length) {
      message.value = t('Rien de reconnu sur la photo.')
      react('puzzled')
      return
    }
    photoOpen.value = false
    if (seen.length === 1) {
      await setForm(m, { ...seen[0], platform: seen[0].platform ?? hint })
      await search()
      return
    }
    await setForm(m)
    message.value = plural(seen.length, '{n} objet lu : recherche…', '{n} objets lus : recherche…')
    several.value = true
    results.value = []
    const progress = reactive({ done: 0, total: seen.length })
    if (seen.length >= LONG_ENOUGH)
      end = beginLongWork({ line: () => ({ ...progress, text: t('Objets de la photo : {done} / {total}', progress) }) })
    for (const [i, item] of resolveSeenItems(seen, m).entries()) {
      const r = await item
      results.value?.push(r.chosen ?? { key: `societe:photo-${i}`, draft: draftForPhotoItem(r, m), enriched: true })
      progress.done++
    }
    message.value = ''
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Lecture impossible.')
  } finally {
    end?.()
    busy.value = false
  }
}

/** Le résultat en envie. Le code scanné et la console choisie l'emportent sur ceux du résultat. */
function toWish(c: Candidate): NewWish {
  return wishFromDraft(
    {
      ...c.draft,
      barcode: scannedCode ?? c.draft.barcode,
      ...(media.value === 'jeu' && platform.value ? { platform: platform.value } : {}),
    },
    media.value,
  )
}
/** L'envie déjà notée pour chaque résultat affiché. */
const wishOfResult = (c: Candidate) => sameWish(toWish(c), wishes.value)

// Toucher un résultat (ou une envie de la liste) l'ouvre en grand ; rien n'est ajouté avant le bouton du volet.
const sheet = ref<InstanceType<typeof WishSheet>>()
function openResult(c: Candidate) {
  sheet.value?.open({ wish: toWish(c), saved: wishOfResult(c), candidate: c, toWish })
}
function openTyped() {
  const w: NewWish = { media: media.value, title: title.value.trim(), platform: platform.value }
  if (asksWho.value && who.value.trim()) w.creator = who.value.trim()
  sheet.value?.open({ wish: w, saved: sameWish(w, wishes.value) })
}

async function addAll(list: NewWish[]) {
  message.value = ''
  try {
    const ids = await addWishes(list)
    if (!ids.length) return
    react('happy')
    offerUndo(plural(ids.length, '{n} envie ajoutée.', '{n} envies ajoutées.'), () => removeWishes(ids))
  } catch (e) {
    message.value = e instanceof Error ? t(e.message) : t('Ajout impossible.')
  }
}
/** Résultats cochés, sans passer par le volet. */
async function addPicked(list: Candidate[]) {
  // Trouvé par son code-barres, sans image : l'affiche ou la jaquette vient des détails.
  const full = await Promise.all(list.map((c) => (c.draft.coverUrls.length ? c : pickedDetails(c))))
  await addAll(
    full.map((c) => {
      const w = toWish(c)
      const coverUrl = bestCover(c.draft.coverUrls)
      return coverUrl ? { ...w, coverUrl } : w
    }),
  )
}
function saveWish(w: NewWish, savedId?: string) {
  if (savedId) void updateWish(savedId, w)
  else void addAll([w])
}

function setMax(w: Wish, v: string) {
  void updateWish(w.id, { maxPrice: toNumber(v) })
}
function remove(w: Wish) {
  void removeWish(w.id)
  offerUndo(t('« {title} » retiré de tes envies', { title: w.title }), () => updateWish(w.id, { removedAt: undefined }))
}
/** « Acheter » : titre et créateur (et console pour un jeu), comme on le taperait dans une boutique. */
const shopSheet = ref<InstanceType<typeof ShopSheet>>()
function searchShops(w: Wish) {
  const q = [w.title, w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' ')
  shopSheet.value?.open({ query: q, media: w.media, wish: w })
}
/** L'édition choisie dans « Acheter » est retenue pour la prochaine fois. */
function keepEdition(id: string, barcode: string | undefined) {
  void updateWish(id, { barcode })
}
/** Le tome, quand le titre ne dit pas de quelle série il est (« Le sang des elfes »). */
const tomeOf = (w: Wish) =>
  w.series && w.volume && !normalizeText(w.title).includes(normalizeText(w.series))
    ? `${t('Tome {n}', { n: w.volume })} · ${w.series}`
    : undefined
const subtitle = (w: Wish) => [tomeOf(w), w.creator, w.platform && platformLabel(w.platform)].filter(Boolean).join(' · ')
// « Ajouter une envie » : l'univers se choisit dans le formulaire.
useUniverseFilter(() =>
  tab.value === 'liste' && wishes.value.length
    ? { value: filter.value, options: universeOrder.value, counts: counts.value, pick: (v) => (filter.value = v) }
    : undefined,
)
useMood(() => {
  if (busy.value) return 'search'
  if (tab.value === 'liste') return !wishes.value.length && 'asleep'
  return results.value?.length === 0 && !several.value && 'puzzled'
})
</script>

<template>
  <main class="page stack">
    <div class="segmented tabs" role="tablist" :aria-label="t('Mes envies')">
      <button
        id="tab-liste"
        type="button"
        role="tab"
        :aria-selected="tab === 'liste'"
        aria-controls="panel-liste"
        :class="{ on: tab === 'liste' }"
        @click="tab = 'liste'"
      >
        <Icon name="list" /> {{ t('Ma liste ({n})', { n: wishes.length }) }}
      </button>
      <button
        id="tab-ajouter"
        type="button"
        role="tab"
        :aria-selected="tab === 'ajouter'"
        aria-controls="panel-ajouter"
        :class="{ on: tab === 'ajouter' }"
        @click="tab = 'ajouter'"
      >
        <Icon name="plus" /> {{ t('Ajouter une envie') }}
      </button>
    </div>

    <div v-if="tab === 'ajouter'" id="panel-ajouter" role="tabpanel" aria-labelledby="tab-ajouter" class="card stack">
      <BarcodeScanner compact @detected="onCode" />
      <form class="row" @submit.prevent="onCode(typedCode)">
        <input
          v-model="typedCode"
          class="grow code-field"
          inputmode="numeric"
          autocomplete="off"
          :placeholder="t('Code-barres')"
          :aria-label="t('Code-barres')"
        />
        <button class="btn" type="submit" :disabled="busy || !typedCode.trim()">{{ t('Chercher ce code') }}</button>
      </form>
      <UniversePill :model-value="media" :options="universeOrder" :disabled="busy" @update:model-value="media = $event as MediaKind" />
      <button type="button" class="btn" :aria-expanded="photoOpen" @click="photoOpen = !photoOpen">
        <Icon name="camera" /> {{ t('Lire une photo') }}
      </button>
      <template v-if="photoOpen">
        <ReaderSwitch compact :why="t('Par photo, l’appli lit la pochette ou toute une rangée et te propose les titres à ajouter.')" />
        <PhotoCapture
          v-if="readerReady()"
          :has-photo="false"
          hd
          reads
          :label="t('Photographier (pochette, jaquette ou rangée)')"
          @photo="onPhoto"
        />
      </template>
      <form class="stack search-form" @submit.prevent="search">
        <input
          v-model="title"
          :placeholder="media === 'cd' ? t('Titre de l’album') : media === 'livre' ? t('Titre ou série') : t('Titre')"
          :aria-label="t('Titre')"
          autocomplete="off"
          enterkeyhint="search"
        />
        <input
          v-if="asksWho"
          v-model="who"
          :placeholder="media === 'cd' ? t('ou artiste') : t('ou auteur')"
          :aria-label="media === 'cd' ? t('Artiste') : t('Auteur')"
          autocomplete="off"
          enterkeyhint="search"
        />
        <PlatformSelect v-if="media === 'jeu'" v-model="platform" :empty-label="t('N’importe quelle console')" />
        <button class="btn btn-primary" type="submit" :disabled="busy || !canSearch">
          <Icon name="search" /> {{ busy ? t('Recherche…') : t('Rechercher') }}
        </button>
      </form>
      <p v-if="message" class="small notice notice-ok" role="status">{{ (busy && demoStepLabel()) || message }}</p>

      <!-- Comme « Par titre » au Scanner : on touche un résultat pour le voir en grand, ou on en coche plusieurs. -->
      <template v-if="results">
        <p v-if="searchError" class="notice notice-warn small">{{ searchError }}</p>
        <p v-else-if="!results.length && !several" class="notice small">
          <span>{{ t('Aucun résultat. Essaie avec moins de mots, ou ajoute le titre tel quel.') }}</span>
        </p>
        <SourceCredits :keys="results.map((c) => c.key)" />
        <SearchResults
          :query="title"
          :results="results"
          :media="media"
          several
          :add-wishes="addPicked"
          :wished="(c) => !!wishOfResult(c)"
          @pick="openResult"
        />
        <button v-if="title.trim()" type="button" class="btn" @click="openTyped">
          <Icon name="pencil" /> {{ t('Pas dans la liste : ajouter « {title} » tel quel', { title: title.trim() }) }}
        </button>
      </template>
    </div>

    <div v-else id="panel-liste" role="tabpanel" aria-labelledby="tab-liste" class="stack">
      <div v-if="!wishes.length" class="card stack">
        <p class="muted">
          <span>{{ t('Aucune envie pour l’instant.') }}</span>
        </p>
        <button type="button" class="btn btn-primary" @click="tab = 'ajouter'"><Icon name="plus" /> {{ t('Ajouter une envie') }}</button>
      </div>
      <p v-if="wishes.length && !groups.length" class="notice">{{ t('Aucune envie dans cet univers.') }}</p>
      <section v-for="g in groups" :key="g.media.id" class="stack">
        <h2><Icon :name="g.media.icon" /> {{ g.media.label }} ({{ g.wishes.length }})</h2>
        <!-- Une ligne par envie (design compact, 18/12/2026) : pochette, titre, prix max, retirer. -->
        <article v-for="w in g.wishes" :key="w.id" class="card wish">
          <button
            type="button"
            class="open"
            :aria-label="t('Voir {title}', { title: w.title })"
            @click="sheet?.open({ wish: w, saved: w })"
          >
            <CoverImage :urls="w.coverUrl ? [w.coverUrl] : []" :label="w.title" :size="40" />
            <span class="info">
              <strong class="wish-title">{{ w.title }}</strong>
              <span v-if="subtitle(w) || w.note" class="small muted line">{{ [subtitle(w), w.note].filter(Boolean).join(' · ') }}</span>
              <span v-if="ownedForWish(w, all).length" class="small badge badge-info">{{
                t('Déjà dans ta collection ? (« {title} »)', { title: ownedForWish(w, all)[0].title })
              }}</span>
            </span>
          </button>
          <label class="max small">
            <input
              :value="w.maxPrice ?? ''"
              inputmode="decimal"
              :placeholder="t('max')"
              :aria-label="t('Prix max')"
              @change="setMax(w, ($event.target as HTMLInputElement).value)"
            />
            {{ currencySymbol(settings.currency) }}
          </label>
          <button type="button" class="shop" :aria-label="t('Acheter {title}', { title: w.title })" @click="searchShops(w)">
            <Icon name="cart" />
          </button>
          <button type="button" class="remove" :aria-label="t('Retirer {title}', { title: w.title })" @click="remove(w)">
            <Icon name="close" />
          </button>
        </article>
      </section>

      <section v-if="foundShown.length" class="stack">
        <h2><Icon name="check" /> {{ t('Trouvées récemment') }}</h2>
        <p v-for="w in foundShown" :key="w.id" class="small">
          <Icon :name="mediaInfo(w.media).icon" /> {{ w.title }} · {{ t('le {date}', { date: fmtDate(w.foundAt!) })
          }}<template v-if="w.maxPrice != null"> ({{ t('max {price}', { price: money(w.maxPrice) }) }})</template>
        </p>
      </section>
    </div>
    <WishSheet ref="sheet" @save="saveWish" @remove="remove" />
    <ShopSheet ref="shopSheet" @edition="keepEdition" />
  </main>
</template>

<style scoped>
/* Champs avec un contour, comme « Par titre » : le gris est pour les boutons. */
.search-form :is(input, select) {
  background-color: var(--bg);
  border-color: var(--muted);
}
.search-form ::placeholder {
  color: var(--muted);
  opacity: 1;
}
.tabs {
  align-self: flex-start;
  max-width: 100%;
}
.wish {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
}
.open {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
/* Titre entier, sur trois lignes au plus : le numéro du tome est à la fin (« Capitaine Comète T4 »). */
.wish-title {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  overflow: hidden;
  line-height: 1.25;
}
/* Détails : coupés par « … » pour rester sur une ligne. */
.line {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.max {
  display: flex;
  align-items: center;
  gap: 4px;
  flex: none;
}
.max input {
  width: 4.2em;
  padding: 6px 8px;
  text-align: right;
}
.shop,
.remove {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--muted);
  font-size: 1.1rem;
  cursor: pointer;
}
.shop {
  background: var(--surface-2);
  color: var(--text);
}
.remove:active {
  background: var(--danger-bg);
  color: var(--danger);
}
</style>
