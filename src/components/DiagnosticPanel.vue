<script setup lang="ts">
import Icon from './Icon.vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import { db } from '../db/database'
import { dgThrottle } from '../services/discogs'
import { mbThrottle } from '../services/musicbrainz'
import { perf, photoReadRest, resetPerf } from '../services/perf'
import { t } from '../i18n'

// Diagnostic : mesures prises sur CET appareil, à copier et envoyer en cas de lenteur.

// Les files réseau ne sont pas « réactives » : on rafraîchit l'affichage chaque seconde.
const now = ref(Date.now())
const timer = setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => clearInterval(timer))

const avg = (list: number[]) => (list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : 0)
const network = computed(() => {
  void now.value
  return {
    mb: { pending: mbThrottle.pending, avg: avg(mbThrottle.durations) },
    dg: { pending: dgThrottle.pending, avg: avg(dgThrottle.durations) },
  }
})

const dbTest = ref<{ count: number; readMs: number; writeMs: number } | null>(null)
async function testDb() {
  const t0 = performance.now()
  const count = (await db.cds.toArray()).length
  const t1 = performance.now()
  await db.settings.put({ key: 'diagnostic', value: Date.now() })
  const t2 = performance.now()
  dbTest.value = { count, readMs: Math.round(t1 - t0), writeMs: Math.round(t2 - t1) }
}

const device = computed(() => {
  const nav = navigator as Navigator & { deviceMemory?: number }
  return {
    ua: navigator.userAgent,
    cores: navigator.hardwareConcurrency ?? '?',
    memory: nav.deviceMemory ? `${nav.deviceMemory} Go` : '?',
    installed: matchMedia('(display-mode: standalone)').matches ? 'oui' : 'non',
  }
})

const minutes = computed(() => Math.max(1, Math.round((now.value - perf.startedAt) / 60000)))

/** Le diagnostic en texte, pour le copier-coller. */
const report = computed(() =>
  [
    `MediaMwa — diagnostic du ${new Date(now.value).toLocaleString('fr-FR')}`,
    `Appareil : ${device.value.ua}`,
    `Cœurs : ${device.value.cores} · mémoire : ${device.value.memory} · appli installée : ${device.value.installed}`,
    `Lecteur de codes-barres : ${perf.scanner.engine || 'pas encore utilisé'} · ${perf.scanner.frames} images · ` +
      `moyenne ${Math.round(perf.scanner.avgMs)} ms (dont image ${Math.round(perf.scanner.grabAvgMs)} ms) · max ${Math.round(perf.scanner.maxMs)} ms · intervalle ${Math.round(perf.scanner.lastIntervalMs)} ms`,
    `Blocages (> 50 ms) depuis ${minutes.value} min : ${perf.longTasks.count} · total ${Math.round(perf.longTasks.totalMs)} ms · max ${Math.round(perf.longTasks.maxMs)} ms`,
    `MusicBrainz : ${network.value.mb.pending} en attente · réponse moyenne ${network.value.mb.avg} ms`,
    `Discogs : ${network.value.dg.pending} en attente · réponse moyenne ${network.value.dg.avg} ms`,
    dbTest.value
      ? `Base locale : ${dbTest.value.count} CD lus en ${dbTest.value.readMs} ms · écriture ${dbTest.value.writeMs} ms`
      : 'Base locale : test non lancé',
    `Lectures de photos par Claude :`,
    ...(perf.photoReads.length
      ? perf.photoReads.map(
          (r) =>
            `  ${r.at} · ${r.how} · ${r.kb} Ko · total ${r.totalMs} ms` +
            (r.how === 'offerte'
              ? `\n    jeton anti-robot ${r.tokenMs ?? '?'} ms (${r.tokenAgeS === undefined ? 'pas préparé' : `lancé il y a ${r.tokenAgeS} s`}) · envoi photo ${r.sendMs ?? '?'} ms (reçue par le relais en ${r.uploadMs ?? '?'} ms)` +
                `\n    vérifications ${r.checkMs ?? '?'} ms · Claude ${r.claudeMs ?? '?'} ms · reste (réseau) ${photoReadRest(r) ?? '?'} ms`
              : r.usd === undefined
                ? ''
                : `\n    ${r.what} · ${r.found} objets · jetons : ${r.input} envoyés, ${r.output} reçus (dont réflexion ${r.thinking ?? '?'}) · ${(r.usd * 100).toFixed(4)} centime US`),
        )
      : ['  aucune mesurée']),
    `Recherche des objets des photos :`,
    ...(perf.photoSearches.length
      ? perf.photoSearches.map(
          (s) => `  ${s.at} · ${s.what} · ${s.found} trouvés sur ${s.items} · premier en ${s.firstMs} ms · tout en ${s.totalMs} ms`,
        )
      : ['  aucune mesurée']),
    `Jetons anti-robot (lectures offertes) :`,
    ...(perf.tokens.length
      ? perf.tokens.map((e) => `  ${e.at} · ${e.why} · ${e.result}${e.ms ? ` en ${Math.round(e.ms / 100) / 10} s` : ''}`)
      : ['  aucun']),
    `Actions lentes (> 200 ms) :`,
    ...(perf.slowInteractions.length ? perf.slowInteractions.map((i) => `  ${i.at} · ${i.ms} ms · ${i.what}`) : ['  aucune mesurée']),
  ].join('\n'),
)

const started = ref(false)
/** Étape 1 : mesures remises à zéro. */
function launch() {
  resetPerf()
  dbTest.value = null
  started.value = true
}

const copied = ref(false)
/** Étape 3 : test de la base locale (rapide), puis copie du rapport. */
async function copy() {
  if (!dbTest.value) await testDb()
  try {
    await navigator.clipboard.writeText(report.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 2500)
  } catch {
    window.prompt('Copie ce texte :', report.value)
  }
}
</script>

<template>
  <div class="stack">
    <p class="small muted">{{ t('Si l’appli est lente :') }}</p>
    <ol class="small muted steps">
      <li>{{ t('touche « Lancer le diagnostic » (les mesures repartent de zéro) ;') }}</li>
      <li>{{ t('utilise l’appli quelques minutes (scan, recherche…) sans la fermer ;') }}</li>
      <li>{{ t('reviens ici, touche « Copier le diagnostic » et envoie le texte.') }}</li>
    </ol>
    <button class="btn" @click="launch"><Icon name="wrench" /> {{ t('Lancer le diagnostic') }}</button>
    <p v-if="started" class="notice notice-ok small" role="status">{{ t('Diagnostic lancé : utilise l’appli, puis reviens ici.') }}</p>
    <!-- Le rapport reste en français : il est destiné au développeur. -->
    <pre class="report">{{ report }}</pre>
    <button class="btn btn-primary" @click="copy"><Icon name="copy" /> {{ copied ? t('✓ Copié') : t('Copier le diagnostic') }}</button>
  </div>
</template>

<style scoped>
.steps {
  margin: 0;
  padding-left: 20px;
}
.report {
  margin: 0;
  padding: 10px;
  border-radius: 8px;
  background: var(--surface-2);
  font-size: 0.72rem;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
