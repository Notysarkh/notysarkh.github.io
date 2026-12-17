<script setup lang="ts">
// Logo de Mediamwa (identité 2026) : 5 tranches sur une étagère, une par univers.
// Les couleurs sont celles des cases de l'accueil (--uni-*), et suivent le mode clair ou sombre.
// Pas de carré autour : le dessin se pose directement sur le fond.
</script>

<template>
  <svg class="app-logo" viewBox="68 126 404 292" aria-hidden="true">
    <rect x="96" y="166" width="52" height="210" rx="12" fill="var(--uni-cd)" />
    <rect x="162" y="206" width="52" height="170" rx="12" fill="var(--uni-livre)" />
    <rect x="228" y="136" width="52" height="240" rx="12" fill="var(--uni-video)" />
    <rect x="294" y="186" width="52" height="190" rx="12" fill="var(--uni-jeu)" />
    <rect x="362" y="176" width="52" height="200" rx="12" fill="var(--uni-societe)" transform="rotate(12 388 376)" />
    <rect x="80" y="388" width="352" height="22" rx="11" fill="var(--primary)" />
  </svg>
</template>
