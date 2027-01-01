<script lang="ts">
import { reactive } from 'vue'
import type { MediaKind as Kind } from '../lib/media'
import { yearText } from '../lib/yearText'

/** Gardé tant que l'appli est ouverte : ouvrir une fiche depuis la liste puis revenir ne fait rien perdre. */
const session = reactive({
  furnitureId: '',
  level: 1,
  step: 'niveau' as 'niveau' | 'scan' | 'bilan',
  /** Comment on lit l'étagère : une photo des tranches, ou les codes-barres un par un. */
  way: 'photo' as 'photo' | 'code',
  slotIndex: 0,
  media: '' as Kind | '',
})
</script>

<script setup lang="ts">
import { react, useMood } from '../services/mood'
import { computed, nextTick, onMounted, ref, toRefs, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import CoverImage from '../components/CoverImage.vue'
import Icon from '../components/Icon.vue'
import PhotoCapture from '../components/PhotoCapture.vue'
import ReaderSwitch from '../components/ReaderSwitch.vue'
import ScanAnswer from '../components/ScanAnswer.vue'
import ShelfIcon from '../components/ShelfIcon.vue'
import ShelfModels from '../components/ShelfModels.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, newId } from '../db/database'
import type { Cd, ScanItem } from '../db/types'
import { fmtDate, fmtTime, plural, shown as shownName, t } from '../i18n'
import { signal } from '../lib/feedback'
import { isDigitalOnly } from '../lib/digital'
import { fuzzyFilter } from '../lib/fuzzy'
import { mediaInfo, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { normalizeText } from '../lib/text'
import { newFurniture, type Furniture, type FurnitureModel } from '../layout/furniture'
import { useAllItems } from '../services/allItems'
import { demoStepLabel } from '../services/demo'
import {
  lastSnapshot,
  levelItems,
  levelSlots,
  likelyMedia,
  removeFromShelf,
  slotFill,
  undoLevel,
  type LevelSnapshot,
} from '../services/freeShelving'
import { locationLabel } from '../services/layout'
import { photoSize, readerReady, readPhoto } from '../services/photoReader'
import { noteRecentAdds } from '../services/recentAdds'
import { finalDraft, isReady } from '../services/scanQueue'
import { stepsBackTo } from '../services/screenState'
import { currentMedia, saveSetting, settings } from '../services/settings'
import {
  addOwned,
  addReads,
  applyDraft,
  counts,
  draftKey,
  dropDraft,
  linesOf,
  openDraft,
  readCode,
  rejectDoubt,
  removeEntry,
  searchSpines,
  shelfDrafts,
  type Line,
  type OwnedEntry,
  type SpineEntry,
} from '../services/shelfCheck'
import { offerUndo } from '../services/undo'
import { useUniverseOrder } from '../services/universeOrder'

// « Scanner une étagère » : choisir un niveau d'un meuble rangé « sur place », lire ce qui y est posé (photo des
// tranches ou codes-barres), puis valider le bilan. Rien ne change avant (voir services/shelfCheck.ts).
// Deux adresses : la liste des niveaux, puis un niveau (?meuble=…&niveau=…), pour que Retour revienne à la liste.

const route = useRoute()
const router = useRouter()
const all = useAllItems()
const scans = useLiveQuery(() => db.scans.toArray(), [] as ScanItem[])
/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

const freeList = computed(() => settings.furniture.filter((f) => f.freeShelving))
const { furnitureId, level, step, way, slotIndex } = toRefs(session)

const plain = (list: Furniture[]) => JSON.parse(JSON.stringify(list)) as Furniture[]
/** Ce meuble se range désormais sur place : l'appli n'y calcule plus rien, les places déjà notées restent. */
async function useFurniture(f: Furniture) {
  if (!window.confirm(t('« {name} » est déjà rangé ? L’appli notera ce qui y est, et n’y proposera plus de places.', { name: f.name })))
    return
  const set = (free: true | undefined) =>
    saveSetting(
      'furniture',
      plain(settings.furniture).map((x) => (x.id === f.id ? { ...x, freeShelving: free } : x)),
    )
  await set(true)
  offerUndo(t('« {name} » : déjà rangé', { name: f.name }), () => set(undefined))
}
async function addFurniture(model: FurnitureModel) {
  const f = { ...newFurniture(model, newId(), settings.furniture, currentMedia()), freeShelving: true }
  await saveSetting('furniture', [...plain(settings.furniture), f])
}
/** Arrivée depuis un meuble, une fiche ou la liste des niveaux. */
if (route.query.meuble) {
  const id = String(route.query.meuble)
  const n = Number(route.query.niveau) || 1
  // Un autre niveau que celui en cours : on repart de sa première page.
  if (session.furnitureId !== id || (route.query.niveau && session.level !== n))
    Object.assign(session, { furnitureId: id, level: n, step: 'niveau', slotIndex: 0, media: '' })
}
watch(
  freeList,
  (l) => {
    if (!l.some((f) => f.id === furnitureId.value)) furnitureId.value = l[0]?.id ?? ''
  },
  { immediate: true },
)
const furniture = computed(() => freeList.value.find((f) => f.id === furnitureId.value))
/** Un niveau est ouvert (sinon : la liste des niveaux). */
const onLevel = computed(() => !!route.query.niveau && !!furniture.value && level.value <= furniture.value.levels)
const slots = computed(() => (furniture.value ? levelSlots(furniture.value, level.value) : []))
/** Les niveaux du meuble, avec ce qui y est noté. */
const levels = computed(() => {
  const f = furniture.value
  if (!f) return []
  const here = all.value.filter((c) => c.location?.furnitureId === f.id)
  return Array.from({ length: f.levels }, (_, i) => ({ n: i + 1, slots: levelSlots(f, i + 1) }))
    .filter((l) => l.slots.length) // un niveau tout entier réservé à autre chose n'a rien à scanner
    .map((l) => ({ n: l.n, items: levelItems(here, l.slots), started: !!shelfDrafts[draftKey(f.id, l.n)]?.entries.length }))
})
const slot = computed(() => slots.value[Math.min(slotIndex.value, slots.value.length - 1)])
/** Libellé court d'une rangée (sans le nom du meuble ni le niveau). */
const slotName = (i: number) => {
  const s = slots.value[i]
  const f = furniture.value
  if (!s || !f) return ''
  const parts: string[] = []
  if (f.columns > 1) parts.push(t('case {n}', { n: s.column }))
  if (f.layers > 1) parts.push(s.layer === 1 ? t('couche du haut') : t('couche du bas'))
  if (f.depthRows > 1) parts.push(s.depthRow === 1 ? t('devant') : t('derrière'))
  return parts.join(' · ')
}

// --- Le brouillon du niveau ---
const draft = computed(() => shelfDrafts[draftKey(furnitureId.value, level.value)])
const lines = computed(() => (draft.value ? linesOf(draft.value, all.value, scans.value) : []))
const started = computed(() => lines.value.length > 0)
/** L'univers des tranches de la photo, et des codes inconnus : d'après ce qui est déjà sur le niveau. */
const media = computed({
  get: () =>
    (session.media || (furniture.value ? likelyMedia(all.value, furniture.value, level.value, currentMedia()) : 'cd')) as MediaKind,
  set: (m: MediaKind) => (session.media = m),
})
const capture = ref<InstanceType<typeof PhotoCapture>>()
async function read(how: 'photo' | 'code') {
  openDraft(furnitureId.value, level.value)
  way.value = how
  step.value = 'scan'
  error.value = ''
  answer.value = undefined
  undone.value = ''
  saved.value = false
  if (how !== 'photo' || !readerReady()) return
  await nextTick()
  void capture.value?.start()
}
const lookUp = () => draft.value && void searchSpines(draft.value, slots.value, () => all.value)
// Appli fermée pendant une recherche : elle reprend.
onMounted(lookUp)

async function abandon() {
  const d = draft.value
  step.value = 'niveau'
  if (!d) return
  const back = await dropDraft(d)
  if (d.entries.length) offerUndo(t('Scan du niveau oublié'), back)
}

// --- Photo des tranches ---
const reading = ref(false)
const error = ref('')
async function onPhoto(dataUrl: string) {
  const d = openDraft(furnitureId.value, level.value)
  const [where, row, m] = [slots.value, slot.value, media.value]
  error.value = ''
  reading.value = true
  try {
    const seen = await readPhoto(dataUrl, m, m === 'jeu' ? settings.scanPlatform || undefined : undefined)
    if (!seen.length) error.value = t('Aucune tranche lue : rapproche-toi, évite les reflets, cadre droit.')
    else if (!addReads(d, row.id, where, seen, m, all.value)) error.value = t('Rien de nouveau sur cette photo.')
    lookUp()
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Lecture impossible pour le moment.')
  } finally {
    reading.value = false
  }
}

// --- Codes-barres, l'un après l'autre (deux codes lus coup sur coup ne se croisent pas) ---
const answer = ref<{ text: string; ok: boolean }>()
let queue: Promise<unknown> = Promise.resolve()
function onCode(raw: string) {
  const code = raw.trim()
  if (!code) return
  const d = openDraft(furnitureId.value, level.value)
  queue = queue
    .then(async () => {
      const r = await readCode(d, slot.value.id, slots.value, code, media.value)
      signal(r.kind === 'invalide' ? 'error' : r.kind === 'deja' ? 'warn' : 'ok')
      react(r.kind === 'invalide' ? 'puzzled' : r.kind === 'deja' ? 'wide' : 'happy')
      answer.value = {
        ok: r.kind === 'vu' || r.kind === 'nouveau',
        text:
          r.kind === 'vu'
            ? `✓ ${r.cd.title}`
            : r.kind === 'deja'
              ? t('{title} est déjà dans la liste.', { title: r.title })
              : r.kind === 'nouveau'
                ? t('Nouveau : à valider dans le bilan.')
                : t('Code « {code} » non reconnu.', { code }),
      }
    })
    .catch(() => (answer.value = { ok: false, text: t('Lecture impossible pour le moment.') }))
}
// La caméra lit souvent deux fois le même code : on l'ignore pendant 2,5 s (pas pour un code tapé :
// deux exemplaires du même disque se tapent l'un après l'autre).
let lastCode = ''
let lastAt = 0
function onCamera(raw: string) {
  const code = raw.trim()
  if (code === lastCode && Date.now() - lastAt < 2500) return
  lastCode = code
  lastAt = Date.now()
  onCode(code)
}
const typed = ref('')
function submitTyped() {
  onCode(typed.value)
  typed.value = ''
}

// « Sans code-barres » : chercher dans la collection.
const query = ref('')
const results = computed(() => {
  if (normalizeText(query.value).length < 2) return []
  // Tolérant : majuscules, accents et petites fautes de frappe ; les meilleures ressemblances d'abord.
  return fuzzyFilter(
    all.value.filter((c) => !isDigitalOnly(c)),
    query.value,
    (c) => `${c.title} ${c.artist}`,
  ).slice(0, 8)
})
function pick(cd: Cd) {
  query.value = ''
  addOwned(openDraft(furnitureId.value, level.value), slot.value.id, cd.id)
}

// --- Ce que dit le brouillon ---
const levelIds = computed(() => new Set(slots.value.map((s) => s.id)))
const isHere = (cd?: Cd) => !!cd?.location && levelIds.value.has(cd.location.slotId)
const isDoubt = (l: Line) => l.entry.kind === 'cd' && !!l.entry.doubt
const isNew = (l: Line) => l.entry.kind !== 'cd' && !l.cd
const noted = computed(() => levelItems(all.value, slots.value))
const doubts = computed(() => lines.value.filter(isDoubt))
const fresh = computed(() => lines.value.filter(isNew))
const elsewhere = computed(() => lines.value.filter((l) => l.cd?.location && !isHere(l.cd) && !isDoubt(l)))
/** Sans place jusqu'ici : ils en prennent une. */
const placeless = computed(() => lines.value.filter((l) => l.cd && !l.cd.location && !isDoubt(l)))
const found = computed(() => lines.value.filter((l) => isHere(l.cd) && !isDoubt(l)))
const missing = computed(() => {
  const seen = new Set(lines.value.map((l) => l.cd?.id))
  return noted.value.filter((c) => !seen.has(c.id))
})
/** Une tranche se cherche encore (un code, lui, peut attendre dans la file du Scanner, même hors ligne). */
const searching = computed(() => fresh.value.some((l) => l.entry.kind === 'photo' && l.entry.searching))
const STUCK: ScanItem['state'][] = ['a_choisir', 'introuvable', 'erreur']
const waiting = (s?: ScanItem) => !!s && !isReady(s) && !STUCK.includes(s.state)
const stuck = computed(() => fresh.value.filter((l) => l.scan && STUCK.includes(l.scan.state)))
/** Ceux qui entreront dans la collection. */
const toAdd = computed(() => fresh.value.filter((l) => counts(l) && (l.entry.kind === 'photo' || (l.scan && isReady(l.scan)))))
const rows = computed(() =>
  slots.value.map((s, i) => ({ index: i, name: slotName(i), lines: lines.value.filter((l) => l.entry.slotId === s.id) })),
)

const titleOf = (l: Line) => {
  if (l.cd) return l.cd.title
  if (l.entry.kind === 'photo') return l.entry.item.chosen?.draft.title ?? l.entry.item.seen.title
  return (l.scan && isReady(l.scan) && finalDraft(l.scan)?.title) || l.scan?.barcode || ''
}
const urlsOf = (l: Line) =>
  l.cd?.coverUrls ??
  (l.entry.kind === 'photo' ? l.entry.item.chosen?.draft.coverUrls : l.scan && isReady(l.scan) ? finalDraft(l.scan)?.coverUrls : []) ??
  []
/** Deuxième ligne d'un nouveau : son auteur, ou ce qu'il attend. */
const noteOf = (l: Line) => {
  if (l.entry.kind === 'photo') {
    if (l.entry.searching) return t('Recherche…')
    return l.entry.item.chosen ? shownName(l.entry.item.chosen.draft.artist) : t('Pas trouvé : ajouté « à vérifier ».')
  }
  if (l.scan && isReady(l.scan)) return shownName(finalDraft(l.scan)?.artist ?? '')
  return waiting(l.scan) ? t('identification en cours…') : t('à choisir')
}
const mediaOfLine = (l: Line) => (l.entry.kind === 'photo' ? l.entry.media : (l.scan?.media ?? 'cd'))
const canSkip = (l: Line) => l.entry.kind === 'photo' || (!!l.scan && isReady(l.scan))
function setSkip(l: Line, skip: boolean) {
  if (l.entry.kind !== 'cd') l.entry.skip = skip
}
const spine = (l: Line) => l.entry as SpineEntry
function choose(l: Line, key: string) {
  const { item } = spine(l)
  item.chosen = item.candidates.find((c) => c.key === key)
}
function confirmDoubt(l: Line) {
  delete (l.entry as OwnedEntry).doubt
}
function otherItem(l: Line) {
  if (!draft.value) return
  rejectDoubt(draft.value, l.entry as OwnedEntry)
  lookUp()
}
function toggleStay(l: Line) {
  const e = l.entry
  if (e.kind === 'cd') e.stay = !e.stay
}
const isGone = (cd: Cd) => !!draft.value?.gone.includes(cd.id)
function toggleGone(cd: Cd) {
  const d = draft.value
  if (d) d.gone = isGone(cd) ? d.gone.filter((id) => id !== cd.id) : [...d.gone, cd.id]
}
const lendable = computed(() => missing.value.filter((c) => !c.loan))
const allGone = computed(() => lendable.value.length > 0 && lendable.value.every(isGone))
function toggleAllGone() {
  if (draft.value) draft.value.gone = allGone.value ? [] : lendable.value.map((c) => c.id)
}

// --- Valider, annuler ---
const saving = ref(false)
const saved = ref(false)
async function validate() {
  if (!draft.value || saving.value) return
  saving.value = true
  try {
    noteRecentAdds(await applyDraft(draft.value, slots.value, settings.furniture))
    snapshot.value = lastSnapshot()
    undone.value = ''
    saved.value = true
    react('happy')
    step.value = 'niveau'
    window.scrollTo(0, 0)
  } finally {
    saving.value = false
  }
}

const snapshot = ref<LevelSnapshot | null>(lastSnapshot())
/** Le niveau affiché est celui qu'on peut remettre comme avant. */
const canUndoHere = computed(() => snapshot.value?.furnitureId === furnitureId.value && snapshot.value.level === level.value)
const snapshotName = computed(() => {
  const s = snapshot.value
  if (!s) return ''
  const f = settings.furniture.find((x) => x.id === s.furnitureId)
  return t('{furniture} · niveau {n}, validé à {time}', { furniture: f?.name ?? '?', n: s.level, time: fmtTime(s.at) })
})
const undone = ref('')
async function undo() {
  const s = snapshot.value
  if (!s) return
  const what = snapshotName.value
  if (!confirm(t('Annuler tout ce qui a été fait depuis : {what} ? Les objets reprennent la place qu’ils avaient avant.', { what: what })))
    return
  const n = await undoLevel(s, settings.furniture)
  snapshot.value = null
  saved.value = false
  undone.value = t('Annulé ({what}) : {n} objet(s) remis à leur place d’avant.', { what, n })
  step.value = 'niveau'
}

async function remove(cd: Cd) {
  offerUndo(t('« {name} » retiré', { name: cd.title }), await removeFromShelf(cd, settings.furniture))
}

// Ce qui est noté sur le niveau, rangée par rangée, avec les codes qui attendent un choix dans le Scanner.
const shelf = computed(() =>
  slots.value.map((s, i) => ({
    index: i,
    name: slotName(i),
    fill: slotFill(all.value, s),
    lines: [
      ...all.value.filter((c) => c.location?.slotId === s.id).map((cd) => ({ position: cd.location!.position, cd, scan: undefined })),
      ...scans.value.filter((x) => x.placeAt?.slotId === s.id).map((scan) => ({ position: scan.placeAt!.position, cd: undefined, scan })),
    ].sort((a, b) => a.position - b.position),
  })),
)
const shelfScans = computed(() => shelf.value.reduce((n, r) => n + r.lines.filter((l) => l.scan).length, 0))

/** Retour à la liste des niveaux (celle qu'on a quittée, si elle est juste derrière). */
function otherLevel() {
  const steps = stepsBackTo('/rangement/sur-place')
  if (steps) router.go(steps)
  else void router.push('/rangement/sur-place')
}
useMood(() => (reading.value || searching.value ? 'search' : step.value === 'scan' && way.value === 'photo' && !!error.value && 'puzzled'))
</script>

<template>
  <main class="page stack scan-page">
    <h2 v-if="onLevel && furniture" class="sub">
      <template v-if="step === 'bilan'">{{ t('Bilan du niveau {n}', { n: level }) }}</template>
      <template v-else>{{ furniture.name }} · {{ t('niveau {n}', { n: level }) }}</template>
    </h2>

    <!-- Aucun meuble rangé sur place : en choisir un, ou en créer un, sans quitter l'écran -->
    <section v-if="!freeList.length" class="card stack">
      <h2 class="sub">{{ t('Quel meuble scanner ?') }}</h2>
      <button v-for="f in settings.furniture" :key="f.id" class="btn door" @click="useFurniture(f)"><ShelfIcon /> {{ f.name }}</button>
      <h3 v-if="settings.furniture.length" class="sub">{{ t('Un nouveau meuble') }}</h3>
      <ShelfModels @pick="addFurniture" />
      <RouterLink to="/rangement/meubles" class="small">{{ t('Autres modèles et dimensions sur mesure') }}</RouterLink>
    </section>

    <!-- 1. Choix du niveau -->
    <template v-else-if="!onLevel">
      <p v-if="undone" class="notice notice-ok small" role="status">{{ undone }}</p>
      <div v-if="snapshot" class="notice small undo-box">
        <span>{{ t('Dernier niveau : {what}.', { what: snapshotName }) }}</span>
        <button class="btn btn-small" @click="undo"><Icon name="undo" /> {{ t('Annuler ce niveau') }}</button>
      </div>
      <label class="field">
        {{ t('Meuble') }}
        <select v-model="furnitureId">
          <option v-for="f in freeList" :key="f.id" :value="f.id">{{ f.name }}</option>
        </select>
      </label>
      <RouterLink
        v-for="l in levels"
        :key="l.n"
        :to="{ name: 'sur-place', query: { meuble: furnitureId, niveau: l.n } }"
        class="card level"
      >
        <span class="grow">
          <strong>{{ t('Niveau {n}', { n: l.n }) }}</strong>
          <span class="muted small">{{ l.items.length ? plural(l.items.length, '{n} objet', '{n} objets') : t('vide') }}</span>
        </span>
        <span v-if="l.started" class="badge badge-info">{{ t('en cours') }}</span>
        <CoverImage
          v-for="c in l.items.slice(0, 4)"
          v-else
          :key="c.id"
          :urls="c.coverUrls"
          :photo="c.coverPhoto"
          :label="c.title"
          :size="40"
        />
        <Icon name="chevron-right" class="muted" />
      </RouterLink>
    </template>

    <!-- 2. Un niveau : ce qui y est noté -->
    <template v-else-if="step === 'niveau'">
      <p v-if="undone" class="notice notice-ok small" role="status">{{ undone }}</p>
      <p v-else-if="saved" class="notice notice-ok small" role="status">{{ t('Niveau validé ✓') }}</p>
      <template v-if="started">
        <button class="btn btn-primary btn-big door" @click="step = 'scan'">
          <Icon name="play" /> {{ t('Reprendre le scan ({n})', { n: lines.length }) }}
        </button>
        <button class="btn door" @click="abandon"><Icon name="close" /> {{ t('Oublier ce scan') }}</button>
      </template>
      <template v-else>
        <button class="btn btn-big door" :class="{ 'btn-primary': !saved }" :disabled="!slots.length" @click="read('photo')">
          <Icon name="camera" /> {{ t('Photographier la rangée') }}
        </button>
        <button class="btn door" :disabled="!slots.length" @click="read('code')">
          <Icon name="scan" /> {{ t('Scanner les codes-barres') }}
        </button>
      </template>
      <button v-if="canUndoHere" class="btn door" @click="undo"><Icon name="undo" /> {{ t('Annuler : remettre comme avant') }}</button>
      <RouterLink v-if="shelfScans" to="/scan" class="btn">{{ t('Choisir dans le Scanner ({n})', { n: shelfScans }) }}</RouterLink>

      <section v-for="r in shelf" :key="r.index" class="card stack">
        <h2 class="sub">
          {{ r.name || t('De gauche à droite') }}
          <span class="muted small">· {{ plural(r.lines.length, '{n} objet', '{n} objets') }}</span>
        </h2>
        <p v-if="r.fill.over" class="notice notice-warn small">
          {{
            t('Plus large que la rangée d’après les épaisseurs estimées ({used} cm pour {cap} cm). Rien n’est bloqué.', {
              used: Math.round(r.fill.usedMm / 10),
              cap: Math.round(r.fill.capacityMm / 10),
            })
          }}
        </p>
        <ol v-if="r.lines.length" class="lines">
          <li v-for="l in r.lines" :key="l.cd?.id ?? l.scan!.id">
            <span class="pos">{{ l.position }}</span>
            <template v-if="l.cd">
              <CoverImage :urls="l.cd.coverUrls" :photo="l.cd.coverPhoto" :label="l.cd.title" :size="36" />
              <RouterLink :to="{ name: 'cd', params: { id: l.cd.id } }" class="grow name">
                {{ l.cd.title }} <span class="muted small">· {{ shownName(l.cd.artist) }}</span>
              </RouterLink>
              <button class="btn btn-small" :aria-label="t('Retirer {title}', { title: l.cd.title })" @click="remove(l.cd)">
                <Icon name="close" />
              </button>
            </template>
            <template v-else>
              <span class="grow name muted">{{ (isReady(l.scan!) && finalDraft(l.scan!)?.title) || l.scan!.barcode }}</span>
              <span class="badge badge-info">{{ t('à valider') }}</span>
            </template>
          </li>
        </ol>
        <p v-else class="small muted">{{ t('Rien de scanné ici pour l’instant.') }}</p>
      </section>
      <button v-if="saved" class="btn" @click="otherLevel">{{ t('Un autre niveau') }}</button>
    </template>

    <!-- 3. Lire l'étagère : rien ne change encore -->
    <template v-else-if="step === 'scan'">
      <section class="card stack">
        <div v-if="slots.length > 1" class="row">
          <label class="field grow">
            {{ t('Rangée en cours') }}
            <select v-model.number="slotIndex">
              <option v-for="(s, i) in slots" :key="s.id" :value="i">{{ slotName(i) }}</option>
            </select>
          </label>
          <button class="btn" :disabled="slotIndex >= slots.length - 1" @click="slotIndex++">{{ t('Rangée suivante →') }}</button>
        </div>
        <label class="field small">
          {{ way === 'photo' ? t('Sur la photo') : t('Objet absent de ta collection : l’ajouter dans') }}
          <select v-model="media">
            <option v-for="m in universeOrder" :key="m.id" :value="m.id">{{ m.label }}</option>
          </select>
        </label>
        <template v-if="way === 'photo'">
          <ReaderSwitch
            v-if="!readerReady()"
            compact
            :why="t('Une photo de la rangée suffit pour retrouver tes objets et noter leur place.')"
          />
          <PhotoCapture
            v-else
            ref="capture"
            :has-photo="started"
            hd
            reads
            :max-size="photoSize()"
            :disabled="reading"
            :label="started ? t('Photographier la suite') : t('Photographier la rangée')"
            @photo="onPhoto"
          />
          <p v-if="reading" class="notice small" role="status">
            {{ demoStepLabel() || t('Lecture de la photo…') }}
          </p>
          <p v-if="error" class="notice notice-warn small" role="alert">{{ error }}</p>
          <button class="btn" @click="read('code')"><Icon name="scan" /> {{ t('Scanner les codes-barres') }}</button>
        </template>
        <template v-else>
          <BarcodeScanner compact @detected="onCamera">
            <template #answer><ScanAnswer v-if="answer" :ok="answer.ok" :text="answer.text" /></template>
          </BarcodeScanner>
          <form class="row" @submit.prevent="submitTyped">
            <input
              v-model="typed"
              class="grow code-field"
              inputmode="numeric"
              :placeholder="t('Code-barres')"
              :aria-label="t('Code-barres')"
            />
            <button class="btn" type="submit">{{ t('Noter sur ce niveau') }}</button>
          </form>
          <p v-if="answer" class="notice small" :class="answer.ok ? 'notice-ok' : 'notice-warn'" role="status">{{ answer.text }}</p>
          <button class="btn" @click="read('photo')"><Icon name="camera" /> {{ t('Photographier la rangée') }}</button>
        </template>
        <details class="small">
          <summary>{{ t('Sans code-barres : chercher dans ma collection') }}</summary>
          <div class="stack found">
            <input v-model="query" :placeholder="t('Titre ou artiste…')" :aria-label="t('Titre ou artiste')" />
            <button v-for="c in results" :key="c.id" class="btn btn-small result" @click="pick(c)">
              <Icon :name="mediaInfo(mediaOf(c)).icon" /> {{ c.title }} <span class="muted">· {{ shownName(c.artist) }}</span>
            </button>
          </div>
        </details>
      </section>

      <div v-if="noted.length" class="stack-tight">
        <strong class="small">{{ t('{n} retrouvés sur {total}', { n: found.length, total: noted.length }) }}</strong>
        <progress :value="found.length" :max="noted.length"></progress>
      </div>

      <template v-if="draft">
        <section v-for="r in rows.filter((x) => x.lines.length)" :key="r.index" class="card stack">
          <h2 class="sub">
            {{ r.name || t('De gauche à droite') }}
            <span class="muted small">· {{ plural(r.lines.length, '{n} objet', '{n} objets') }}</span>
          </h2>
          <ol class="lines">
            <li v-for="(l, i) in r.lines" :key="l.entry.id">
              <span class="pos">{{ i + 1 }}</span>
              <CoverImage :urls="urlsOf(l)" :photo="l.cd?.coverPhoto" :label="titleOf(l)" :size="36" />
              <span class="grow name">{{ titleOf(l) }}</span>
              <span v-if="isDoubt(l)" class="badge badge-warn">{{ t('à confirmer') }}</span>
              <span v-else-if="isNew(l)" class="badge badge-info">{{ t('Nouveau') }}</span>
              <span v-else-if="l.cd?.location && !isHere(l.cd)" class="badge badge-info">{{ t('déplacé') }}</span>
              <span v-else class="badge badge-ok" :aria-label="t('Retrouvé')">✓</span>
              <button class="btn btn-small" :aria-label="t('Retirer {title}', { title: titleOf(l) })" @click="removeEntry(draft, l.entry)">
                <Icon name="close" />
              </button>
            </li>
          </ol>
        </section>
        <button v-if="started" class="btn bar" :class="{ 'btn-primary': way === 'photo' }" :disabled="reading" @click="step = 'bilan'">
          {{ t('Voir le bilan') }}
        </button>
        <button v-else class="btn" @click="abandon">{{ t('Annuler') }}</button>
      </template>
    </template>

    <!-- 4. Bilan : tout se décide ici -->
    <template v-else-if="draft">
      <section v-if="doubts.length" class="card stack">
        <h2 class="sub">
          {{ t('À confirmer') }} <span class="muted small">· {{ plural(doubts.length, '{n} objet', '{n} objets') }}</span>
        </h2>
        <ul class="lines">
          <li v-for="l in doubts" :key="l.entry.id">
            <CoverImage :urls="urlsOf(l)" :photo="l.cd?.coverPhoto" :label="titleOf(l)" :size="36" />
            <span class="grow name"
              >{{ titleOf(l) }}
              <span class="muted small below">{{ t('Lu : « {title} »', { title: (l.entry as OwnedEntry).doubt!.seen.title }) }}</span></span
            >
            <button class="btn btn-small" @click="confirmDoubt(l)">{{ t('C’est lui') }}</button>
            <button class="btn btn-small" @click="otherItem(l)">{{ t('Autre') }}</button>
          </li>
        </ul>
      </section>

      <section v-if="fresh.length" class="card stack">
        <h2 class="sub">
          {{ t('Nouveaux') }} <span class="muted small">· {{ t('{n} à ajouter', { n: toAdd.length }) }}</span>
        </h2>
        <ul class="lines">
          <li v-for="l in fresh" :key="l.entry.id" class="new">
            <input
              v-if="canSkip(l)"
              type="checkbox"
              :checked="counts(l)"
              :disabled="l.entry.kind === 'photo' && l.entry.searching"
              :aria-label="t('Ajouter {title}', { title: titleOf(l) })"
              @change="setSkip(l, !($event.target as HTMLInputElement).checked)"
            />
            <CoverImage :urls="urlsOf(l)" :label="titleOf(l)" :size="36" />
            <span class="grow name"
              >{{ titleOf(l) }} <span class="muted small below">{{ noteOf(l) }}</span></span
            >
            <span class="badge badge-info">{{ mediaInfo(mediaOfLine(l)).label }}</span>
            <select
              v-if="l.entry.kind === 'photo' && l.entry.item.candidates.length > 1"
              class="small choice"
              :value="l.entry.item.chosen?.key ?? ''"
              :aria-label="t('Autre résultat')"
              @change="choose(l, ($event.target as HTMLSelectElement).value)"
            >
              <option value="">{{ t('— garder le titre lu —') }}</option>
              <option v-for="c in l.entry.item.candidates" :key="c.key" :value="c.key">
                {{
                  [c.draft.title, shownName(c.draft.artist), c.draft.platform && platformLabel(c.draft.platform), yearText(c.draft)]
                    .filter(Boolean)
                    .join(' · ')
                }}
              </option>
            </select>
          </li>
        </ul>
        <RouterLink v-if="stuck.length" to="/scan" class="btn">{{ t('Choisir dans le Scanner ({n})', { n: stuck.length }) }}</RouterLink>
      </section>

      <section v-if="elsewhere.length" class="card stack">
        <h2 class="sub">
          {{ t('Viennent d’ailleurs') }} <span class="muted small">· {{ plural(elsewhere.length, '{n} objet', '{n} objets') }}</span>
        </h2>
        <ul class="lines">
          <li v-for="l in elsewhere" :key="l.entry.id" :class="{ off: !counts(l) }">
            <CoverImage :urls="urlsOf(l)" :photo="l.cd?.coverPhoto" :label="titleOf(l)" :size="36" />
            <span class="grow name"
              >{{ titleOf(l) }} <span class="muted small below">{{ locationLabel(l.cd!) }}</span></span
            >
            <button v-if="l.entry.kind === 'cd'" class="btn btn-small" @click="toggleStay(l)">
              {{ counts(l) ? t('Laisser là-bas') : t('Déplacer ici') }}
            </button>
          </li>
        </ul>
      </section>

      <!-- Pas vus : ils gardent leur place, sauf avis contraire. Repliés s'ils sont nombreux (on n'a scanné que des nouveautés). -->
      <details v-if="missing.length" class="card stack" :open="missing.length <= 6">
        <summary>
          {{ t('Pas vus, laissés en place') }} <span class="muted small">· {{ plural(missing.length, '{n} objet', '{n} objets') }}</span>
        </summary>
        <ul class="lines">
          <li v-for="c in missing" :key="c.id" :class="{ off: isGone(c) }">
            <CoverImage :urls="c.coverUrls" :photo="c.coverPhoto" :label="c.title" :size="36" />
            <span class="grow name"
              >{{ c.title }}
              <span class="muted small below">{{
                c.loan ? t('prêté à {name} depuis le {date}', { name: c.loan.to, date: fmtDate(c.loan.at) }) : shownName(c.artist)
              }}</span></span
            >
            <span v-if="c.loan" class="badge badge-warn">{{ t('Prêté') }}</span>
            <button v-else class="btn btn-small" :aria-pressed="isGone(c)" @click="toggleGone(c)">
              {{ isGone(c) ? t('Laisser') : t('Retirer') }}
            </button>
          </li>
        </ul>
        <button v-if="lendable.length > 1" class="btn btn-small" @click="toggleAllGone">
          {{ allGone ? t('Tout laisser') : t('Tout retirer') }}
        </button>
      </details>

      <section v-if="found.length + placeless.length" class="card stack">
        <h2 class="sub">
          {{ t('Retrouvés') }}
          <span class="muted small">· {{ plural(found.length + placeless.length, '{n} objet', '{n} objets') }}</span>
        </h2>
      </section>

      <button class="btn btn-primary btn-big bar" :disabled="saving || searching" @click="validate">
        {{
          searching
            ? t('Recherche en cours…')
            : toAdd.length
              ? plural(toAdd.length, '✓ Valider et ajouter {n} objet', '✓ Valider et ajouter {n} objets')
              : t('✓ Valider ce niveau')
        }}
      </button>
      <div class="row">
        <button class="btn grow" @click="step = 'scan'">{{ t('Continuer le scan') }}</button>
        <button class="btn grow" @click="abandon">{{ t('Ne rien changer') }}</button>
      </div>
    </template>
  </main>
</template>

<style scoped>
.undo-box {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.level {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 72px;
  padding: 14px 16px;
  color: inherit;
  text-decoration: none;
}
.level .grow {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.door {
  justify-content: flex-start;
  gap: 14px;
  padding: 12px 20px;
  border-radius: 18px;
}
.below {
  display: block;
  white-space: normal;
}
.found .result {
  justify-content: flex-start;
  text-align: left;
}
.lines {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.lines li {
  display: flex;
  align-items: center;
  gap: 8px;
}
.lines li.new {
  flex-wrap: wrap;
}
.lines li.off > :not(button) {
  opacity: 0.5;
}
.lines .badge,
.lines .btn {
  flex-shrink: 0;
}
.new .name {
  flex-basis: 0;
}
.choice {
  width: 100%;
}
.pos {
  min-width: 2ch;
  text-align: right;
  font-weight: 700;
  color: var(--muted);
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--text);
  text-decoration: none;
}
progress {
  width: 100%;
  accent-color: var(--primary);
}
/* Toujours sous le pouce, même avec 46 objets (comme dans le Scanner). */
.bar {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
}
/* Photo en cours : la barre se remet à sa place, sinon elle couvre « Prendre la photo ». */
main:has(.camera) .bar {
  position: static;
}
.card h2,
.card p {
  margin: 0;
}
</style>
