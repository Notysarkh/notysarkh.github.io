<script setup lang="ts">
import type { Digital } from '../db/types'
import { t } from '../i18n'
import { withoutStore, withStore } from '../lib/digital'
import type { MediaKind } from '../lib/media'
import StoreChips from './StoreChips.vue'

// Ajout d'une fiche : ai-je l'objet, l'objet et le numérique, ou seulement le numérique ?
// Demandé avant le reste : sans objet, le formulaire ne parle plus de support, d'état ni de taille.

defineProps<{ media: MediaKind }>()
const model = defineModel<Digital | undefined>({ required: true })

/** Pendant la saisie, la liste des services peut être vide : « Enregistrer » attend qu'il y en ait un. */
const toggle = (store: string) => {
  const d = model.value
  model.value = d?.stores.includes(store) ? (withoutStore(d, store) ?? { ...d, stores: [] }) : withStore(d, store)
}
const setMode = (only: boolean) => {
  model.value = { stores: model.value?.stores ?? [], ...(only ? { only: true as const } : {}) }
}
</script>

<template>
  <section class="card stack">
    <div class="segmented modes" role="radiogroup" :aria-label="t('Objets ou numérique')">
      <button type="button" role="radio" :aria-checked="!model" :class="{ on: !model }" @click="model = undefined">
        {{ t('Objet') }}
      </button>
      <button type="button" role="radio" :aria-checked="!!model?.only" :class="{ on: model?.only }" @click="setMode(true)">
        {{ t('Numérique') }}
      </button>
      <button
        type="button"
        role="radio"
        :aria-checked="!!model && !model.only"
        :class="{ on: model && !model.only }"
        @click="setMode(false)"
      >
        {{ t('Les deux') }}
      </button>
    </div>
    <StoreChips v-if="model" :digital="model" :media="media" @toggle="toggle" />
  </section>
</template>

<style scoped>
.modes {
  display: flex;
}
.modes button {
  flex: 1;
  justify-content: center;
}
</style>
