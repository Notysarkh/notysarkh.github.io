<script setup lang="ts">
import Icon from '../components/Icon.vue'
import DiscogsReceive from '../components/importlist/DiscogsReceive.vue'
import DiscogsSend from '../components/importlist/DiscogsSend.vue'
import DigitalPick from '../components/importlist/DigitalPick.vue'
import SteamSync from '../components/importlist/SteamSync.vue'
import DiscogsSync from '../components/importlist/DiscogsSync.vue'
import PdfClaude from '../components/importlist/PdfClaude.vue'
import RunProgress from '../components/importlist/RunProgress.vue'
import type { DiscogsAccount } from '../services/discogsAccount'
import { readListFile, readPasted, readZipFile, type ListFile, type ListTable } from '../services/listFile'
import { googleSheetCsvUrl } from '../services/googleSheet'
import { computed, ref, shallowRef } from 'vue'
import { useAllItems } from '../services/allItems'
import { CONDITION_SHORT, REGION_SHORT } from '../lib/gameInfo'
import type { CdDraft } from '../db/types'
import { mediaOf, type MediaKind } from '../lib/media'
import { useUniverseOrder } from '../services/universeOrder'
import { digitalStores, hasDigital } from '../lib/digital'
import { platformLabel } from '../lib/platforms'
import { addCd } from '../services/collection'
import { addStoreMany } from '../services/digital'
import { importCsvText, type CsvReport } from '../services/csvExport'
import { type DiscogsItem } from '../services/discogsImport'
import { type ZipArchive } from '../lib/zip'
import { activeWishes, addWish, matchWish, wishFromDraft } from '../services/wishlist'
import { lookupListRow, withListPhoto } from '../services/listLookup'
import {
  LIST_FIELDS,
  digitalRows,
  fieldIn,
  guessMapping,
  knownExport,
  shelfLabel,
  wishShelf,
  looksLikeBoardGameExport,
  looksLikeMusicList,
  mergeFound,
  rowsToDrafts,
  ownedIn,
  type ListField,
  type Mapping,
} from '../services/listImport'
import { money } from '../services/prices'
import { currentMedia } from '../services/settings'
import { plural, t } from '../i18n'
import { beginImport, importRun } from '../services/importRun'

/** Les univers, du plus rempli au moins rempli. */
const universeOrder = useUniverseOrder()

// Importer une liste tenue dans Excel (ou un autre tableur), ou exportée de PriceCharting / d'une autre appli.
// 1. le fichier (.xlsx, .xls, .ods, CSV), les cellules copiées-collées ou le lien d'une feuille Google ;
// 2. quelle colonne est quoi (deviné, modifiable) ;
// 3. import, avec recherche en ligne de chaque titre pour l'image, l'année et les genres (facultatif).
// Un fichier exporté par Mediamwa (Réglages → Tableur) est reconnu : il est réimporté tel quel, tous univers,
// et met à jour les fiches qui ont le même « id ».
// L'export de collection Discogs est reconnu aussi : musique, sans réglage des colonnes, sans doublons.
// Kindle, Calibre, Playnite, GOG Galaxy et Steam (bibliothèques numériques) : « En numérique » est choisi tout seul.
// Goodreads, Babelio (livres) et Letterboxd (films, archive ZIP comprise) sont reconnus à leurs colonnes :
// l'univers est choisi tout seul, et chaque étagère (« to-read », « Pense-bête », watchlist…) peut aller dans
// la collection, dans les envies, ou nulle part.

const all = useAllItems()
const media = ref<MediaKind>(currentMedia())
const pasted = ref('')
/** Le tableau lu ; `images` : photos du classeur Excel, ligne par ligne. */
const table = ref<ListTable | null>(null)
const mapping = ref<Mapping>({})
const error = ref('')
/** Texte d'un export Mediamwa en attente d'import. */
const ownText = ref('')
const ownReport = ref<CsvReport | null>(null)
/** Collection Discogs en attente d'import : lue dans un export (fichier) ou sur le compte. */
const dgItems = ref<DiscogsItem[] | null>(null)
const fromAccount = ref(false)
/** Compte Discogs lu, pour y envoyer ce qui manque. */
const sendAccount = ref<DiscogsAccount | null>(null)

/** PDF choisi, gardé pour le faire lire par Claude : scan, ou tableau mal lu. */
const pdf = shallowRef<{ buffer: ArrayBuffer; pages: number; scan: boolean; id: number } | null>(null)
/** Un autre PDF : la lecture en cours de l'ancien est abandonnée. */
let pdfCount = 0

