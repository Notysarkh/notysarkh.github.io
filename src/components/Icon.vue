<script setup lang="ts">
import { computed } from 'vue'
import { FILLED, ICONS } from '../lib/iconPaths'
import type { IconName } from '../lib/icons'

// Une icône dessinée, décorative (le texte à côté dit déjà ce qu'elle veut dire).
// Pour un bouton sans texte, mettre un aria-label sur le bouton.
// filled : version pleine, quand elle existe (onglet actif, étoile cochée…).
const props = defineProps<{ name: IconName; filled?: boolean }>()
/** Dessin livré avec l'appli (jamais un texte venu d'ailleurs). */
const drawing = computed(() => (props.filled && FILLED[props.name]) || ICONS[props.name])
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -->
  <svg class="ico" viewBox="0 0 256 256" fill="currentColor" aria-hidden="true" v-html="drawing" />
</template>
