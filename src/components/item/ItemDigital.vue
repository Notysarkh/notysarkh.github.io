<script setup lang="ts">
import { computed } from 'vue'
import type { Cd, Digital } from '../../db/types'
import { t } from '../../i18n'
import { digitalBadge, hasStore, isDigitalOnly, withoutStore, withStore } from '../../lib/digital'
import { mediaOf } from '../../lib/media'
import { setDigital } from '../../services/digital'
import { offerUndo } from '../../services/undo'
import StoreChips from '../StoreChips.vue'

// Fiche : « En numérique ». Où je l'ai (Kindle, Steam, mes fichiers…), en plus de l'objet ou sans objet.
// Enregistré tout de suite, sans passer par « Modifier ».

const props = defineProps<{ cd: Cd }>()
const emit = defineEmits<{ changed: [] }>()

const only = computed(() => isDigitalOnly(props.cd))

async function write(next: Digital | undefined) {
  const undo = await setDigital(props.cd.id, next)
  emit('changed')
  if (undo)
    offerUndo(t('« {title} » : numérique seul', { title: props.cd.title }), async () => {
      await undo()
      emit('changed')
    })
}
function toggle(store: string) {
  void write(hasStore(props.cd.digital, store) ? withoutStore(props.cd.digital, store) : withStore(props.cd.digital, store))
}
function setOnly(value: boolean) {
  if (!props.cd.digital || value === only.value) return
  const { stores: list } = props.cd.digital
  void write(value ? { stores: list, only: true } : { stores: list })
}
</script>

<template>
  <details class="card">
    <summary>
      <strong>{{ t('En numérique') }}</strong>
      <span v-if="cd.digital" class="small muted"> · {{ digitalBadge(cd) }}</span>
    </summary>
    <div class="stack digital-body">
      <StoreChips :digital="cd.digital" :media="mediaOf(cd)" @toggle="toggle" />
      <div v-if="cd.digital" class="segmented" role="radiogroup" :aria-label="t('En numérique')">
        <button type="button" role="radio" :aria-checked="!only" :class="{ on: !only }" @click="setOnly(false)">
          {{ t('Objet + numérique') }}
        </button>
        <button type="button" role="radio" :aria-checked="only" :class="{ on: only }" @click="setOnly(true)">
          {{ t('Numérique seul') }}
        </button>
      </div>
    </div>
  </details>
</template>

<style scoped>
.digital-body {
  margin-top: 10px;
}
</style>
