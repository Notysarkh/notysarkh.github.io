<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'

// Lignes discrètes (recherche en cours, hors connexion), posées juste au-dessus des onglets (demande du 30/12/2026).
// En haut, elles poussaient le bandeau, et Mwa avec lui. Leur hauteur s'ajoute à --nav-height (styles.css) :
// la fin des pages, les barres collées en bas et les messages remontent d'autant.

/** `alone` : écran sans barre d'onglets. */
defineProps<{ alone?: boolean }>()

const box = ref<HTMLElement>()
const root = document.documentElement.style
let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(() => root.setProperty('--status-height', `${box.value?.offsetHeight ?? 0}px`))
  if (box.value) observer.observe(box.value)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  root.removeProperty('--status-height')
})
</script>

<template>
  <div ref="box" class="status-lines" :class="{ alone }"><slot /></div>
</template>

<style scoped>
.status-lines {
  position: fixed;
  left: var(--rail-left);
  right: var(--rail-right);
  bottom: calc(var(--tab-height) + env(safe-area-inset-bottom));
  z-index: 10;
}
/* Rien dessous : la dernière ligne descend jusqu'au bord de l'écran. */
.status-lines.alone,
:root[data-rail] .status-lines {
  bottom: 0;
  background: var(--bg);
  padding-bottom: env(safe-area-inset-bottom);
}
@media print {
  .status-lines {
    display: none;
  }
}
</style>
