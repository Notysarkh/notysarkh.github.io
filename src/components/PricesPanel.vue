<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { itemsOf } from '../db/database'
import type { Cd } from '../db/types'
import { hasDiscogsToken } from '../services/discogs'
import { canPrice, money, refreshPrices, totalValue, type PricesProgress } from '../services/prices'

// Réglages : valeur des disques sur le marché Discogs (musique).

const discs = useLiveQuery(() => itemsOf('cd'), [] as Cd[])
const priceable = computed(() => discs.value.filter(canPrice).length)
const last = computed(() => Math.max(0, ...discs.value.map((c) => c.market?.at ?? 0)))
const total = computed(() => totalValue(discs.value))

const running = ref(false)
const progress = ref<PricesProgress | null>(null)
const result = ref('')
let stop = false
async function run() {
  running.value = true
  result.value = ''
  stop = false
  const p = await refreshPrices((x) => (progress.value = x), { shouldStop: () => stop })
  running.value = false
  result.value =
    `${p.done} disque${p.done > 1 ? 's' : ''} vérifié${p.done > 1 ? 's' : ''}, ${p.found} avec un prix.` +
    (p.suggestions === 'refuse'
      ? ' Prix conseillés indisponibles : remplis tes paramètres de vendeur sur Discogs (voir ci-dessus), puis relance.'
      : p.suggestions === 'ok'
        ? ' Prix conseillés (état VG+) récupérés.'
        : '')
}
/** Durée approximative : 2,5 s par demande (limite Discogs mesurée : 25 par minute), 2 demandes par disque avec le jeton. */
const disques = (n: number) => `${n} disque${n > 1 ? 's' : ''}`
const minutes = computed(() => Math.max(1, Math.round((priceable.value * (hasDiscogsToken() ? 5 : 2.5)) / 60)))
</script>

<template>
  <div class="stack">
    <h3>Valeur de ta musique (Discogs)</h3>
    <p class="small muted">Prix le plus bas en vente ; avec ton jeton, prix conseillé état VG+ (paramètres de vendeur Discogs à remplir une fois).</p>
    <a class="small" href="https://www.discogs.com/settings/seller" target="_blank" rel="noopener">Mes paramètres de vendeur Discogs ↗</a>
    <p class="small">
      <strong>{{ disques(priceable) }}</strong> à évaluer<template v-if="!hasDiscogsToken()"> (sans jeton : seulement ceux déjà reliés à Discogs)</template>
      <template v-if="last"> · dernière mise à jour le {{ new Date(last).toLocaleDateString('fr-FR') }}</template>
      <template v-if="total.counted"> · valeur estimée <strong>{{ money(total.eur) }}</strong> ({{ disques(total.counted) }})</template>
    </p>
    <button class="btn btn-primary" :disabled="running || !priceable" @click="run">💶 Mettre à jour les prix (environ {{ minutes }} min)</button>
    <template v-if="running && progress">
      <progress :value="progress.done" :max="progress.total || 1"></progress>
      <p class="small">{{ progress.done }} / {{ progress.total }} · {{ progress.found }} avec un prix</p>
      <p v-if="progress.pausedUntil" class="notice small">
        ⏸️ Pause d'une minute : Discogs limite le nombre de demandes. Reprise automatique vers
        {{ new Date(progress.pausedUntil).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) }}, puis à un rythme plus lent.
      </p>
      <p v-if="progress.suggestions === 'refuse'" class="notice notice-warn small">
        Discogs refuse le prix conseillé : remplis tes paramètres de vendeur (lien ci-dessus). Les prix les plus bas continuent d'être récupérés.
      </p>
      <button class="btn btn-small" @click="stop = true">Arrêter</button>
    </template>
    <p v-if="result" class="notice notice-ok small">{{ result }}</p>
    <p class="small muted">Garde l'écran ouvert pendant la mise à jour.</p>
  </div>
</template>

<style scoped>
progress {
  width: 100%;
}
</style>
