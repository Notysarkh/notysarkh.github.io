<script setup lang="ts">
import KeyPrompt from '../components/KeyPrompt.vue'
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { CONDITION_SHORT, REGION_SHORT } from '../lib/gameInfo'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { addCd, updateCd } from '../services/collection'
import { importCsvText, isOwnExport, type CsvReport } from '../services/csvExport'
import {
  addToCollection,
  collectionFields,
  collectionPage,
  getRelease,
  hasDiscogsToken,
  identity,
  rateInstance,
  searchByBarcode,
  setInstanceField,
} from '../services/discogs'
import { draftFromDiscogsItem, itemFromApi, itemsToAdd, mergeRelease, readDiscogsExport, type DiscogsItem } from '../services/discogsImport'
import { beginLongWork } from '../services/longWork'
import { cdsToSend, discogsRating, discogsSearchUrl, notesForDiscogs, type SendPlan } from '../services/discogsSend'
import { isZip, readXlsx, type SheetImage } from '../lib/xlsx'
import { openZip, type ZipArchive } from '../lib/zip'
import { activeWishes, addWish, matchWish, wishFromDraft } from '../services/wishlist'
import { lookupListRow, withListPhoto } from '../services/listLookup'
import { resolveSeenItem } from '../services/photoItems'
import {
  LIST_FIELDS,
  decodeText,
  fieldIn,
  guessMapping,
  knownExport,
  letterboxdTable,
  shelfLabel,
  wishShelf,
  zipCsvFiles,
  looksLikeBoardGameExport,
  looksLikeMusicList,
  mergeFound,
  readTable,
  rowsToDrafts,
  sameKey,
  type ListField,
  type Mapping,
} from '../services/listImport'
import { money } from '../services/prices'
import { currentMedia } from '../services/settings'
import { HttpError } from '../lib/throttle'
import { plural, t } from '../i18n'

// Importer une liste tenue dans Excel (ou un autre tableur), ou exportée de PriceCharting / d'une autre appli.
// 1. le fichier (CSV) ou les cellules copiées-collées ; 2. quelle colonne est quoi (deviné, modifiable) ;
// 3. import, avec recherche en ligne de chaque titre pour l'image, l'année et les genres (facultatif).
// Un fichier exporté par Mediamwa (Réglages → Tableur) est reconnu : il est réimporté tel quel, tous univers,
// et met à jour les fiches qui ont le même « id ».
// L'export de collection Discogs est reconnu aussi : musique, sans réglage des colonnes, sans doublons.
// Goodreads, Babelio (livres) et Letterboxd (films, archive ZIP comprise) sont reconnus à leurs colonnes :
// l'univers est choisi tout seul, et chaque étagère (« to-read », « Pense-bête », watchlist…) peut aller dans
// la collection, dans les envies, ou nulle part.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const media = ref<MediaKind>(currentMedia())
const pasted = ref('')
/** Le tableau lu ; `images` : photos du classeur Excel, ligne par ligne. */
const table = ref<{ headers: string[]; rows: string[][]; images?: (SheetImage | undefined)[]; imageColumn?: number } | null>(null)
const mapping = ref<Mapping>({})
const error = ref('')
/** Texte d'un export Mediamwa en attente d'import. */
const ownText = ref('')
const ownReport = ref<CsvReport | null>(null)
/** Export de collection Discogs en attente d'import. */
const dgItems = ref<DiscogsItem[] | null>(null)

