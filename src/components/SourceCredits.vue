<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'

// Mentions exigées à côté des résultats de recherche (vérifié le 05/12/2026) :
// RAWG demande un lien actif sur chaque page qui montre ses données ; Google Books, « Powered by Google » à côté
// des résultats.
const props = defineProps<{ keys: string[] }>()
const rawg = computed(() => props.keys.some((k) => k.startsWith('rawg:')))
const google = computed(() => props.keys.some((k) => k.startsWith('gb:')))
</script>

<template>
  <p v-if="rawg || google" class="small muted credits">
    <a v-if="rawg" href="https://rawg.io" target="_blank" rel="noopener">{{ t('Données de jeux : RAWG ↗') }}</a>
    <template v-if="rawg && google"> · </template>
    <a v-if="google" href="https://books.google.com" target="_blank" rel="noopener">Powered by Google</a>
  </p>
</template>

<style scoped>
.credits {
  margin: 0;
}
</style>
