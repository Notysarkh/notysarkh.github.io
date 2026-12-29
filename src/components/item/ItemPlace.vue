<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cd } from '../../db/types'
import { t } from '../../i18n'
import { isDigitalOnly } from '../../lib/digital'
import { mediaOf } from '../../lib/media'
import { shelvedDate } from '../../services/collection'
import { inFreeShelving, locationLabel, locationParts } from '../../services/layout'
import { layoutAppliedAtFor, settings } from '../../services/settings'
import Icon from '../Icon.vue'
import LocationMap from '../LocationMap.vue'
import WhereToShelve from '../WhereToShelve.vue'

// Fiche : « Où il est » (objet rangé) ou « Où le ranger ».

const props = defineProps<{ cd: Cd }>()

/** Le meuble où est posé l'objet. */
const furniture = computed(() => settings.furniture.find((f) => f.id === props.cd.location?.furnitureId))
const whereOpen = ref(false)
</script>

<template>
  <!-- Meuble rangé sur place : on montre où il est, sans calcul de place. -->
  <!-- Rangé (ou noté sur place) : « Où il est » en premier, c'est la question qu'on se pose en ouvrant la fiche. -->
  <section v-if="cd.location && (inFreeShelving(cd) || cd.shelvedAt)" class="card stack free-place">
    <p>
      <strong><Icon name="layers" /> {{ t('Où il est') }}</strong>
      <span v-if="cd.shelvedAt && inFreeShelving(cd)" class="badge badge-ok">{{ t('✓ noté le {date}', { date: shelvedDate(cd) }) }}</span>
      <span v-else-if="cd.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(cd) }) }}</span>
    </p>
    <div class="row free-where">
      <LocationMap v-if="furniture" :furniture="furniture" :slot-id="cd.location!.slotId" :position="cd.location!.position" small />
      <span class="small grow">{{ locationLabel(cd) }}</span>
    </div>
    <RouterLink
      v-if="inFreeShelving(cd)"
      :to="{ name: 'sur-place', query: { meuble: cd.location!.furnitureId, niveau: locationParts(cd)?.level } }"
      class="small"
      >{{ t('Voir ce niveau') }}</RouterLink
    >
    <button v-else-if="!whereOpen" class="linkish small" @click="whereOpen = true">{{ t('Voir où le ranger') }}</button>
    <WhereToShelve v-else :cd-id="cd.id" :done-label="t('Fermer')" class="embedded" @close="whereOpen = false" @done="whereOpen = false" />
  </section>
  <details v-else-if="!isDigitalOnly(cd) && (cd.location || cd.noBox || layoutAppliedAtFor(mediaOf(cd)))" class="card">
    <summary>
      <strong><Icon name="box" /> {{ t('Où le ranger') }}</strong>
      <span v-if="cd.shelvedAt" class="badge badge-ok">{{ t('✓ rangé le {date}', { date: shelvedDate(cd) }) }}</span>
      <span v-else-if="cd.noBox" class="small muted"> · {{ t('à part (sans boîte)') }}</span>
      <span v-else-if="cd.location" class="small muted"> · {{ locationLabel(cd) }}</span>
    </summary>
    <WhereToShelve :cd-id="cd.id" :done-label="t('Fermer')" class="embedded" />
  </details>
</template>

<style scoped>
.free-place p {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.free-where {
  align-items: center;
  flex-wrap: nowrap;
}
.linkish {
  background: none;
  border: 0;
  padding: 0;
  color: var(--primary);
  text-decoration: underline;
  cursor: pointer;
}
</style>
