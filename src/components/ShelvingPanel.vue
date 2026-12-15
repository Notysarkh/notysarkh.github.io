<script setup lang="ts">
import Icon from './Icon.vue'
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

// Écran « Ranger ma pile » (depuis Rangement) :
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
          <button v-if="shelvedCount" class="btn btn-small" @click="reset">{{ t('Remettre le compteur à zéro') }}</button>
        </div>
        <progress :value="shelvedCount" :max="located.length || 1"></progress>
        <template v-if="!layoutAppliedAtFor(media)">
          <p class="notice notice-warn small">
            {{ t('Les places ne sont pas encore calculées : dans Rangement, touche « Calculer les places ».') }}
          </p>
          <RouterLink class="btn btn-primary" to="/rangement"><Icon name="box" /> {{ t('Ouvrir Rangement') }}</RouterLink>
        </template>
        <p v-else class="small muted">
          {{ t('Scanne un {one} de ta pile, pose-le à sa place, puis « Rangé ✓ ».', { one: w.one }) }}
        </p>
        <RouterLink class="btn btn-small" to="/sans-code"><Icon :name="w.icon" /> {{ t('Ranger ceux sans code-barres') }}</RouterLink>
      </div>
    </template>
  </section>
</template>
