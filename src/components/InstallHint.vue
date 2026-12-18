<script setup lang="ts">
import { computed, ref } from 'vue'
import Icon from './Icon.vue'
import { canPrompt, installLater, installPostponed, isAppleMobile, isInstalled, promptInstall } from '../services/install'
import { exportBackupNow } from '../services/backup'
import { t } from '../i18n'

// Invitation à installer Mediamwa, sur l'accueil, tant que l'appli est ouverte dans le navigateur.
// iPhone / iPad (audit iOS du 18/12/2026) : l'appli installée a son propre stockage, elle ne reprend pas ce qui a
// été scanné dans Safari. Si la collection n'est pas vide, on propose donc d'exporter avant d'installer.

const props = defineProps<{ itemCount: number }>()

const hidden = ref(isInstalled() || installPostponed())
const apple = isAppleMobile()
const show = computed(() => !hidden.value && (canPrompt.value || apple))

const exported = ref(false)
async function exportFirst() {
  const { how } = await exportBackupNow()
  if (how !== 'annule') exported.value = true
}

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
    <p v-if="!canPrompt" class="small">
      {{ t('Sur iPhone et iPad : Partager, puis « Sur l’écran d’accueil ». Installée, Safari ne peut plus effacer tes données.') }}
    </p>
    <p v-if="apple && props.itemCount > 0" class="small">
      {{ t('L’appli installée démarre vide : exporte ta collection ici, puis importe le fichier dans l’appli.') }}
    </p>
    <div class="row">
      <button v-if="canPrompt" class="btn btn-primary" @click="install"><Icon name="download" /> {{ t('Installer') }}</button>
      <button v-if="apple && props.itemCount > 0" class="btn btn-primary" @click="exportFirst">
        <Icon :name="exported ? 'check' : 'file-down'" /> {{ t('Exporter ma collection') }}
      </button>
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
