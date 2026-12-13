<script setup lang="ts">
import { computed } from 'vue'
import type { CdStatus } from '../db/types'
import { t } from '../i18n'

// Petite pastille colorée : statut du CD. L'indice de confiance (en %) n'est plus affiché : il ne parlait
// pas aux collectionneurs (revue UX du 13/12/2026) ; « Identifié » ou « À vérifier » suffit.
const props = defineProps<{ status: CdStatus }>()

const info = computed(() => {
  switch (props.status) {
    case 'identifie':
      return { cls: 'badge-ok', text: t('Identifié') }
    case 'a_verifier':
      return { cls: 'badge-warn', text: t('À vérifier') }
    default:
      return { cls: 'badge-info', text: t('Manuel') }
  }
})
</script>

<template>
  <span class="badge" :class="info.cls">
    {{ info.text }}
  </span>
</template>
