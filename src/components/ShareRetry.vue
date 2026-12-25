<script setup lang="ts">
import Icon from './Icon.vue'
import { cancelPendingShare, pendingShare, sendPendingShare } from '../services/webShare'
import { t } from '../i18n'

// Bandeau « Fichier prêt · Envoyer le fichier », quand le téléphone a refusé d'ouvrir « Partager » (voir services/webShare.ts).
</script>

<template>
  <div v-if="pendingShare" class="share-retry" role="status">
    <span class="grow">{{ t('Fichier prêt.') }}</span>
    <button class="btn btn-primary btn-small" type="button" @click="sendPendingShare">
      <Icon name="share" /> {{ t('Envoyer le fichier') }}
    </button>
    <button class="close" type="button" :aria-label="t('Fermer')" @click="cancelPendingShare"><Icon name="close" /></button>
  </div>
</template>

<style scoped>
.share-retry {
  position: fixed;
  left: calc(12px + var(--rail-left));
  right: calc(12px + var(--rail-right));
  bottom: calc(var(--nav-height) + env(safe-area-inset-bottom) + 12px);
  z-index: 51;
  max-width: 560px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  background: #222;
  color: #fff;
  box-shadow: 0 6px 20px rgb(0 0 0 / 30%);
}
.close {
  color: inherit;
  background: none;
  border: 0;
  min-width: 40px;
  min-height: 40px;
  cursor: pointer;
}
</style>
