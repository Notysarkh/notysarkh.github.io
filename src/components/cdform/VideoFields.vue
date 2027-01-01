<script setup lang="ts">
import Icon from '../Icon.vue'
import { computed, ref } from 'vue'
import type { CdDraft, VideoFormat } from '../../db/types'
import { toList, toNumber } from '../../lib/formInput'
import { seasonContent } from '../../lib/seasons'
import { VIDEO_FORMAT_LABELS, videoSize } from '../../services/films'
import BoxSetBuilder, { type BoxSetResult } from '../BoxSetBuilder.vue'
import { t } from '../../i18n'

// Fiche : champs propres aux films et séries (dont les coffrets).

const model = defineModel<CdDraft>({ required: true })
/** « main » : l'essentiel, en haut de la fiche ; « more » : le reste, replié dans « Plus de détails ». */
defineProps<{ part: 'main' | 'more' }>()

// Changer de support (DVD, Blu-ray, VHS…) ou de nombre de disques met à jour épaisseur et hauteur.
function setVideo(format: VideoFormat, discCount = model.value.discCount) {
  model.value.videoFormat = format
  model.value.discCount = discCount
  Object.assign(model.value, videoSize(format, discCount))
}

/** Coffret : choisir ses films depuis la recherche (saga TMDB + recherche par titre). */
const boxBuilder = ref(false)
function fromBoxSet(b: BoxSetResult) {
  boxBuilder.value = false
  model.value.contents = b.contents
  model.value.series ||= b.saga
  if (b.seasons?.length) setSeasons(b.seasons)
  if (!model.value.genres.length) model.value.genres = b.genres
  if (!model.value.coverUrls.length) model.value.coverUrls = b.coverUrls
}

// Coffret de série : les saisons qu'il contient (cases à cocher). La liste du coffret et sa place
// (celle de sa première saison) suivent.
const isSeriesBox = computed(() => !!model.value.boxSet && (!!model.value.seasons?.length || model.value.genres.includes('Série TV')))
const seasonMax = ref(Math.max(10, ...(model.value.seasons ?? [])))
function setSeasons(list: number[]) {
  const seasons = [...new Set(list)].sort((a, b) => a - b)
  const series = model.value.series?.trim() || model.value.title.replace(/\s*[,:\-–].*$/, '').trim()
  model.value.seasons = seasons.length ? seasons : undefined
  model.value.contents = seasons.length ? seasons.map((n) => seasonContent(series, n)) : undefined
  const first = seasons.filter((n) => n > 0)[0]
  model.value.volume = first
  seasonMax.value = Math.max(seasonMax.value, ...seasons)
}
function toggleSeason(n: number, on: boolean) {
  setSeasons(on ? [...(model.value.seasons ?? []), n] : (model.value.seasons ?? []).filter((x) => x !== n))
}

function setActors(text: string) {
  const names = toList(text)
  model.value.actors = names.length ? names : undefined
}
function setSynopsis(text: string) {
  model.value.synopsis = text.trim() ? text : undefined
}

/** Coffret : une ligne par film (lignes vides ignorées). */
function setContents(text: string) {
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  model.value.contents = lines.length ? lines : undefined
}
</script>

