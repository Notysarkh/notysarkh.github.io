<script setup lang="ts">
import { computed } from 'vue'
import type { CdDraft, CdFormat, MusicFormat } from '../../db/types'
import { isDigitalOnly } from '../../lib/digital'
import { FORMAT_LABELS } from '../../lib/formats'
import { toList, toNumber } from '../../lib/formInput'
import { MUSIC_FORMAT_LABELS, musicFormatInfo, musicSize } from '../../lib/musicFormats'
import { settings } from '../../services/settings'
import { t } from '../../i18n'

// Fiche : champs propres à la musique (CD, vinyles, cassettes…).

const model = defineModel<CdDraft>({ required: true })
/** « main » : l'essentiel, en haut de la fiche ; « more » : le reste, replié dans « Plus de détails ». */
defineProps<{ part: 'main' | 'more' }>()
/** Passe à vrai dès que tu modifies toi-même le nom de tri (il ne suit plus l'artiste). */
const sortTouched = defineModel<boolean>('sortTouched', { required: true })

/** Pas d'objet : ni support, ni boîtier, ni taille. */
const digitalOnly = computed(() => isDigitalOnly(model.value))

// Changer de boîtier met à jour l'épaisseur par défaut.
function setFormat(format: CdFormat) {
  model.value.format = format
  model.value.thicknessMm = settings.thickness[format]
}

// Le support (vinyle, cassette…) décide des dimensions ; CD et SA-CD : selon le conditionnement.
const cdCase = computed(() => musicFormatInfo(model.value.musicFormat).cdCase)
function setMusic(f: MusicFormat, discCount = model.value.discCount) {
  model.value.musicFormat = f === 'cd' ? undefined : f
  model.value.discCount = discCount
  const size = musicSize(f, discCount)
  if (size) Object.assign(model.value, size)
  else {
    model.value.thicknessMm = settings.thickness[model.value.format]
    model.value.heightCm = undefined
  }
}
</script>

<template>
  <template v-if="part === 'main'">
    <label v-if="!model.personalCompilation" class="field">
      {{ t('Artiste') }}
      <input v-model="model.artist" required autocomplete="off" />
    </label>
    <label class="field full">
      {{ model.personalCompilation ? t('Nom de la compilation') : t('Titre de l’album') }}
      <input v-model="model.title" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t("Année de sortie de l'album") }}
      <input :value="model.year ?? ''" inputmode="numeric" @input="model.year = toNumber(($event.target as HTMLInputElement).value)" />
    </label>
    <label v-if="!digitalOnly" class="field">
      {{ t('Support') }}
      <select :value="model.musicFormat ?? 'cd'" @change="setMusic(($event.target as HTMLSelectElement).value as MusicFormat)">
        <option v-for="(label, key) in MUSIC_FORMAT_LABELS" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <div v-if="!digitalOnly" class="row">
      <label class="field grow">
        {{ model.musicFormat === 'cassette' ? t('Nombre de cassettes') : t('Nombre de disques') }}
        <input
          :value="model.discCount"
          inputmode="numeric"
          @input="
            cdCase
              ? (model.discCount = toNumber(($event.target as HTMLInputElement).value) ?? 1)
              : setMusic(model.musicFormat ?? 'cd', toNumber(($event.target as HTMLInputElement).value) ?? 1)
          "
        />
      </label>
    </div>
  </template>
  <template v-else>
    <label v-if="!model.personalCompilation" class="field">
      {{ t('Nom de tri (ex. « Beatles, The », « Brassens, Georges »)') }}
      <input v-model="model.artistSort" autocomplete="off" @input="sortTouched = true" />
    </label>
    <label v-if="!digitalOnly" class="field">
      {{ t('Épaisseur (mm)') }}
      <input
        :value="model.thicknessMm"
        inputmode="decimal"
        @input="model.thicknessMm = toNumber(($event.target as HTMLInputElement).value) ?? model.thicknessMm"
      />
    </label>
    <label class="field">
      {{ t('Label') }}
      <input v-model="model.label" autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Genres (séparés par des virgules)') }}
      <input
        :value="model.genres.join(', ')"
        autocomplete="off"
        @change="model.genres = toList(($event.target as HTMLInputElement).value)"
      />
    </label>
    <label class="field">
      {{ t('Styles (séparés par des virgules)') }}
      <input
        :value="model.styles.join(', ')"
        autocomplete="off"
        @change="model.styles = toList(($event.target as HTMLInputElement).value)"
      />
    </label>
    <label v-if="cdCase && !digitalOnly" class="field">
      {{ t('Boîtier') }}
      <select :value="model.format" @change="setFormat(($event.target as HTMLSelectElement).value as CdFormat)">
        <option v-for="(label, key) in FORMAT_LABELS" :key="key" :value="key">{{ label }}</option>
      </select>
    </label>
    <label v-else-if="!digitalOnly" class="field">
      {{ t('Hauteur (cm)') }}
      <input
        :value="model.heightCm ?? ''"
        inputmode="decimal"
        @input="model.heightCm = toNumber(($event.target as HTMLInputElement).value)"
      />
    </label>
    <label class="field">
      {{ t('Compositeur (classique : sert au tri)') }}
      <input v-model="model.composer" autocomplete="off" :placeholder="t('ex. Bach, Johann Sebastian')" />
    </label>
    <label class="field">
      {{ t('Code-barres') }}
      <input v-model="model.barcode" inputmode="numeric" autocomplete="off" />
    </label>
    <label class="row small compil">
      <input v-model="model.isCompilation" type="checkbox" />
      {{ t('Compilation multi-artistes') }}
    </label>
    <label class="field full">
      {{ t('Notes') }}
      <textarea v-model="model.notes" rows="2"></textarea>
    </label>
  </template>
</template>

<style scoped>
.compil {
  align-self: end;
  min-height: 44px;
}
</style>
