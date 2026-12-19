<script setup lang="ts">
import { computed } from 'vue'
import type { Cd, PileStatus } from '../db/types'
import { mediaOf } from '../lib/media'
import { pileLabel, pileOf, pileStatusesFor, setPileStatus } from '../services/pile'
import { t } from '../i18n'

// Fiche d'un livre ou d'un film : où j'en suis (à lire, en cours, lu / à voir, vu). Un appui sur le choix actif l'enlève.

const props = defineProps<{ cd: Cd }>()

const media = computed(() => mediaOf(props.cd))
const choices = computed(() => pileStatusesFor(media.value))
const current = computed(() => pileOf(props.cd))

function choose(s: PileStatus) {
  // « Lu » déduit de l'historique (rien de noté) : un appui le note, il ne peut pas l'enlever.
  void setPileStatus(props.cd.id, props.cd.pileStatus === s ? undefined : s)
}
</script>

<template>
  <div v-if="choices.length" class="segmented pile-switch" role="radiogroup" :aria-label="t('Où j’en suis')">
    <button
      v-for="s in choices"
      :key="s"
      type="button"
      role="radio"
      :aria-checked="current === s"
      :class="{ on: current === s }"
      @click="choose(s)"
    >
      {{ pileLabel(media, s) }}
    </button>
  </div>
</template>

<style scoped>
.pile-switch {
  margin: 8px 0 4px;
}
.pile-switch button {
  padding: 0 10px;
  white-space: nowrap;
}
</style>
