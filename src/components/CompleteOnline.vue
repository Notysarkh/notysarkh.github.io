<script setup lang="ts">
import { useMood } from '../services/mood'
import { computed, onMounted, ref, watch } from 'vue'
import type { Candidate, Cd } from '../db/types'
import { boardInfoText } from '../lib/boardGames'
import { mediaOf } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { sourceLabel } from '../lib/sources'
import {
  applyCompletion,
  compareWith,
  searchForItem,
  type Applied,
  type Completion,
  type CompletionRow,
  type RowKey,
} from '../services/completeItem'
import { knownCreator } from '../services/covers'
import { enrichCandidate } from '../services/identify'
import { hasRawgKey } from '../services/rawg'
import { hasTmdbKey } from '../services/tmdb'
import { fmtMinutes } from '../services/tonight'
import { shown, t } from '../i18n'
import type { CodeSaved } from '../services/addBarcode'
import AddCode from './AddCode.vue'
import CoverImage from './CoverImage.vue'
import Icon from './Icon.vue'
import KeyPrompt from './KeyPrompt.vue'
import PlatformSelect from './PlatformSelect.vue'
import SourceCredits from './SourceCredits.vue'
import { yearText } from '../lib/yearText'

// « Compléter en ligne » : 1. la recherche part toute seule avec ce que dit la fiche ; 2. on touche le bon résultat ;
// 3. on voit ce qui va changer (cases à cocher) avant d'enregistrer.

const props = defineProps<{
  cd: Cd
  /** Code-barres tout juste ajouté : on montre directement ce que son résultat apporte. */
  start?: CodeSaved
}>()
const emit = defineEmits<{ close: []; done: [Applied]; coded: [CodeSaved] }>()

const media = mediaOf(props.cd)
const title = ref(props.cd.title)
const creator = ref(knownCreator(props.cd.artist) ? props.cd.artist : '')
const platform = ref(props.cd.platform)
const withCreator = media === 'cd' || media === 'livre'

const searching = ref(false)
const error = ref('')
const results = ref<Candidate[] | null>(null)
let exact = new Set<string>()
let run = 0

/** Fiche sans code-barres : on peut lire celui de la boîte ici, dans tous les univers (c'est la recherche la plus sûre). */
const code = ref<string>()
/** La fiche, avec le code tout juste écrit (la fiche affichée le reçoit un instant plus tard). */
const item = computed<Cd>(() => (code.value && !props.cd.barcode ? { ...props.cd, barcode: code.value, noBarcode: undefined } : props.cd))
const askCode = computed(() => !item.value.barcode && !searching.value)
function onCode(saved: CodeSaved) {
  emit('coded', saved)
  open(saved)
}
/** Un code vient d'être ajouté : son résultat s'ouvre directement, sinon la recherche repart avec lui. */
function open(saved?: CodeSaved) {
  code.value = saved?.code
  if (!saved?.found) return void search(true)
  exact = new Set([saved.found.key])
  void pick(saved.found)
}
async function search(byCode = false) {
  if (!title.value.trim() && !byCode) return
  const mine = ++run
  searching.value = true
  error.value = ''
  results.value = null
  try {
    const found = await searchForItem(item.value, {
      title: title.value,
      creator: creator.value,
      platform: platform.value,
      byCode,
    })
    // Une recherche plus récente est partie entre-temps : on ignore cette réponse.
    if (mine !== run) return
    exact = found.exact
    results.value = found.candidates
  } catch (e) {
    if (mine === run) error.value = e instanceof Error ? t(e.message) : t('Recherche impossible.')
  } finally {
    if (mine === run) searching.value = false
  }
}
const box = ref<HTMLElement>()
onMounted(() => {
  box.value?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  open(props.start)
})
/** Retour à la liste ; ouvert directement sur un résultat, la recherche n'a pas encore eu lieu. */
function back() {
  picked.value = undefined
  if (!results.value) void search(true)
}

/** Images des jeux et des films : il faut une clé gratuite, à saisir ici même. */
const missingKey = computed(() =>
  media === 'jeu' && !hasRawgKey() ? ('rawg' as const) : media === 'video' && !hasTmdbKey() ? ('tmdb' as const) : undefined,
)
watch(missingKey, (now, before) => {
  if (before && !now && !picked.value) void search(true)
})

const picking = ref<string>()
const picked = ref<Candidate>()
const completion = ref<Completion>()
async function pick(c: Candidate) {
  picking.value = c.key
  const full = c.enriched ? c : await enrichCandidate(c, 'high').catch(() => c)
  picking.value = undefined
  picked.value = full
  completion.value = compareWith(item.value, full.draft, exact.has(c.key))
}

const LABELS: Record<RowKey, () => string> = {
  cover: () => t('Image'),
  title: () => t('Titre'),
  artist: () => (media === 'livre' ? t('Auteur') : media === 'video' ? t('Réalisateur') : media === 'cd' ? t('Artiste') : t('Éditeur')),
  year: () => t('Année'),
  label: () => (media === 'cd' ? t('Label') : t('Éditeur')),
  genres: () => t('Genres'),
  platform: () => t('Console'),
  series: () => (media === 'video' ? t('Saga ou série TV') : t('Série')),
  volume: () => (media === 'video' ? t('N° ou saison') : t('Tome')),
  pages: () => t('Pages'),
  players: () => t('Joueurs'),
  duration: () => t('Durée'),
  age: () => t('Âge minimum'),
  barcode: () => t('Code-barres'),
}
function valueText(r: CompletionRow, value: string): string {
  if (r.key === 'platform' && picked.value?.draft.platform) return platformLabel(picked.value.draft.platform)
  if (r.key === 'duration') return fmtMinutes(Number(value))
  return shown(value)
}

