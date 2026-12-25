<script setup lang="ts">
import { runUndo, undoOffer } from '../services/undo'
import { t } from '../i18n'

// Bandeau « … supprimé · Annuler », au-dessus de la barre de navigation.
</script>

<template>
  <div v-if="undoOffer" class="undo-toast" role="status">
    <span class="grow">{{ undoOffer.text }}</span>
    <button class="undo-btn" type="button" @click="runUndo">{{ t('Annuler') }}</button>
  </div>
</template>

<style scoped>
.undo-toast {
  position: fixed;
  left: calc(12px + var(--rail-left));
  right: calc(12px + var(--rail-right));
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 12px);
  z-index: 50;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border-radius: var(--radius-sm);
  background: #222;
  color: #fff;
  box-shadow: 0 6px 20px rgb(0 0 0 / 30%);
}
.undo-btn {
  font: inherit;
  font-weight: 700;
  color: #f6c25b;
  background: none;
  border: 0;
  padding: 6px 4px;
  min-height: 40px;
  cursor: pointer;
}
</style>