<template>
  <template v-if="part === 'main'">
    <label v-if="!model.digital?.only" class="field">
      {{ t('Support') }}
      <select :value="model.videoFormat ?? 'dvd'" @change="setVideo(($event.target as HTMLSelectElement).value as VideoFormat)">
        <option v-for="(label, key) in VIDEO_FORMAT_LABELS" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <label v-if="!model.digital?.only" class="field">
      {{ t('Disques ou cassettes') }}
      <input
        :value="model.discCount"
        inputmode="numeric"
        @change="setVideo(model.videoFormat ?? 'dvd', toNumber(($event.target as HTMLInputElement).value) ?? 1)"
      />
    </label>
    <label class="field full">
      {{ t('Titre') }}
      <input v-model="model.title" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Réalisateur') }}
      <input v-model="model.artist" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Année') }}
      <input :value="model.year ?? ''" inputmode="numeric" @input="model.year = toNumber(($event.target as HTMLInputElement).value)" />
    </label>
    <label class="field">
      {{ t('Saga ou série TV (restent ensemble)') }}
      <input v-model="model.series" autocomplete="off" :placeholder="t('ex. Harry Potter')" />
    </label>
    <label class="field">
      {{ t('N° dans la saga (ou saison)') }}
      <input :value="model.volume ?? ''" inputmode="numeric" @input="model.volume = toNumber(($event.target as HTMLInputElement).value)" />
    </label>
    <label class="row small full">
      <input type="checkbox" :checked="!!model.boxSet" @change="model.boxSet = ($event.target as HTMLInputElement).checked || undefined" />
      {{ t('Coffret (plusieurs films ou saisons dans une seule boîte)') }}
    </label>
    <div v-if="isSeriesBox" class="field full">
      {{ t('Saisons dans le coffret') }}
      <div class="season-grid">
        <label v-for="n in seasonMax" :key="n" class="season-box" :class="{ on: model.seasons?.includes(n) }">
          <input
            type="checkbox"
            :checked="model.seasons?.includes(n)"
            @change="toggleSeason(n, ($event.target as HTMLInputElement).checked)"
          />
          {{ n }}
        </label>
        <button type="button" class="btn btn-small" @click="seasonMax += 1">{{ t('+ saison') }}</button>
      </div>
      <span class="hint">{{ t('Rangé à la place de sa première saison.') }}</span>
    </div>
    <label v-if="model.boxSet && !isSeriesBox" class="field full">
      {{ t("Films du coffret (un par ligne, dans l'ordre)") }}
      <textarea
        :value="(model.contents ?? []).join('\n')"
        rows="5"
        :placeholder="t('Harry Potter à l’école des sorciers') + '\n' + t('Harry Potter et la chambre des secrets') + '\n…'"
        @change="setContents(($event.target as HTMLTextAreaElement).value)"
      ></textarea>
      <span class="hint">
        {{ t('Rangé comme un seul objet, en tête de sa saga.') }}
      </span>
    </label>
    <div v-if="model.boxSet" class="full">
      <button v-if="!boxBuilder" type="button" class="btn btn-small" @click="boxBuilder = true">
        <Icon name="search" />
        {{ isSeriesBox ? t('Retrouver la série et ses saisons (TMDB)') : t('Choisir les films depuis la recherche') }}
      </button>
      <BoxSetBuilder
        v-else
        :initial-name="model.title"
        :initial-contents="model.contents"
        :initial-format="model.videoFormat"
        :initial-series="model.series"
        :initial-seasons="model.seasons"
        :done-label="t('Mettre à jour la liste')"
        @done="fromBoxSet"
        @cancel="boxBuilder = false"
      />
    </div>
  </template>
  <template v-else>
    <label class="field">
      {{ t('Éditeur') }}
      <input v-model="model.label" autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Acteurs (séparés par des virgules)') }}
      <input :value="(model.actors ?? []).join(', ')" autocomplete="off" @change="setActors(($event.target as HTMLInputElement).value)" />
    </label>
    <label class="field full">
      {{ t('Synopsis') }}
      <textarea :value="model.synopsis ?? ''" rows="3" @input="setSynopsis(($event.target as HTMLTextAreaElement).value)"></textarea>
    </label>
    <label class="field">
      {{ t('Genres (séparés par des virgules)') }}
      <input
        :value="model.genres.join(', ')"
        autocomplete="off"
        @change="model.genres = toList(($event.target as HTMLInputElement).value)"
      />
    </label>
    <div v-if="!model.digital?.only" class="row full">
      <label class="field grow">
        {{ t('Hauteur (cm)') }}
        <input
          :value="model.heightCm ?? ''"
          inputmode="decimal"
          @input="model.heightCm = toNumber(($event.target as HTMLInputElement).value)"
        />
      </label>
      <label class="field grow">
        {{ t('Épaisseur (mm)') }}
        <input
          :value="model.thicknessMm"
          inputmode="decimal"
          @input="model.thicknessMm = toNumber(($event.target as HTMLInputElement).value) ?? model.thicknessMm"
        />
      </label>
    </div>
    <label class="field">
      {{ t('Code-barres') }}
      <input v-model="model.barcode" inputmode="numeric" autocomplete="off" />
    </label>
    <label class="field full">
      {{ t('Notes') }}
      <textarea v-model="model.notes" rows="2"></textarea>
    </label>
  </template>
</template>

<style scoped>
.hint {
  font-size: 0.8rem;
}
.season-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 4px;
}
.season-box {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border-radius: 12px;
  background: var(--surface-2);
  opacity: 0.6;
  font-weight: 400;
}
.season-box.on {
  opacity: 1;
  font-weight: 600;
}
</style>
