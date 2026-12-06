<script setup lang="ts">
import { computed } from 'vue'
import { t } from '../i18n'
import googleLogo from '../assets/logos/powered-by-google.png'
import tmdbLogo from '../assets/logos/tmdb.svg'

// Mentions exigées à côté des résultats de recherche (vérifié le 05/12/2026) :
// RAWG demande un lien actif sur chaque page qui montre ses données ; Google Books, son logo « Powered by Google »
// à côté des résultats (fichier officiel, non modifié) ; TMDB, son logo pour identifier ses données.
const props = defineProps<{ keys: string[] }>()
const rawg = computed(() => props.keys.some((k) => k.startsWith('rawg:')))
const google = computed(() => props.keys.some((k) => k.startsWith('gb:')))
const tmdb = computed(() => props.keys.some((k) => k.startsWith('tmdb:')))
</script>

<template>
  <p v-if="rawg || google || tmdb" class="small muted credits">
    <a v-if="rawg" href="https://rawg.io" target="_blank" rel="noopener">{{ t('Données de jeux : RAWG ↗') }}</a>
    <a v-if="tmdb" href="https://www.themoviedb.org" target="_blank" rel="noopener" class="logo"
      ><img :src="tmdbLogo" alt="TMDB" height="12"
    /></a>
    <a v-if="google" href="https://www.google.com" target="_blank" rel="noopener" class="logo google"
      ><img :src="googleLogo" alt="Powered by Google" width="62" height="30"
    /></a>
  </p>
</template>

<style scoped>
.credits {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.logo {
  display: inline-flex;
  align-items: center;
}
/* Fond clair : le logo Google reste lisible en thème sombre, sans être modifié. */
.google {
  background: #fff;
  border-radius: 4px;
  padding: 1px 3px;
}
</style>