function load(text: string) {
  error.value = ''
  ownText.value = ''
  dgItems.value = null
  zipChoice.value = null
  const discogsItems = readDiscogsExport(text)
  if (discogsItems) {
    dgSource.value = 'fichier'
    dgItems.value = discogsItems
    table.value = null
    return
  }
  if (isOwnExport(text)) {
    ownText.value = text
    table.value = null
    return
  }
  const tbl = readTable(text)
  if (!tbl.headers.length || !tbl.rows.length) {
    error.value = t('Aucune ligne trouvée : la 1re ligne doit contenir le nom des colonnes.')
    table.value = null
    return
  }
  useTable(tbl)
}
function useTable(tbl: NonNullable<typeof table.value>) {
  table.value = tbl
  routes.value = {}
  // Export Goodreads, Babelio ou Letterboxd : livres ou films.
  const app = knownExport(tbl.headers)
  if (app) media.value = app.media
  // Export MyLudo ou BoardGameGeek : c'est forcément l'univers Jeux de société.
  else if (looksLikeBoardGameExport(tbl.headers)) media.value = 'societe'
  // Liste de disques (« Catalog# », « Format »…) : univers Musique.
  else if (looksLikeMusicList(tbl.headers)) media.value = 'cd'
  mapping.value = withPhotoColumn(guessMapping(tbl.headers, media.value))
}
/** Les photos d'un classeur sont dans une colonne qu'on connaît, même si elle porte un autre nom. */
function withPhotoColumn(map: Mapping): Mapping {
  const col = table.value?.imageColumn
  return col !== undefined && map.photo === undefined && !Object.values(map).includes(col) ? { ...map, photo: col } : map
}
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  const buffer = await file.arrayBuffer()
  if (!isZip(buffer)) {
    if (/\.xls$/i.test(file.name)) {
      error.value = t('Ancien format Excel (.xls) : dans Excel, « Enregistrer sous → Classeur Excel (.xlsx) », puis réessaie.')
      table.value = null
      return
    }
    load(decodeText(buffer))
    return
  }
  error.value = ''
  ownText.value = ''
  dgItems.value = null
  zipChoice.value = null
  // Archive ZIP qui n'est pas un classeur Excel : un export en plusieurs fichiers CSV (Letterboxd…).
  let zip: ZipArchive | undefined
  try {
    zip = openZip(buffer)
  } catch {
    zip = undefined
  }
  if (zip && !zip.names.includes('xl/workbook.xml')) {
    const files = zipCsvFiles(zip.names)
    if (!files.length) {
      error.value = t('Aucun fichier CSV dans cette archive.')
      table.value = null
      return
    }
    zipChoice.value = { zip, files }
    if (files.length === 1) await pickZipFile(files[0].name)
    return
  }
  try {
    const tbl = await readXlsx(buffer)
    if (!tbl.headers.length || !tbl.rows.length) {
      error.value = t('Aucune ligne trouvée : la 1re ligne doit contenir le nom des colonnes.')
      table.value = null
      return
    }
    useTable(tbl)
  } catch {
    error.value = t('Ce fichier ne se lit pas comme un classeur Excel (.xlsx).')
    table.value = null
  }
}
/** Archive ZIP en attente : quel fichier lire ? */
const zipChoice = ref<{ zip: ZipArchive; files: { name: string; label: string }[]; picked?: string } | null>(null)
async function pickZipFile(name: string) {
  const choice = zipChoice.value
  if (!choice) return
  const bytes = await choice.zip.bytes(name)
  if (!bytes) return
  let tbl = readTable(decodeText(bytes))
  if (knownExport(tbl.headers)?.app === 'letterboxd') {
    const ratingsName = choice.zip.names.find((n) => /(^|\/)ratings\.csv$/.test(n))
    const ratingsBytes = ratingsName && /(^|\/)watched\.csv$/.test(name) ? await choice.zip.bytes(ratingsName) : undefined
    tbl = letterboxdTable(name, tbl, ratingsBytes ? readTable(decodeText(ratingsBytes)) : undefined)
  }
  error.value = ''
  zipChoice.value = { ...choice, picked: name }
  if (!tbl.headers.length || !tbl.rows.length) {
    error.value = t('Aucune ligne trouvée : la 1re ligne doit contenir le nom des colonnes.')
    table.value = null
    return
  }
  useTable(tbl)
}
function setMedia(m: MediaKind) {
  media.value = m
  if (table.value) mapping.value = withPhotoColumn(guessMapping(table.value.headers, m))
}
const fields = computed(() => LIST_FIELDS.filter((f) => fieldIn(f, media.value)))
function setField(f: ListField, v: string) {
  const next = { ...mapping.value }
  if (v === '') delete next[f]
  else next[f] = Number(v)
  mapping.value = next
}

// --- Aperçu ---
const skipOwned = ref(true)
const enrich = ref(typeof navigator === 'undefined' || navigator.onLine)
const parsed = computed(() =>
  table.value
    ? rowsToDrafts(table.value.rows, mapping.value, media.value, mapping.value.photo !== undefined ? table.value.images : [])
    : [],
)
/** Lignes qui ont une photo (pochette de secours). */
const withPhoto = computed(() => parsed.value.filter((r) => r.photo).length)
const ownedKeys = computed(() => new Set(all.value.filter((c) => mediaOf(c) === media.value).map(sameKey)))
const isOwned = (d: Parameters<typeof sameKey>[0]) => ownedKeys.value.has(sameKey(d))
/** Où va chaque étagère de l'appli d'origine : collection, envies ou nulle part. Par défaut, les envies
 *  (« to-read », « Pense-bête », watchlist) vont dans les envies, le reste dans la collection. */
type Route = 'collection' | 'envies' | 'ignorer'
const routes = ref<Record<string, Route>>({})
const routeOf = (shelf: string | undefined): Route =>
  shelf === undefined ? 'collection' : (routes.value[shelf] ?? (wishShelf(shelf) ? 'envies' : 'collection'))
