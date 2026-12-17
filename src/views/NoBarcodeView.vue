<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, ref } from 'vue'
import { buildPlan, UNCLASSIFIED_THEME } from '../classification/engine'
import CoverImage from '../components/CoverImage.vue'
import WhereToShelve from '../components/WhereToShelve.vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db, itemsOf } from '../db/database'
import type { ArtistInfo, Cd } from '../db/types'
import { fuzzyFilter } from '../lib/fuzzy'
import { withoutBarcode } from '../services/collection'
import { setShelved } from '../services/shelving'
import { inShelfOrder, type ShelfEntry } from '../services/layout'
import { layoutAppliedAtFor, rulesFor } from '../services/settings'
import { useMedia } from '../composables/useMedia'
import { platformLabel } from '../lib/platforms'
import { t } from '../i18n'

// CD sans code-barres : méthode de la « pile triée ».
// 1) L'appli affiche ces CD dans l'ordre exact du rangement final ; tu tries ta pile physique dans cet ordre.
// 2) Tu les ranges un par un : la fiche « Où le ranger » s'ouvre, « Rangé ✓ » passe au suivant tout seul.

const { media, w } = useMedia()
const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)
const plan = computed(() => buildPlan(all.value, rulesFor(media.value), artistInfos.value))

const step = ref<'trier' | 'ranger'>('trier')
const themeFilter = ref('tous')
const showShelved = ref(false)
const filtersOpen = ref(false)
function toggleFilters() {
  filtersOpen.value = !filtersOpen.value
}
/** Nombre de filtres choisis (thème, rangés affichés), sur le bouton « Filtres ». */
const activeFilters = computed(() => Number(themeFilter.value !== 'tous') + Number(showShelved.value))
const search = ref('')

const themeOf = (cd: Cd) => {
  // CD pas encore placé : le thème du classement actuel (son thème appliqué a pu changer depuis).
  const id = (!cd.location && plan.value.placement.get(cd.id)?.themeId) || cd.themeId || plan.value.placement.get(cd.id)?.themeId
  return (id && rulesFor(media.value).themes.find((t) => t.id === id)) || UNCLASSIFIED_THEME
}
/** Ligne principale (CD : l'artiste ; livres, films, jeux : le titre) et ligne secondaire. */
const name = (cd: Cd) => (cd.personalCompilation || cd.isCompilation || media.value !== 'cd' ? cd.title : cd.artist)
const sub = (cd: Cd) =>
  media.value === 'cd'
    ? cd.personalCompilation || cd.isCompilation
      ? ''
      : cd.title
    : [cd.platform ? platformLabel(cd.platform) : '', cd.artist].filter(Boolean).join(' · ')

const noBarcode = computed(() => all.value.filter(withoutBarcode))
const toShelve = computed(() => noBarcode.value.filter((c) => !c.shelvedAt).length)

/** La pile, dans l'ordre du rangement final, avec les filtres. */
const pile = computed<ShelfEntry[]>(() => {
  const list = inShelfOrder(
    noBarcode.value.filter(
      (cd) => (showShelved.value || !cd.shelvedAt) && (themeFilter.value === 'tous' || themeOf(cd).id === themeFilter.value),
    ),
    all.value,
    plan.value,
  )
  return list
})
// Avec une recherche, les meilleures correspondances d'abord (pour retrouver un CD isolé).
const shown = computed(() =>
  fuzzyFilter(pile.value, search.value, (e) => `${e.cd.artist} ${e.cd.artistSort} ${e.cd.title} ${e.cd.series ?? ''} ${e.cd.year ?? ''}`),
)
const themesPresent = computed(() => {
  const ids = new Set(noBarcode.value.map((cd) => themeOf(cd).id))
  return [...rulesFor(media.value).themes, UNCLASSIFIED_THEME].filter((t) => ids.has(t.id))
})

// --- Étape « Ranger » : le CD en cours et le passage automatique au suivant ---
const currentId = ref<string>()
const current = computed(() => {
  const list = pile.value
  return list.find((e) => e.cd.id === currentId.value) ?? list.find((e) => !e.cd.shelvedAt)
})
const currentIndex = computed(() => pile.value.findIndex((e) => e.cd.id === current.value?.cd.id))

