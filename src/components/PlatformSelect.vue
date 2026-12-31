<script setup lang="ts">
import type { Platform } from '../db/types'
import { computed } from 'vue'
import { byMaker, PLATFORMS } from '../lib/platforms'
import { myPlatforms } from '../services/settings'
import { t } from '../i18n'

// Liste déroulante des consoles : les tiennes d'abord, puis les autres.

defineProps<{
  modelValue: Platform | undefined
  /** Texte du choix « aucune console » (absent = choix obligatoire). */
  emptyLabel?: string
}>()
const emit = defineEmits<{ 'update:modelValue': [Platform | undefined] }>()

// Tes consoles (écran « Mes consoles ») en premier.
const mine = computed(() => myPlatforms().map((id) => PLATFORMS.find((p) => p.id === id)!))
// Les autres, regroupées par fabricant (Sony, Nintendo, Sega…).
const others = computed(() => byMaker(PLATFORMS.filter((p) => !myPlatforms().includes(p.id))))

function onChange(e: Event) {
  const v = (e.target as HTMLSelectElement).value
  emit('update:modelValue', (v || undefined) as Platform | undefined)
}
</script>

<template>
  <select :value="modelValue ?? ''" :aria-label="t('Console')" @change="onChange">
    <option v-if="emptyLabel !== undefined || !modelValue" value="">{{ emptyLabel ?? t('Choisis la console…') }}</option>
    <optgroup v-if="mine.length" :label="t('Mes consoles')">
      <option v-for="p in mine" :key="p.id" :value="p.id">{{ t(p.label) }}</option>
    </optgroup>
    <optgroup v-for="g in others" :key="g.maker" :label="t(g.maker)">
      <option v-for="p in g.platforms" :key="p.id" :value="p.id">{{ t(p.label) }}</option>
    </optgroup>
  </select>
</template>