/** Les étagères du fichier, avec leur nombre de lignes (seulement si la colonne « Étagère » est choisie). */
const shelves = computed(() => {
  const counts = new Map<string, number>()
  for (const r of parsed.value) if (r.shelf !== undefined) counts.set(r.shelf, (counts.get(r.shelf) ?? 0) + 1)
  return [...counts].map(([shelf, n]) => ({ shelf, n })).sort((a, b) => b.n - a.n)
})
function setRoute(shelf: string, v: string) {
  routes.value = { ...routes.value, [shelf]: v as Route }
}
const toImport = computed(() => parsed.value.filter((r) => routeOf(r.shelf) === 'collection' && (!skipOwned.value || !isOwned(r.draft))))
/** Lignes qui iront dans les envies : sans celles déjà en envie, ni (si coché) celles déjà dans la collection. */
const toWish = computed(() =>
  parsed.value.filter(
    (r) => routeOf(r.shelf) === 'envies' && (!skipOwned.value || !isOwned(r.draft)) && !matchWish({ ...r.draft, media: media.value }),
  ),
)
const total = computed(() => toImport.value.reduce((n, r) => n + r.quantity, 0))
const ownedCount = computed(() => parsed.value.filter((r) => isOwned(r.draft)).length)
/** Exemple de colonnes dans la zone de collage, selon l'univers choisi. */
const pasteExample = computed(
  () =>
    ({
      jeu: t('Titre	Console	État	Prix payé…'),
      cd: t('Artiste	Titre	Format	Prix payé…'),
      livre: t('Titre	Auteur	État	Prix payé…'),
      video: t('Titre	Support	État	Prix payé…'),
      societe: t('Titre	Joueurs	État	Prix payé…'),
    })[media.value],
)
const noPlatform = computed(() => (media.value === 'jeu' ? parsed.value.filter((r) => !r.draft.platform).length : 0))
const preview = computed(() => parsed.value.slice(0, 5))
const describe = (d: (typeof parsed.value)[number]['draft']) =>
  [
    d.platform ? platformLabel(d.platform) : media.value === 'jeu' ? t('console ?') : d.artist,
    d.condition && CONDITION_SHORT[d.condition],
    d.region && REGION_SHORT[d.region],
    d.purchase?.price != null && t('payé {price}', { price: money(d.purchase.price) }),
    d.myValue != null && t('valeur {price}', { price: money(d.myValue) }),
  ]
    .filter(Boolean)
    .join(' · ')

// --- Import ---
const running = ref(false)
const stop = ref(false)
const done = ref(0)
/** Nombre de lignes à importer, fixé au départ (la liste « à importer » rétrécit pendant l'import). */
const runTotal = ref(0)
const report = ref<{ added: number; completed: number; toCheck: number; wishes?: number } | null>(null)
/** Import ou envoi en cours : l'écran reste allumé ; dans l'appli Android, le travail continue appli réduite. */
const beginRun = (line: (p: { done: number; total: number }) => string) =>
  beginLongWork({
    line: () => {
      const p = { done: done.value, total: runTotal.value }
      return { ...p, text: line(p) }
    },
    stop: () => (stop.value = true),
  })
async function run() {
  running.value = true
  stop.value = false
  done.value = 0
  const rows = [...toImport.value]
  const wishRows = [...toWish.value]
  runTotal.value = rows.length + wishRows.length
  const r = { added: 0, completed: 0, toCheck: 0, wishes: 0 }
  const end = beginRun((p) => t('Import : {done} / {total}', p))
  try {
    // Envies d'abord : rapides (une recherche pour l'image, sans fiche à compléter).
    for (const row of wishRows) {
      if (stop.value) break
      let draft = row.draft
      if (enrich.value && navigator.onLine) {
        const found = await lookupListRow(row, media.value).catch(() => undefined)
        if (found) draft = mergeFound(draft, found)
      }
      // Deux lignes du fichier pour la même œuvre : une seule envie.
      if (!matchWish({ ...draft, media: media.value }, activeWishes())) {
        await addWish(wishFromDraft(draft, media.value))
        r.wishes++
      }
      done.value++
    }
    for (const row of rows) {
      if (stop.value) break
      let draft = row.draft
      if (enrich.value && navigator.onLine) {
        const found = await lookupListRow(row, media.value).catch(() => undefined)
        if (found) {
          draft = mergeFound(draft, found, row.listFormat)
          r.completed++
        }
      }
      draft = await withListPhoto(draft, row.photo)
      for (let k = 0; k < row.quantity; k++) await addCd(draft)
      r.added += row.quantity
      if (draft.status === 'a_verifier') r.toCheck += row.quantity
      done.value++
    }
  } finally {
    end()
    running.value = false
    report.value = r
  }
}
async function runOwn() {
  running.value = true
  try {
    ownReport.value = await importCsvText(ownText.value)
    ownText.value = ''
  } catch (e) {
    error.value = e instanceof Error ? t(e.message) : t('Import impossible.')
  } finally {
    running.value = false
  }
}
// --- Collection Discogs ---
const dgPlan = computed(() => (dgItems.value ? itemsToAdd(dgItems.value, all.value) : { add: [], owned: 0 }))
// Lu en direct : la clé peut être saisie sur cet écran même.
const withToken = computed(() => hasDiscogsToken())
const tokenAsked = ref(false)
/** Sans jeton, les boutons Discogs restent là et proposent de le saisir. */
function onSyncRead() {
  if (withToken.value) void syncDiscogs()
  else tokenAsked.value = true
}
function onSyncSend() {
  if (withToken.value) void prepareSend()
  else tokenAsked.value = true
}
/** D'où viennent les disques : l'export (fichier) ou la synchronisation (compte Discogs). */
const dgSource = ref<'fichier' | 'compte'>('fichier')
/** Lecture du compte Discogs en cours : pour récupérer (« lire ») ou pour envoyer. */
const syncing = ref<'' | 'lire' | 'envoyer'>('')
const syncError = ref('')
const syncPage = ref<{ page: number; pages: number } | null>(null)

