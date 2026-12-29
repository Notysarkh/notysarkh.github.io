<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { MediaInfo, MediaKind } from '../lib/media'
import type { UniverseChoice } from '../services/universeFilter'
import { t } from '../i18n'
import Icon from './Icon.vue'

// La liste des univers, ouverte par une pastille (UniversePill.vue). Une vraie fenêtre <dialog> : Échap, un appui
// à côté et le bouton Retour du téléphone la ferment.

const props = defineProps<{
  current: UniverseChoice
  options: MediaInfo[]
  counts?: Partial<Record<MediaKind, number>>
  /** « Tous » en tête de liste. */
  any?: boolean
  /** La pastille : la liste s'ouvre juste dessous, ou dessus s'il n'y a pas la place. */
  anchor: HTMLElement
}>()
const emit = defineEmits<{ pick: [value: UniverseChoice]; close: [] }>()

const box = ref<HTMLDialogElement>()
onMounted(() => {
  const el = box.value
  if (!el) return
  el.showModal()
  const pill = props.anchor.getBoundingClientRect()
  const { offsetWidth: w, offsetHeight: h } = el
  const right = document.documentElement.clientWidth - w - 12
  // Pastille à droite de l'écran : bords droits alignés ; sinon, bords gauches.
  const left = pill.left > right ? pill.right - w : pill.left
  const below = pill.bottom + 8
  const top = below + h > window.innerHeight - 8 ? pill.top - h - 8 : below
  el.style.left = `${Math.max(12, Math.min(right, left))}px`
  el.style.top = `${Math.max(8, top)}px`
})
</script>

<template>
  <dialog ref="box" class="universe-menu" :aria-label="t('Changer d’univers')" @close="emit('close')" @click.self="box?.close()">
    <button
      v-if="any"
      type="button"
      :class="{ on: current === 'any' }"
      :aria-current="current === 'any' || undefined"
      @click="emit('pick', 'any')"
    >
      <Icon name="layers" /><span class="grow">{{ t('Tous') }}</span>
    </button>
    <button
      v-for="m in options"
      :key="m.id"
      type="button"
      :class="{ on: m.id === current }"
      :aria-current="m.id === current || undefined"
      @click="emit('pick', m.id)"
    >
      <Icon :name="m.icon" :style="{ color: `var(--uni-${m.id})` }" />
      <span class="grow">{{ m.label }}</span>
      <span v-if="counts?.[m.id] != null" class="muted">{{ counts[m.id] }}</span>
    </button>
  </dialog>
</template>

<style scoped>
.universe-menu {
  position: fixed;
  width: min(280px, calc(100vw - 24px));
  max-height: calc(100vh - 16px);
  margin: 0;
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
