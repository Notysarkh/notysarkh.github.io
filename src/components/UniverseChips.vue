<script setup lang="ts">
import Icon from './Icon.vue'
import type { MediaInfo, MediaKind } from '../lib/media'
import { t } from '../i18n'

// Filtre par univers en pastilles, sur une seule ligne qui défile (Ce soir, Historique, À compléter, Statistiques).

const props = defineProps<{
  options: MediaInfo[]
  /** Texte de la pastille « tous les univers » (« Tous », « Peu importe »). */
  anyLabel?: string
  /** Nombre affiché après chaque univers (facultatif). */
  counts?: Partial<Record<MediaKind, number>>
}>()
const model = defineModel<MediaKind | 'any'>({ required: true })
const countOf = (m: MediaKind) => props.counts?.[m]
</script>

<template>
  <div class="chips universe-chips" role="radiogroup" :aria-label="t('Univers')">
    <button
      type="button"
      class="chip"
      :class="{ active: model === 'any' }"
      role="radio"
      :aria-checked="model === 'any'"
      @click="model = 'any'"
    >
      {{ anyLabel ?? t('Tous') }}
    </button>
    <button
      v-for="m in options"
      :key="m.id"
      type="button"
      class="chip"
      :class="{ active: model === m.id }"
      role="radio"
      :aria-checked="model === m.id"
      @click="model = m.id"
    >
      <Icon :name="m.icon" /> {{ m.label }}<template v-if="countOf(m.id) != null"> ({{ countOf(m.id) }})</template>
    </button>
  </div>
</template>

<style scoped>
.universe-chips {
  flex-wrap: nowrap;
  scrollbar-width: none;
}
.universe-chips .chip {
  flex: none;
}
</style>