/** « Switch · 505 Games · 2024 ». */
const subtitle = (c: Candidate) =>
  [
    media === 'jeu' && c.draft.platform && platformLabel(c.draft.platform),
    knownCreator(c.draft.artist) && shown(c.draft.artist),
    yearText(c.draft),
    media === 'livre' && c.draft.label,
    media === 'societe' && boardInfoText(c.draft),
  ]
    .filter(Boolean)
    .join(' · ')

const saving = ref(false)
async function apply() {
  if (!picked.value || !completion.value || saving.value) return
  saving.value = true
  try {
    const { rows, extra } = completion.value
    const applied = await applyCompletion(
      props.cd,
      picked.value.draft,
      rows.filter((r) => r.checked),
      extra,
    )
    emit('done', applied)
  } finally {
    saving.value = false
  }
}
useMood(() => (searching.value || picking.value ? 'search' : !picked.value && results.value?.length === 0 && 'puzzled'))
</script>

<template>
  <section ref="box" class="card stack panel">
    <div class="row top">
      <h2 class="grow">{{ t('Compléter en ligne') }}</h2>
      <button type="button" class="btn btn-small" :aria-label="t('Fermer')" @click="emit('close')"><Icon name="close" /></button>
    </div>

    <template v-if="picked && completion">
      <div class="row chosen">
        <CoverImage :urls="picked.draft.coverUrls" :label="picked.draft.title" :size="72" />
        <span class="grow">
          <strong class="line">{{ picked.draft.title }}</strong>
          <span class="muted small">{{ sourceLabel(picked.key) }}</span>
        </span>
      </div>
      <p v-if="!completion.rows.length" class="notice">{{ t('Rien de nouveau dans ce résultat.') }}</p>
      <ul v-else class="changes">
        <li v-for="r in completion.rows" :key="r.key">
          <label>
            <input v-model="r.checked" type="checkbox" />
            <span class="muted small name">{{ LABELS[r.key]() }}</span>
            <span v-if="r.key === 'cover'" class="grow value">
              <template v-if="r.before"><CoverImage :urls="cd.coverUrls" :size="44" /> → </template>
              <CoverImage :urls="picked.draft.coverUrls" :size="44" />
            </span>
            <span v-else class="grow value">
              <template v-if="r.before"
                ><span class="muted">{{ valueText(r, r.before) }} → </span></template
              >{{ valueText(r, r.after) }}
            </span>
          </label>
        </li>
      </ul>
      <div class="row">
        <button type="button" class="btn" @click="back">{{ t('← Retour') }}</button>
        <button type="button" class="btn btn-primary grow" :disabled="saving" @click="apply">{{ t('Compléter la fiche') }}</button>
      </div>
    </template>

    <template v-else>
      <form class="stack" @submit.prevent="search()">
        <label class="field">{{ t('Titre') }} <input v-model="title" autocomplete="off" enterkeyhint="search" /></label>
        <label v-if="withCreator" class="field">
          {{ media === 'livre' ? t('Auteur') : t('Artiste') }} <input v-model="creator" autocomplete="off" enterkeyhint="search" />
        </label>
        <label v-if="media === 'jeu'" class="field">
          {{ t('Console') }} <PlatformSelect v-model="platform" :empty-label="t('Toutes les consoles')" />
        </label>
        <button class="btn btn-primary" type="submit" :disabled="searching">
          <Icon name="search" /> {{ searching ? t('Recherche…') : t('Rechercher') }}
        </button>
      </form>
      <AddCode v-if="askCode" :cd="cd" @saved="onCode" />
      <p v-if="error" class="notice notice-danger" role="alert">{{ error }} {{ t('Réessaie dans quelques secondes.') }}</p>
      <p v-if="results && !results.length" class="notice" role="status">
        <span>{{ media === 'societe' ? t('Aucun résultat.') : t('Aucun résultat : moins de mots ?') }}</span>
      </p>
      <template v-if="results?.length">
        <SourceCredits :keys="results.map((c) => c.key)" />
        <ul class="cd-list">
          <li v-for="c in results" :key="c.key">
            <button type="button" class="cd-row result" :disabled="!!picking" @click="pick(c)">
              <CoverImage :urls="c.draft.coverUrls" :label="c.draft.title" />
              <span class="grow">
                <span class="title line">{{ c.draft.title }}</span>
                <span class="artist line">{{ subtitle(c) }}</span>
              </span>
              <span class="badge badge-info">{{ picking === c.key ? '…' : sourceLabel(c.key) }}</span>
            </button>
          </li>
        </ul>
      </template>
      <KeyPrompt
        v-if="missingKey && !searching"
        :key="missingKey"
        :service="missingKey"
        :why="
          missingKey === 'rawg'
            ? t('Avec une clé RAWG, les images des jeux sont trouvées.')
            : t('Avec une clé TMDB, les affiches sont trouvées.')
        "
      />
    </template>
  </section>
</template>

<style scoped>
.panel {
  scroll-margin-top: 64px;
}
.top,
.chosen {
  flex-wrap: nowrap;
  align-items: center;
}
.top h2 {
  margin: 0;
}
.changes {
  list-style: none;
  margin: 0;
  padding: 0;
}
.changes li + li {
  border-top: 1px solid var(--border);
}
.changes label {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  cursor: pointer;
}
.name {
  flex: 0 0 5.5rem;
}
.value {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.result {
  width: 100%;
  font: inherit;
  text-align: left;
  cursor: pointer;
  border: 1px solid var(--border);
}
.result > .grow {
  min-width: 0;
}
/* Titre entier : « Hundred Heroes » ou « Rising », c'est la fin qui permet de choisir. */
.line {
  display: block;
  white-space: normal;
  overflow: visible;
}
.result .badge {
  flex-shrink: 0;
}
</style>
