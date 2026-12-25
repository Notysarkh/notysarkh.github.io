<script setup lang="ts">
import { saveError } from '../services/saveError'
import { t } from '../i18n'
import Icon from './Icon.vue'

// Bandeau « Pas enregistré » : reste affiché jusqu'à ce qu'on le ferme.
</script>

<template>
  <div v-if="saveError" class="save-error" role="alert">
    <span class="grow">{{
      saveError === 'plein'
        ? t('Pas enregistré : l’appareil n’a plus de place.')
        : t('Pas enregistré. Ferme l’appli, rouvre-la et réessaie.')
    }}</span>
    <button class="close-btn" type="button" :aria-label="t('Fermer')" @click="saveError = null"><Icon name="close" /></button>
  </div>
</template>

<style scoped>
.save-error {
  position: fixed;
  left: calc(12px + var(--rail-left));
  right: calc(12px + var(--rail-right));
  top: calc(env(safe-area-inset-top) + 12px);
  z-index: 60;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  background: #8f1d1d;
  color: #fff;
  box-shadow: 0 6px 20px rgb(0 0 0 / 30%);
}
.close-btn {
  color: inherit;
  background: none;
  border: 0;
  min-width: 40px;
  min-height: 40px;
  cursor: pointer;
}
</style>
