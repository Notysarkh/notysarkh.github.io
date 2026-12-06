<script setup lang="ts">
import { ICONS, type IconName } from '../lib/icons'

// Une icône dessinée, décorative (le texte à côté dit déjà ce qu'elle veut dire).
// Pour un bouton sans texte, mettre un aria-label sur le bouton.
defineProps<{ name: IconName }>()
</script>

<template>
  <component :is="ICONS[name]" class="lucide" aria-hidden="true" />
</template>
