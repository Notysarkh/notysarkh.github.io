<script setup lang="ts">
import { computed } from 'vue'
import type { BoardCondition, CdDraft } from '../../db/types'
import { BOARD_CONDITION_LABELS } from '../../lib/boardGames'
import { boardKinds } from '../../classification/themes'
import { toNumber } from '../../lib/formInput'
import { t } from '../../i18n'

// Fiche : champs propres aux jeux de société (13/12/2026).
// « Type de jeu » est rangé dans les genres : c'est lui qui choisit le thème (Famille, Ambiance, Stratégie…).

const model = defineModel<CdDraft>({ required: true })
/** « main » : l'essentiel, en haut de la fiche ; « more » : le reste, replié dans « Plus de détails ». */
defineProps<{ part: 'main' | 'more' }>()

const kinds = computed(() => boardKinds())
/** Le type choisi : le premier genre de la fiche, s'il fait partie de la liste. */
const kind = computed(() => model.value.genres.find((g) => kinds.value.includes(g)) ?? '')
function setKind(v: string) {
  model.value.genres = [...(v ? [v] : []), ...model.value.genres.filter((g) => !kinds.value.includes(g))]
}

function setExpansion(on: boolean) {
  model.value.isExpansion = on || undefined
  if (!on) model.value.series = undefined
}
const num = (e: Event) => toNumber((e.target as HTMLInputElement).value)
const keys = <K extends string>(m: Record<K, string>) => Object.keys(m) as K[]
</script>

<template>
  <template v-if="part === 'main'">
    <label class="field full">
      {{ t('Titre') }}
      <input v-model="model.title" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Éditeur') }}
      <input v-model="model.artist" required autocomplete="off" />
    </label>
    <label class="field">
      {{ t('Type de jeu') }}
      <select :value="kind" @change="setKind(($event.target as HTMLSelectElement).value)">
        <option value="">{{ t('— non précisé —') }}</option>
        <option v-for="k in kinds" :key="k" :value="k">{{ t(k) }}</option>
      </select>
    </label>
    <div class="row full players">
      <label class="field grow">
        {{ t('Joueurs (min)') }}
        <input :value="model.playersMin ?? ''" inputmode="numeric" @input="model.playersMin = num($event)" />
      </label>
      <label class="field grow">
        {{ t('Joueurs (max)') }}
        <input :value="model.playersMax ?? ''" inputmode="numeric" @input="model.playersMax = num($event)" />
      </label>
    </div>
    <div class="row full players">
      <label class="field grow">
        {{ t('Durée (min)') }}
        <input :value="model.durationMin ?? ''" inputmode="numeric" @input="model.durationMin = num($event)" />
      </label>
      <label class="field grow">
        {{ t('Âge minimum') }}
        <input :value="model.minAge ?? ''" inputmode="numeric" @input="model.minAge = num($event)" />
      </label>
    </div>
    <label class="field">
      {{ t('État') }}
      <select
        :value="model.boardCondition ?? ''"
        @change="model.boardCondition = (($event.target as HTMLSelectElement).value || undefined) as BoardCondition | undefined"
      >
        <option value="">{{ t('— non précisé —') }}</option>
        <option v-for="k in keys(BOARD_CONDITION_LABELS)" :key="k" :value="k">{{ BOARD_CONDITION_LABELS[k] }}</option>
      </select>
    </label>
    <label class="field full">
      {{ t('Pièces manquantes ou abîmées') }}
      <input
        :value="model.missingPieces ?? ''"
        autocomplete="off"
        :placeholder="t('ex. 2 cartes rouges, 1 dé')"
        @change="model.missingPieces = ($event.target as HTMLInputElement).value.trim() || undefined"
      />
    </label>
    <label class="row small full">
      <input type="checkbox" :checked="!!model.isExpansion" @change="setExpansion(($event.target as HTMLInputElement).checked)" />
      {{ t('C’est une extension') }}
    </label>
    <label v-if="model.isExpansion" class="field full">
      {{ t('Extension de (jeu de base)') }}
      <input
        :value="model.series ?? ''"
        autocomplete="off"
        @change="model.series = ($event.target as HTMLInputElement).value.trim() || undefined"
      />
      <span class="hint small muted">{{ t('Elle sera rangée juste après son jeu de base.') }}</span>
    </label>
  </template>
  <template v-else>
    <label class="field">
      {{ t('Année') }}
      <input :value="model.year ?? ''" inputmode="numeric" @input="model.year = num($event)" />
    </label>
    <div class="row full">
      <label class="field grow">
        {{ t('Largeur (cm)') }}
        <input :value="model.widthCm ?? ''" inputmode="decimal" @input="model.widthCm = num($event)" />
      </label>
      <label class="field grow">
        {{ t('Hauteur (cm)') }}
        <input :value="model.heightCm ?? ''" inputmode="decimal" @input="model.heightCm = num($event)" />
      </label>
      <label class="field grow">
        {{ t('Épaisseur (mm)') }}
        <input :value="model.thicknessMm" inputmode="decimal" @input="model.thicknessMm = num($event) ?? model.thicknessMm" />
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
.players {
  gap: 12px;
}
</style>
