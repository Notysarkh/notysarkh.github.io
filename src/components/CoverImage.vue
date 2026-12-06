<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { t } from '../i18n'

// Affiche une pochette. On essaie chaque adresse dans l'ordre jusqu'à en trouver une qui marche ;
// à défaut, on affiche les initiales de l'album.

// fill : prend toute la largeur disponible (grille de pochettes), avec le rapport largeur / hauteur ratio.
const props = withDefaults(
  defineProps<{ urls?: string[]; photo?: string; label?: string; size?: number; fill?: boolean; ratio?: string }>(),
  {
    urls: () => [],
    size: 56,
    label: '',
  },
)

const sources = computed(() => [...(props.photo ? [props.photo] : []), ...props.urls])
const index = ref(0)
watch(sources, () => (index.value = 0))

const current = computed(() => sources.value[index.value])
const initials = computed(
  () =>
    props.label
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?',
)
</script>

<template>
  <div class="cover" :class="{ fill }" :style="fill ? { aspectRatio: ratio ?? '1' } : { width: `${size}px`, height: `${size}px` }">
    <img
      v-if="current"
      :key="current"
      :src="current"
      :alt="label ? t('Image de {label}', { label }) : t('Image')"
      loading="lazy"
      @error="index++"
    />
    <span v-else aria-hidden="true">{{ initials }}</span>
  </div>
</template>

<style scoped>
.cover {
  flex: none;
  border-radius: 12px;
  overflow: hidden;
  background: var(--surface-2);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--muted);
  font-weight: 700;
}
.cover.fill {
  width: 100%;
  border-radius: 16px;
  font-size: 1.8rem;
}
img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
</style>
