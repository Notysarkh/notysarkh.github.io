<script setup lang="ts">
import Icon from './Icon.vue'
import { ref, watch } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import { t } from '../i18n'
import { localBackupCount, replaceHeldBackup, restoreHeldBackup } from '../services/autoBackup'
import { settings } from '../services/settings'

// La collection a perdu plus de la moitié de ses objets : la sauvegarde auto attend un accord avant d'être remplacée.

const count = useLiveQuery(() => db.cds.count(), 0)
/** Objets que la copie du téléphone peut rendre (0 : pas de bouton « Reprendre »). */
const back = ref(0)
const busy = ref(false)
const error = ref('')

watch(
  () => settings.backupHeld,
  async (held) => {
    if (held) back.value = await localBackupCount()
  },
  { immediate: true },
)

async function answer(run: () => Promise<void>) {
  busy.value = true
  error.value = ''
  try {
    await run()
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section v-if="settings.backupHeld" class="card stack held" role="status">
    <strong><Icon name="save" /> {{ t('Ta sauvegarde auto est en attente') }}</strong>
    <p>{{ t('Objets sauvegardés : {saved}. Dans ta collection : {count}.', { saved: settings.backupHeld, count }) }}</p>
    <p v-if="error" class="notice notice-danger small" role="alert">{{ error }}</p>
    <div class="row">
      <button v-if="back" type="button" class="btn btn-primary" :disabled="busy" @click="answer(restoreHeldBackup)">
        <Icon name="download" /> {{ t('Reprendre les {n} objets', { n: back }) }}
      </button>
      <button type="button" class="btn" :disabled="busy" @click="answer(replaceHeldBackup)">{{ t('Remplacer la sauvegarde') }}</button>
    </div>
  </section>
</template>

<style scoped>
.held {
  border: 2px solid var(--accent);
}
.held p {
  margin: 0;
}
</style>
