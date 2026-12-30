<script setup lang="ts">
import { ref } from 'vue'
import type { Cd } from '../db/types'
import { plural, t } from '../i18n'
import type { DiscogsAccount } from '../services/discogsAccount'
import { importRun } from '../services/importRun'
import { react, useMood } from '../services/mood'
import DiscogsReceive from './importlist/DiscogsReceive.vue'
import DiscogsSend from './importlist/DiscogsSend.vue'
import DiscogsSync from './importlist/DiscogsSync.vue'
import RunProgress from './importlist/RunProgress.vue'

// Synchro Discogs, dans « Partager » (demande du 30/12/2026 ; avant : dans « Importer »). Un seul bloc, qui montre tour
// à tour le choix du sens, ce qui manque, l'avancement et le résultat ; les autres partages restent autour.
// Le fichier exporté de Discogs, lui, se lit toujours dans « Importer », comme les autres listes.

defineProps<{ all: Cd[]; open?: boolean }>()

const receiving = ref<DiscogsAccount | null>(null)
const sending = ref<DiscogsAccount | null>(null)
const report = ref<{ added: number; completed: number } | null>(null)
const enrich = ref(navigator.onLine)
/** Import lancé avant d'arriver ici, et pas fini : on le montre, au lieu d'en laisser lancer un deuxième. */
const leftRunning = importRun.value

function onReceived(r: { added: number; completed: number }) {
  report.value = r
  receiving.value = null
  if (r.added) react('happy')
}
function close() {
  receiving.value = null
  sending.value = null
  report.value = null
}
useMood(() => !!importRun.value && 'search')
</script>

<template>
  <section v-if="importRun && importRun === leftRunning" class="card stack">
    <h2>{{ t('Import en cours') }}</h2>
    <RunProgress
      :label="t('{done} / {all} lignes', { done: importRun.done.value, all: importRun.total.value })"
      :done="importRun.done.value"
      :total="importRun.total.value"
      @stop="importRun.stop.value = true"
    />
  </section>
  <DiscogsSend v-else-if="sending" :account="sending" :all="all" @close="close" />
  <DiscogsReceive
    v-else-if="receiving"
    v-model:enrich="enrich"
    :items="receiving.items"
    from-account
    :all="all"
    @done="onReceived"
    @close="close"
  />
  <section v-else-if="report" class="card stack">
    <p class="notice notice-ok" role="status">
      {{ plural(report.added, '{n} fiche ajoutée.', '{n} fiches ajoutées.') }}
      <template v-if="enrich"> {{ plural(report.completed, '{n} complétée en ligne.', '{n} complétées en ligne.') }}</template>
    </p>
    <div class="row">
      <RouterLink to="/collection" class="btn btn-primary grow">{{ t('Voir ma collection') }}</RouterLink>
      <button class="btn" @click="close">{{ t('Fermer') }}</button>
    </div>
  </section>
  <DiscogsSync v-else :open="open" @receive="receiving = $event" @send="sending = $event" />
</template>

<style scoped>
h2 {
  margin: 0;
}
</style>
