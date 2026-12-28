<script setup lang="ts">
import type { CdDraft, GameCondition, GameRegion, Platform, PlayStatus } from '../../db/types'
import { CONDITION_LABELS, PLAY_LABELS, REGION_LABELS, conditionOf } from '../../lib/gameInfo'
import { toList, toNumber } from '../../lib/formInput'
import { gameSize } from '../../services/games'
import PlatformSelect from '../PlatformSelect.vue'
import { t } from '../../i18n'

// Fiche : champs propres aux jeux vidéo.

const model = defineModel<CdDraft>({ required: true })
/** « main » : l'essentiel, en haut de la fiche ; « more » : le reste, replié dans « Plus de détails ». */
defineProps<{ part: 'main' | 'more' }>()

// Changer de console met à jour l'épaisseur et la hauteur du boîtier.
function setPlatform(platform: Platform | undefined) {
  model.value.platform = platform
  if (platform) Object.assign(model.value, gameSize(platform, model.value.discCount))
}

// État : « En vrac » = sans boîte (rangé à part, hors des meubles).
function setCondition(v: string) {
  const c = (v || undefined) as GameCondition | undefined
  model.value.condition = c
  model.value.noBox = c === 'loose' || undefined
}
const keys = <K extends string>(m: Record<K, string>) => Object.keys(m) as K[]
</script>

<template>
  <template v-if="part === 'main'">
    <label class="field full">
      {{ t('Titre') }}
      <input v-model="model.title" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Console') }}
      <PlatformSelect :model-value="model.platform" @update:model-value="setPlatform" />
    </label>
    <label class="field">
      {{ t('Éditeur') }}
      <input v-model="model.artist" required autocomplete="off" @change="model.label = model.artist" />
    </label>
    <label class="field">
      {{ t('Année') }}
      <input :value="model.year ?? ''" inputmode="numeric" @input="model.year = toNumber(($event.target as HTMLInputElement).value)" />
    </label>
    <label v-if="!model.digital?.only" class="field">
      {{ t('État') }}
      <select :value="conditionOf(model) ?? ''" @change="setCondition(($event.target as HTMLSelectElement).value)">
        <option value="">{{ t('— non précisé —') }}</option>
        <option v-for="k in keys(CONDITION_LABELS)" :key="k" :value="k">{{ CONDITION_LABELS[k] }}</option>
      </select>
    </label>
    <label class="field full">
      {{ t('Où j’en suis') }}
      <select
        :value="model.playStatus ?? ''"
        @change="model.playStatus = (($event.target as HTMLSelectElement).value || undefined) as PlayStatus | undefined"
      >
        <option value="">{{ t('— non précisé —') }}</option>
        <option v-for="k in keys(PLAY_LABELS)" :key="k" :value="k">{{ PLAY_LABELS[k] }}</option>
      </select>
    </label>
  </template>
  <template v-else>
    <label v-if="!model.digital?.only" class="field">
      {{ t('Nombre de disques') }}
      <input
        :value="model.discCount"
        inputmode="numeric"
        @change="model.discCount = toNumber(($event.target as HTMLInputElement).value) ?? 1"
      />
    </label>
    <label v-if="!model.digital?.only" class="field">
      {{ t('Région') }}
      <select
        :value="model.region ?? ''"
        @change="model.region = (($event.target as HTMLSelectElement).value || undefined) as GameRegion | undefined"
      >
        <option value="">{{ t('— non précisée —') }}</option>
        <option v-for="k in keys(REGION_LABELS)" :key="k" :value="k">{{ REGION_LABELS[k] }}</option>
      </select>
    </label>
    <label class="field full">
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