function open(cd: Cd) {
  currentId.value = cd.id
  step.value = 'ranger'
  window.scrollTo({ top: 0 })
}
function go(delta: number) {
  const next = pile.value[currentIndex.value + delta]
  if (next) currentId.value = next.cd.id
}
/** Après « Rangé ✓ » : le CD suivant pas encore rangé dans la pile. */
const lastDone = ref<Cd>()
async function undoLast() {
  if (!lastDone.value) return
  await setShelved(lastDone.value.id, false)
  currentId.value = lastDone.value.id
  lastDone.value = undefined
}

function next(done: Cd) {
  lastDone.value = done
  const list = pile.value
  const from = list.findIndex((e) => e.cd.id === done.id)
  const after = [...list.slice(from + 1), ...list.slice(0, from)].find((e) => !e.cd.shelvedAt && e.cd.id !== done.id)
  currentId.value = after?.cd.id
  window.scrollTo({ top: 0 })
}
</script>

<template>
  <main class="page stack">
    <RouterLink to="/rangement" class="small">{{ t('← Retour au rangement') }}</RouterLink>
    <h1>{{ t('{Many} sans code-barres', { Many: w.many.charAt(0).toUpperCase() + w.many.slice(1) }) }}</h1>
    <p class="small muted">
      {{ t('{n} à ranger sur {total}.', { n: toShelve, total: noBarcode.length }) }}
      <template v-if="!layoutAppliedAtFor(media)"> {{ t('Applique d’abord le rangement pour connaître leur place.') }}</template>
    </p>

    <!-- Étapes et bouton « Filtres » sur une ligne ; filtres repliés (revue du 17/12/2026). -->
    <div class="steps-row">
      <div class="steps" role="tablist">
        <button role="tab" class="chip" :class="{ active: step === 'trier' }" @click="step = 'trier'">{{ t('1. Trier la pile') }}</button>
        <button role="tab" class="chip" :class="{ active: step === 'ranger' }" @click="step = 'ranger'">{{ t('2. Ranger') }}</button>
      </div>
      <button
        type="button"
        class="btn btn-small"
        :class="{ 'btn-primary': activeFilters }"
        :aria-expanded="filtersOpen"
        aria-controls="nobarcode-filters"
        :aria-label="t('Filtres')"
        @click="toggleFilters"
      >
        <Icon name="sliders" /><span v-if="activeFilters"> {{ activeFilters }}</span>
      </button>
    </div>

    <div v-show="filtersOpen" id="nobarcode-filters" class="row filters">
      <select v-model="themeFilter" class="grow" :aria-label="t('Filtrer par thème')">
        <option value="tous">{{ t('Tous les thèmes') }}</option>
        <option v-for="th in themesPresent" :key="th.id" :value="th.id">{{ th.name }}</option>
      </select>
      <label class="row small"><input v-model="showShelved" type="checkbox" /> {{ t('Afficher aussi les rangés') }}</label>
    </div>

    <!-- 1. Trier la pile -->
    <template v-if="step === 'trier'">
      <p class="small muted tip">
        {{
          t('Trie ta pile dans cet ordre (n° 1 dessus), puis passe à « 2. Ranger ». Touche un {one} pour ouvrir sa fiche.', { one: w.one })
        }}
      </p>
      <div class="search-row">
        <input
          v-model="search"
          type="search"
          class="grow"
          :placeholder="t('Retrouver un {one} (titre, {creator}…)', { one: w.one, creator: w.creator })"
          :aria-label="t('Rechercher')"
        />
        <RouterLink
          class="btn"
          :to="{ path: '/imprimer/plan', query: { sansCode: '1' } }"
          :aria-label="t('Imprimer la liste à cocher')"
          :title="t('Imprimer la liste à cocher')"
          ><Icon name="printer"
        /></RouterLink>
      </div>
      <ol class="pile">
        <li v-for="e in shown" :key="e.cd.id" :style="{ '--theme': themeOf(e.cd).color }">
          <button class="line" @click="open(e.cd)">
            <span class="rank">{{ pile.indexOf(e) + 1 }}</span>
            <CoverImage :urls="e.cd.coverUrls" :photo="e.cd.coverPhoto" :label="e.cd.title" :size="48" />
            <span class="grow text">
              <span class="artist">{{ name(e.cd) }}</span>
              <span v-if="sub(e.cd)" class="title">{{ sub(e.cd) }}</span>
              <span class="meta">
                <span class="theme">{{ themeOf(e.cd).name }}</span>
                <template v-if="e.slotLabel"> · {{ e.slotLabel }} · {{ t('n° {n}', { n: e.position }) }}</template>
              </span>
            </span>
            <span v-if="e.cd.shelvedAt" class="badge badge-ok">✓</span>
          </button>
        </li>
      </ol>
      <p v-if="!shown.length" class="notice notice-ok">
        {{ search ? t('Aucun {one} ne correspond.', { one: w.one }) : t('Aucun {one} sans code-barres à ranger.', { one: w.one }) }}
      </p>
      <button v-if="shown.length && !search" class="btn btn-primary btn-big" @click="step = 'ranger'">
        {{ t('Commencer le rangement →') }}
      </button>
    </template>

    <!-- 2. Ranger, un CD après l'autre -->
    <template v-else>
      <template v-if="current">
        <div class="row nav">
          <button class="btn btn-small" :disabled="currentIndex <= 0" :aria-label="t('Précédent')" @click="go(-1)">
            <Icon name="chevron-left" />
          </button>
          <span class="grow center">{{
            t('{One} {n} / {total} de la pile', {
              One: w.one.charAt(0).toUpperCase() + w.one.slice(1),
              n: currentIndex + 1,
              total: pile.length,
            })
          }}</span>
          <button class="btn btn-small" :disabled="currentIndex >= pile.length - 1" :aria-label="t('Suivant')" @click="go(1)">
            <Icon name="chevron-right" />
          </button>
        </div>
        <button v-if="lastDone" class="btn btn-small undo" @click="undoLast">
          <Icon name="undo" /> {{ t('Annuler le dernier : « {name} »', { name: name(lastDone) }) }}
        </button>
        <WhereToShelve
          :key="current.cd.id"
          :cd-id="current.cd.id"
          :done-label="t('{One} suivant', { One: w.one.charAt(0).toUpperCase() + w.one.slice(1) })"
          @done="next"
          @close="step = 'trier'"
        />
      </template>
      <template v-else>
        <p class="notice notice-ok">{{ t('Tous les {many} sans code-barres de cette sélection sont rangés.', { many: w.many }) }}</p>
        <button v-if="lastDone" class="btn btn-small" @click="undoLast">
          <Icon name="undo" /> {{ t('Annuler le dernier : « {name} »', { name: name(lastDone) }) }}
        </button>
      </template>
    </template>
  </main>
</template>

<style scoped>
.steps-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.search-row {
  display: flex;
  gap: 8px;
  align-items: center;
}
.search-row input {
  min-width: 0;
}
.search-row .btn {
  flex: none;
  min-height: 46px;
  min-width: 46px;
}
.tip {
  margin: 0;
}
.steps {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}
.steps .chip {
  padding: 10px;
  font-weight: 700;
}
.filters select {
  width: auto;
  min-width: 0;
}
.pile {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.line {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px;
  box-shadow: var(--shadow);
  border: 0;
  border-left: 8px solid var(--theme);
  border-radius: var(--radius);
  background: var(--surface);
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.rank {
  min-width: 2ch;
  font-size: 1.5rem;
  font-weight: 800;
  text-align: right;
}
.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.artist {
  font-size: 1.15rem;
  font-weight: 800;
  line-height: 1.2;
}
.title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.meta {
  font-size: 0.8rem;
  color: var(--muted);
}
.theme {
  font-weight: 700;
}
.theme::before {
  content: '';
  display: inline-block;
  width: 0.6em;
  height: 0.6em;
  margin-right: 4px;
  border-radius: 50%;
  background: var(--theme);
}
.undo {
  align-self: flex-start;
}
.center {
  text-align: center;
}
</style>
