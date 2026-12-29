<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { mediaOf, type MediaKind } from '../lib/media'
import { useAllItems } from '../services/allItems'
import { useUniverseOrder } from '../services/universeOrder'
import { t } from '../i18n'
import Icon from './Icon.vue'

// La liste des univers, ouverte par la pastille du bandeau : on en change sans repasser par l'accueil (29/12/2026).
// Une vraie fenêtre <dialog> : Échap, un appui à côté et le bouton Retour du téléphone la ferment.

defineProps<{ current: MediaKind }>()
const emit = defineEmits<{ pick: [media: MediaKind]; close: [] }>()

const box = ref<HTMLDialogElement>()
const order = useUniverseOrder()
const items = useAllItems()
const counts = computed(() => {
  const n: Partial<Record<MediaKind, number>> = {}
  for (const item of items.value) n[mediaOf(item)] = (n[mediaOf(item)] ?? 0) + 1
  return n
})
onMounted(() => box.value?.showModal())
</script>

<template>
  <dialog ref="box" class="universe-menu" :aria-label="t('Changer d’univers')" @close="emit('close')" @click.self="box?.close()">
    <button
      v-for="m in order"
      :key="m.id"
      type="button"
      :class="{ on: m.id === current }"
      :aria-current="m.id === current || undefined"
      @click="emit('pick', m.id)"
    >
      <Icon :name="m.icon" :style="{ color: `var(--uni-${m.id})` }" />
      <span class="grow">{{ m.label }}</span>
      <span class="muted">{{ counts[m.id] ?? 0 }}</span>
    </button>
  </dialog>
</template>

<style scoped>
.universe-menu {
  width: min(280px, calc(100vw - 24px));
  margin: calc(var(--inset-top) + 60px) max(12px, env(safe-area-inset-right), calc((100% - var(--page-width)) / 2)) auto auto;
  padding: 6px;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--bg);
  color: var(--text);
  box-shadow: var(--shadow-strong);
}
.universe-menu::backdrop {
  background: rgba(0, 0, 0, 0.25);
}
button {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 48px;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: none;
  color: var(--text);
  font: inherit;
  font-weight: 600;
  text-align: left;
  cursor: pointer;
}
button.on {
  background: var(--surface-2);
}
button .ico {
  font-size: 1.2rem;
}
</style>
