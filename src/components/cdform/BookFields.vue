<script setup lang="ts">
import type { BookKind, CdDraft } from '../../db/types'
import { BOOK_KIND_LABELS } from '../../lib/formats'
import { toList, toNumber } from '../../lib/formInput'
import { t } from '../../i18n'

// Fiche : champs propres aux livres et BD.

const model = defineModel<CdDraft>({ required: true })
/** « main » : l'essentiel, en haut de la fiche ; « more » : le reste, replié dans « Plus de détails ». */
defineProps<{ part: 'main' | 'more' }>()
/** Passe à vrai dès que tu modifies toi-même le nom de tri (il ne suit plus l'auteur). */
const sortTouched = defineModel<boolean>('sortTouched', { required: true })

// Le type (BD, manga, comics) décide du thème ; on garde le genre en accord.
const KIND_GENRES: Record<BookKind, string | undefined> = { livre: undefined, bd: 'BD', manga: 'Manga', comics: 'Comics' }
function setKind(kind: BookKind) {
  model.value.bookKind = kind
  const kindGenres = Object.values(KIND_GENRES).filter(Boolean) as string[]
  const others = model.value.genres.filter((g) => !kindGenres.includes(g))
  model.value.genres = KIND_GENRES[kind] ? [KIND_GENRES[kind]!] : others
}
</script>

<template>
  <template v-if="part === 'main'">
    <label class="field">
      {{ t('Type') }}
      <select :value="model.bookKind ?? 'livre'" @change="setKind(($event.target as HTMLSelectElement).value as BookKind)">
        <option v-for="(label, key) in BOOK_KIND_LABELS" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <label class="field">
      {{ t('Auteur(s)') }}
      <input v-model="model.artist" required autocomplete="off" />
    </label>
    <label class="field full">
      {{ t('Titre') }}
      <input v-model="model.title" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Série (BD, manga, saga…)') }}
      <input v-model="model.series" autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Tome') }}
      <input :value="model.volume ?? ''" inputmode="numeric" @input="model.volume = toNumber(($event.target as HTMLInputElement).value)" />
    </label>
    <label class="field">
      {{ t('Année') }}
      <input :value="model.year ?? ''" inputmode="numeric" @input="model.year = toNumber(($event.target as HTMLInputElement).value)" />
    </label>
  </template>
  <template v-else>
    <label class="field">
      {{ t('Nom de tri (ex. « Camus, Albert »)') }}
      <input v-model="model.artistSort" autocomplete="off" @input="sortTouched = true" />
    </label>
    <label class="field">
      {{ t('Éditeur') }}
      <input v-model="model.label" autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Collection') }}
      <input v-model="model.bookCollection" autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Genres (séparés par des virgules)') }}
      <input
        :value="model.genres.join(', ')"
        autocomplete="off"
        @change="model.genres = toList(($event.target as HTMLInputElement).value)"
      />
    </label>
    <div class="row full">
      <label class="field grow">
        {{ t('Pages') }}
        <input :value="model.pages ?? ''" inputmode="numeric" @input="model.pages = toNumber(($event.target as HTMLInputElement).value)" />
      </label>
      <label v-if="!model.digital?.only" class="field grow">
        {{ t('Hauteur (cm)') }}
        <input
          :value="model.heightCm ?? ''"
          inputmode="decimal"
          @input="model.heightCm = toNumber(($event.target as HTMLInputElement).value)"
        />
      </label>
      <label v-if="!model.digital?.only" class="field grow">
        {{ t('Épaisseur (mm)') }}
        <input
          :value="model.thicknessMm"
          inputmode="decimal"
          @input="model.thicknessMm = toNumber(($event.target as HTMLInputElement).value) ?? model.thicknessMm"
        />
      </label>
    </div>
    <label class="field">
      {{ t('ISBN / code-barres') }}
      <input v-model="model.barcode" inputmode="numeric" autocomplete="off" />
    </label>
    <label class="field full">
      {{ t('Notes') }}
      <textarea v-model="model.notes" rows="2"></textarea>
    </label>
  </template>
</template>
