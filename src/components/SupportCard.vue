<script setup lang="ts">
import Icon from './Icon.vue'
import { SUPPORT_URL, showSupport } from '../services/support'
import { t } from '../i18n'

// Carte « Offrir un café au développeur » (À propos, Réglages). Absente dans l'appli Google Play.
const visible = showSupport()
</script>

<template>
  <section v-if="visible" class="card stack support">
    <p>{{ t('Mediamwa est gratuit et sans publicité. S’il te rend service, tu peux offrir un café au développeur.') }}</p>
    <a :href="SUPPORT_URL" target="_blank" rel="noopener" class="btn btn-accent"><Icon name="coffee" /> {{ t('Offrir un café') }}</a>
  </section>
</template>

<style scoped>
.support p {
  margin: 0;
}
.support .btn {
  align-self: flex-start;
}
</style>
