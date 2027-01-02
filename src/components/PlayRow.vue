<script setup lang="ts">
import { t } from '../i18n'
import Icon from './Icon.vue'

// Lancer ce titre ou cet épisode, depuis sa ligne : ouvre le volet « Regarder ». Passe devant le lien de la ligne.

defineProps<{ title: string }>()
</script>

<template>
  <button type="button" class="play" :aria-label="t('Regarder « {title} »', { title })"><Icon name="play" /></button>
</template>

<style scoped>
.play {
  position: relative;
  z-index: 1;
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  margin-right: -10px;
  border: 0;
  border-radius: 999px;
  background: none;
  color: inherit;
  font-size: 1.15rem;
  cursor: pointer;
}
</style>
