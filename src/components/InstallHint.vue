<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { canPrompt, installLater, installPostponed, isAppleMobile, isInstalled, promptInstall } from '../services/install'
import { t } from '../i18n'

// Invitation à installer Mediamwa, sur l'accueil, tant que l'appli est ouverte dans le navigateur.

const hidden = ref(isInstalled() || installPostponed())
const apple = isAppleMobile()
const show = computed(() => !hidden.value && (canPrompt.value || apple))

async function install() {
  if (await promptInstall()) hidden.value = true
}
function later() {
  installLater()
  hidden.value = true
}
</script>

<template>
  <section v-if="show" class="card stack install" role="region" :aria-label="t('Installer Mediamwa')">
    <p class="head">
      <Icon name="download" /> <strong>{{ t('Installer Mediamwa') }}</strong>
    </p>
    <p v-if="canPrompt" class="small">
      {{ t('Elle s’ouvrira comme une appli, en plein écran, même sans réseau.') }}
    </p>
    <p v-else class="small">
      {{
        t(
          'Sur iPhone et iPad : touche le bouton Partager, puis « Sur l’écran d’accueil ». Installée, Mediamwa s’ouvre en plein écran, et Safari ne peut plus effacer tes données après 7 jours sans visite.',
        )
      }}
    </p>
    <div class="row">
      <button v-if="canPrompt" class="btn btn-primary" @click="install"><Icon name="download" /> {{ t('Installer') }}</button>
      <button class="btn" @click="later">{{ t('Plus tard') }}</button>
    </div>
  </section>
</template>

<style scoped>
.install p {
  margin: 0;
}
.head {
  display: flex;
  align-items: center;
  gap: 8px;
}
</style>
