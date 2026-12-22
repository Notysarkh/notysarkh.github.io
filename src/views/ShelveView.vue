<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import BarcodeScanner from '../components/BarcodeScanner.vue'
import ShelvingPanel from '../components/ShelvingPanel.vue'
import { signal, unlockAudio } from '../lib/feedback'
import { addScan } from '../services/scanQueue'
import { t } from '../i18n'
import BackLink from '../components/BackLink.vue'

// « Ranger ma pile » (depuis l'écran Rangement) : chaque objet scanné affiche sa place dans les meubles,
// « Rangé ✓ » passe au suivant. Un code inconnu part dans la file du Scanner pour être ajouté.

const router = useRouter()
const shelving = ref<InstanceType<typeof ShelvingPanel>>()
/** La caméra se met en pause tant que la fiche « Où le ranger » est ouverte. */
const paused = ref(false)

async function onCode(code: string) {
  signal((await shelving.value?.handle(code)) ?? 'warn')
}

const typed = ref('')
async function submitTyped() {
  const code = typed.value.trim()
  if (!code) return
  unlockAudio()
  typed.value = ''
  await onCode(code)
}

async function addUnknown(code: string) {
  await addScan(code)
  await router.push('/scan')
}
</script>

<template>
  <main class="page stack">
    <BackLink to="/rangement" class="small">{{ t('← Retour au rangement') }}</BackLink>
    <h1 class="head">{{ t('Ranger ma pile') }}</h1>
    <BarcodeScanner :paused="paused" compact @detected="onCode" @resume="paused = false" />
    <form class="row" @submit.prevent="submitTyped">
      <input
        v-model="typed"
        class="grow"
        inputmode="numeric"
        autocomplete="off"
        :placeholder="t('…ou tape le code-barres')"
        :aria-label="t('Code-barres')"
      />
      <button class="btn" type="submit">{{ t('Chercher') }}</button>
    </form>
    <ShelvingPanel ref="shelving" @add="addUnknown" @open="paused = $event" />
  </main>
</template>

<style scoped>
.head {
  margin: 0;
}
</style>
