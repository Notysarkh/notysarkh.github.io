<script setup lang="ts">
import { t } from '../../i18n'

// Import ou envoi en cours : barre d'avancement et bouton « Arrêter ».

defineProps<{ done: number; total: number; label: string }>()
const emit = defineEmits<{ stop: [] }>()
</script>

<template>
  <div class="stack">
    <progress :value="done" :max="total || 1"></progress>
    <div class="row">
      <span class="grow small">{{ label }}</span>
      <button class="btn btn-small btn-stop" @click="emit('stop')">{{ t('Arrêter') }}</button>
    </div>
  </div>
</template>