const syncLabel = computed(() =>
  syncPage.value ? t('Lecture de ta collection… {page} / {pages}', syncPage.value) : t('Connexion à Discogs…'),
)
const accountError = () =>
  navigator.onLine
    ? t('Discogs ne répond pas, ou ton jeton est refusé : vérifie-le dans les Réglages.')
    : t('Hors connexion : la synchronisation reprendra avec le réseau.')

/** Lit toute la collection du compte Discogs (100 disques par demande). */
async function readAccount(mode: 'lire' | 'envoyer') {
  syncError.value = ''
  syncing.value = mode
  syncPage.value = null
  try {
    const user = await identity()
    const fields = await collectionFields(user).catch(() => new Map<number, string>())
    const items: DiscogsItem[] = []
    for (let page = 1, pages = 1; page <= pages; page++) {
      const r = await collectionPage(user, page)
      pages = r.pagination.pages
      syncPage.value = { page, pages }
      items.push(...r.releases.map((x) => itemFromApi(x, fields)))
    }
    return { user, fields, items }
  } catch {
    syncError.value = accountError()
    return null
  } finally {
    syncing.value = ''
    syncPage.value = null
  }
}

/** Synchroniser (Discogs → Mediamwa) : propose d'ajouter ici ce qui manque. */
async function syncDiscogs() {
  const account = await readAccount('lire')
  if (!account) return
  dgSource.value = 'compte'
  table.value = null
  ownText.value = ''
  dgItems.value = account.items
}

// --- Envoyer vers Discogs (Mediamwa → Discogs) ---
const sendState = ref<{ user: string; notesField?: number; onDiscogs: Set<number>; count: number; plan: SendPlan } | null>(null)
const sendReport = ref<{ user: string; sent: number; already: number; stopped: boolean; notFound: Cd[]; error: string } | null>(null)
const sendList = computed(() => (sendState.value ? [...sendState.value.plan.send, ...sendState.value.plan.lookup] : []))
/** Environ 1 s par demande : l'ajout, la recherche du code-barres, la note et les notes. */
/** Au rythme de Discogs : 1,1 s par lecture, le double par envoi (ajout, note, notes). */
const sendMinutes = computed(() => {
  const n = sendList.value.reduce(
    (s, c) => s + 2 + (c.discogsReleaseId ? 0 : 1.5) + (discogsRating(c.rating) ? 2 : 0) + (notesForDiscogs(c.notes) ? 2 : 0),
    0,
  )
  return Math.max(1, Math.round((n * 1.1) / 60))
})

async function prepareSend() {
  const account = await readAccount('envoyer')
  if (!account) return
  const notesField = [...account.fields].find(([, name]) => name === 'Notes')?.[0]
  sendState.value = {
    user: account.user,
    notesField,
    onDiscogs: new Set(account.items.map((i) => i.releaseId)),
    count: account.items.length,
    plan: cdsToSend(all.value, account.items),
  }
}

