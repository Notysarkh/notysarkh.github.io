<script setup lang="ts">
import { computed, onMounted, ref, shallowRef, watch } from 'vue'
import Icon from '../components/Icon.vue'
import RunProgress from '../components/importlist/RunProgress.vue'
import CompareRow from '../components/jellyfin/CompareRow.vue'
import HomePoster from '../components/jellyfin/HomePoster.vue'
import SeenList from '../components/jellyfin/SeenList.vue'
import JellyfinLink from '../components/JellyfinLink.vue'
import { useDrawn } from '../composables/useDrawn'
import type { Cd } from '../db/types'
import { fmtTime, plural, t } from '../i18n'
import { hasStore, isDigitalOnly } from '../lib/digital'
import { cleanName, type JellyfinItem } from '../lib/jellyfin'
import { compareBooks, homeBook } from '../lib/jellyfinBooks'
import { COMPARED, compareWithJellyfin, JELLYFIN, type Comparison, type Part } from '../lib/jellyfinCompare'
import { MEDIA, mediaOf, type MediaKind } from '../lib/media'
import { seasonsLabel } from '../lib/seasons'
import { useAllItems } from '../services/allItems'
import { addCd } from '../services/collection'
import { addStoreMany, removeStoreMany } from '../services/digital'
import { beginImport, importRun } from '../services/importRun'
import { jellyfinAvailable, readLibrary, type HomeLibrary } from '../services/jellyfin'
import { draftFromJellyfin } from '../services/jellyfinAdd'
import { react, useMood } from '../services/mood'
import { kept } from '../services/screenState'
import { settings } from '../services/settings'
import { offerUndo } from '../services/undo'
import { useUniverseFilter, type UniverseChoice } from '../services/universeFilter'

// « Jellyfin » (option B du 02/01/2027, étape 1) : ma collection et le serveur de la maison, côte à côte.
// Ce que j'ai des deux côtés se marque « Jellyfin » d'un coup ; ce qui n'est que là-bas se coche avant d'être ajouté.

type Tab = 'both' | 'server' | 'mine' | 'seen'

const all = useAllItems()
const tab = kept('tab', ref<Tab>('both'))
const media = kept('media', ref<UniverseChoice>('any'))
const ticked = kept('ticked', ref(new Set<string>()))
/** Réponses aux questions : le film Jellyfin retenu, par fiche. */
const choices = kept('choices', ref<Record<string, string>>({}))
const linked = computed(() => jellyfinAvailable() && !!settings.jellyfin)

// --- La bibliothèque du serveur ---
const library = shallowRef<HomeLibrary>()
const reading = ref(false)
const error = ref('')
async function read(again = false) {
  if (!linked.value || reading.value) return
  error.value = ''
  reading.value = true
  try {
    library.value = await readLibrary(again)
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    reading.value = false
  }
}
onMounted(() => read())