/** La liste est une bibliothèque numérique : fiches sans objet, ou « + Kindle » sur les fiches que j'ai déjà. */
const digital = ref(false)
const store = ref('')
const skipped = ref(new Set<number>())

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
  digital.value = !!app?.store
  store.value = app?.store ?? ''
  skipped.value = new Set()
}
/** Jeux lus sur Steam : les colonnes sont connues, on passe tout de suite au choix. */
const fromSteam = computed(() => !!table.value && knownExport(table.value.headers)?.app === 'steam')
function useSteam(tbl: ListTable) {
  show({ kind: 'tableau', table: tbl })
}
/** Tableau lu par Claude : il remplace celui de l'appareil. */
function useClaudeTable(read: ListTable) {
  pdf.value = null
  useTable(read)
}
/** Les photos d'un classeur sont dans une colonne qu'on connaît, même si elle porte un autre nom. */
function withPhotoColumn(map: Mapping): Mapping {
  const col = table.value?.imageColumn
  return col !== undefined && map.photo === undefined && !Object.values(map).includes(col) ? { ...map, photo: col } : map
}
/** Montre ce qui a été lu : export Discogs, export Mediamwa, tableau, archive à ouvrir ou erreur. */
function show(list: ListFile) {
  error.value = list.kind === 'erreur' ? list.message : ''
  ownText.value = list.kind === 'mediamwa' ? list.text : ''
  dgItems.value = list.kind === 'discogs' ? list.items : null
  fromAccount.value = false
  zipChoice.value = list.kind === 'archive' ? { zip: list.zip, files: list.files } : null
  table.value = null
  pdf.value = null
  if (list.kind === 'tableau') useTable(list.table)
}
/** Lecture en cours : le premier PDF demande de télécharger son lecteur. */
const readingFile = ref(false)
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  readingFile.value = true
  let buffer: ArrayBuffer
  let list: ListFile
  try {
    buffer = await file.arrayBuffer()
    list = await readListFile(buffer, media.value)
  } catch {
    // Fichier resté dans le nuage, déplacé ou supprimé entre-temps.
    show({ kind: 'erreur', message: t('Ce fichier ne s’ouvre pas : enregistre-le sur l’appareil, puis réessaie.') })
    return
  } finally {
    readingFile.value = false
  }
  show(list)
  if (list.kind === 'scan') pdf.value = { buffer, pages: list.pages, scan: true, id: ++pdfCount }
  if (list.kind === 'tableau' && list.table.pdfPages) pdf.value = { buffer, pages: list.table.pdfPages, scan: false, id: ++pdfCount }
  if (list.kind === 'archive' && list.files.length === 1) await pickZipFile(list.files[0].name)
}
const reading = ref(false)
const isSheetLink = computed(() => googleSheetCsvUrl(pasted.value) !== undefined)
async function readPaste() {
  const text = pasted.value
  reading.value = true
  try {
    const list = await readPasted(text)
    // Le texte a changé pendant le téléchargement : ce résultat n'est plus attendu.
    if (pasted.value === text) show(list)
  } finally {
    reading.value = false
  }
}
/** Archive ZIP en attente : quel fichier lire ? */
const zipChoice = ref<{ zip: ZipArchive; files: { name: string; label: string }[]; picked?: string } | null>(null)
async function pickZipFile(name: string) {
  const choice = zipChoice.value
  if (!choice) return
  const list = await readZipFile(choice.zip, name)
  if (!list) return
  show(list)
  zipChoice.value = { ...choice, picked: name }
}
function setMedia(m: MediaKind) {
  media.value = m
  store.value = ''
  skipped.value = new Set()
  if (!hasDigital(m)) digital.value = false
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
const owned = computed(() => ownedIn(all.value.filter((c) => mediaOf(c) === media.value)))
const isOwned = (d: CdDraft) => owned.value(d)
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
const chosenStore = computed({
  get: () => store.value || digitalStores(media.value)[0] || '',
  set: (s: string) => {
    store.value = s
    skipped.value = new Set()
  },
})
const storeInFile = computed(() => mapping.value.store !== undefined && parsed.value.some((r) => r.stores))
const picks = computed(() =>
  digital.value
    ? digitalRows(
        parsed.value.filter((r) => routeOf(r.shelf) === 'collection'),
        chosenStore.value,
        all.value.filter((c) => mediaOf(c) === media.value),
      )
    : { rows: [], known: 0 },
)
const picked = computed(() => picks.value.rows.filter((r) => !skipped.value.has(r.line)))
/** Fiches que j'ai déjà : elles gagnent seulement le service. */
const toComplete = computed(() => picked.value.filter((r) => r.mine))
const toImport = computed(() => (digital.value ? picked.value.filter((r) => !r.mine) : objectRows.value))
const objectRows = computed(() => parsed.value.filter((r) => routeOf(r.shelf) === 'collection' && (!skipOwned.value || !isOwned(r.draft))))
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
/** Import lancé lors d'une visite précédente de cet écran, et pas fini. */
const leftRunning = importRun.value
const running = ref(false)
const stop = ref(false)
const done = ref(0)
/** Nombre de lignes à importer, fixé au départ (la liste « à importer » rétrécit pendant l'import). */
const runTotal = ref(0)
const report = ref<{ added: number; completed: number; toCheck: number; wishes?: number; stored?: number } | null>(null)
async function run() {
  running.value = true
  stop.value = false
  done.value = 0
  // L'univers du départ : il ne doit pas changer en cours de route.
  const kind = media.value
  const rows = [...toImport.value]
  const wishRows = [...toWish.value]
  const mine = toComplete.value.map((x) => ({ id: x.mine!.id, stores: x.draft.digital!.stores }))
  runTotal.value = rows.length + wishRows.length
  const r = { added: 0, completed: 0, toCheck: 0, wishes: 0, stored: 0 }
  const end = beginImport({ done, total: runTotal, stop })
  try {
    if (mine.length) r.stored = await addStores(mine)
    // Envies d'abord : rapides (une recherche pour l'image, sans fiche à compléter).
    for (const row of wishRows) {
      if (stop.value) break
      let draft = row.draft
      if (enrich.value && navigator.onLine) {
        const found = await lookupListRow(row, kind).catch(() => undefined)
        if (found) draft = mergeFound(draft, found)
      }
      // Deux lignes du fichier pour la même œuvre : une seule envie.
      if (!matchWish({ ...draft, media: kind }, activeWishes())) {
        await addWish(wishFromDraft(draft, kind))
        r.wishes++
      }
      done.value++
    }
    for (const row of rows) {
      if (stop.value) break
      let draft = row.draft
      if (enrich.value && navigator.onLine) {
        const found = await lookupListRow(row, kind).catch(() => undefined)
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
/** Un même service pour toute la liste, ou un par ligne : les fiches sont écrites service par service. */
async function addStores(mine: { id: string; stores: string[] }[]): Promise<number> {
  const byStore = new Map<string, string[]>()
  for (const m of mine) for (const s of m.stores) byStore.set(s, [...(byStore.get(s) ?? []), m.id])
  for (const [s, ids] of byStore) await addStoreMany(ids, s)
  return new Set(mine.map((m) => m.id)).size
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
// --- Discogs ---
/** Discogs → Mediamwa : propose d'ajouter ici ce qui manque. */
function receiveDiscogs(account: DiscogsAccount) {
  show({ kind: 'discogs', items: account.items })
  fromAccount.value = true
}
function sendDiscogs(account: DiscogsAccount) {
  sendAccount.value = account
}
function onReceived(r: { added: number; completed: number; toCheck: number }) {
  report.value = r
  dgItems.value = null
}

function again() {
  report.value = null
  dgItems.value = null
  sendAccount.value = null
  ownReport.value = null
  ownText.value = ''
  table.value = null
  pdf.value = null
  zipChoice.value = null
  pasted.value = ''
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="file-up" /> {{ t('Importer une liste') }}</h1>

    <!-- Un import lancé avant de quitter l'écran tourne encore : on le montre, au lieu d'en laisser lancer un deuxième. -->
    <section v-if="importRun && importRun === leftRunning" class="card stack">
      <h2>{{ t('Import en cours') }}</h2>
      <RunProgress
        :label="t('{done} / {all} lignes', { done: importRun.done.value, all: importRun.total.value })"
        :done="importRun.done.value"
        :total="importRun.total.value"
        @stop="importRun.stop.value = true"
      />
    </section>
    <!-- Export Mediamwa réimporté -->
    <section v-else-if="ownReport" class="card stack">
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

    <DiscogsSend v-else-if="sendAccount" :account="sendAccount" :all="all" @close="again" />
    <DiscogsReceive
      v-else-if="dgItems"
      v-model:enrich="enrich"
      :items="dgItems"
      :from-account="fromAccount"
      :all="all"
      @done="onReceived"
      @close="again"
    />

    <!-- Résultat -->
    <section v-else-if="report" class="card stack">
      <p class="notice notice-ok" role="status">
        {{ plural(report.added, '{n} fiche ajoutée.', '{n} fiches ajoutées.') }}
        <template v-if="enrich"> {{ plural(report.completed, '{n} complétée en ligne.', '{n} complétées en ligne.') }}</template>
        <template v-if="report.stored"> {{ plural(report.stored, '{n} fiche complétée.', '{n} fiches complétées.') }}</template>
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
            v-for="m in universeOrder"
            :key="m.id"
            type="button"
            class="chip"
            role="radio"
            :aria-checked="media === m.id"
            :class="{ active: media === m.id }"
            :disabled="running"
            @click="setMedia(m.id)"
          >
            <Icon :name="m.icon" /> {{ m.label }}
          </button>
        </div>
        <label class="btn" :aria-busy="readingFile">
          <Icon name="file-up" /> {{ readingFile ? t('Lecture…') : t('Choisir un fichier (tableur ou PDF)') }}
          <input
            type="file"
            accept=".xlsx,.xls,.ods,.csv,.tsv,.txt,.zip,.pdf,application/pdf,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.oasis.opendocument.spreadsheet"
            class="sr-only"
            :disabled="readingFile || running"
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
        <p class="small muted">{{ t('Ou colle ici les cellules, ou le lien d’une feuille Google :') }}</p>
        <textarea v-model="pasted" class="paste" rows="4" :placeholder="pasteExample" :aria-label="t('Cellules collées')"></textarea>
        <button class="btn" :disabled="!pasted.trim() || reading || running" @click="readPaste">
          {{ reading ? t('Lecture…') : isSheetLink ? t('Lire la feuille Google') : t('Lire le texte collé') }}
        </button>
        <p v-if="error" class="notice notice-danger small">{{ error }}</p>
      </section>

      <section v-if="pdf?.scan && !table" class="card stack">
        <p class="notice notice-warn small">{{ t('Ce PDF ne contient que des images (scan ou photo).') }}</p>
        <PdfClaude :key="pdf.id" :buffer="pdf.buffer" :pages="pdf.pages" :media="media" scan @read="useClaudeTable" />
      </section>

      <!-- Replié, sous l'import de liste (revue du 17/12/2026). -->
      <DiscogsSync v-if="!running" @receive="receiveDiscogs" @send="sendDiscogs" />

      <SteamSync v-if="!running && media === 'jeu'" @read="useSteam" />

      <!-- 2. Les colonnes -->
      <section v-if="table && !fromSteam" class="card stack">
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
        <p v-if="table.unreadPages" class="notice notice-warn small">
          {{ plural(table.unreadPages, '{n} page pas lue.', '{n} pages pas lues.') }} {{ table.unreadWhy }}
        </p>
        <PdfClaude
          v-if="pdf && !pdf.scan"
          :key="pdf.id"
          :buffer="pdf.buffer"
          :pages="pdf.pages"
          :media="media"
          :scan="false"
          @read="useClaudeTable"
        />
      </section>

      <!-- 3. Import -->
      <section v-if="table && parsed.length" class="card stack">
        <h2>{{ fromSteam ? t('Mes jeux Steam') : t('3. Import') }}</h2>
        <div v-if="hasDigital(media) && !fromSteam" class="segmented" role="radiogroup" :aria-label="t('Objets ou numérique')">
          <button
            type="button"
            role="radio"
            :aria-checked="!digital"
            :class="{ on: !digital }"
            :disabled="running"
            @click="digital = false"
          >
            {{ t('Objets') }}
          </button>
          <button type="button" role="radio" :aria-checked="digital" :class="{ on: digital }" :disabled="running" @click="digital = true">
            {{ t('En numérique') }}
          </button>
        </div>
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
        <DigitalPick
          v-if="digital"
          v-model:store="chosenStore"
          v-model:skipped="skipped"
          :rows="picks.rows"
          :known="picks.known"
          :media="media"
          :store-in-file="storeInFile"
          :fixed-store="fromSteam"
          :disabled="running"
        />
        <label v-if="ownedCount && !digital" class="row small"
          ><input v-model="skipOwned" type="checkbox" /> {{ t('Ne pas ajouter ceux que j’ai déjà') }}</label
        >
        <label class="row small">
          <input v-model="enrich" type="checkbox" />
          {{ t('Compléter images, année, genre : 1 à 2 secondes par ligne') }}
        </label>
        <RunProgress
          v-if="running"
          :label="t('{done} / {all} lignes', { done, all: runTotal })"
          :done="done"
          :total="runTotal"
          @stop="stop = true"
        />
        <button v-else class="btn btn-primary btn-big" :disabled="!total && !toWish.length && !toComplete.length" @click="run">
          <template v-if="total || !(toWish.length || toComplete.length)">{{
            plural(total, 'Ajouter {n} fiche', 'Ajouter {n} fiches')
          }}</template>
          <template v-if="total && toComplete.length"> · </template>
          <template v-if="toComplete.length">{{ plural(toComplete.length, 'Compléter {n} fiche', 'Compléter {n} fiches') }}</template>
          <template v-if="(total || toComplete.length) && toWish.length"> · </template>
          <template v-if="toWish.length">{{ plural(toWish.length, '{n} envie', '{n} envies') }}</template>
        </button>
      </section>
    </template>
  </main>
</template>

<style scoped>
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