async function runSend() {
  const state = sendState.value
  if (!state) return
  const list = sendList.value
  running.value = true
  stop.value = false
  done.value = 0
  runTotal.value = list.length
  const r = { user: state.user, sent: 0, already: 0, stopped: false, notFound: [] as Cd[], error: '' }
  let failures = 0
  const end = beginRun((p) => t('Envoi à Discogs : {done} / {total}', p))
  try {
    for (const cd of list) {
      if (stop.value) {
        r.stopped = true
        break
      }
      try {
        let releaseId = cd.discogsReleaseId
        if (!releaseId && cd.barcode) {
          releaseId = (await searchByBarcode(cd.barcode)).find((x) => x.type === 'release')?.id
          if (releaseId) await updateCd(cd.id, { discogsReleaseId: releaseId })
        }
        if (!releaseId) {
          r.notFound.push(cd)
          if (cd.barcode) await updateCd(cd.id, { discogsUnknownBarcode: cd.barcode })
        } else if (state.onDiscogs.has(releaseId)) r.already++
        else {
          const instance = await addToCollection(state.user, releaseId)
          state.onDiscogs.add(releaseId)
          r.sent++
          // La note et les notes sont un plus : un refus ne bloque pas l'envoi.
          const stars = discogsRating(cd.rating)
          const notes = notesForDiscogs(cd.notes)
          if (instance && stars) await rateInstance(state.user, releaseId, instance, stars).catch(() => undefined)
          if (instance && notes && state.notesField)
            await setInstanceField(state.user, releaseId, instance, state.notesField, notes).catch(() => undefined)
        }
        failures = 0
      } catch (e) {
        // Toujours saturé malgré les pauses (la file a déjà attendu 1 min, trois fois) : on s'arrête proprement.
        if (e instanceof HttpError && (e.status === 429 || e.status === 503)) {
          r.error = t(
            'Discogs est saturé : envoi mis en pause. Relance-le dans quelques minutes, les disques déjà envoyés ne seront pas renvoyés.',
          )
          r.stopped = true
          break
        }
        // Trois refus de suite : Discogs ne répond plus, ou le jeton est refusé → on s'arrête.
        if (++failures >= 3) {
          r.error = accountError()
          r.stopped = true
          break
        }
      }
      done.value++
    }
  } finally {
    end()
    running.value = false
    sendReport.value = r
    sendState.value = null
  }
}
/** Environ 1 s par disque avec le jeton (limite Discogs), 1,5 s par la recherche du titre. */
const dgMinutes = computed(() => Math.max(1, Math.round((dgPlan.value.add.length * (withToken.value ? 1.1 : 1.5)) / 60)))
async function runDiscogs() {
  running.value = true
  stop.value = false
  done.value = 0
  const items = [...dgPlan.value.add]
  runTotal.value = items.length
  const r = { added: 0, completed: 0, toCheck: 0 }
  const end = beginRun((p) => t('Import : {done} / {total}', p))
  try {
    for (const item of items) {
      if (stop.value) break
      let draft = draftFromDiscogsItem(item)
      if (enrich.value && navigator.onLine) {
        try {
          if (withToken.value) draft = mergeRelease(draft, await getRelease(item.releaseId))
          else {
            // Sans jeton : la pochette et les genres de l'album, trouvés par son titre (pas son code-barres :
            // celui d'une autre édition ferait croire en brocante qu'on a déjà la bonne).
            const found = await resolveSeenItem({ title: draft.title, creator: draft.artist, confidence: 'haute' }, 'cd')
            const f = found.chosen?.draft
            if (f)
              draft = {
                ...draft,
                genres: draft.genres.length ? draft.genres : f.genres,
                styles: draft.styles.length ? draft.styles : f.styles,
                coverUrls: draft.coverUrls.length ? draft.coverUrls : f.coverUrls,
              }
          }
          if (draft.genres.length || draft.coverUrls.length) r.completed++
        } catch {
          // Hors ligne ou limite atteinte : la fiche garde ce que dit le fichier.
        }
      }
      await addCd(draft)
      r.added++
      done.value++
    }
  } finally {
    end()
    running.value = false
    report.value = r
    dgItems.value = null
  }
}