/** « Le quai vide », ou « Halte Neuf, tome 3 » pour un tome sans titre. */
function nameOf(i: JellyfinItem): string {
  if (i.Type !== 'Book') return cleanName(i.Name)
  const { title, series, volume } = homeBook(i)
  return series ? [t('{series}, tome {n}', { series, n: volume! }), title].filter(Boolean).join(' · ') : title
}
/** Un univers absent du serveur n'est pas comparé : sans musique chez Jellyfin, mes disques n'ont rien à faire ici. */
const compared = computed(() => COMPARED.filter((m) => library.value?.items[m]))
const result = computed<Comparison & { mediaOfItem: Map<string, MediaKind> }>(() => {
  const out: Comparison = { both: [], doubt: [], mineOnly: [], links: [], serverOnly: [] }
  const mediaOfItem = new Map<string, MediaKind>()
  for (const m of compared.value) {
    if (media.value !== 'any' && media.value !== m) continue
    const items = library.value!.items[m]!
    for (const i of items) mediaOfItem.set(i.Id, m)
    const mine = all.value.filter((c) => mediaOf(c) === m)
    const part =
      m === 'livre'
        ? compareBooks(mine, items, choices.value)
        : compareWithJellyfin(mine, items, m === 'video' ? library.value!.seasons : [], choices.value)
    out.both.push(...part.both)
    out.doubt.push(...part.doubt)
    out.mineOnly.push(...part.mineOnly)
    out.links.push(...part.links)
    out.serverOnly.push(...part.serverOnly)
  }
  const byTitle = new Intl.Collator('fr', { numeric: true })
  out.both.sort((a, b) => byTitle.compare(a.title, b.title))
  out.doubt.sort((a, b) => byTitle.compare(a.cd.title, b.cd.title))
  out.mineOnly.sort((a, b) => byTitle.compare(a.cd.title, b.cd.title))
  out.serverOnly.sort((a, b) => byTitle.compare(nameOf(a.item), nameOf(b.item)))
  return { ...out, mediaOfItem }
})
/** Les « Vu » du serveur : films et séries seulement. */
const watchable = computed(() => compared.value.includes('video') && (media.value === 'any' || media.value === 'video'))
const seenCount = ref<number>()
watch(watchable, (ok) => {
  if (!ok && library.value && tab.value === 'seen') tab.value = 'both'
})
const tabs = computed<{ id: Tab; label: string; n: number | string }[]>(() => [
  { id: 'both', label: t('Les deux'), n: result.value.both.length + result.value.doubt.length },
  { id: 'server', label: t('Jellyfin seul'), n: result.value.serverOnly.length },
  { id: 'mine', label: t('Collection seule'), n: result.value.mineOnly.length },
  ...(watchable.value ? [{ id: 'seen' as const, label: t('Vus'), n: seenCount.value ?? '…' }] : []),
])
const drawn = useDrawn(() => Math.max(result.value.both.length, result.value.serverOnly.length, result.value.mineOnly.length))

// --- Dans les deux ---
const marked = (cd: Cd) => hasStore(cd.digital, JELLYFIN)
const toMark = computed(() => [
  ...result.value.both.filter((cd) => !marked(cd)).map((cd) => cd.id),
  ...result.value.doubt.filter((d) => choices.value[d.cd.id]).map((d) => d.cd.id),
])
function question(cd: Cd, candidates: JellyfinItem[]): string {
  const [first] = candidates
  if (candidates.length > 1) return t('{n} du même titre sur Jellyfin', { n: candidates.length })
  if (first.Type === 'BoxSet') return t('Une collection de ce nom sur Jellyfin')
  if (first.Type === 'Book') return t('{name} sur Jellyfin', { name: nameOf(first) })
  if (mediaOf(cd) === 'cd') return t('{name} sur Jellyfin', { name: first.AlbumArtist || t('Artiste inconnu') })
  return t('{mine} ici, {theirs} sur Jellyfin', { mine: cd.year ?? '?', theirs: first.ProductionYear ?? '?' })
}
/** Réponse possible : ce qui distingue ce film de ma fiche, l'année d'abord. */
const answer = (i: JellyfinItem, alone: boolean) =>
  i.Type === 'BoxSet'
    ? t('La même')
    : i.Type === 'Book'
      ? alone
        ? t('Le même')
        : nameOf(i)
      : [i.Type === 'Series' ? t('Série') : '', i.ProductionYear ?? i.AlbumArtist ?? cleanName(i.Name)].filter(Boolean).join(' ')
async function mark() {
  const ids = await addStoreMany(toMark.value, JELLYFIN)
  if (!ids.length) return
  react('happy')
  offerUndo(plural(ids.length, '{n} fiche marquée « Jellyfin »', '{n} fiches marquées « Jellyfin »'), async () => {
    await removeStoreMany(ids, JELLYFIN)
  })
}

// --- Seulement sur Jellyfin ---
const picked = computed(() => result.value.serverOnly.filter((x) => ticked.value.has(x.item.Id)))
function toggle(id: string) {
  const next = new Set(ticked.value)
  if (!next.delete(id)) next.add(id)
  ticked.value = next
}
function toggleAll() {
  ticked.value = picked.value.length ? new Set() : new Set(result.value.serverOnly.map((x) => x.item.Id))
}
const details = ({ item, seasons }: Comparison['serverOnly'][number]) =>
  (item.Type === 'MusicAlbum' || item.Type === 'Book'
    ? [item.Type === 'Book' ? homeBook(item).author : item.AlbumArtist, item.ProductionYear]
    : [item.ProductionYear, item.Type === 'Series' && t('Série'), seasons && seasonsLabel(seasons)]
  )
    .filter(Boolean)
    .join(' · ')
