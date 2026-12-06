<script setup lang="ts">
import { computed, ref } from 'vue'
import { useLiveQuery } from '../composables/useLiveQuery'
import { itemsOf } from '../db/database'
import type { Cd } from '../db/types'
import { layoutAppliedAtFor } from '../services/settings'
import { itemLabel } from '../lib/media'
import { useMedia } from '../composables/useMedia'
import { lookupForShelving, resetShelved, type ShelvingLookup } from '../services/shelving'
import WhereToShelve from './WhereToShelve.vue'
import { t } from '../i18n'

// Mode « Ranger mes CD » du scanner :
// scan → fiche « Où le ranger » (caméra en pause) → « Rangé ✓ » → retour direct au scanner.

const emit = defineEmits<{ add: [code: string]; open: [boolean] }>()

const { media, w } = useMedia()
const all = useLiveQuery(() => itemsOf(media.value), [] as Cd[])
const located = computed(() => all.value.filter((c) => c.location))
const shelvedCount = computed(() => located.value.filter((c) => c.shelvedAt).length)

const lookup = ref<ShelvingLookup | null>(null)
const cardId = ref<string>()
const lastDone = ref('')

/** Appelé par le scanner pour chaque code lu. Renvoie le type de bip à jouer. */
async function handle(code: string): Promise<'ok' | 'warn'> {
  lastDone.value = ''
  const result = await lookupForShelving(code, media.value)
  lookup.value = result
  cardId.value = result.target?.id
  emit('open', !!cardId.value)
  return result.target ? 'ok' : 'warn'
}
defineExpose({ handle })

function close() {
  cardId.value = undefined
  lookup.value = null
  emit('open', false)
  window.scrollTo({ top: 0 })
}
function done(cd: Cd) {
  lastDone.value = t('✓ « {title} » rangé.', { title: cd.personalCompilation ? cd.title : itemLabel(cd) })
  close()
}
async function reset() {
  if (window.confirm(t('Remettre le compteur « rangés » à zéro ?'))) await resetShelved(media.value)
}
</script>

<template>
  <section class="stack">
    <!-- Fiche « Où le ranger » du CD scanné -->
    <template v-if="cardId">
      <p v-if="lookup && lookup.cds.length > 1" class="notice small">
        {{ t('{n} exemplaires de ce {one} : voici celui qui n’est pas encore rangé.', { n: lookup.cds.length, one: w.one }) }}
      </p>
      <WhereToShelve :cd-id="cardId" :done-label="t('Scanner le suivant')" @done="done" @close="close" />
    </template>

    <template v-else>
      <p v-if="lastDone" class="notice notice-ok" role="status">{{ lastDone }} {{ t('Scanne le {one} suivant.', { one: w.one }) }}</p>

      <div v-if="lookup && !lookup.cds.length" class="card stack">
        <p class="notice notice-warn">{{ t('Le code {code} n’est pas dans tes {many}.', { code: lookup.code, many: w.many }) }}</p>
        <button class="btn" @click="emit('add', lookup.code)">{{ t('+ L’ajouter à la collection') }}</button>
      </div>

      <div class="card stack">
        <div class="row">
          <strong class="grow">{{ t('{done} / {n} {many} rangés', { done: shelvedCount, n: located.length, many: w.many }) }}</strong>
          <button v-if="shelvedCount" class="btn btn-small" @click="reset">{{ t('Remettre à zéro') }}</button>
        </div>
        <progress :value="shelvedCount" :max="located.length || 1"></progress>
        <p v-if="!layoutAppliedAtFor(media)" class="notice notice-warn small">
          {{ t('Aucun rangement appliqué : va d’abord dans l’onglet Rangement et appuie sur « Appliquer ce rangement ».') }}
        </p>
        <p v-else class="small muted">
          {{ t('Scanne un {one} de ta pile : sa fiche « Où le ranger » s’ouvre. Pose-le, puis appuie sur « Rangé ✓ ».', { one: w.one }) }}
        </p>
        <RouterLink class="btn btn-small" to="/sans-code"
          >{{ w.icon }}
          {{
            t('{Many} sans code-barres : méthode de la pile triée', { Many: w.many.charAt(0).toUpperCase() + w.many.slice(1) })
          }}</RouterLink
        >
      </div>
    </template>
  </section>
</template>

<style scoped>
progress {
  width: 100%;
}
</style>