function again() {
  report.value = null
  dgItems.value = null
  sendState.value = null
  sendReport.value = null
  ownReport.value = null
  ownText.value = ''
  table.value = null
  zipChoice.value = null
  pasted.value = ''
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="file-up" /> {{ t('Importer un tableur') }}</h1>

    <!-- Export Mediamwa réimporté -->
    <section v-if="ownReport" class="card stack">
      <p class="notice notice-ok" role="status">
        {{
          t('Import terminé : {added} ajouté(s), {updated} mis à jour, {unchanged} inchangé(s).', {
            added: ownReport.added,
            updated: ownReport.updated,
            unchanged: ownReport.unchanged,
          })
        }}
        <template v-if="ownReport.skipped"> {{ plural(ownReport.skipped, '{n} ligne ignorée.', '{n} lignes ignorées.') }}</template>
      </p>
      <div class="row">
        <RouterLink to="/collection" class="btn btn-primary grow">{{ t('Voir ma collection') }}</RouterLink>
        <button class="btn" @click="again">{{ t('Importer une autre liste') }}</button>
      </div>
    </section>
    <section v-else-if="ownText" class="card stack">
      <h2>{{ t('Fichier exporté par Mediamwa') }}</h2>
      <p v-if="error" class="notice notice-danger small">{{ error }}</p>
      <div class="row">
        <button class="btn btn-primary grow" :disabled="running" @click="runOwn">
          <Icon name="file-up" /> {{ running ? t('Import…') : t('Importer') }}
        </button>
        <button class="btn" :disabled="running" @click="again">{{ t('Annuler') }}</button>
      </div>
    </section>

    <!-- Envoi vers Discogs : résultat -->
    <section v-else-if="sendReport" class="card stack">
      <p class="notice notice-ok" role="status">
        {{ plural(sendReport.sent, '{n} disque envoyé vers Discogs.', '{n} disques envoyés vers Discogs.') }}
        <template v-if="sendReport.already"> {{ plural(sendReport.already, '{n} y était déjà.', '{n} y étaient déjà.') }}</template>
      </p>
      <p v-if="sendReport.error" class="notice notice-danger small" role="alert">{{ sendReport.error }}</p>
      <p v-else-if="sendReport.stopped" class="small">{{ t('Envoi arrêté : relance-le pour envoyer le reste.') }}</p>
      <details v-if="sendReport.notFound.length">
        <summary class="small">
          {{
            plural(
              sendReport.notFound.length,
              '{n} code-barres inconnu de Discogs : à ajouter sur discogs.com',
              '{n} codes-barres inconnus de Discogs : à ajouter sur discogs.com',
            )
          }}
        </summary>
        <ul class="small send-list">
          <li v-for="c in sendReport.notFound" :key="c.id">
            <a :href="discogsSearchUrl(c)" target="_blank" rel="noopener">{{ c.artist }} — {{ c.title }}</a>
          </li>
        </ul>
      </details>
      <div class="row">
        <a
          :href="`https://www.discogs.com/user/${encodeURIComponent(sendReport.user)}/collection`"
          target="_blank"
          rel="noopener"
          class="btn btn-primary grow"
          >{{ t('Voir ma collection Discogs') }}</a
        >
        <button class="btn" @click="again">{{ t('Fermer') }}</button>
      </div>
    </section>

    <!-- Envoi vers Discogs : ce qui manque -->
    <section v-else-if="sendState" class="card stack">
      <h2><Icon name="upload" /> {{ t('Envoyer vers Discogs') }}</h2>
      <p class="small">
        {{ plural(sendState.count, '{n} disque sur ton compte Discogs', '{n} disques sur ton compte Discogs') }}
        <template v-if="sendState.plan.already">
          · {{ plural(sendState.plan.already, '{n} fiche déjà sur Discogs', '{n} fiches déjà sur Discogs') }}</template
        >
      </p>
      <template v-if="sendList.length">
        <p>
          <strong>{{ plural(sendList.length, '{n} disque à envoyer', '{n} disques à envoyer') }}</strong>
          · {{ t('environ {n} min', { n: sendMinutes }) }}
        </p>
        <p v-if="sendState.plan.lookup.length" class="small muted">
          {{
            plural(
              sendState.plan.lookup.length,
              'Dont {n} retrouvé sur Discogs par son code-barres au moment de l’envoi.',
              'Dont {n} retrouvés sur Discogs par leur code-barres au moment de l’envoi.',
            )
          }}
        </p>
        <p class="small muted">
          {{ t('Ajoutés dans le dossier « Uncategorized », avec ta note et tes notes. Rien n’est retiré de Discogs.') }}
        </p>
        <div v-if="running" class="stack">
          <progress :value="done" :max="runTotal || 1"></progress>
          <div class="row">
            <span class="grow small">{{ t('{done} / {all} disques', { done, all: runTotal }) }}</span>
            <button class="btn btn-small btn-stop" @click="stop = true">{{ t('Arrêter') }}</button>
          </div>
        </div>
        <div v-else class="row">
          <button class="btn btn-primary grow" @click="runSend">
            <Icon name="upload" /> {{ plural(sendList.length, 'Envoyer {n} disque', 'Envoyer {n} disques') }}
          </button>
          <button class="btn" @click="again">{{ t('Annuler') }}</button>
        </div>
      </template>
      <template v-else>
        <p class="notice notice-ok small">{{ t('✓ Tout est déjà sur Discogs.') }}</p>
        <button class="btn" @click="again">{{ t('Fermer') }}</button>
      </template>
      <p v-if="sendState.plan.toCheck" class="small">
        {{
          plural(
            sendState.plan.toCheck,
            '{n} fiche à vérifier pas envoyée : confirme-la d’abord (Collection → À vérifier).',
            '{n} fiches à vérifier pas envoyées : confirme-les d’abord (Collection → À vérifier).',
          )
        }}
      </p>
      <details v-if="sendState.plan.noEdition.length">
        <summary class="small">
          {{
            plural(
              sendState.plan.noEdition.length,
              '{n} disque introuvable automatiquement : à ajouter sur discogs.com',
              '{n} disques introuvables automatiquement : à ajouter sur discogs.com',
            )
          }}
        </summary>
        <ul class="small send-list">
          <li v-for="c in sendState.plan.noEdition" :key="c.id">
            <a :href="discogsSearchUrl(c)" target="_blank" rel="noopener">{{ c.artist }} — {{ c.title }}</a>
          </li>
        </ul>
      </details>
    </section>

    <!-- Collection Discogs -->
    <section v-else-if="dgItems" class="card stack">
      <h2><Icon name="disc" /> {{ t('Ta collection Discogs') }}</h2>
      <p class="small">
        {{
          dgSource === 'compte'
            ? plural(dgItems.length, '{n} disque sur ton compte Discogs', '{n} disques sur ton compte Discogs')
            : plural(dgItems.length, '{n} disque dans le fichier', '{n} disques dans le fichier')
        }}
        <template v-if="dgPlan.owned"> · {{ plural(dgPlan.owned, '{n} déjà dans ta collection', '{n} déjà dans ta collection') }}</template>
      </p>
      <template v-if="dgPlan.add.length">
        <label class="row small">
          <input v-model="enrich" type="checkbox" :disabled="running" />
          {{
            withToken
              ? t('Compléter avec Discogs (genres, code-barres, pochette) : environ {n} min', { n: dgMinutes })
              : t('Compléter par le titre (pochette, genres) : environ {n} min', { n: dgMinutes })
          }}
        </label>
        <div v-if="running" class="stack">
          <progress :value="done" :max="runTotal || 1"></progress>
          <div class="row">
            <span class="grow small">{{ t('{done} / {all} lignes', { done, all: runTotal }) }}</span>
            <button class="btn btn-small btn-stop" @click="stop = true">{{ t('Arrêter') }}</button>
          </div>
        </div>
        <div v-else class="row">
          <button class="btn btn-primary grow" @click="runDiscogs">
            {{ plural(dgPlan.add.length, 'Ajouter {n} disque', 'Ajouter {n} disques') }}
          </button>
          <button class="btn" @click="again">{{ t('Annuler') }}</button>
        </div>
      </template>
      <template v-else>
        <p class="notice notice-ok small">{{ t('✓ Tout est déjà dans ta collection.') }}</p>
        <button class="btn" @click="again">{{ t('Importer une autre liste') }}</button>
      </template>
    </section>

    <!-- Résultat -->
    <section v-else-if="report" class="card stack">
      <p class="notice notice-ok" role="status">
        {{ plural(report.added, '{n} fiche ajoutée.', '{n} fiches ajoutées.') }}
        <template v-if="enrich"> {{ plural(report.completed, '{n} complétée en ligne.', '{n} complétées en ligne.') }}</template>
        <template v-if="report.wishes"> {{ plural(report.wishes, '{n} envie ajoutée.', '{n} envies ajoutées.') }}</template>
      </p>
      <p v-if="report.toCheck" class="small">
        {{ plural(report.toCheck, '{n} fiche à vérifier (Collection → À vérifier).', '{n} fiches à vérifier (Collection → À vérifier).') }}
      </p>
      <div class="row">
        <RouterLink to="/collection" class="btn btn-primary grow">{{ t('Voir ma collection') }}</RouterLink>
        <button class="btn" @click="again">{{ t('Importer une autre liste') }}</button>
      </div>
    </section>

    <template v-else>
      <!-- 1. Univers et fichier -->
      <section class="card stack">
        <h2>{{ t('1. La liste') }}</h2>
        <div class="chips one-line" role="radiogroup" :aria-label="t('Univers')">
          <button
            v-for="m in MEDIA"
            :key="m.id"
            type="button"
            class="chip"
            role="radio"
            :aria-checked="media === m.id"
            :class="{ active: media === m.id }"
            @click="setMedia(m.id)"
          >
            <Icon :name="m.icon" /> {{ m.label }}
          </button>
        </div>
        <label class="btn">
          <Icon name="file-up" /> {{ t('Choisir un fichier (Excel ou CSV)') }}
          <input
            type="file"
            accept=".xlsx,.xls,.csv,.tsv,.txt,.zip,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            class="sr-only"
            @change="onFile"
          />
        </label>
        <label v-if="zipChoice && zipChoice.files.length > 1" class="field">
          {{ t('Fichier de l’archive') }}
          <select :value="zipChoice.picked ?? ''" @change="pickZipFile(($event.target as HTMLSelectElement).value)">
            <option value="" disabled>{{ t('— choisir —') }}</option>
            <option v-for="f in zipChoice.files" :key="f.name" :value="f.name">{{ f.label }}</option>
          </select>
        </label>
        <p class="small muted">
          {{
            t(
              'Les photos rangées dans un classeur Excel servent de pochette si rien n’est trouvé en ligne. Ou copie les cellules et colle-les ici :',
            )
          }}
        </p>
        <textarea v-model="pasted" class="paste" rows="4" :placeholder="pasteExample" :aria-label="t('Cellules collées')"></textarea>
        <button class="btn" :disabled="!pasted.trim()" @click="load(pasted)">{{ t('Lire le texte collé') }}</button>
        <p v-if="error" class="notice notice-danger small">{{ error }}</p>
      </section>

      <!-- Synchroniser avec le compte Discogs (musique) : replié, sous l'import de liste (revue du 17/12/2026). -->
      <details class="card group">
        <summary><Icon name="disc" /> {{ t('Synchroniser avec Discogs') }}</summary>
        <div class="stack group-body">
          <button class="btn btn-primary" :disabled="!!syncing" @click="onSyncRead">
            <Icon name="download" />
            {{ syncing === 'lire' ? syncLabel : t('Récupérer depuis Discogs') }}
          </button>
          <button class="btn" :disabled="!!syncing" @click="onSyncSend">
            <Icon name="upload" />
            {{ syncing === 'envoyer' ? syncLabel : t('Envoyer vers Discogs') }}
          </button>
          <template v-if="!withToken">
            <KeyPrompt
              v-if="tokenAsked"
              service="discogs"
              :why="t('Ton jeton Discogs (gratuit) permet de récupérer ta collection Discogs et d’y envoyer tes disques.')"
            />
            <p class="small muted">
              {{ t('Sans jeton : exporte ta collection sur discogs.com (Collection → Exporter), puis choisis le fichier ci-dessous.') }}
            </p>
          </template>
          <p v-if="syncError" class="notice notice-danger small" role="alert">{{ syncError }}</p>
        </div>
      </details>

      <!-- 2. Les colonnes -->
      <section v-if="table" class="card stack">
        <h2>{{ t('2. Quelle colonne est quoi ?') }}</h2>
        <div class="map">
          <label v-for="f in fields" :key="f.field" class="field">
            {{ t(f.label) }}
            <select :value="mapping[f.field] ?? ''" @change="setField(f.field, ($event.target as HTMLSelectElement).value)">
              <option value="">{{ t('— aucune —') }}</option>
              <option v-for="(h, i) in table.headers" :key="i" :value="i">{{ h || t('colonne {n}', { n: i + 1 }) }}</option>
            </select>
          </label>
        </div>

        <h3>{{ t('Aperçu') }}</h3>
        <ul class="small preview">
          <li v-for="r in preview" :key="r.line">
            <strong>{{ r.draft.title }}</strong> · {{ describe(r.draft) }}<template v-if="r.quantity > 1"> · ×{{ r.quantity }}</template>
            <span v-if="isOwned(r.draft)" class="badge badge-info">{{ t('déjà dans ta collection') }}</span>
          </li>
        </ul>
        <p class="small">
          {{ plural(parsed.length, '{n} ligne lue', '{n} lignes lues') }}
          <template v-if="ownedCount"> · {{ plural(ownedCount, '{n} déjà dans ta collection', '{n} déjà dans ta collection') }}</template>
          <template v-if="withPhoto">
            · {{ plural(withPhoto, '{n} avec photo (pochette de secours)', '{n} avec photo (pochette de secours)') }}</template
          >
          <template v-if="noPlatform">
            · {{ plural(noPlatform, '{n} sans console reconnue (à vérifier)', '{n} sans console reconnue (à vérifier)') }}</template
          >
        </p>
      </section>

      <!-- 3. Import -->
      <section v-if="table && parsed.length" class="card stack">
        <h2>{{ t('3. Import') }}</h2>
        <div v-if="shelves.length" class="routes">
          <label v-for="s in shelves" :key="s.shelf" class="row small">
            <span class="grow">{{ shelfLabel(s.shelf) }} · {{ s.n }}</span>
            <select :value="routeOf(s.shelf)" @change="setRoute(s.shelf, ($event.target as HTMLSelectElement).value)">
              <option value="collection">{{ t('Collection') }}</option>
              <option value="envies">{{ t('Envies') }}</option>
              <option value="ignorer">{{ t('Ignorer') }}</option>
            </select>
          </label>
        </div>
        <label v-if="ownedCount" class="row small"
          ><input v-model="skipOwned" type="checkbox" /> {{ t('Ne pas ajouter ceux que j’ai déjà') }}</label
        >
        <label class="row small">
          <input v-model="enrich" type="checkbox" />
          {{ t('Compléter images, année, genre : 1 à 2 secondes par ligne') }}
        </label>
        <div v-if="running" class="stack">
          <progress :value="done" :max="runTotal || 1"></progress>
          <div class="row">
            <span class="grow small">{{ t('{done} / {all} lignes', { done, all: runTotal }) }}</span>
            <button class="btn btn-small btn-stop" @click="stop = true">{{ t('Arrêter') }}</button>
          </div>
        </div>
        <button v-else class="btn btn-primary btn-big" :disabled="!total && !toWish.length" @click="run">
          <template v-if="total || !toWish.length">{{ plural(total, 'Ajouter {n} fiche', 'Ajouter {n} fiches') }}</template>
          <template v-if="total && toWish.length"> · </template>
          <template v-if="toWish.length">{{ plural(toWish.length, '{n} envie', '{n} envies') }}</template>
        </button>
      </section>
    </template>
  </main>
</template>

<style scoped>
.send-list {
  margin: 6px 0 0;
  padding-left: 18px;
  display: grid;
  gap: 4px;
}
.chips {
  gap: 6px;
}
.map {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
  gap: 8px;
}
h2,
h3 {
  margin: 0;
}
h3 {
  font-size: 0.95rem;
}
.preview {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
textarea {
  font-family: inherit;
}
/* Zone de collage : toujours sur toute la largeur (un téléphone Android l'affichait large d'un caractère). */
.routes {
  display: grid;
  gap: 0.35rem;
}
.routes select {
  max-width: 9rem;
}
.paste {
  display: block;
  align-self: stretch;
  width: 100%;
  min-width: 12rem;
  max-width: 100%;
  resize: vertical;
}
</style>