const added = ref(0)
async function add() {
  const list = picked.value.map((x) => ({ ...x, media: result.value.mediaOfItem.get(x.item.Id)! }))
  const done = ref(0)
  const stop = ref(false)
  added.value = 0
  const end = beginImport({ done, total: ref(list.length), stop })
  try {
    for (const x of list) {
      if (stop.value) break
      await addCd(await draftFromJellyfin(x.item, x.seasons, x.media))
      done.value++
    }
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    end()
    added.value = done.value
    ticked.value = new Set()
    if (done.value) react('happy')
  }
}

// --- Seulement dans la collection ---
const partText = (p: Part) =>
  p.what === 'films'
    ? plural(p.found, '{n} film sur {total} est sur Jellyfin', '{n} films sur {total} sont sur Jellyfin', { total: p.total })
    : p.what === 'tomes'
      ? plural(p.found, '{n} tome sur {total} est sur Jellyfin', '{n} tomes sur {total} sont sur Jellyfin', { total: p.total })
      : plural(p.found, '{n} saison sur {total} est sur Jellyfin', '{n} saisons sur {total} sont sur Jellyfin', { total: p.total })
/** Une fiche qui n'existe que par Jellyfin garde sa marque : sans elle, ce serait un objet à ranger. */
const removable = (cd: Cd) => marked(cd) && !(isDigitalOnly(cd) && cd.digital!.stores.length === 1)
async function unmark(cd: Cd) {
  await removeStoreMany([cd.id], JELLYFIN)
  offerUndo(t('« {title} » n’est plus marqué « Jellyfin »', { title: cd.title }), async () => {
    await addStoreMany([cd.id], JELLYFIN)
  })
}

useUniverseFilter(() =>
  compared.value.length > 1
    ? {
        value: media.value,
        options: MEDIA.filter((m) => compared.value.includes(m.id)),
        pick: (v) => (media.value = v),
      }
    : undefined,
)
useMood(() => (reading.value || !!importRun.value) && 'search')
</script>

