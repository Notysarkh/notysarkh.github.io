<script setup lang="ts">
import type { CdDraft, Platform } from '../../db/types'
import { toList, toNumber } from '../../lib/formInput'
import { gameSize } from '../../services/games'
import PlatformSelect from '../PlatformSelect.vue'
import { t } from '../../i18n'

// Fiche : champs propres aux jeux vidéo.

const model = defineModel<CdDraft>({ required: true })

// Changer de console met à jour l'épaisseur et la hauteur du boîtier.
function setPlatform(platform: Platform | undefined) {
  model.value.platform = platform
  if (platform) Object.assign(model.value, gameSize(platform, model.value.discCount))
}
</script>

<template>
  <label class="field">
    {{ t('Console') }}
    <PlatformSelect :model-value="model.platform" @update:model-value="setPlatform" />
  </label>
  <label class="field">
    {{ t('Nombre de disques') }}
    <input
      :value="model.discCount"
      inputmode="numeric"
      @change="model.discCount = toNumber(($event.target as HTMLInputElement).value) ?? 1"
    />
  </label>
  <label class="field full">
    {{ t('Titre') }}
    <input v-model="model.title" required autocomplete="off" />
  </label>
  <label class="field">
    {{ t('Éditeur') }}
    <input v-model="model.artist" required autocomplete="off" @change="model.label = model.artist" />
  </label>
  <label class="field">
    {{ t('Année') }}
    <input :value="model.year ?? ''" inputmode="numeric" @input="model.year = toNumber(($event.target as HTMLInputElement).value)" />
  </label>
  <label class="field full">
    {{ t('Genres (séparés par des virgules)') }}
    <input :value="model.genres.join(', ')" autocomplete="off" @change="model.genres = toList(($event.target as HTMLInputElement).value)" />
  </label>
  <div class="row full">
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
