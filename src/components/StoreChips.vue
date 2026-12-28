<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Digital } from '../db/types'
import { t } from '../i18n'
import { cleanStore, digitalStores, hasStore, storeLabel } from '../lib/digital'
import type { MediaKind } from '../lib/media'
import Icon from './Icon.vue'

// Services où j'ai l'œuvre (Kindle, Steam, mes fichiers…) : une pastille chacun, et un champ pour un autre nom.

const props = defineProps<{ digital: Digital | undefined; media: MediaKind }>()
const emit = defineEmits<{ toggle: [store: string] }>()

const other = ref('')
/** Services de l'univers, puis ceux que j'ai tapés sur cette fiche. */
const stores = computed(() => {
  const known = digitalStores(props.media)
  return [...known, ...(props.digital?.stores ?? []).filter((s) => !known.includes(s))]
})
function addOther() {
  const name = cleanStore(other.value)
  other.value = ''
  if (name && !hasStore(props.digital, name)) emit('toggle', name)
}
</script>

<template>
  <div class="chips store-chips">
    <button
      v-for="s in stores"
      :key="s"
      type="button"
      class="chip"
      :class="{ active: hasStore(digital, s) }"
      :aria-pressed="hasStore(digital, s)"
      @click="emit('toggle', s)"
    >
      {{ storeLabel(s) }}
    </button>
  </div>
  <form class="row" @submit.prevent="addOther">
    <input
      v-model="other"
      class="grow"
      type="text"
      autocomplete="off"
      enterkeyhint="done"
      :maxlength="30"
      :placeholder="t('Autre service…')"
      :aria-label="t('Autre service')"
    />
    <button class="btn btn-small" type="submit" :aria-label="t('Ajouter')" :disabled="!other.trim()"><Icon name="plus" /></button>
  </form>
</template>

<style scoped>
.store-chips {
  flex-wrap: wrap;
}
</style>