<template>
  <main class="page stack">
    <section v-if="!linked" class="card stack"><JellyfinLink @linked="read()" /></section>
    <template v-else>
      <div class="server small muted">
        <span class="name"><Icon name="home" /> {{ settings.jellyfin!.server }}</span>
        <button type="button" class="reread" :disabled="reading" @click="read(true)">
          {{ reading ? t('Lecture…') : library ? t('Lu à {time}', { time: fmtTime(library.at) }) : t('Lire') }} <Icon name="repeat" />
        </button>
      </div>
      <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>
      <section v-if="importRun" class="card">
        <RunProgress
          :label="t('{done} / {all} fiches', { done: importRun.done.value, all: importRun.total.value })"
          :done="importRun.done.value"
          :total="importRun.total.value"
          @stop="importRun.stop.value = true"
        />
      </section>
      <p v-else-if="added" class="notice notice-ok small" role="status">
        {{ plural(added, '{n} fiche ajoutée.', '{n} fiches ajoutées.') }}
      </p>
      <p v-if="library && !compared.length" class="notice">{{ t('Ni film, ni série, ni album, ni livre sur ce serveur.') }}</p>

      <template v-if="compared.length">
        <div class="segmented sides" role="tablist">
          <button
            v-for="x in tabs"
            :key="x.id"
            type="button"
            role="tab"
            :aria-selected="tab === x.id"
            :class="{ on: tab === x.id }"
            @click="tab = x.id"
          >
            <span>{{ x.label }}</span> <strong>{{ x.n }}</strong>
          </button>
        </div>

        <template v-if="tab === 'both'">
          <section v-if="result.doubt.length" class="card">
            <h2>{{ t('À vérifier') }} · {{ result.doubt.length }}</h2>
            <ul class="rows">
              <CompareRow v-for="d in result.doubt" :key="d.cd.id" :cd="d.cd" :detail="question(d.cd, d.candidates)">
                <template #end>
                  <select v-model="choices[d.cd.id]" :aria-label="d.cd.title">
                    <option :value="undefined">{{ t('Un autre') }}</option>
                    <option v-for="i in d.candidates" :key="i.Id" :value="i.Id">{{ answer(i, d.candidates.length === 1) }}</option>
                  </select>
                </template>
              </CompareRow>
            </ul>
          </section>
          <section v-if="result.both.length" class="card">
            <h2>{{ t('Reconnus') }} · {{ result.both.length }}</h2>
            <ul class="rows">
              <CompareRow v-for="cd in result.both.slice(0, drawn)" :key="cd.id" :cd="cd">
                <span v-if="marked(cd)" class="badge badge-ok"><Icon name="cloud" /> {{ JELLYFIN }}</span>
              </CompareRow>
            </ul>
          </section>
          <button v-if="toMark.length" type="button" class="btn btn-primary btn-big act" @click="mark">
            {{ plural(toMark.length, 'Marquer {n} fiche « Jellyfin »', 'Marquer {n} fiches « Jellyfin »') }}
          </button>
        </template>

        <template v-else-if="tab === 'server'">
          <div v-if="result.serverOnly.length" class="row">
            <span class="small grow">{{
              plural(picked.length, '{n} choisi sur {total}', '{n} choisis sur {total}', { total: result.serverOnly.length })
            }}</span>
            <button type="button" class="btn btn-small" @click="toggleAll">
              {{ picked.length ? t('Tout décocher') : t('Tout cocher') }}
            </button>
          </div>
          <section v-if="result.serverOnly.length" class="card">
            <ul class="rows">
              <li v-for="x in result.serverOnly.slice(0, drawn)" :key="x.item.Id">
                <label class="compare-row">
                  <input type="checkbox" :checked="ticked.has(x.item.Id)" @change="toggle(x.item.Id)" />
                  <HomePoster :id="x.item.Id" :label="nameOf(x.item)" />
                  <span class="text">
                    <strong>{{ nameOf(x.item) }}</strong>
                    <span class="small muted">{{ details(x) }}</span>
                  </span>
                </label>
              </li>
            </ul>
          </section>
          <button v-if="picked.length && !importRun" type="button" class="btn btn-primary btn-big act" @click="add">
            {{ plural(picked.length, 'Ajouter {n} fiche en numérique', 'Ajouter {n} fiches en numérique') }}
          </button>
        </template>

        <section v-else-if="tab === 'mine' && result.mineOnly.length" class="card">
          <ul class="rows">
            <CompareRow v-for="x in result.mineOnly.slice(0, drawn)" :key="x.cd.id" :cd="x.cd">
              <span v-if="x.part" class="small muted">{{ partText(x.part) }}</span>
              <template v-if="removable(x.cd)" #end>
                <button type="button" class="btn btn-small" @click="unmark(x.cd)">{{ t('Retirer la marque') }}</button>
              </template>
            </CompareRow>
          </ul>
        </section>
        <!-- Lu d'office, pour que son nombre soit dans l'onglet. -->
        <div v-if="watchable" v-show="tab === 'seen'" class="stack">
          <SeenList :all="all" :read-at="library!.at" @count="(n) => (seenCount = n)" />
        </div>
      </template>
    </template>
  </main>
</template>

<style scoped>
.server {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.reread {
  flex: none;
  min-height: 44px;
  margin-block: -10px;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.sides {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
}
.sides button {
  flex-direction: column;
  /* Un nom sur deux lignes : les nombres restent alignés. */
  justify-content: space-between;
  gap: 0;
  padding: 7px 2px;
  line-height: 1.25;
}
.sides strong {
  font-size: 1.05rem;
}
/* Mêmes lignes dans l'onglet « Vus » (SeenList.vue). */
.page :deep(.card:has(.rows)) {
  padding-block: 4px;
}
h2 {
  margin: 10px 0 2px;
  font-size: 1rem;
}
.page :deep(.rows) {
  margin: 0;
  padding: 0;
  list-style: none;
}
.page :deep(.rows > li + li) {
  border-top: 1px solid var(--border);
}
.page :deep(.rows .compare-row) {
  display: flex;
  align-items: center;
  gap: 10px;
  padding-block: 9px;
}
.page :deep(.rows .text) {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  overflow-wrap: anywhere;
}
.rows select {
  flex: none;
  width: auto;
  max-width: 8rem;
}
input {
  flex: none;
}
/* Toujours sous le pouce, comme « Ajouter » sur les photos. */
.page :deep(.act) {
  position: sticky;
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 8px);
  z-index: 5;
  box-shadow: 0 6px 20px rgb(0 0 0 / 25%);
}
</style>
