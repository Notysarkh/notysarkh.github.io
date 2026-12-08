<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { CONDITION_SHORT, REGION_SHORT } from '../lib/gameInfo'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { addCd } from '../services/collection'
import { importCsvText, isOwnExport, type CsvReport } from '../services/csvExport'
import { collectionFields, collectionPage, getRelease, hasDiscogsToken, identity } from '../services/discogs'
import { draftFromDiscogsItem, itemFromApi, itemsToAdd, mergeRelease, readDiscogsExport, type DiscogsItem } from '../services/discogsImport'
import {
  LIST_FIELDS,
  guessMapping,
  mergeFound,
  readTable,
  rowsToDrafts,
  sameKey,
  type ListField,
  type Mapping,
} from '../services/listImport'
import { resolveSeenItem } from '../services/photoItems'
import { money } from '../services/prices'
import { currentMedia } from '../services/settings'
import { plural, t } from '../i18n'

// Importer une liste tenue dans Excel (ou un autre tableur), ou exportée de PriceCharting / d'une autre appli.
// 1. le fichier (CSV) ou les cellules copiées-collées ; 2. quelle colonne est quoi (deviné, modifiable) ;
// 3. import, avec recherche en ligne de chaque titre pour l'image, l'année et les genres (facultatif).
// Un fichier exporté par Mediamwa (Réglages → Tableur) est reconnu : il est réimporté tel quel, tous univers,
// et met à jour les fiches qui ont le même « id ».
// L'export de collection Discogs est reconnu aussi : musique, sans réglage des colonnes, sans doublons.

const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const media = ref<MediaKind>(currentMedia())
const pasted = ref('')
const table = ref<{ headers: string[]; rows: string[][] } | null>(null)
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
  table.value = tbl
  mapping.value = guessMapping(tbl.headers, media.value)
}
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) load(await file.text())
}
function setMedia(m: MediaKind) {
  media.value = m
  if (table.value) mapping.value = guessMapping(table.value.headers, m)
}
const fields = computed(() => LIST_FIELDS.filter((f) => !f.games || media.value === 'jeu'))
function setField(f: ListField, v: string) {
  const next = { ...mapping.value }
  if (v === '') delete next[f]
  else next[f] = Number(v)
  mapping.value = next
}

