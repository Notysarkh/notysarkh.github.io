<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Cd, Digital } from '../../db/types'
import { t } from '../../i18n'
import { cleanStore, digitalBadge, digitalStores, hasStore, isDigitalOnly, storeLabel, withoutStore, withStore } from '../../lib/digital'
import { mediaOf } from '../../lib/media'
import { setDigital } from '../../services/digital'
import { offerUndo } from '../../services/undo'
import Icon from '../Icon.vue'

// Fiche : « En numérique ». Où je l'ai (Kindle, Steam, mes fichiers…), en plus de l'objet ou sans objet.
// Enregistré tout de suite, sans passer par « Modifier ».

const props = defineProps<{ cd: Cd }>()
const emit = defineEmits<{ changed: [] }>()

const other = ref('')
/** Services de l'univers, puis ceux que j'ai tapés sur cette fiche. */
const stores = computed(() => {
  const known = digitalStores(mediaOf(props.cd))
  return [...known, ...(props.cd.digital?.stores ?? []).filter((s) => !known.includes(s))]
})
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
function addOther() {
  const name = cleanStore(other.value)
  other.value = ''
  if (name && !hasStore(props.cd.digital, name)) void write(withStore(props.cd.digital, name))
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
      <div class="chips store-chips">
        <button
          v-for="s in stores"
          :key="s"
          type="button"
          class="chip"
          :class="{ active: hasStore(cd.digital, s) }"
          :aria-pressed="hasStore(cd.digital, s)"
          @click="toggle(s)"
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
.store-chips {
  flex-wrap: wrap;
}
</style>