// --- Aperçu ---
const skipOwned = ref(true)
const enrich = ref(typeof navigator === 'undefined' || navigator.onLine)
const parsed = computed(() => (table.value ? rowsToDrafts(table.value.rows, mapping.value, media.value) : []))
const ownedKeys = computed(() => new Set(all.value.filter((c) => mediaOf(c) === media.value).map(sameKey)))
const isOwned = (d: Parameters<typeof sameKey>[0]) => ownedKeys.value.has(sameKey(d))
const toImport = computed(() => parsed.value.filter((r) => !skipOwned.value || !isOwned(r.draft)))
const total = computed(() => toImport.value.reduce((n, r) => n + r.quantity, 0))
const ownedCount = computed(() => parsed.value.filter((r) => isOwned(r.draft)).length)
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
const report = ref<{ added: number; completed: number; toCheck: number } | null>(null)
async function run() {
  running.value = true
  stop.value = false
  done.value = 0
  const rows = [...toImport.value]
  runTotal.value = rows.length
  const r = { added: 0, completed: 0, toCheck: 0 }
  try {
    for (const row of rows) {
      if (stop.value) break
      let draft = row.draft
      if (enrich.value && navigator.onLine) {
        const found = await resolveSeenItem(
          {
            title: draft.title,
            platform: draft.platform,
            creator: /inconnu/i.test(draft.artist) ? undefined : draft.artist,
            confidence: 'haute',
          },
          media.value,
        )
        if (found.chosen) {
          draft = mergeFound(draft, found.chosen.draft)
          r.completed++
        }
      }
      for (let k = 0; k < row.quantity; k++) await addCd(draft)
      r.added += row.quantity
      if (draft.status === 'a_verifier') r.toCheck += row.quantity
      done.value++
    }
  } finally {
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
const withToken = hasDiscogsToken()
/** D'où viennent les disques : l'export (fichier) ou la synchronisation (compte Discogs). */
const dgSource = ref<'fichier' | 'compte'>('fichier')
const syncing = ref(false)
const syncError = ref('')
const syncPage = ref<{ page: number; pages: number } | null>(null)

/** Synchroniser : lit toute la collection sur Discogs (100 disques par demande), puis propose d'ajouter ce qui manque. */
async function syncDiscogs() {
  syncError.value = ''
  syncing.value = true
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
    dgSource.value = 'compte'
    table.value = null
    ownText.value = ''
    dgItems.value = items
  } catch {
    syncError.value = navigator.onLine
      ? t('Discogs ne répond pas, ou ton jeton est refusé : vérifie-le dans les Réglages.')
      : t('Hors connexion : la synchronisation reprendra avec le réseau.')
  } finally {
    syncing.value = false
    syncPage.value = null
  }
}
/** Environ 1 s par disque avec le jeton (limite Discogs), 1,5 s par la recherche du titre. */
const dgMinutes = computed(() => Math.max(1, Math.round((dgPlan.value.add.length * (withToken ? 1.1 : 1.5)) / 60)))
async function runDiscogs() {
  running.value = true
  stop.value = false
  done.value = 0
  const items = [...dgPlan.value.add]
  runTotal.value = items.length
  const r = { added: 0, completed: 0, toCheck: 0 }
  try {
    for (const item of items) {
      if (stop.value) break
      let draft = draftFromDiscogsItem(item)
      if (enrich.value && navigator.onLine) {
        try {
          if (withToken) draft = mergeRelease(draft, await getRelease(item.releaseId))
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
    running.value = false
    report.value = r
    dgItems.value = null
  }
}

function again() {
  report.value = null
  dgItems.value = null
  ownReport.value = null
  ownText.value = ''
  table.value = null
  pasted.value = ''
}
</script>

<template>
  <main class="page stack">
    <h1><Icon name="file-up" /> {{ t('Importer un tableur') }}</h1>
    <p class="small muted">
      {{
        t(
          'Une liste Excel, ta collection Discogs (Exporter), PriceCharting ou une autre appli : chaque ligne devient une fiche. Un export Mediamwa met aussi à jour tes fiches.',
        )
      }}
    </p>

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
      <p class="small">{{ t('Tous les univers. Les fiches déjà présentes sont mises à jour, les autres ajoutées.') }}</p>
      <p v-if="error" class="notice notice-danger small">{{ error }}</p>
      <div class="row">
        <button class="btn btn-primary grow" :disabled="running" @click="runOwn">
          <Icon name="file-up" /> {{ running ? t('Import…') : t('Importer') }}
        </button>
        <button class="btn" :disabled="running" @click="again">{{ t('Annuler') }}</button>
      </div>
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
        <p v-if="!withToken" class="small muted">
          {{ t('Avec ton jeton Discogs (Réglages), les fiches sont plus complètes : code-barres et pochette de ton édition.') }}
        </p>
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
      <!-- Synchroniser avec le compte Discogs (musique) -->
      <section class="card stack">
        <h2><Icon name="disc" /> {{ t('Synchroniser avec Discogs') }}</h2>
        <p class="small muted">
          {{ t('Ajoute les disques de ta collection Discogs qui ne sont pas encore ici. À refaire quand tu veux.') }}
        </p>
        <template v-if="withToken">
          <button class="btn btn-primary" :disabled="syncing" @click="syncDiscogs">
            <Icon name="download" />
            {{
              syncing
                ? syncPage
                  ? t('Lecture de ta collection… {page} / {pages}', syncPage)
                  : t('Connexion à Discogs…')
                : t('Synchroniser ma collection Discogs')
            }}
          </button>
        </template>
        <template v-else>
          <p class="small">{{ t('Il faut ton jeton Discogs (gratuit), à ajouter dans les Réglages.') }}</p>
          <RouterLink :to="{ path: '/reglages', query: { ouvrir: 'cles' } }" class="btn"
            ><Icon name="key" /> {{ t('Ajouter mon jeton Discogs') }}</RouterLink
          >
          <p class="small muted">
            {{ t('Sans jeton : exporte ta collection sur discogs.com (Collection → Exporter), puis choisis le fichier ci-dessous.') }}
          </p>
        </template>
        <p v-if="syncError" class="notice notice-danger small" role="alert">{{ syncError }}</p>
      </section>

      <!-- 1. Univers et fichier -->
      <section class="card stack">
        <h2>{{ t('1. La liste') }}</h2>
        <div class="row chips" role="radiogroup" :aria-label="t('Univers')">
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
          <Icon name="file-up" /> {{ t('Choisir un fichier CSV') }}
          <input type="file" accept=".csv,.tsv,.txt,text/csv,text/plain" class="sr-only" @change="onFile" />
        </label>
        <p class="small muted">
          {{ t('Excel : « Enregistrer sous → CSV », ou copie les cellules et colle-les ici :') }}
        </p>
        <textarea v-model="pasted" rows="4" :placeholder="t('Titre	Console	État	Prix payé…')" :aria-label="t('Cellules collées')"></textarea>
        <button class="btn" :disabled="!pasted.trim()" @click="load(pasted)">{{ t('Lire le texte collé') }}</button>
        <p v-if="error" class="notice notice-danger small">{{ error }}</p>
      </section>

      <!-- 2. Les colonnes -->
      <section v-if="table" class="card stack">
        <h2>{{ t('2. Quelle colonne est quoi ?') }}</h2>
        <p class="small muted">{{ t('Deviné d’après le nom des colonnes : corrige si besoin.') }}</p>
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
          <template v-if="noPlatform">
            · {{ plural(noPlatform, '{n} sans console reconnue (à vérifier)', '{n} sans console reconnue (à vérifier)') }}</template
          >
        </p>
      </section>

      <!-- 3. Import -->
      <section v-if="table && parsed.length" class="card stack">
        <h2>{{ t('3. Import') }}</h2>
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
        <button v-else class="btn btn-primary btn-big" :disabled="!total" @click="run">
          {{ plural(total, 'Ajouter {n} fiche', 'Ajouter {n} fiches') }}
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
</style>
